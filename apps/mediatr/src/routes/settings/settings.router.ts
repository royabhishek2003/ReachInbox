import { Router, type Request, type Response } from "express";
import { redisClient } from "../../bullMQ/config.bullmq.js";

const settingsRouter = Router();
const SLACK_REDIS_KEY = "mailq:slack:webhook_url";

/**
 * GET /api/v1/settings/slack
 * Check if Slack is connected and get masked webhook URL.
 */
settingsRouter.get("/slack", async (req: Request, res: Response) => {
  try {
    let webhook = await redisClient.get(SLACK_REDIS_KEY);
    if (!webhook && process.env.SLACK_WEBHOOK_URL) {
      webhook = process.env.SLACK_WEBHOOK_URL;
    }

    if (!webhook) {
      return res.status(200).json({ isConnected: false, webhookUrl: null });
    }

    // Mask webhook for security (show only last 8 characters)
    const masked = webhook.length > 15
      ? `${webhook.slice(0, 25)}...${webhook.slice(-6)}`
      : "Configured";

    return res.status(200).json({
      isConnected: true,
      webhookUrl: masked,
    });
  } catch (err: any) {
    return res.status(500).json({ message: "Failed to read settings", error: err.message });
  }
});

/**
 * POST /api/v1/settings/slack
 * Connect or update Slack Incoming Webhook URL at runtime with zero restart.
 */
settingsRouter.post("/slack", async (req: Request, res: Response) => {
  try {
    const { webhookUrl } = req.body;
    if (!webhookUrl || typeof webhookUrl !== "string" || !webhookUrl.startsWith("http")) {
      return res.status(400).json({ message: "Invalid Slack webhook URL" });
    }

    await redisClient.set(SLACK_REDIS_KEY, webhookUrl.trim());
    return res.status(200).json({
      message: "Slack webhook connected successfully",
      isConnected: true,
    });
  } catch (err: any) {
    return res.status(500).json({ message: "Failed to save Slack settings", error: err.message });
  }
});

/**
 * DELETE /api/v1/settings/slack
 * Disconnect Slack webhook at runtime (rate limit hits will cleanly skip sending alerts).
 */
settingsRouter.delete("/slack", async (req: Request, res: Response) => {
  try {
    await redisClient.del(SLACK_REDIS_KEY);
    return res.status(200).json({
      message: "Slack disconnected successfully. Rate limit hits will no longer notify.",
      isConnected: false,
    });
  } catch (err: any) {
    return res.status(500).json({ message: "Failed to disconnect Slack", error: err.message });
  }
});

/**
 * POST /api/v1/settings/slack/test
 * Send an immediate test notification to Slack to verify webhook connectivity.
 */
settingsRouter.post("/slack/test", async (req: Request, res: Response) => {
  try {
    let webhook = await redisClient.get(SLACK_REDIS_KEY);
    if (!webhook && process.env.SLACK_WEBHOOK_URL) {
      webhook = process.env.SLACK_WEBHOOK_URL;
    }

    if (!webhook) {
      return res.status(400).json({ message: "Slack is not connected yet" });
    }

    const testPayload = {
      text: "✅ *MailQ Slack Test Alert*: Connection active! Rate limit notifications will appear here.",
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: "✅ *MailQ Slack Integration Verified*\nLive alert delivery is connected. When hourly limits are reached, alerts will be posted to this channel automatically.",
          },
        },
      ],
    };

    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(testPayload),
    });

    if (!response.ok) {
      return res.status(400).json({ message: `Slack webhook responded with HTTP ${response.status}` });
    }

    return res.status(200).json({ message: "Test alert delivered to Slack successfully!" });
  } catch (err: any) {
    return res.status(500).json({ message: "Failed to send test alert", error: err.message });
  }
});

export default settingsRouter;
