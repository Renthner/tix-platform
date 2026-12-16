#!/usr/bin/env node
// Documentation screenshots: builds the image of the CURRENT code, starts an isolated throwaway
// stack (compose project `tix-shots`, port 18120), fills it with the fictional "Lindenhafen" demo
// (the image's `demo-seed` command – the same code a public demo server uses), captures the
// pictures in docs/img (capture.mjs) and removes the stack, its volumes and the image again.
//
//   node scripts/screenshots/run.mjs [name ...]   (names = capture only these, e.g. shop-event)
//   SHOTS_SKIP_BUILD=1  reuse the image tix-shots/tix:local
//   SHOTS_KEEP=1        leave stack + image running; prints a state file for capture.mjs
//   SHOTS_PORT=18120    public HTTP port of the stack
//
// Like scripts/e2e/run.mjs it never touches another compose project: every docker compose call
// carries `-p tix-shots`, explicit `-f` files and `--env-file`, from a temporary directory outside
// the repository. It never reads the repository's .env.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { capture, GL_ARGS } from './capture.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECT = 'tix-shots';
const PORT = Number(process.env.SHOTS_PORT ?? 18120);
const IMAGE = `${PROJECT}/tix:local`;
const BASE = `http://localhost:${PORT}`;
const isWin = process.platform === 'win32';
const VERSION = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

const log = (msg) => console.log(`[shots] ${msg}`);

function run(cmd, args, opts = {}) {
  const { allowFail, capture: wantOutput, ...rest } = opts;
  const r = spawnSync(cmd, args, {
    stdio: wantOutput ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    shell: isWin && cmd !== 'docker' && cmd !== 'node',
    ...rest,
  });
  if (r.status !== 0 && !allowFail) {
    throw new Error(`${cmd} ${args.slice(0, 6).join(' ')} failed (exit ${r.status ?? r.signal})`);
  }
  return wantOutput ? (r.stdout ?? '') : r.status;
}

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

const hex = (n = 24) => randomBytes(n).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Builds the compose files of the throwaway stack in `dir` and returns its helpers. */
async function prepareStack(dir) {
  const dbPort = await freePort();
  const redisPort = await freePort();
  const secrets = {
    pgPassword: hex(),
    encryptionKeys: `k1:${randomBytes(32).toString('base64')}`,
    adminEmail: 'admin@lindenhafen.example',
    adminPassword: `Shots-${hex(10)}-Pw1!`,
  };
  run('node', [join(root, 'scripts/release/deploy-bundle.mjs'), VERSION, dir, '--owner', 'shots'], {
    stdio: 'ignore',
  });
  const bundle = join(dir, `tix-deploy-${VERSION}`);
  writeFileSync(join(dir, 'docker-compose.yml'), readFileSync(join(bundle, 'docker-compose.yml')));
  const overrides = {
    COMPOSE_PROJECT_NAME: PROJECT,
    APP_URL: BASE,
    HTTP_PORT: String(PORT),
    POSTGRES_PASSWORD: secrets.pgPassword,
    APP_ENCRYPTION_KEYS: secrets.encryptionKeys,
    TIX_VERSION: 'next',
  };
  const seen = new Set();
  const lines = readFileSync(join(bundle, '.env.example'), 'utf8')
    .split(/\r?\n/)
    .map((line) => {
      const m = /^([A-Z0-9_]+)=/.exec(line);
      if (m && m[1] in overrides) {
        seen.add(m[1]);
        return `${m[1]}=${overrides[m[1]]}`;
      }
      return line;
    });
  for (const [key, value] of Object.entries(overrides)) {
    if (!seen.has(key)) lines.push(`${key}=${value}`);
  }
  writeFileSync(join(dir, '.env'), lines.join('\n') + '\n');
  writeFileSync(
    join(dir, 'docker-compose.override.yml'),
    `services:
  postgres:
    ports:
      - "127.0.0.1:${dbPort}:5432"
  redis:
    ports:
      - "127.0.0.1:${redisPort}:6379"
  tix:
    image: ${IMAGE}
    pull_policy: never
`,
  );
  const composeArgs = [
    'compose',
    '-p',
    PROJECT,
    '--project-directory',
    dir,
    '-f',
    join(dir, 'docker-compose.yml'),
    '-f',
    join(dir, 'docker-compose.override.yml'),
    '--env-file',
    join(dir, '.env'),
  ];
  return {
    dir,
    composeArgs,
    secrets,
    databaseUrl: `postgres://tix:${secrets.pgPassword}@127.0.0.1:${dbPort}/tix`,
    redisUrl: `redis://127.0.0.1:${redisPort}/0`,
  };
}

const compose = (stack, args, opts = {}) =>
  run('docker', [...stack.composeArgs, ...args], { cwd: stack.dir, ...opts });

/** psql inside the stack; returns the unaligned output. */
const psql = (stack, sql) =>
  compose(
    stack,
    [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'tix',
      '-d',
      'tix',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      sql,
    ],
    {
      capture: true,
    },
  ).trim();

/** "owner/name" of the GitHub remote of this checkout ('' when there is none). */
function githubRepository() {
  const url = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' });
  return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url.stdout?.trim() ?? '')?.[1] ?? '';
}

function seed(stack, phase, extra = {}) {
  run(
    'pnpm',
    ['--filter', '@tix/core', 'exec', 'tsx', join(root, 'scripts/screenshots/seed-demo.mts')],
    {
      cwd: root,
      env: {
        // Only what the seed needs – nothing from the repository's .env.
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        APPDATA: process.env.APPDATA,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        USERPROFILE: process.env.USERPROFILE,
        HOME: process.env.HOME,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        DATABASE_URL: stack.databaseUrl,
        REDIS_URL: stack.redisUrl,
        APP_ENCRYPTION_KEYS: stack.secrets.encryptionKeys,
        SHOTS_PHASE: phase,
        ...extra,
      },
    },
  );
}

async function main() {
  const only = process.argv.slice(2);
  const dir = mkdtempSync(join(tmpdir(), `${PROJECT}-`));
  const stack = await prepareStack(dir);
  let started = false;
  let browser;
  try {
    if (process.env.SHOTS_SKIP_BUILD === '1') log(`SHOTS_SKIP_BUILD=1: reusing ${IMAGE}`);
    else {
      log(`building ${IMAGE}`);
      run('docker', ['build', '-t', IMAGE, '-f', 'docker/Dockerfile', '.'], { cwd: root });
    }

    started = true;
    log('starting the stack');
    compose(stack, ['up', '-d', '--wait', '--wait-timeout', '300']);
    compose(
      stack,
      [
        'run',
        '--rm',
        '-T',
        '-e',
        `ADMIN_PASSWORD=${stack.secrets.adminPassword}`,
        'tix',
        'create-admin',
        '--email',
        stack.secrets.adminEmail,
        '--name',
        'Kim Kaimann',
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );

    log('seeding the demo (image command demo-seed)');
    const repository = githubRepository();
    compose(
      stack,
      [
        'run',
        '--rm',
        '-T',
        'tix',
        'demo-seed',
        '--yes-create-demo-data',
        '--seed',
        '20261129',
        // Scanner address as phones on the venue network would use it; app updates from the
        // releases of this checkout's GitHub remote (the admin shows the update source).
        '--scanner-url',
        'https://tickets.lindenhafen.example',
        ...(repository ? ['--update-repository', repository] : []),
      ],
      { stdio: ['ignore', 'inherit', 'inherit'] },
    );
    // Settings caches of the app expire after 10 s.
    await sleep(12_000);

    browser = await chromium.launch({ args: GL_ARGS });
    log('capturing');
    const state = { base: BASE, ...stack.secrets, only };
    await capture(browser, state, {
      queueOn: () => seed(stack, 'queue', { SHOTS_QUEUE_SLUG: 'starcatchers-2' }),
      psql: (sql) => psql(stack, sql),
    });
  } finally {
    await browser?.close().catch(() => undefined);
    if (process.env.SHOTS_KEEP === '1' && started) {
      log(`SHOTS_KEEP=1: stack left running at ${BASE} (files in ${dir})`);
      log(`admin ${stack.secrets.adminEmail} / ${stack.secrets.adminPassword}`);
      log(`DATABASE_URL=${stack.databaseUrl} REDIS_URL=${stack.redisUrl}`);
      writeFileSync(join(dir, 'state.json'), JSON.stringify({ ...stack, base: BASE }, null, 2));
      log(`state: ${join(dir, 'state.json')}`);
    } else {
      if (started) {
        log('tearing down');
        compose(stack, ['down', '-v', '--remove-orphans'], { allowFail: true });
        if (process.env.SHOTS_SKIP_BUILD !== '1')
          run('docker', ['image', 'rm', IMAGE], { allowFail: true });
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`[shots] ${err instanceof Error ? err.stack : err}`);
    process.exit(1);
  },
);
