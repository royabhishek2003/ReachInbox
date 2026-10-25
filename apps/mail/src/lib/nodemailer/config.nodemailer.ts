import nodemailer, { type Transporter } from "nodemailer";

export interface SmtpSenderAccount {
  name?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  user: string;
  pass: string;
  from?: string;
}

export interface TransporterEntry {
  name: string;
  from: string;
  transporter: Transporter;
}

function parseSmtpAccounts(): TransporterEntry[] {
  const accounts: TransporterEntry[] = [];

  // 1. If explicit custom SMTP host is provided (e.g. Brevo or Gmail), prioritize it
  if (process.env.SMTP_HOST && process.env.SMTP_HOST !== "smtp.ethereal.email") {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    const user = process.env.SMTP_USER || "";
    const pass = process.env.SMTP_PASS || "";
    const from = process.env.SENDER_MAIL || `"ReachInbox" <${user}>`;

    const customTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    accounts.push({
      name: "Primary SMTP Sender",
      from,
      transporter: customTransporter,
    });
    return accounts;
  }

  // 2. Try reading SMTP_ACCOUNTS JSON if present
  if (process.env.SMTP_ACCOUNTS) {
    try {
      const parsed = JSON.parse(process.env.SMTP_ACCOUNTS) as SmtpSenderAccount[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        for (let i = 0; i < parsed.length; i++) {
          const acc = parsed[i];
          const host = acc.host || process.env.SMTP_HOST || "smtp.ethereal.email";
          const port = Number(acc.port || process.env.SMTP_PORT || 587);
          const secure =
            acc.secure !== undefined
              ? acc.secure
              : process.env.SMTP_SECURE === "true";

          const transporterInstance = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: {
              user: acc.user,
              pass: acc.pass,
            },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
          });

          const name = acc.name || `Sender ${i + 1}`;
          const from = acc.from || `"${name}" <${acc.user}>`;

          accounts.push({
            name,
            from,
            transporter: transporterInstance,
          });
        }
      }
    } catch (err) {
      console.warn(
        "[Nodemailer] Failed to parse SMTP_ACCOUNTS JSON, falling back to default SMTP credentials",
        err
      );
    }
  }

  // 3. Fallback to default single SMTP account if no accounts were added
  if (accounts.length === 0) {
    const user = process.env.SMTP_USER || "brennan5@ethereal.email";
    const pass = process.env.SMTP_PASS || "4SHC6jDcy83sKbNVsR";
    const host = process.env.SMTP_HOST || "smtp.ethereal.email";
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === "true";
    const from = process.env.SENDER_MAIL || `"MailQ" <${user}>`;

    const defaultTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    accounts.push({
      name: "Default Sender",
      from,
      transporter: defaultTransporter,
    });
  }

  return accounts;
}

export const smtpPool: TransporterEntry[] = parseSmtpAccounts();

let currentSenderIndex = 0;

/**
 * Returns the next available transporter from the pool in a Round-Robin fashion.
 */
export const getNextTransporter = (): TransporterEntry => {
  const entry = smtpPool[currentSenderIndex];
  currentSenderIndex = (currentSenderIndex + 1) % smtpPool.length;
  return entry;
};

// Backward compatibility export
export const transporter = smtpPool[0].transporter;
