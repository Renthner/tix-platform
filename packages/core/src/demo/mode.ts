import {
  DEMO_MODE_ERROR_CODE,
  isPublicDemoAdmin,
  parseDemoModeEnv,
  type DemoModeConfig,
} from '@tix/shared';
import { adminUsers, type Executor } from '@tix/db';
import { eq } from 'drizzle-orm';
import { DomainError } from '../context';

/**
 * Demo mode of a public demo installation (`TIX_DEMO_MODE=1`, docs/operations/DEMO.md). Read from
 * the process environment on every call (cheap), so a test can switch it with `setDemoModeEnv`.
 *
 * What demo mode changes in the core (the web layer adds the banner and the action guards):
 *  - every e-mail goes to the mail catcher `TIX_DEMO_SMTP_HOST` (Settings -> E-mail is ignored),
 *  - PayPal is unavailable (no PayPal API call is ever made),
 *  - bank synchronisation (FinTS / finAPI / IMAP), external backup uploads and the update check
 *    are skipped,
 *  - the public demo admin cannot be locked by wrong passwords (the per-IP limit stays).
 */

let envOverride: Record<string, string | undefined> | null = null;

/** Test hook: evaluate demo mode against `env` instead of `process.env` (null = back to normal). */
export function setDemoModeEnv(env: Record<string, string | undefined> | null): void {
  envOverride = env;
}

export function demoMode(): DemoModeConfig {
  return parseDemoModeEnv(envOverride ?? process.env);
}

export function isDemoMode(): boolean {
  return demoMode().enabled;
}

/** True when demo mode is on and `email` is the public demo admin. */
export function isPublicDemoAdminEmail(email: string | null | undefined): boolean {
  return isPublicDemoAdmin(demoMode(), email);
}

/** Refused in demo mode (HTTP 403, code `DEMO_MODE`). */
export class DemoModeError extends DomainError {
  override name = 'DemoModeError';
  constructor(readonly action: string) {
    super(DEMO_MODE_ERROR_CODE, `Not available in the demo: ${action}`, 403, { action });
  }
}

/** Throws `DemoModeError` when demo mode is on. */
export function assertNotDemoMode(action: string): void {
  if (isDemoMode()) throw new DemoModeError(action);
}

/**
 * Demo mode: new images (and other files people could host on the demo) may only be added by a
 * super admin (the demo seed); the public demo admin picks from the library. Throws otherwise.
 */
export async function assertDemoUploadAllowed(db: Executor, userId: string | null): Promise<void> {
  if (!isDemoMode()) return;
  if (userId) {
    const [user] = await db
      .select({ roles: adminUsers.roles })
      .from(adminUsers)
      .where(eq(adminUsers.id, userId));
    if (user?.roles.includes('SUPER_ADMIN')) return;
  }
  throw new DemoModeError('upload');
}
