#!/usr/bin/env node
// End-to-end smoke test of the public demo kit (docs/operations/DEMO.md): builds (or reuses) the
// image of the CURRENT code, starts the release compose file + docker/demo (demo mode, Mailpit,
// Caddy on plain HTTP) as the isolated compose project `tix-e2e-demo` on port 18130, seeds it with
// the image's `demo-seed` command (twice: the second run must change nothing), runs the Playwright
// project `demo` (apps/e2e/demo.spec.ts) and tears everything down again. Exit code = test result.
//
//   node scripts/e2e/run-demo.mjs
//   E2E_SKIP_BUILD=1   reuse the image tix-e2e-demo/tix:local
//   E2E_KEEP=1         leave the stack running afterwards (the stop command is printed)
//   E2E_DEMO_PORT=18130
//
// Like scripts/e2e/run.mjs it never touches another compose project: every docker compose call
// carries `-p tix-e2e-demo`, explicit `-f` files and `--env-file`, and runs in a temporary
// directory outside the repository. It never reads the repository's .env.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECT = 'tix-e2e-demo';
const PORT = Number(process.env.E2E_DEMO_PORT ?? 18130);
const IMAGE = `${PROJECT}/tix:local`;
const isWin = process.platform === 'win32';
const ADMIN_EMAIL = 'manager@demo.example.org';
const ADMIN_PASSWORD = `Demo-${randomBytes(6).toString('hex')}-Pw1`;

const log = (msg) => console.log(`[e2e-demo] ${msg}`);

function run(cmd, args, opts = {}) {
  const { allowFail, capture, ...rest } = opts;
  const r = spawnSync(cmd, args, {
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    shell: isWin && cmd !== 'docker' && cmd !== 'node',
    ...rest,
  });
  if (r.status !== 0 && !allowFail) {
    throw new Error(`${cmd} ${args.slice(0, 6).join(' ')} failed (exit ${r.status ?? r.signal})`);
  }
  return capture ? (r.stdout ?? '') : (r.status ?? 1);
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), `${PROJECT}-`));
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
    '-f',
    join(dir, 'docker-compose.e2e.yml'),
    '--env-file',
    join(dir, '.env'),
  ];
  const compose = (args, opts = {}) =>
    run('docker', [...composeArgs, ...args], { cwd: dir, ...opts });
  let started = false;

  try {
    if (process.env.E2E_SKIP_BUILD === '1') log(`E2E_SKIP_BUILD=1: reusing ${IMAGE}`);
    else {
      log(`building ${IMAGE}`);
      run('docker', ['build', '-t', IMAGE, '-f', 'docker/Dockerfile', '.'], { cwd: root });
    }

    // The files a demo server uses: release compose + the demo kit.
    run(
      'node',
      [join(root, 'scripts/release/deploy-bundle.mjs'), '0.0.0-alpha.1', dir, '--owner', 'e2e'],
      {
        stdio: 'ignore',
      },
    );
    copyFileSync(
      join(dir, 'tix-deploy-0.0.0-alpha.1', 'docker-compose.yml'),
      join(dir, 'docker-compose.yml'),
    );
    for (const f of ['docker-compose.override.yml', 'Caddyfile']) {
      copyFileSync(join(root, 'docker/demo', f), join(dir, f));
    }
    const overrides = {
      // Plain HTTP for the test (no certificate): Caddy serves the site on port 80 of the container.
      DEMO_DOMAIN: ':80',
      APP_URL: `http://localhost:${PORT}`,
      POSTGRES_PASSWORD: randomBytes(24).toString('hex'),
      APP_ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
      TIX_VERSION: 'next',
      COMPOSE_PROJECT_NAME: PROJECT,
      TIX_DEMO_ADMIN_EMAIL: ADMIN_EMAIL,
      TIX_DEMO_ADMIN_PASSWORD: ADMIN_PASSWORD,
      TIX_DEMO_RESET_TIMES: '04:00,16:00',
      HTTP_PORT: `127.0.0.1:${PORT + 1}`,
      DEMO_HTTP_PORT: String(PORT),
      DEMO_HTTPS_PORT: String(PORT + 3),
      MAILPIT_UI_PORT: String(PORT + 2),
      TIX_WEB_PROCESSES: '1',
    };
    const seen = new Set();
    const lines = readFileSync(join(root, 'docker/demo/env.demo.example'), 'utf8')
      .split(/\r?\n/)
      .map((line) => {
        const m = /^#?\s*([A-Z0-9_]+)=/.exec(line);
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
      join(dir, 'docker-compose.e2e.yml'),
      `services:
  tix:
    image: ${IMAGE}
    pull_policy: never
`,
    );

    started = true;
    log('starting the demo stack');
    compose(['up', '-d', '--wait', '--wait-timeout', '600']);
    log('demo-seed (first run)');
    compose(['run', '--rm', '-T', 'tix', 'demo-seed', '--yes-create-demo-data']);
    log('demo-seed (second run: must be a no-op)');
    const second = compose(['run', '--rm', '-T', 'tix', 'demo-seed', '--yes-create-demo-data'], {
      capture: true,
    });
    process.stdout.write(second);
    if (!/already seeded/.test(second)) throw new Error('the second demo-seed run seeded again');

    log('running Playwright (project demo)');
    return await new Promise((res) => {
      const child = spawn(
        'npx',
        ['playwright', 'test', '-c', 'apps/e2e/playwright.config.ts', ...process.argv.slice(2)],
        {
          cwd: root,
          stdio: 'inherit',
          shell: isWin,
          env: {
            ...process.env,
            E2E_DEMO: '1',
            E2E_BASE_URL: `http://localhost:${PORT}`,
            E2E_DEMO_ADMIN_EMAIL: ADMIN_EMAIL,
            E2E_DEMO_ADMIN_PASSWORD: ADMIN_PASSWORD,
            E2E_DEMO_MAILPIT_URL: `http://127.0.0.1:${PORT + 2}`,
          },
        },
      );
      child.on('exit', (c) => res(c ?? 1));
    });
  } finally {
    if (started && process.env.E2E_KEEP === '1') {
      log(`E2E_KEEP=1: stack left running at http://localhost:${PORT} (files in ${dir})`);
      log(`stop with: docker ${composeArgs.map((a) => JSON.stringify(a)).join(' ')} down -v`);
    } else {
      if (started) {
        log('tearing down');
        compose(['down', '-v', '--remove-orphans'], { allowFail: true });
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`[e2e-demo] ${err instanceof Error ? err.stack : err}`);
    process.exit(1);
  },
);
