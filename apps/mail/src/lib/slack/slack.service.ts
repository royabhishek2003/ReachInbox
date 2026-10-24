import { redisBullmqClient } from "../bullMQ/config.bullmq.js";

export interface SlackRateLimitAlertData {
  senderEmail?: string;
  limit: number;
  hourWindow: number;
  rescheduledCount?: number;
}

export class SlackNotificationService {
  public static readonly REDIS_WEBHOOK_KEY = "mailq:slack:webhook_url";
  private static readonly COOLDOWN_PREFIX = "mailq:slack:cooldown:";

  /**
   * Retrieves current Slack webhook URL from Redis or environment fallback.
   */
  public static async getWebhookUrl(): Promise<string | null> {
    try {
      const fromRedis = await redisBullmqClient.get(this.REDIS_WEBHOOK_KEY);
      if (fromRedis && fromRedis.trim()) {
        return fromRedis.trim();
      }
    } catch {
      // Redis fallback error ignored
    }
    return process.env.SLACK_WEBHOOK_URL ? process.env.SLACK_WEBHOOK_URL.trim() : null;
  }

  /**
   * Sends a live Slack alert when a sender's hourly rate limit is reached.
   * If Slack is not connected, safely does nothing (no crash).
   * If reconnected at runtime, immediately begins sending alerts without restart.
   */
  public static async notifyRateLimitReached(data: SlackRateLimitAlertData): Promise<boolean> {
    const webhookUrl = await this.getWebhookUrl();
    if (!webhookUrl) {
      // Slack not connected - silently skip per spec
      return false;
    }

    const sender = data.senderEmail || "Global Rate Limiter";
    const cooldownKey = `${this.COOLDOWN_PREFIX}${data.hourWindow}:${sender}`;

    try {
      // Prevent spamming Slack if multiple jobs hit rate limit in same window
      const alreadyNotified = await redisBullmqClient.set(cooldownKey, "1", "EX", 3600, "NX");
      if (!alreadyNotified) {
        return false;
      }

      const windowDate = new Date(data.hourWindow);
      const timeStr = windowDate.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

      const payload = {
        text: `🚨 MailQ Alert: Hourly rate limit reached for ${sender}`,
        blocks: [
          {
            type: "header",
            text: {
              type: "plain_text",
              text: "🚨 MailQ Hourly Rate Limit Reached",
              emoji: true,
            },
          },
          {
            type: "section",
            fields: [
              {
                type: "mrkdwn",
                text: `*Sender / Source:*\n\`${sender}\``,
              },
              {
                type: "mrkdwn",
                text: `*Configured Limit:*\n${data.limit} emails/hour`,
              },
              {
                type: "mrkdwn",
                text: `*Exhausted Window:*\n${timeStr} (${windowDate.toLocaleDateString()})`,
              },
              {
                type: "mrkdwn",
                text: `*Zero-Drop Policy:*\n✅ Rollover to next hour (FIFO)`,
              },
            ],
          },
          {
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: "⚡ *MailQ BullMQ Worker:* Excess emails are delayed and queued safely without dropping.",
              },
            ],
          },
        ],
      };

      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        console.warn(`[SlackNotification] Webhook returned status ${res.status}`);
        return false;
      }

      console.info(`[SlackNotification] Alert successfully sent to Slack for ${sender}`);
      return true;
    } catch (err) {
      console.warn("[SlackNotification] Failed to send Slack alert (non-blocking):", err);
      return false;
    }
  }

  /**
   * Send a test Slack message to verify webhook connectivity.
   */
  public static async sendTestMessage(webhookUrl: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "✅ *MailQ Slack Integration Test*: Connection successful! Hourly rate limit alerts will be posted here.",
        }),
      });

      if (!res.ok) {
        return { success: false, error: `Slack returned HTTP ${res.status}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || "Failed to reach Slack webhook" };
    }
  }
}
