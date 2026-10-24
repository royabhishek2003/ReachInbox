import {
  queuesName,
  redisBullmqClient,
} from "@mail/lib/bullMQ/config.bullmq.js";
import { Worker, DelayedError } from "bullmq";
import type { SentMessageInfo } from "nodemailer";
import { HandleMailSend, type MailJobData } from "./handle-mail-send.handler.js";
import { HourlyLimiter, isRateLimitError } from "@mail/lib/rate-limit/hourly-limiter.service.js";
import { EmailRepository } from "@mail/lib/db/email.repository.js";
import { indexEmail } from "@mail/lib/elasticsearch/elasticsearch.service.js";

const worker = new Worker<MailJobData, SentMessageInfo>(
  queuesName.sendMailQueueName,
  async (job, token) => {
    // 1. Enforce hourly rate limit window
    const limitCheck = await HourlyLimiter.checkAndAcquire(job.data.to);
    if (!limitCheck.allowed) {
      const scheduledDate = new Date(limitCheck.targetTime);
      console.warn(
        `[HourlyLimiter] Hourly limit reached (${limitCheck.maxPerHour}/hr). Rescheduling job "${job.data.subject}" (ID: ${job.data.emailId}) to next available window: ${scheduledDate.toISOString()}`
      );

      if (job.data.emailId) {
        const reason = `Hourly limit reached (${limitCheck.maxPerHour}/hr). Rescheduled to next available window: ${scheduledDate.toISOString()}`;
        const updated = await EmailRepository.markRescheduled(
          job.data.emailId,
          scheduledDate,
          reason
        );
        await indexEmail(updated).catch(() => {});
      }

      // Do not drop or permanently fail: delay job to the target window in BullMQ
      await job.moveToDelayed(limitCheck.targetTime, token);
      throw new DelayedError();
    }

    // 2. Attempt to send email
    try {
      return await HandleMailSend.send(job.data);
    } catch (err) {
      // If the SMTP provider rejected due to provider hourly/quota rate limit
      if (isRateLimitError(err)) {
        const nextSlot = await HourlyLimiter.findNextWindowSlot(job.data.to);
        const scheduledDate = new Date(nextSlot.targetTime);
        console.warn(
          `[HourlyLimiter] SMTP provider rate limit encountered for "${job.data.subject}". Rescheduling to: ${scheduledDate.toISOString()}`
        );

        if (job.data.emailId) {
          const reason = `SMTP provider rate limit: ${(err as Error).message}. Rescheduled to: ${scheduledDate.toISOString()}`;
          const updated = await EmailRepository.markRescheduled(
            job.data.emailId,
            scheduledDate,
            reason
          );
          await indexEmail(updated).catch(() => {});
        }

        await job.moveToDelayed(nextSlot.targetTime, token);
        throw new DelayedError();
      }

      // For standard fatal/transient errors, re-throw to allow normal BullMQ retry
      throw err;
    }
  },
  {
    connection: redisBullmqClient,
    concurrency: 40,
    // Shared rate limiter: enforce minimum 2s gap between sends
    limiter: {
      max: 1,
      duration: 2000,
    },
    prefix: "mailq",
  }
);

worker.on("completed", async (job, result) => {
  await HandleMailSend.onComplete(job.data, result);
});

worker.on("failed", async (job, err) => {
  if (!job) return;

  const maxAttempts = job?.opts?.attempts ?? 1;
  await HandleMailSend.onFailed(
    job.data,
    err,
    job.attemptsMade,
    maxAttempts
  );
});
