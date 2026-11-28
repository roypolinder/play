import nodemailer from 'nodemailer';

export interface Mailer { send(to: string, subject: string, text: string): Promise<void> }

/** SMTP mailer from `SMTP_URL` (e.g. smtps://user:pass@smtp.example.com:465). Returns null when not configured. */
export function createMailer(smtpUrl: string, from: string): Mailer | null {
  if (!smtpUrl) return null;
  const transport = nodemailer.createTransport(smtpUrl);
  return { send: async (to, subject, text) => { await transport.sendMail({ from, to, subject, text }); } };
}

/** Lowercase, and for Gmail strip dots and +tags, so one mailbox can't be registered many times through aliases. */
export function normaliseEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  if (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return null;
  const [local, domain] = e.split('@') as [string, string];
  if (domain === 'gmail.com' || domain === 'googlemail.com') return `${local.split('+')[0]!.replace(/\./g, '')}@gmail.com`;
  return `${local.split('+')[0]}@${domain}`;
}
