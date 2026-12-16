import type { AdminRole } from '@tix/shared';

/**
 * What a public demo (`TIX_DEMO_MODE=1`) refuses in the admin – the policy as pure functions (unit
 * tested; kept free of runtime imports). Enforced by the server actions / routes, never by hiding
 * UI only.
 *
 * Refused for everyone but super admins (the public demo admin is an EVENT_MANAGER):
 *  - own account changes (name, password, two-factor, passkeys, recovery codes, "sign out other
 *    sessions" – the demo login is shared by every visitor),
 *  - uploading SVG symbols (images are refused by the core upload guard),
 *  - the event cancellation assistant (it would cancel every order of a show for all visitors).
 * Refused for everyone (the demo has no public super admin; these are infrastructure):
 *  - admin user management, backups / restore, the scanner APK upload, the metrics token and the
 *    settings pages below.
 * Customer data export / anonymisation, banking and accounting need the FINANCE role, which the
 * demo admin does not have (the core also never contacts a bank in demo mode).
 */

/** Settings pages whose save is refused in demo mode (mail server, payments, security …). */
export const DEMO_LOCKED_SETTING_KEYS = [
  'smtp',
  'paypal',
  'security',
  'scanner',
  'customerAccounts',
  'seo',
] as const;

/** True for a settings save that demo mode refuses (custom start-page HTML is refused too). */
export function demoLocksSetting(key: string, input: Record<string, unknown>): boolean {
  if ((DEMO_LOCKED_SETTING_KEYS as readonly string[]).includes(key)) return true;
  return key === 'startPage' && input.mode === 'HTML';
}

/** True when demo mode is on and the roles are not a super admin's. */
export function demoRestrictsRoles(enabled: boolean, roles: readonly AdminRole[]): boolean {
  return enabled && !roles.includes('SUPER_ADMIN');
}
