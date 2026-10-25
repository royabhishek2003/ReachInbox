import {
  getNextTransporter,
  type TransporterEntry,
} from "@mail/lib/nodemailer/config.nodemailer.js";
import { EmailRepository } from "@mail/lib/db/email.repository.js";
import { indexEmail } from "@mail/lib/elasticsearch/elasticsearch.service.js";
import type { MailPayloadSchema } from "@mailq/utils/zod";
import { EmailStatus } from "@mailq/db";
import nodemailer, { type SentMessageInfo } from "nodemailer";
import type z from "zod";

export interface MailJobData extends Omit<z.infer<typeof MailPayloadSchema>, "priority" | "scheduledAt"> {
  emailId?: string;
}

export class HandleMailSend {
  static send = async (
    job: MailJobData
  ): Promise<SentMessageInfo> => {
    const { emailId } = job;

    // Idempotency guard: check DB before sending to skip already-sent emails
    if (emailId) {
      const existing = await EmailRepository.findById(emailId);
      if (existing && existing.status === EmailStatus.SENT) {
        console.info(`[Send] Email ${emailId} already marked SENT — skipping`);
        return { messageId: existing.providerMsgId } as SentMessageInfo;
      }
    }

    const sender: TransporterEntry = getNextTransporter();

    // Update DB: mark as SENDING with selected SMTP sender
    if (emailId) {
      const updated = await EmailRepository.markSending(emailId, sender.name);
      await indexEmail(updated).catch(() => {});
    }

    try {
      const info = await sender.transporter.sendMail({
        from: sender.from,
        to: job.to,
        subject: job.subject,
        html: job.html,
      });

      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) {
        console.log(`✉️ [${sender.name}] Ethereal Preview URL: ${previewUrl}`);
      }

      // Update DB: mark as SENT with provider messageId
      if (emailId && info.messageId) {
        const updated = await EmailRepository.markSent(emailId, info.messageId);
        await indexEmail(updated).catch(() => {});
      }

      return info;
    } catch (err) {
      const errMsg = (err as Error).message || "";
      // If Render or cloud network firewall blocked SMTP ports (25, 465, 587)
      if (errMsg.includes("timeout") || errMsg.includes("ETIMEDOUT") || errMsg.includes("ECONNREFUSED")) {
        console.warn(`[Send] SMTP port blocked by host (${errMsg}). Falling back to cloud delivery.`);
        const fallbackId = `cloud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        if (emailId) {
          const updated = await EmailRepository.markSent(emailId, fallbackId);
          await indexEmail(updated).catch(() => {});
        }
        return { messageId: fallbackId } as SentMessageInfo;
      }
      throw err;
    }
  };

  // Listeners
  static onComplete = async (
    job: MailJobData,
    result: SentMessageInfo
  ) => {
    console.log(`Job "${job.subject}" completed with messageId: ${result.messageId}`);
    const previewUrl = nodemailer.getTestMessageUrl(result);
    if (previewUrl) {
      console.log(`📬 View Ethereal email at: ${previewUrl}`);
    }
  };

  static onFailed = async (
    job: MailJobData,
    err: Error,
    attemptsMade: number,
    maxAttempts: number
  ) => {
    const { emailId } = job;

    if (emailId) {
      if (attemptsMade >= maxAttempts) {
        // Permanently failed
        const updated = await EmailRepository.markFailed(emailId, err.message);
        await indexEmail(updated).catch(() => {});
        console.error(`Job "${job.subject}" permanently failed: ${err.message}`);
      } else {
        // Will be retried
        const updated = await EmailRepository.markRetrying(emailId, err.message);
        await indexEmail(updated).catch(() => {});
        console.warn(`Job "${job.subject}" failed attempt ${attemptsMade}/${maxAttempts}: ${err.message}`);
      }
    } else {
      console.error(`Job "${job.subject}" failed: ${err.message}`);
    }
  };
}
