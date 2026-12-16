import { createHash } from 'node:crypto';
import { createTransport, type Transporter } from 'nodemailer';
import { EndpointNotAllowedError } from '../backup/endpoint-guard';
import type { CoreContext } from '../context';
import { demoMode } from '../demo/mode';
import { assertMailHostAllowed } from '../network/host-guard';
import { coreLog } from '../log';
import { getSecretSetting, getSetting } from '../settings';

/** SMTP is not (completely) configured in the Admin Portal. */
export class EmailConfigurationError extends Error {
  override name = 'EmailConfigurationError';
}

export interface MailSender {
  transporter: Transporter;
  from: { name: string; address: string };
  replyTo?: string;
  bcc?: string;
}

/** In-process throttle: one "host rejected by the guard" log per host and 10 minutes. */
const GUARD_LOG_INTERVAL_MS = 10 * 60_000;
const guardLogged = new Map<string, number>();

function logRejectedMailHost(host: string, reason: string): void {
  const now = Date.now();
  const last = guardLogged.get(host);
  if (last !== undefined && now - last < GUARD_LOG_INTERVAL_MS) return;
  guardLogged.set(host, now);
  coreLog.error(
    { host, reason },
    '[email] SMTP host rejected by the mail host guard – no e-mails are sent until Settings → E-mail points to another server',
  );
}

/** Test hook: forgets the log throttle. */
export function resetMailGuardLogThrottle(): void {
  guardLogged.clear();
}

let cached: { fingerprint: string; transporter: Transporter } | null = null;

/**
 * Pooled SMTP transport built from the `smtp` settings and the encrypted `smtp.credentials`.
 * The transport is reused until the configuration changes (settings are cached ~10 s).
 */
export async function smtpSender(ctx: CoreContext): Promise<MailSender> {
  const [smtp, general] = await Promise.all([getSetting(ctx, 'smtp'), getSetting(ctx, 'general')]);
  // Demo mode: every message goes to the mail catcher of the demo stack, whatever Settings ->
  // E-mail says – a public demo must never deliver real e-mails.
  const demo = demoMode();
  if (demo.enabled) {
    const options = {
      host: demo.smtpHost,
      port: demo.smtpPort,
      secure: false,
      ignoreTLS: true,
      pool: true,
      maxConnections: 3,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    } as const;
    return {
      transporter: pooledTransport(options),
      from: {
        name: smtp.fromName ?? general.shopName,
        address: smtp.fromEmail ?? general.supportEmail ?? 'tickets@demo.example.org',
      },
      replyTo: smtp.replyTo ?? general.supportEmail,
    };
  }
  if (!smtp.host || !smtp.fromEmail) {
    throw new EmailConfigurationError(
      'SMTP is not configured (host and sender address are required)',
    );
  }
  // SSRF guard right before connecting (DNS may have changed since the settings were saved).
  try {
    await assertMailHostAllowed(smtp.host);
  } catch (err) {
    if (err instanceof EndpointNotAllowedError) {
      logRejectedMailHost(smtp.host, err.message);
      throw new EmailConfigurationError(`SMTP host not allowed: ${err.message}`);
    }
    throw err;
  }
  const credentials = smtp.username ? await getSecretSetting(ctx, 'smtp.credentials') : null;
  if (smtp.username && !credentials) {
    throw new EmailConfigurationError('SMTP user name is set but no password is stored');
  }
  const options = {
    host: smtp.host,
    port: smtp.port,
    // TLS = implicit TLS (465); STARTTLS = plain connect + mandatory upgrade (587).
    secure: smtp.security === 'TLS',
    requireTLS: smtp.security === 'STARTTLS',
    ignoreTLS: smtp.security === 'NONE',
    auth:
      smtp.username && credentials
        ? { user: smtp.username, pass: credentials.password }
        : undefined,
    pool: true,
    maxConnections: 3,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  } as const;
  return {
    transporter: pooledTransport(options),
    from: { name: smtp.fromName ?? general.shopName, address: smtp.fromEmail },
    replyTo: smtp.replyTo ?? general.supportEmail,
    bcc: smtp.bccAddress,
  };
}

/** One pooled transport per configuration (rebuilt when the options change). */
function pooledTransport(options: Parameters<typeof createTransport>[0]): Transporter {
  const fingerprint = createHash('sha256').update(JSON.stringify(options)).digest('hex');
  if (cached?.fingerprint !== fingerprint) {
    cached?.transporter.close();
    cached = { fingerprint, transporter: createTransport(options) };
  }
  return cached.transporter;
}

/** Closes the pooled SMTP connection (process shutdown). */
export function closeSmtpTransport(): void {
  cached?.transporter.close();
  cached = null;
}

/**
 * True for errors that will not go away by retrying (recipient rejected by the server).
 * Authentication / connection problems are retried – the admin may fix the settings.
 */
export function isPermanentSmtpError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; responseCode?: unknown; command?: unknown };
  if (e.code === 'EENVELOPE') return true;
  return (
    typeof e.responseCode === 'number' &&
    e.responseCode >= 550 &&
    e.responseCode <= 553 &&
    e.command === 'RCPT TO'
  );
}
