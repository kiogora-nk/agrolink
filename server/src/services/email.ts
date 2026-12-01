import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export type Attachment = { filename: string; content: Buffer; contentType: string };
export type EmailProvider = 'gmail_script' | 'brevo' | 'resend' | 'smtp' | 'log';

/**
 * Transactional email. Fails soft: a delivery problem is logged and reported
 * as `false`, never thrown, so a checkout or admin action is never broken by
 * an email outage.
 *
 * Why HTTP providers: Render's free tier blocks outbound SMTP (ports 25, 465
 * and 587) since 26 Sep 2025, so Gmail SMTP cannot work there. Brevo (300
 * emails/day free) and Resend (100/day free) are called over HTTPS instead.
 * 'gmail_script' keeps sending from the shop's own Gmail account: a small
 * Google Apps Script web app (docs/gmail-script.gs) sends the mail and the
 * API reaches it over HTTPS (about 100 recipients/day on a free Gmail).
 */
const gmailScriptReady = () => Boolean(env.GMAIL_SCRIPT_URL && env.GMAIL_SCRIPT_SECRET);

export function activeProvider(): EmailProvider {
  const p = env.EMAIL_PROVIDER;
  if (p === 'gmail_script') return gmailScriptReady() ? 'gmail_script' : 'log';
  if (p === 'brevo') return env.BREVO_API_KEY ? 'brevo' : 'log';
  if (p === 'resend') return env.RESEND_API_KEY ? 'resend' : 'log';
  if (p === 'smtp') return env.MAIL_USERNAME && env.MAIL_PASSWORD ? 'smtp' : 'log';
  if (p === 'log') return 'log';
  if (gmailScriptReady()) return 'gmail_script';
  if (env.BREVO_API_KEY) return 'brevo';
  if (env.RESEND_API_KEY) return 'resend';
  if (env.MAIL_USERNAME && env.MAIL_PASSWORD) return 'smtp';
  return 'log';
}

export function senderAddress(): string {
  return env.MAIL_DEFAULT_SENDER || env.MAIL_USERNAME || env.COMPANY_EMAIL;
}

let smtp: ReturnType<typeof nodemailer.createTransport> | null = null;
function smtpTransport() {
  if (!smtp) {
    smtp = nodemailer.createTransport({
      host: env.MAIL_SERVER,
      port: env.MAIL_PORT,
      secure: env.MAIL_PORT === 465,
      requireTLS: env.MAIL_USE_TLS && env.MAIL_PORT !== 465,
      auth: { user: env.MAIL_USERNAME, pass: env.MAIL_PASSWORD },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return smtp;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${res.status} ${text.slice(0, 300)}`);
  }
}

export type SendEmailInput = {
  subject: string;
  to: string | string[];
  text: string;
  html?: string;
  attachments?: Attachment[];
};

// Test hook: records what would have been sent.
export const sentLog: SendEmailInput[] = [];

export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const recipients = (Array.isArray(input.to) ? input.to : [input.to]).filter((r) => r && r.includes('@'));
  if (!recipients.length) return false;
  const provider = activeProvider();
  const from = senderAddress();
  const name = env.COMPANY_NAME;

  if (provider === 'log') {
    sentLog.push({ ...input, to: recipients });
    if (sentLog.length > 200) sentLog.shift();
    logger.info(
      { to: recipients, subject: input.subject, attachments: input.attachments?.length || 0 },
      '[EMAIL not sent - no email provider configured]',
    );
    return false;
  }
  try {
    if (provider === 'gmail_script') {
      await sendViaGmailScript({ ...input, to: recipients }, name);
    } else if (provider === 'brevo') {
      await postJson(
        'https://api.brevo.com/v3/smtp/email',
        { 'api-key': env.BREVO_API_KEY },
        {
          sender: { email: from, name },
          to: recipients.map((email) => ({ email })),
          subject: input.subject,
          textContent: input.text,
          ...(input.html ? { htmlContent: input.html } : {}),
          ...(input.attachments?.length
            ? { attachment: input.attachments.map((a) => ({ name: a.filename, content: a.content.toString('base64') })) }
            : {}),
        },
      );
    } else if (provider === 'resend') {
      await postJson(
        'https://api.resend.com/emails',
        { authorization: `Bearer ${env.RESEND_API_KEY}` },
        {
          from: `${name} <${from}>`,
          to: recipients,
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
          ...(input.attachments?.length
            ? { attachments: input.attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64') })) }
            : {}),
        },
      );
    } else {
      await smtpTransport().sendMail({
        from: `${name} <${from}>`,
        to: recipients,
        subject: input.subject,
        text: input.text,
        html: input.html,
        attachments: input.attachments,
      });
    }
    return true;
  } catch (err) {
    logger.error({ err: (err as Error).message, provider, subject: input.subject }, 'Email send failed');
    return false;
  }
}

/**
 * Apps Script web apps answer a POST with a 302 to script.googleusercontent.com;
 * fetch follows it as a GET, which is what Google expects. A script error comes
 * back as an HTML page with status 200, so success is only {"ok":true}.
 */
async function sendViaGmailScript(input: SendEmailInput & { to: string[] }, name: string): Promise<void> {
  const res = await fetch(env.GMAIL_SCRIPT_URL, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify({
      secret: env.GMAIL_SCRIPT_SECRET,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html || '',
      name,
      attachments: (input.attachments || []).map((a) => ({
        filename: a.filename,
        contentType: a.contentType,
        data: a.content.toString('base64'),
      })),
    }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text().catch(() => '');
  let body: { ok?: boolean; error?: string } = {};
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON: an error page */
  }
  if (!res.ok || body.ok !== true) {
    throw new Error(`Gmail script failed (${res.status}): ${body.error || text.replace(/<[^>]+>/g, ' ').replace(/s+/g, ' ').slice(0, 200)}`);
  }
}

/** Fire-and-forget wrapper: never blocks the HTTP response. */
export function sendEmailInBackground(input: SendEmailInput): void {
  void sendEmail(input).catch(() => undefined);
}
