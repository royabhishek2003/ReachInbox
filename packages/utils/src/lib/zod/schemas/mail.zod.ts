import { z } from "zod";

export const MailPayloadSchema = z.object({
  to: z.string().email("Invalid email address").trim(),
  subject: z.string().min(1, "Subject is required").trim(),
  html: z.string().min(1, "HTML content is required").trim(),
  priority: z.enum(["high", "medium", "low"]),
  scheduledAt: z
    .string()
    .datetime({ message: "Must be a valid ISO 8601 datetime" })
    .optional(),
});

export const CampaignScheduleSchema = z.object({
  subject: z.string().min(1, "Subject is required").trim(),
  html: z.string().min(1, "Email body content is required").trim(),
  recipients: z
    .array(z.string().email("Invalid recipient email").trim().toLowerCase())
    .min(1, "At least one recipient is required")
    .max(1000, "Maximum 1,000 recipients per campaign"),
  startAt: z
    .string()
    .datetime({ message: "Must be a valid ISO 8601 datetime" })
    .optional(),
  delaySeconds: z.number().int().min(0, "Delay must be >= 0").default(2),
  hourlyLimit: z.number().int().min(1, "Hourly limit must be >= 1").default(100),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
});

export type MailPayload = z.infer<typeof MailPayloadSchema>;
export type CampaignSchedulePayload = z.infer<typeof CampaignScheduleSchema>;

