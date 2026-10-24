import {
  queues,
  queuesName,
  redisBullmqClient,
} from "@mail/lib/bullMQ/config.bullmq.js";
import { Worker } from "bullmq";
import type { MailJobData } from "../send/handle-mail-send.handler.js";

const worker = new Worker<MailJobData, void>(
  queuesName.sendMailMediumPriorityQueueName,
  async (job) => {
    await queues.sendMailQueue.add("send-mail", job.data);
  },
  {
    connection: redisBullmqClient,
    concurrency: 10,
    prefix: "mailq",
  }
);

worker.on("failed", (job, err) => {
  if (!job) return;

  const maxAttempts = job?.opts?.attempts ?? 1;
  if (job.attemptsMade < maxAttempts) return;

  console.error(`Job ${job.id} failed: ${err.message}`);
  // Log this msg on Sentry for DLQ or create a DLQ Queue
});
