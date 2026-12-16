/**
 * Small database steps of the screenshot run against its throwaway stack. The demo itself
 * ("Lindenhafen Live": settings, venues, plans, events, orders, check-ins) is created by the
 * image's `demo-seed` command – the same code (packages/core/src/demo) a public demo server uses.
 *
 * Run by scripts/screenshots/run.mjs only. It never reads a .env file: every connection comes
 * from the environment the runner passes.
 *
 *   SHOTS_PHASE=queue    turns the waiting room on for one event (SHOTS_QUEUE_SLUG)
 *   SHOTS_PHASE=flush    drops the shop caches of the running app
 *
 * Imports use relative paths into the workspace sources (run with the tsx of packages/core; .mts = ES module).
 */
import { createCoreContext, enableDemoQueue } from '../../packages/core/src/index.ts';
import { flushShopCacheBestEffort } from '../../packages/core/src/cli/flush-shop-cache.ts';
import { createDb } from '../../packages/db/src/index.ts';
import { RedisConnections } from '../../packages/redis/src/index.ts';
import { createReloadingSecretBox } from '../../packages/shared/src/server/index.ts';

const env = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required (run through scripts/screenshots/run.mjs)`);
  return value;
};

async function main(): Promise<void> {
  const phase = env('SHOTS_PHASE');
  if (phase === 'flush') {
    await flushShopCacheBestEffort();
    return;
  }
  if (phase !== 'queue') throw new Error(`unknown SHOTS_PHASE ${phase}`);
  const handle = createDb({
    connectionString: env('DATABASE_URL'),
    poolMax: 2,
    applicationName: 'tix-shots-seed',
  });
  const redis = new RedisConnections(env('REDIS_URL'), { serviceName: 'shots-seed' });
  try {
    const ctx = createCoreContext({
      db: handle.db,
      redis: redis.get('command'),
      publisher: redis.get('publisher'),
      keyPrefix: process.env.REDIS_KEY_PREFIX || 'tix',
      sessionSecret: 'unused-by-the-seed',
      secrets: createReloadingSecretBox(env('APP_ENCRYPTION_KEYS')),
    });
    console.log(`[seed] ${await enableDemoQueue(ctx, env('SHOTS_QUEUE_SLUG'))}`);
  } finally {
    await redis.close().catch(() => undefined);
    await handle.close();
  }
}

main().catch((err) => {
  console.error('[seed] failed', err);
  process.exit(1);
});
