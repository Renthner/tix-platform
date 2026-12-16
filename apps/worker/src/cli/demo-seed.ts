import { parseArgs } from 'node:util';
import {
  DomainError,
  JobQueues,
  createCoreContext,
  demoMode,
  objectStorageFromEnv,
  seedDemo,
} from '@tix/core';
import { createDb } from '@tix/db';
import { RedisConnections, createKeyspace } from '@tix/redis';
import { createReloadingSecretBox } from '@tix/shared/server';
import { z } from 'zod';
import { loadEnv } from '../env';
import { createLogger } from '../logger';

/**
 * The fictional "Lindenhafen Live" demo in an EMPTY installation (public demo server, screenshot
 * stack): admin accounts, artwork, settings, venues, seating plan, events, orders over the last
 * weeks, tickets, scanner devices and check-ins.
 *
 *   docker compose run --rm tix demo-seed --yes-create-demo-data [--seed 42]
 *
 * With TIX_DEMO_MODE=1 the public demo variant is seeded (no PayPal, guest checkout only, search
 * engines kept out, a waiting-room lobby event) and the public demo admin TIX_DEMO_ADMIN_EMAIL /
 * TIX_DEMO_ADMIN_PASSWORD (role EVENT_MANAGER) is created. A super admin with a random password is
 * created for the box office sales when none exists (TIX_DEMO_OWNER_EMAIL); its password is never
 * printed – reset it with `create-admin --reset` if you need it. The shop gets a built-in imprint
 * and privacy policy made from the templates: TIX_DEMO_OPERATOR_NAME, TIX_DEMO_OPERATOR_ADDRESS
 * (lines separated by \n), TIX_DEMO_OPERATOR_EMAIL, optional TIX_DEMO_OPERATOR_PHONE,
 * TIX_DEMO_HOSTING_NOTE (+ _DE), TIX_DEMO_SUPERVISORY_AUTHORITY, TIX_DEMO_LOG_RETENTION.
 * TIX_DEMO_IMPRINT_URL, TIX_DEMO_PRIVACY_URL and TIX_DEMO_TERMS_URL (optional) replace a built-in
 * page with a link to the operator's own page.
 *
 * Refuses a database that already holds other events or orders (exit 3); on a seeded database it
 * only resets the demo admin and exits 0. Like demo-orders it never reads a .env file.
 */

const REQUIRED_ENV = [
  'DATABASE_URL',
  'REDIS_URL',
  'APP_URL',
  'APP_ENCRYPTION_KEYS',
  'SESSION_SECRET',
] as const;

const USAGE = `Usage: demo-seed --yes-create-demo-data [--seed 42] [--scanner-url https://...] [--update-repository owner/name]

  --yes-create-demo-data     required: confirms that this is a demo/test installation
  --seed <n>                 random seed of the generated orders (default 20261129)
  --scanner-url <url>        scanner server address in the pairing codes (default APP_URL)
  --update-repository <o/n>  GitHub repository of the scanner app updates (default built-in)`;

const argsSchema = z.object({
  confirmed: z.literal(true, { error: 'missing --yes-create-demo-data' }),
  seed: z.coerce
    .number()
    .int()
    .min(0)
    .max(2 ** 31 - 1),
  scannerUrl: z.url().optional(),
  updateRepository: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, 'expected owner/name')
    .optional(),
});

function parseCli() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        'yes-create-demo-data': { type: 'boolean', default: false },
        seed: { type: 'string' },
        'scanner-url': { type: 'string' },
        'update-repository': { type: 'string' },
        help: { type: 'boolean', default: false },
      },
      strict: true,
    }));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    console.error(USAGE);
    process.exit(2);
  }
  if (values.help) {
    console.log(USAGE);
    process.exit(0);
  }
  const parsed = argsSchema.safeParse({
    confirmed: values['yes-create-demo-data'] || undefined,
    seed: values.seed ?? 20261129,
    scannerUrl: values['scanner-url'],
    updateRepository: values['update-repository'],
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      console.error(`${issue.path.join('.') || 'arguments'}: ${issue.message}`);
    }
    console.error(USAGE);
    process.exit(2);
  }
  return parsed.data;
}

/** An optional http(s) URL from the environment (invalid values are reported and ignored). */
function optionalUrl(name: string): string | undefined {
  const value = process.env[name]?.trim();
  if (!value) return undefined;
  if (z.url({ protocol: /^https?$/ }).safeParse(value).success) return value;
  console.error(`${name} is not an http(s) URL – ignored`);
  return undefined;
}

/** Operator data of the built-in legal pages (none given = the fictional organiser's placeholders). */
function demoLegalFromEnv() {
  const get = (name: string) => process.env[name]?.trim() || undefined;
  const name = get('TIX_DEMO_OPERATOR_NAME');
  const address = get('TIX_DEMO_OPERATOR_ADDRESS');
  const email = get('TIX_DEMO_OPERATOR_EMAIL');
  const operator =
    name && address && email
      ? { name, address, email, phone: get('TIX_DEMO_OPERATOR_PHONE') }
      : undefined;
  if ((name || address || email) && !operator) {
    console.error(
      'TIX_DEMO_OPERATOR_NAME, _ADDRESS and _EMAIL must all be set – operator data ignored',
    );
  }
  const hosting = get('TIX_DEMO_HOSTING_NOTE');
  const reset = demoMode();
  return {
    operator,
    hostingNote: { en: hosting, de: get('TIX_DEMO_HOSTING_NOTE_DE') ?? hosting },
    supervisoryAuthority: get('TIX_DEMO_SUPERVISORY_AUTHORITY'),
    logRetention: get('TIX_DEMO_LOG_RETENTION'),
    resetTimes: reset.resetTimes,
    resetTimeZone: reset.resetTimeZone,
  };
}

async function main(): Promise<number> {
  const args = parseCli();
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    console.error(`Missing environment: ${missing.join(', ')}.`);
    console.error(
      'demo-seed never reads a .env file. Run it inside the installation (docker compose run --rm tix demo-seed …).',
    );
    return 2;
  }
  const env = loadEnv();
  const demo = demoMode();
  const logger = createLogger(process.env.LOG_LEVEL ?? 'warn');
  const dbHandle = createDb({
    connectionString: env.DATABASE_URL,
    poolMax: 4,
    applicationName: 'tix-demo-seed',
  });
  const redis = new RedisConnections(env.REDIS_URL, { serviceName: 'demo-seed', logger });
  const keys = createKeyspace(env.REDIS_KEY_PREFIX);
  // Same queues and prefix as the worker: media variants, documents and mails are processed there.
  const jobs = new JobQueues(redis.bullmq, keys.bullPrefix());
  const started = Date.now();
  try {
    const ctx = createCoreContext({
      db: dbHandle.db,
      redis: redis.command,
      publisher: redis.publisher,
      keyPrefix: env.REDIS_KEY_PREFIX,
      sessionSecret: env.SESSION_SECRET,
      appUrl: env.APP_URL,
      secrets: createReloadingSecretBox(env.APP_ENCRYPTION_KEYS),
      storage: objectStorageFromEnv(env),
      jobs,
      logger,
    });
    const managerEmail = process.env.TIX_DEMO_ADMIN_EMAIL?.trim();
    // Outside demo mode a demo admin is only created with an explicit password (the default one
    // is published).
    if (!demo.enabled && managerEmail && !process.env.TIX_DEMO_ADMIN_PASSWORD) {
      console.error('TIX_DEMO_ADMIN_EMAIL without TIX_DEMO_MODE=1 needs TIX_DEMO_ADMIN_PASSWORD.');
      return 2;
    }
    console.log(
      `demo-seed: ${demo.enabled ? 'public demo (TIX_DEMO_MODE=1)' : 'demo data without demo mode'} for ${env.APP_URL}`,
    );
    const result = await seedDemo(ctx, {
      demoMode: demo.enabled,
      manager:
        demo.enabled || managerEmail
          ? {
              email: demo.adminEmail,
              password: demo.adminPassword,
              displayName: 'Demo Manager',
            }
          : null,
      ownerEmail: process.env.TIX_DEMO_OWNER_EMAIL?.trim() || undefined,
      seed: args.seed,
      scannerServerUrl: args.scannerUrl,
      updateRepository: args.updateRepository,
      appVersion: process.env.APP_VERSION || undefined,
      // The operator's real legal pages for the shop footer (a public site needs them).
      legal: demoLegalFromEnv(),
      legalLinks: {
        imprintUrl: optionalUrl('TIX_DEMO_IMPRINT_URL'),
        privacyUrl: optionalUrl('TIX_DEMO_PRIVACY_URL'),
        termsUrl: optionalUrl('TIX_DEMO_TERMS_URL'),
      },
      log: (line) => console.log(`  ${line}`),
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    if (result.status === 'ALREADY_SEEDED') {
      console.log(`demo-seed: the demo was already seeded (${seconds} s).`);
    } else {
      console.log(
        `demo-seed: done in ${seconds} s – ${result.orders} orders, ${result.tickets} tickets, ${result.checkIns} scans.`,
      );
    }
    if (demo.enabled) console.log(`Demo admin: ${demo.adminEmail} (role EVENT_MANAGER)`);
    return 0;
  } catch (err) {
    if (err instanceof DomainError && err.code === 'DEMO_ACCOUNTS_CLASH') {
      console.error(`${err.message} (TIX_DEMO_ADMIN_EMAIL / TIX_DEMO_OWNER_EMAIL).`);
      return 2;
    }
    if (err instanceof DomainError && err.code === 'DEMO_DATABASE_NOT_EMPTY') {
      console.error(err.message);
      return 3;
    }
    throw err;
  } finally {
    await jobs.close().catch(() => undefined);
    await redis.close().catch(() => undefined);
    await dbHandle.close().catch(() => undefined);
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : err);
    process.exit(1);
  });
