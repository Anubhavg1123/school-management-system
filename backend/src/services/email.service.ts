import nodemailer from 'nodemailer';
import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';

export interface EmailPayload {
  toEmail: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  userId?: string;
  eventId?: string;
}

export class EmailService {
  static isConfigured(): boolean {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    return Boolean(host && user && pass);
  }

  static async sendEmail(payload: EmailPayload) {
    if (!this.isConfigured()) {
      await prisma.notificationDelivery.create({
        data: {
          eventId: payload.eventId || null,
          userId: payload.userId || null,
          channel: 'EMAIL',
          provider: 'SMTP',
          providerMessageId: `EML-${Date.now()}`,
          recipientContact: payload.toEmail,
          status: 'FAILED',
          failureReason: 'SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) are not configured in environment.',
          sentAt: null,
        },
      });
      throw new AppError('SMTP email credentials are not configured in environment.', 400, 'EMAIL_NOT_CONFIGURED');
    }

    const host = process.env.SMTP_HOST!.trim();
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;
    const from = process.env.SMTP_FROM?.trim() || `School Academy <${process.env.SMTP_USER!.trim()}>`;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!,
      },
    });

    try {
      const info = await transporter.sendMail({
        from,
        to: payload.toEmail,
        subject: payload.subject,
        text: payload.bodyText,
        html: payload.bodyHtml,
      });

      return await prisma.notificationDelivery.create({
        data: {
          eventId: payload.eventId || null,
          userId: payload.userId || null,
          channel: 'EMAIL',
          provider: 'SMTP',
          providerMessageId: info.messageId || `EML-${Date.now()}`,
          recipientContact: payload.toEmail,
          status: 'SENT',
          failureReason: null,
          sentAt: new Date(),
        },
      });
    } catch (err: any) {
      await prisma.notificationDelivery.create({
        data: {
          eventId: payload.eventId || null,
          userId: payload.userId || null,
          channel: 'EMAIL',
          provider: 'SMTP',
          providerMessageId: `EML-ERR-${Date.now()}`,
          recipientContact: payload.toEmail,
          status: 'FAILED',
          failureReason: err?.message || 'SMTP transport error',
          sentAt: null,
        },
      });
      throw new AppError('Failed to deliver email via SMTP.', 502, 'EMAIL_DELIVERY_FAILED');
    }
  }
}
