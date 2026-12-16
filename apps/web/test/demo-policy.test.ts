// Public demo (TIX_DEMO_MODE=1): which admin actions are refused and the environment contract
// (run via `pnpm --filter @tix/web test`, Node type stripping).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_LOCKED_SETTING_KEYS,
  demoLocksSetting,
  demoRestrictsRoles,
} from '../src/lib/demo-policy.ts';
import { loginBucketPlan } from '../src/lib/login-buckets.ts';
import {
  DEMO_DEFAULT_ADMIN_EMAIL,
  DEMO_DEFAULT_RESET_TIMEZONE,
  isDemoModeEnv,
  isPublicDemoAdmin,
  normalizeResetTime,
  parseDemoModeEnv,
} from '../../../packages/shared/src/demo-mode.ts';

test('demo mode is on only for explicit true values', () => {
  for (const v of ['1', 'true', 'TRUE', 'yes', 'on', ' 1 '])
    assert.equal(isDemoModeEnv({ TIX_DEMO_MODE: v }), true, v);
  for (const v of [undefined, '', '0', 'false', 'no', 'off', 'demo']) {
    assert.equal(isDemoModeEnv({ TIX_DEMO_MODE: v }), false, String(v));
  }
});

test('demo configuration: defaults, normalised admin e-mail, reset times and time zone', () => {
  const defaults = parseDemoModeEnv({ TIX_DEMO_MODE: '1' });
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.adminEmail, DEMO_DEFAULT_ADMIN_EMAIL);
  assert.ok(defaults.adminPassword.length >= 12, 'default password meets the default policy');
  assert.deepEqual(defaults.resetTimes, []);
  assert.equal(defaults.resetTimeZone, DEMO_DEFAULT_RESET_TIMEZONE);
  assert.equal(defaults.smtpHost, 'mailpit');
  assert.equal(defaults.smtpPort, 1025);

  const custom = parseDemoModeEnv({
    TIX_DEMO_MODE: 'true',
    TIX_DEMO_ADMIN_EMAIL: ' Manager@Demo.Example.org ',
    TIX_DEMO_ADMIN_PASSWORD: 'secret-pass-123',
    TIX_DEMO_RESET_TIMES: '16:00, 4:00 25:00 x 16:00',
    TIX_DEMO_RESET_TIMEZONE: 'Not/AZone',
    TIX_DEMO_SMTP_HOST: 'catcher',
    TIX_DEMO_SMTP_PORT: '99999',
  });
  assert.equal(custom.adminEmail, 'manager@demo.example.org');
  assert.equal(custom.adminPassword, 'secret-pass-123');
  assert.deepEqual(custom.resetTimes, ['04:00', '16:00']);
  assert.equal(custom.resetTimeZone, DEMO_DEFAULT_RESET_TIMEZONE, 'invalid zone falls back');
  assert.equal(custom.smtpHost, 'catcher');
  assert.equal(custom.smtpPort, 1025, 'invalid port falls back');

  assert.equal(normalizeResetTime('7:05'), '07:05');
  assert.equal(normalizeResetTime('24:00'), null);
  assert.equal(normalizeResetTime('12:60'), null);
});

test('the public demo admin is recognised only while demo mode is on', () => {
  const on = parseDemoModeEnv({ TIX_DEMO_MODE: '1', TIX_DEMO_ADMIN_EMAIL: 'm@demo.example.org' });
  const off = parseDemoModeEnv({ TIX_DEMO_ADMIN_EMAIL: 'm@demo.example.org' });
  assert.equal(isPublicDemoAdmin(on, 'M@demo.example.org'), true);
  assert.equal(isPublicDemoAdmin(on, 'other@demo.example.org'), false);
  assert.equal(isPublicDemoAdmin(on, null), false);
  assert.equal(isPublicDemoAdmin(off, 'm@demo.example.org'), false);
});

test('role-restricted actions: refused for the demo admin, allowed for super admins and outside demo mode', () => {
  assert.equal(demoRestrictsRoles(true, ['EVENT_MANAGER']), true);
  assert.equal(demoRestrictsRoles(true, ['EVENT_MANAGER', 'FINANCE', 'DOOR_STAFF']), true);
  assert.equal(demoRestrictsRoles(true, ['SUPER_ADMIN']), false);
  assert.equal(demoRestrictsRoles(false, ['EVENT_MANAGER']), false);
});

test('settings saves refused in demo mode: infrastructure pages and custom start-page HTML', () => {
  for (const key of ['smtp', 'paypal', 'security', 'scanner', 'customerAccounts', 'seo']) {
    assert.ok((DEMO_LOCKED_SETTING_KEYS as readonly string[]).includes(key), key);
    assert.equal(demoLocksSetting(key, {}), true, key);
  }
  assert.equal(demoLocksSetting('startPage', { mode: 'HTML', html: '<p>x</p>' }), true);
  assert.equal(demoLocksSetting('startPage', { mode: 'BUILDER' }), false);
  for (const key of ['general', 'branding', 'checkout', 'fees', 'shopLayout', 'waitlist']) {
    assert.equal(demoLocksSetting(key, {}), false, key);
  }
});

test('sign-in limits: the published demo login skips only the address-wide buckets', () => {
  assert.deepEqual(loginBucketPlan({ sharedDemoAccount: false }), { client: true, address: true });
  assert.deepEqual(loginBucketPlan({ sharedDemoAccount: true }), { client: true, address: false });
});
