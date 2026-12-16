import 'server-only';
import { DemoModeError, demoMode } from '@tix/core';
import type { AdminRole } from '@tix/shared';
import { demoLocksSetting, demoRestrictsRoles } from '@/lib/demo-policy';

/**
 * Demo mode in the web layer (`TIX_DEMO_MODE=1`, docs/operations/DEMO.md): the banner reads the
 * configuration, the admin actions below refuse what a public demo must not allow. The core adds
 * the mail catcher, PayPal / bank / update blocks and the upload guard.
 */
export { demoMode };

/** Demo mode is on and `roles` are not a super admin's: the action is refused. */
export function demoRestricted(session: { roles: readonly AdminRole[] }): boolean {
  return demoRestrictsRoles(demoMode().enabled, session.roles);
}

/** Demo mode is on: the action is refused for everyone (infrastructure, users, backups). */
export function demoLocked(): boolean {
  return demoMode().enabled;
}

/** Demo mode refuses saving this settings page (or this value of it) for everyone. */
export function demoLocksSettingSave(key: string, input: Record<string, unknown>): boolean {
  return demoMode().enabled && demoLocksSetting(key, input);
}

/** For route handlers inside `handle()`: throws the 403 `DEMO_MODE` error when demo mode is on. */
export function assertNotDemoLocked(action: string): void {
  if (demoMode().enabled) throw new DemoModeError(action);
}
