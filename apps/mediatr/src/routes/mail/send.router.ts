import { Router, type Request, type Response } from "express";
import { MailPayloadSchema, CampaignScheduleSchema } from "@mailq/utils/zod";
import { queues } from "@mediatr/bullMQ/config.bullmq.js";
import { prisma, EmailPriority, EmailStatus } from "@mailq/db";
import { requireAuth, optionalAuth } from "../../middlewares/auth.middleware.js";

const mailRouter = Router();

/**
 * POST /api/v1/mail/schedule — Bulk campaign scheduling with user ownership
 */
mailRouter.post("/schedule", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const result = CampaignScheduleSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({
      error: "Validation error",
      details: result.error.flatten(),
    });
    return;
  }

  const { subject, html, recipients, startAt, delaySeconds, priority } = result.data;

  // Deduplicate and trim recipients
  const uniqueRecipients = Array.from(new Set(recipients.map((r) => r.trim().toLowerCase())));

  const dbPriority: EmailPriority =
    priority === "high"
      ? EmailPriority.HIGH
      : priority === "medium"
        ? EmailPriority.MEDIUM
        : EmailPriority.LOW;

  const baseStartTime = startAt ? new Date(startAt).getTime() : Date.now();
  const createdEmails: Array<{ id: string; to: string; scheduledAt: Date | null }> = [];

  for (let i = 0; i < uniqueRecipients.length; i++) {
    const to = uniqueRecipients[i];
    // Each recipient is spaced by delaySeconds (seconds) from the baseStartTime
    const scheduledTimeMs = baseStartTime + i * delaySeconds * 1000;
    const scheduledAtDate = new Date(scheduledTimeMs);
    const delayMs = Math.max(0, scheduledTimeMs - Date.now());

    // 1. Save to DB with authenticated user association
    const email = await prisma.email.create({
      data: {
        userId: req.user!.id,
        to,
        subject,
        html,
        priority: dbPriority,
        scheduledAt: scheduledAtDate,
        status: EmailStatus.SCHEDULED,
      },
    });

    // 2. Dispatch to BullMQ priority queue
    const jobData = {
      emailId: email.id,
      to,
      subject,
      html,
    };
    const jobOpts = delayMs > 0 ? { delay: delayMs } : {};

    let job;
    if (dbPriority === EmailPriority.HIGH) {
      job = await queues.sendMailHighPriorityQueue.add("high-priority-mail", jobData, jobOpts);
    } else if (dbPriority === EmailPriority.MEDIUM) {
      job = await queues.sendMailMediumPriorityQueue.add("medium-priority-mail", jobData, jobOpts);
    } else {
      job = await queues.sendMailLowPriorityQueue.add("low-priority-mail", jobData, jobOpts);
    }

    if (job?.id) {
      await prisma.email.update({
        where: { id: email.id },
        data: { bullmqJobId: job.id },
      });
    }

    createdEmails.push({
      id: email.id,
      to: email.to,
      scheduledAt: email.scheduledAt,
    });
  }

  res.status(200).json({
    message: "Campaign scheduled successfully",
    scheduledCount: createdEmails.length,
    emails: createdEmails,
  });
});

/**
 * GET /api/v1/mail/scheduled — List scheduled & pending emails for the authenticated user
 */
mailRouter.get("/scheduled", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const search = ((req.query.q as string) || "").trim();
  const skip = (page - 1) * limit;

  const where: any = {
    userId: req.user!.id,
    status: { in: [EmailStatus.SCHEDULED, EmailStatus.RETRYING, EmailStatus.SENDING] },
  };

  if (search) {
    where.OR = [
      { to: { contains: search, mode: "insensitive" } },
      { subject: { contains: search, mode: "insensitive" } },
    ];
  }

  const [emails, total] = await Promise.all([
    prisma.email.findMany({
      where,
      orderBy: { scheduledAt: "asc" },
      take: limit,
      skip,
    }),
    prisma.email.count({ where }),
  ]);

  res.status(200).json({ emails, total, page, limit });
});

/**
 * GET /api/v1/mail/sent — List sent and failed emails for the authenticated user
 */
mailRouter.get("/sent", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const search = ((req.query.q as string) || "").trim();
  const skip = (page - 1) * limit;

  const where: any = {
    userId: req.user!.id,
    status: { in: [EmailStatus.SENT, EmailStatus.FAILED] },
  };

  if (search) {
    where.OR = [
      { to: { contains: search, mode: "insensitive" } },
      { subject: { contains: search, mode: "insensitive" } },
    ];
  }

  const [emails, total] = await Promise.all([
    prisma.email.findMany({
      where,
      orderBy: { sentAt: "desc" },
      take: limit,
      skip,
    }),
    prisma.email.count({ where }),
  ]);

  res.status(200).json({ emails, total, page, limit });
});

/**
 * GET /api/v1/mail/stats — Get scheduled and sent counts for sidebar badges
 */
mailRouter.get("/stats", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const [scheduledCount, sentCount] = await Promise.all([
    prisma.email.count({
      where: {
        userId: req.user!.id,
        status: { in: [EmailStatus.SCHEDULED, EmailStatus.RETRYING, EmailStatus.SENDING] },
      },
    }),
    prisma.email.count({
      where: {
        userId: req.user!.id,
        status: { in: [EmailStatus.SENT, EmailStatus.FAILED] },
      },
    }),
  ]);

  res.status(200).json({ scheduledCount, sentCount });
});

/**
 * DELETE /api/v1/mail/:id — Cancel a scheduled email belonging to the authenticated user
 */
mailRouter.delete("/:id", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const emailId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  const email = await prisma.email.findFirst({
    where: { id: emailId, userId: req.user!.id },
  });

  if (!email) {
    res.status(404).json({ error: "Email not found or unauthorized" });
    return;
  }

  if (email.status === EmailStatus.SENT) {
    res.status(400).json({ error: "Cannot cancel an email that has already been sent" });
    return;
  }

  // Remove from BullMQ queue if job still pending
  if (email.bullmqJobId) {
    try {
      const queue =
        email.priority === EmailPriority.HIGH
          ? queues.sendMailHighPriorityQueue
          : email.priority === EmailPriority.MEDIUM
            ? queues.sendMailMediumPriorityQueue
            : queues.sendMailLowPriorityQueue;
      const job = await queue.getJob(email.bullmqJobId);
      if (job) {
        await job.remove();
      }
    } catch (err) {
      console.warn("[Cancel] Failed to remove BullMQ job:", (err as Error).message);
    }
  }

  await prisma.email.delete({ where: { id: emailId } });
  res.status(200).json({ message: "Scheduled email cancelled successfully" });
});

/**
 * POST /api/v1/mail/send — Send a single email (supports optionalAuth)
 */
mailRouter.post("/send", optionalAuth, async (req: Request, res: Response): Promise<void> => {
  const result = MailPayloadSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({
      error: "Validation error",
      details: result.error.flatten(),
    });
    return;
  }

  const { priority, scheduledAt, ...bodyWithoutPriority } = result.data;

  const dbPriority: EmailPriority =
    priority === "high"
      ? EmailPriority.HIGH
      : priority === "medium"
        ? EmailPriority.MEDIUM
        : EmailPriority.LOW;

  // 1. Save to database BEFORE scheduling (DB is source of truth)
  const email = await prisma.email.create({
    data: {
      userId: req.user?.id || null,
      to: bodyWithoutPriority.to,
      subject: bodyWithoutPriority.subject,
      html: bodyWithoutPriority.html,
      priority: dbPriority,
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      status: EmailStatus.SCHEDULED,
    },
  });

  // 2. Calculate delay for BullMQ delayed job
  let delay: number | undefined;
  if (scheduledAt) {
    const diff = new Date(scheduledAt).getTime() - Date.now();
    if (diff > 0) {
      delay = diff;
    }
  }

  // 3. Add job data including emailId for tracking through the pipeline
  const jobData = {
    emailId: email.id,
    to: bodyWithoutPriority.to,
    subject: bodyWithoutPriority.subject,
    html: bodyWithoutPriority.html,
  };

  const jobOpts = delay ? { delay } : {};

  let jobId: string | undefined;

  if (priority === "high") {
    const job = await queues.sendMailHighPriorityQueue.add("high-priority-mail", jobData, jobOpts);
    jobId = job.id;
  } else if (priority === "medium") {
    const job = await queues.sendMailMediumPriorityQueue.add("medium-priority-mail", jobData, jobOpts);
    jobId = job.id;
  } else if (priority === "low") {
    const job = await queues.sendMailLowPriorityQueue.add("low-priority-mail", jobData, jobOpts);
    jobId = job.id;
  }

  // 4. Store the BullMQ job ID for reconciliation
  if (jobId) {
    await prisma.email.update({
      where: { id: email.id },
      data: { bullmqJobId: jobId },
    });
  }

  // Respond immediately so client UI is never blocked
  res.status(200).json({
    message: "Mail Queued",
    emailId: email.id,
    status: email.status,
    scheduledAt: email.scheduledAt,
  });

  // 5. Index in Elasticsearch (fire-and-forget, non-blocking)
  (async () => {
    try {
      const { Client } = await import("@elastic/elasticsearch");
      const esClient = new Client({ node: process.env.ELASTICSEARCH_URL || "http://localhost:9200" });
      await esClient.index({
        index: "mailq-emails",
        id: email.id,
        document: {
          to: bodyWithoutPriority.to,
          subject: bodyWithoutPriority.subject,
          priority: dbPriority,
          status: "SCHEDULED",
          scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
          createdAt: email.createdAt,
        },
      });
    } catch {
      // Non-fatal background indexing failure
    }
  })();
});

/**
 * GET /api/v1/mail/status/:id — Get email status by database ID
 */
mailRouter.get("/status/:id", async (req: Request, res: Response): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const email = await prisma.email.findUnique({
    where: { id },
  });

  if (!email) {
    res.status(404).json({ error: "Email not found" });
    return;
  }

  res.status(200).json({
    id: email.id,
    to: email.to,
    subject: email.subject,
    priority: email.priority,
    status: email.status,
    scheduledAt: email.scheduledAt,
    attemptCount: email.attemptCount,
    providerMsgId: email.providerMsgId,
    errorDetails: email.errorDetails,
    createdAt: email.createdAt,
    sentAt: email.sentAt,
    updatedAt: email.updatedAt,
  });
});

/**
 * GET /api/v1/mail/search — Search emails via Elasticsearch (fallback: PostgreSQL)
 */
mailRouter.get("/search", optionalAuth, async (req: Request, res: Response): Promise<void> => {
  const { q, to, status, priority, from, size } = req.query;

  try {
    const { Client } = await import("@elastic/elasticsearch");
    const esClient = new Client({ node: process.env.ELASTICSEARCH_URL || "http://localhost:9200" });

    const must: Array<Record<string, unknown>> = [];
    if (q) must.push({ multi_match: { query: q, fields: ["to", "subject", "errorDetails"] } });
    if (to) must.push({ term: { to } });
    if (status) must.push({ term: { status } });
    if (priority) must.push({ term: { priority } });

    const result = await esClient.search({
      index: "mailq-emails",
      query: must.length > 0 ? { bool: { must } } : { match_all: {} },
      from: from ? Number(from) : 0,
      size: size ? Number(size) : 50,
      sort: [{ createdAt: { order: "desc" } }],
    });

    const hits = result.hits.hits.map((h) => ({
      id: h._id,
      ...(h._source as Record<string, unknown>),
    }));
    const total =
      typeof result.hits.total === "number"
        ? result.hits.total
        : (result.hits.total as { value: number })?.value || 0;

    res.status(200).json({ emails: hits, total });
  } catch {
    // Fallback to PostgreSQL
    const where: any = {};
    if (req.user?.id) where.userId = req.user.id;
    if (to) where.to = { contains: to, mode: "insensitive" };
    if (q) where.subject = { contains: q, mode: "insensitive" };
    if (status) where.status = status;
    if (priority) where.priority = (priority as string).toUpperCase();

    const [emails, total] = await Promise.all([
      prisma.email.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: size ? Number(size) : 50,
        skip: from ? Number(from) : 0,
        select: {
          id: true,
          to: true,
          subject: true,
          priority: true,
          status: true,
          scheduledAt: true,
          attemptCount: true,
          providerMsgId: true,
          errorDetails: true,
          createdAt: true,
          sentAt: true,
          updatedAt: true,
        },
      }),
      prisma.email.count({ where }),
    ]);

    res.status(200).json({ emails, total });
  }
});

export default mailRouter;
