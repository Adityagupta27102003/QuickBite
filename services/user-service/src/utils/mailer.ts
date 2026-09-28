import nodemailer, { Transporter } from 'nodemailer';

/**
 * Outgoing email. Only password reset uses it today.
 *
 * With SMTP_HOST set, mail goes out over SMTP - in Docker that defaults to the
 * Mailpit container, which catches it for viewing at http://localhost:8025.
 * Without it, a development run prints the message to the console so the
 * reset flow still works with nothing else running. Production refuses that
 * fallback: a reset link in the logs is a working key to someone's account.
 */

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!process.env.SMTP_HOST) return null;
  if (!transporter) {
    const user = process.env.SMTP_USER;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: user ? { user, pass: process.env.SMTP_PASSWORD } : undefined,
    });
  }
  return transporter;
}

export async function sendMail(mail: Mail): Promise<void> {
  const smtp = getTransporter();
  if (!smtp) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SMTP_HOST is not set, so email cannot be sent');
    }
    console.log(`📧 [dev, SMTP_HOST unset] To: ${mail.to}\n   Subject: ${mail.subject}\n\n${mail.text}\n`);
    return;
  }
  await smtp.sendMail({
    from: process.env.MAIL_FROM || 'QuickBite <no-reply@quickbite.local>',
    ...mail,
  });
}
