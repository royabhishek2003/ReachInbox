import { describe, it, expect } from "vitest";
import { HandleMailSend, type MailJobData } from "./handle-mail-send.handler.js";
import {
  smtpPool,
  getNextTransporter,
} from "@mail/lib/nodemailer/config.nodemailer.js";

describe("HandleMailSend & Multi-Sender SMTP Pool", () => {
  const mockMail: MailJobData = {
    to: "user@example.com",
    subject: "Welcome to Our App 🎉",
    html: `
    <div style="font-family: Arial, sans-serif; line-height:1.5">
      <h1>Welcome!</h1>
      <p>Hi there,</p>
      <p>Thank you for signing up. We're excited to have you on board 🚀</p>
      <p>– The Team</p>
    </div>
  `,
  };

  it("should initialize multiple SMTP accounts in smtpPool", () => {
    expect(smtpPool.length).toBeGreaterThanOrEqual(1);
    expect(smtpPool[0].transporter).toBeDefined();
    expect(smtpPool[0].from).toBeDefined();
  });

  it("should rotate through transporters in Round-Robin fashion", () => {
    const totalSenders = smtpPool.length;
    const names: string[] = [];
    for (let i = 0; i < totalSenders * 2; i++) {
      const entry = getNextTransporter();
      names.push(entry.name);
    }
    // Verify that the sequence repeats properly
    expect(names.length).toBe(totalSenders * 2);
    if (totalSenders > 1) {
      expect(names[0]).toBe(names[totalSenders]);
      expect(names[1]).toBe(names[totalSenders + 1]);
    }
  });

  it("should send emails via ethereal SMTP with sender rotation", async () => {
    try {
      const res = await HandleMailSend.send(mockMail);
      expect(res.messageId).toBeDefined();
      expect(typeof res.messageId).toBe("string");
    } catch (err) {
      console.error("[Test Error] Error in send mail", err);
      expect(err).toBeUndefined();
    }
  });
});
