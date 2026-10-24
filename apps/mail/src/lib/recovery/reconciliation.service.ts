import { EmailRepository } from "../db/email.repository.js";
import { indexEmail } from "../elasticsearch/elasticsearch.service.js";
import {
  queues,
  redisBullmqClient,
} from "../bullMQ/config.bullmq.js";
import { EmailStatus, type EmailPriority } from "@mailq/db";
import { Queue } from "bullmq";

/**
 * Recovery/reconciliation service.
 * On startup, checks for DB records whose BullMQ jobs may have been lost.
 *
 * - SCHEDULED / RETRYING records: re-queue if no matching BullMQ job exists
 * - SENDING records: mark as UNKNOWN (SMTP may have already accepted)
 */
export async function runReconciliation(): Promise<void> {
  console.info("[Recovery] Starting reconciliation...");

  // 1. Handle stuck SENDING records — don't blindly retry
  const stuckSending = await EmailRepository.findStuckSending();
  for (const email of stuckSending) {
    console.warn(
      `[Recovery] Email ${email.id} was stuck in SENDING — marking as UNKNOWN (SMTP may have accepted)`
    );
    const updated = await EmailRepository.markUnknown(email.id);
    await indexEmail(updated).catch(() => {});
  }

  // 2. Handle orphaned SCHEDULED / RETRYING records
  const orphaned = await EmailRepository.findOrphaned();
  for (const email of orphaned) {
    // Check if a BullMQ job still exists for this email
    if (email.bullmqJobId) {
      const jobExists = await checkJobExists(email.bullmqJobId, email.priority);
      if (jobExists) {
        continue; // Job still exists in Redis, no action needed
      }
    }

    // Re-queue the email
    console.info(
      `[Recovery] Re-queuing orphaned email ${email.id} (status: ${email.status})`
    );
    await requeueEmail(email);
  }

  console.info(
    `[Recovery] Reconciliation complete. ` +
    `Stuck SENDING: ${stuckSending.length}, Orphaned re-queued: ${orphaned.length}`
  );
}

async function checkJobExists(
  jobId: string,
  priority: EmailPriority
): Promise<boolean> {
  try {
    const queue = getQueueForPriority(priority);
    const job = await queue.getJob(jobId);
    return job !== undefined;
  } catch {
    return false;
  }
}

function getQueueForPriority(priority: EmailPriority): Queue {
  switch (priority) {
    case "HIGH":
      return queues.sendMailHighPriorityQueue;
    case "MEDIUM":
      return queues.sendMailMediumPriorityQueue;
    case "LOW":
      return queues.sendMailLowPriorityQueue;
  }
}

async function requeueEmail(email: {
  id: string;
  to: string;
  subject: string;
  html: string;
  priority: EmailPriority;
  scheduledAt: Date | null;
}): Promise<void> {
  const jobData = {
    emailId: email.id,
    to: email.to,
    subject: email.subject,
    html: email.html,
  };

  // Calculate delay for future-scheduled emails
  let delay: number | undefined;
  if (email.scheduledAt) {
    const diff = new Date(email.scheduledAt).getTime() - Date.now();
    if (diff > 0) {
      delay = diff;
    }
  }

  const queue = getQueueForPriority(email.priority);
  const priorityJobName =
    email.priority === "HIGH"
      ? "high-priority-mail"
      : email.priority === "MEDIUM"
        ? "medium-priority-mail"
        : "low-priority-mail";

  const job = await queue.add(priorityJobName, jobData, {
    ...(delay ? { delay } : {}),
  });

  if (job.id) {
    await EmailRepository.setBullmqJobId(email.id, job.id);
  }
}
