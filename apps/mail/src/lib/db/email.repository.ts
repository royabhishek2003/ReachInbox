import { prisma, EmailStatus, type EmailPriority } from "@mailq/db";

export interface CreateEmailInput {
  to: string;
  subject: string;
  html: string;
  priority: EmailPriority;
  scheduledAt?: Date | null;
}

export class EmailRepository {
  /**
   * Save a new email record to the database before scheduling.
   */
  static async create(input: CreateEmailInput) {
    return prisma.email.create({
      data: {
        to: input.to,
        subject: input.subject,
        html: input.html,
        priority: input.priority,
        scheduledAt: input.scheduledAt ?? null,
        status: EmailStatus.SCHEDULED,
      },
    });
  }

  /**
   * Store the BullMQ job ID for reconciliation after restart.
   */
  static async setBullmqJobId(emailId: string, jobId: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: { bullmqJobId: jobId },
    });
  }

  /**
   * Transition to SENDING state before the SMTP call.
   */
  static async markSending(emailId: string, smtpSender: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: {
        status: EmailStatus.SENDING,
        smtpSender,
        attemptCount: { increment: 1 },
      },
    });
  }

  /**
   * Mark as SENT with provider message ID.
   */
  static async markSent(emailId: string, providerMsgId: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: {
        status: EmailStatus.SENT,
        providerMsgId,
        sentAt: new Date(),
        errorDetails: null,
      },
    });
  }

  /**
   * Reschedule an email due to hourly rate limiting or window rollover.
   * Keeps the status as SCHEDULED and sets the new scheduledAt date.
   */
  static async markRescheduled(emailId: string, scheduledAt: Date, reason: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: {
        status: EmailStatus.SCHEDULED,
        scheduledAt,
        errorDetails: reason,
      },
    });
  }

  /**
   * Mark as RETRYING with error info.
   */
  static async markRetrying(emailId: string, error: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: {
        status: EmailStatus.RETRYING,
        errorDetails: error,
      },
    });
  }

  /**
   * Mark as permanently FAILED.
   */
  static async markFailed(emailId: string, error: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: {
        status: EmailStatus.FAILED,
        errorDetails: error,
      },
    });
  }

  /**
   * Mark as UNKNOWN — used during crash recovery when SMTP may have accepted.
   */
  static async markUnknown(emailId: string) {
    return prisma.email.update({
      where: { id: emailId },
      data: {
        status: EmailStatus.UNKNOWN,
        errorDetails:
          "Status uncertain after crash — SMTP may have already accepted this email. Manual review recommended.",
      },
    });
  }

  /**
   * Find an email by ID.
   */
  static async findById(emailId: string) {
    return prisma.email.findUnique({
      where: { id: emailId },
    });
  }

  /**
   * Get emails needing reconciliation: SCHEDULED or SENDING records
   * that may have lost their BullMQ jobs after a restart.
   */
  static async findOrphaned() {
    return prisma.email.findMany({
      where: {
        status: { in: [EmailStatus.SCHEDULED, EmailStatus.RETRYING] },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Get SENDING records that may be stuck after a crash.
   */
  static async findStuckSending() {
    return prisma.email.findMany({
      where: {
        status: EmailStatus.SENDING,
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Search emails with filters — used as a fallback when ES is down.
   */
  static async search(filters: {
    to?: string;
    subject?: string;
    status?: EmailStatus;
    priority?: EmailPriority;
    limit?: number;
    offset?: number;
  }) {
    const where: Record<string, unknown> = {};
    if (filters.to) where.to = { contains: filters.to, mode: "insensitive" };
    if (filters.subject) where.subject = { contains: filters.subject, mode: "insensitive" };
    if (filters.status) where.status = filters.status;
    if (filters.priority) where.priority = filters.priority;

    const [emails, total] = await Promise.all([
      prisma.email.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: filters.limit ?? 50,
        skip: filters.offset ?? 0,
      }),
      prisma.email.count({ where }),
    ]);

    return { emails, total };
  }
}
