/**
 * Demo mode of a public demo installation (`TIX_DEMO_MODE=1`, see docs/operations/DEMO.md).
 *
 * Pure helpers without runtime imports (the web unit tests load this file directly). The
 * environment is read by the callers (`process.env` of the web / worker process); this module only
 * parses it.
 *
 *   TIX_DEMO_MODE=1                 turns demo mode on (banner, guards, mail catcher, no PayPal …)
 *   TIX_DEMO_ADMIN_EMAIL            public demo admin (EVENT_MANAGER), shown on /admin/login
 *   TIX_DEMO_ADMIN_PASSWORD         its password, shown on /admin/login
 *   TIX_DEMO_RESET_TIMES            wall-clock times of the automatic reset, e.g. "04:00" or
 *                                   "04:00,16:00" (shown in the banner; the timer does the reset)
 *   TIX_DEMO_RESET_TIMEZONE         time zone of these times (default Europe/Berlin)
 *   TIX_DEMO_SMTP_HOST / _PORT      mail catcher every e-mail goes to (default mailpit:1025)
 */

export const DEMO_DEFAULT_ADMIN_EMAIL = 'manager@demo.example.org';
export const DEMO_DEFAULT_ADMIN_PASSWORD = 'Lindenhafen-Demo-2026';
export const DEMO_DEFAULT_RESET_TIMEZONE = 'Europe/Berlin';
export const DEMO_DEFAULT_SMTP_HOST = 'mailpit';
export const DEMO_DEFAULT_SMTP_PORT = 1025;

export interface DemoModeConfig {
  enabled: boolean;
  /** Public demo admin (lower case). */
  adminEmail: string;
  adminPassword: string;
  /** Valid "HH:MM" values, sorted, without duplicates (empty = not announced). */
  resetTimes: string[];
  resetTimeZone: string;
  smtpHost: string;
  smtpPort: number;
}

type EnvSource = Record<string, string | undefined>;

const TRUE = /^(1|true|yes|on)$/i;

/** True when `TIX_DEMO_MODE` is set to 1 / true / yes / on. */
export function isDemoModeEnv(env: EnvSource): boolean {
  return TRUE.test(String(env.TIX_DEMO_MODE ?? '').trim());
}

/** "4:00", "04:00" -> "04:00"; anything else -> null. */
export function normalizeResetTime(value: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function parseDemoModeEnv(env: EnvSource): DemoModeConfig {
  const times = String(env.TIX_DEMO_RESET_TIMES ?? '')
    .split(/[,\s]+/)
    .map((t) => (t ? normalizeResetTime(t) : null))
    .filter((t): t is string => t !== null);
  const zone = String(env.TIX_DEMO_RESET_TIMEZONE ?? '').trim();
  const port = Number(env.TIX_DEMO_SMTP_PORT);
  return {
    enabled: isDemoModeEnv(env),
    adminEmail: (env.TIX_DEMO_ADMIN_EMAIL?.trim() || DEMO_DEFAULT_ADMIN_EMAIL).toLowerCase(),
    adminPassword: env.TIX_DEMO_ADMIN_PASSWORD || DEMO_DEFAULT_ADMIN_PASSWORD,
    resetTimes: [...new Set(times)].sort(),
    resetTimeZone: zone && validTimeZone(zone) ? zone : DEMO_DEFAULT_RESET_TIMEZONE,
    smtpHost: env.TIX_DEMO_SMTP_HOST?.trim() || DEMO_DEFAULT_SMTP_HOST,
    smtpPort: Number.isInteger(port) && port > 0 && port < 65_536 ? port : DEMO_DEFAULT_SMTP_PORT,
  };
}

/** True when `email` is the public demo admin of an enabled demo mode. */
export function isPublicDemoAdmin(config: DemoModeConfig, email: string | null | undefined) {
  return config.enabled && !!email && email.trim().toLowerCase() === config.adminEmail;
}

/**
 * Error code of every action that demo mode refuses (web forms translate it, APIs return it with
 * HTTP 403).
 */
export const DEMO_MODE_ERROR_CODE = 'DEMO_MODE';
