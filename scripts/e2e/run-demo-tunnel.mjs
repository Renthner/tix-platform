#!/usr/bin/env node
// Smoke test of the Cloudflare Tunnel variant of the public demo kit (docs/operations/DEMO.md,
// "Raspberry Pi + Cloudflare Tunnel"): starts the release compose file + docker/demo with
// docker-compose.tunnel.yml switched on through COMPOSE_FILE in .env (as an owner does it) as the
// isolated compose project `tix-e2e-tunnel`, WITHOUT a real tunnel: a throwaway container on
// cloudflared's fixed address plays cloudflared (CF-Connecting-IP, X-Forwarded-For with a forged
// prefix as Cloudflare passes it on). Checks:
//   - Caddy publishes only its loopback port (no 80/443),
//   - the app answers through Caddy (X-Robots-Tag, Secure cookies, https CSP),
//   - the address TIX uses for rate limits is the CF-Connecting-IP of the cloudflared address,
//   - CF-Connecting-IP / X-Forwarded-For from anywhere else (host through the loopback port,
//     another container on the tunnel network) are ignored,
//   - the "being reset" page (503 + Retry-After) while the application is down,
//   - the pinned cloudflared image starts and reads TUNNEL_TOKEN (a dummy token is refused).
// The demo is not seeded (the ingress does not depend on it; scripts/e2e/run-demo.mjs covers it).
//
//   node scripts/e2e/run-demo-tunnel.mjs
//   E2E_SKIP_BUILD=1   reuse the image tix-e2e-demo/tix:local (built by run-demo.mjs or this script)
//   E2E_KEEP=1         leave the stack running afterwards (the stop command is printed)
//   E2E_TUNNEL_PORT=18150
//
// It never touches another compose project: every docker compose call carries `-p tix-e2e-tunnel`,
// `--project-directory` and `--env-file` of a temporary directory outside the repository, and it
// never reads the repository's .env.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECT = 'tix-e2e-tunnel';
const PORT = Number(process.env.E2E_TUNNEL_PORT ?? 18150);
const IMAGE = 'tix-e2e-demo/tix:local';
// Own subnet (not the kit default), so the test never collides with a demo on the same machine.
const SUBNET = '10.213.151.0/28';
const PROXY_IP = '10.213.151.10';
const OTHER_IP = '10.213.151.11';
// Documentation addresses (RFC 5737): public, so TIX's proxy never treats them as a trusted hop.
const VISITOR = '203.0.113.7';
const FORGED = '198.51.100.66';
const SPOOF_HOST = '198.51.100.9';
const SPOOF_OTHER = '198.51.100.23';

const log = (msg) => console.log(`[e2e-tunnel] ${msg}`);
const failures = [];
function check(name, ok, detail = '') {
  log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

function run(cmd, args, opts = {}) {
  const { allowFail, capture, ...rest } = opts;
  const r = spawnSync(cmd, args, {
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    ...rest,
  });
  if (r.status !== 0 && !allowFail) {
    if (capture) process.stderr.write(r.stderr ?? '');
    throw new Error(`${cmd} ${args.slice(0, 8).join(' ')} failed (exit ${r.status ?? r.signal})`);
  }
  return capture ? `${r.stdout ?? ''}${r.stderr ?? ''}` : (r.status ?? 1);
}

/** Runs fetches inside a throwaway container on the tunnel network; returns the parsed results. */
function fetchFrom(ip, requests) {
  const script = `
const reqs = ${JSON.stringify(requests)};
const out = [];
for (const r of reqs) {
  try {
    const res = await fetch('http://caddy:80' + r.path, { method: r.method ?? 'GET', headers: r.headers, body: r.body, redirect: 'manual' });
    const body = await res.text();
    out.push({ status: res.status, headers: Object.fromEntries(res.headers), cookies: res.headers.getSetCookie(), body: body.slice(0, 300) });
  } catch (e) { out.push({ error: String(e) }); }
}
console.log('RESULT' + JSON.stringify(out));`;
  const text = run(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      `${PROJECT}_tunnel`,
      '--ip',
      ip,
      '--entrypoint',
      'node',
      IMAGE,
      '--input-type=module',
      '-e',
      script,
    ],
    { capture: true },
  );
  const line = text.split(/\r?\n/).find((l) => l.startsWith('RESULT'));
  if (!line) throw new Error(`no result from the container on ${ip}:\n${text}`);
  return JSON.parse(line.slice('RESULT'.length));
}

const cspReport = (headers) => ({
  path: '/api/csp-report',
  method: 'POST',
  headers: { 'content-type': 'application/csp-report', ...headers },
  body: JSON.stringify({ 'csp-report': { 'document-uri': 'https://demo.example.org/' } }),
});

async function main() {
  const dir = mkdtempSync(join(tmpdir(), `${PROJECT}-`));
  const base = [
    'compose',
    '-p',
    PROJECT,
    '--project-directory',
    dir,
    '--env-file',
    join(dir, '.env'),
  ];
  const compose = (args, opts = {}) => run('docker', [...base, ...args], { cwd: dir, ...opts });
  let started = false;

  try {
    if (process.env.E2E_SKIP_BUILD === '1') log(`E2E_SKIP_BUILD=1: reusing ${IMAGE}`);
    else {
      log(`building ${IMAGE}`);
      run('docker', ['build', '-t', IMAGE, '-f', 'docker/Dockerfile', '.'], { cwd: root });
    }

    run(
      'node',
      [join(root, 'scripts/release/deploy-bundle.mjs'), '0.0.0-alpha.1', dir, '--owner', 'e2e'],
      { stdio: 'ignore' },
    );
    copyFileSync(
      join(dir, 'tix-deploy-0.0.0-alpha.1', 'docker-compose.yml'),
      join(dir, 'docker-compose.yml'),
    );
    for (const f of [
      'docker-compose.override.yml',
      'docker-compose.tunnel.yml',
      'Caddyfile',
      'Caddyfile.tunnel',
    ]) {
      copyFileSync(join(root, 'docker/demo', f), join(dir, f));
    }
    // The commented tunnel lines of env.demo.example are switched on exactly as DEMO.md says.
    const overrides = {
      DEMO_DOMAIN: 'demo.example.org',
      APP_URL: 'https://demo.example.org',
      POSTGRES_PASSWORD: randomBytes(24).toString('hex'),
      APP_ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
      TIX_VERSION: 'next',
      COMPOSE_PROJECT_NAME: PROJECT,
      TIX_DEMO_ADMIN_PASSWORD: `Demo-${randomBytes(6).toString('hex')}-Pw1`,
      HTTP_PORT: `127.0.0.1:${PORT + 1}`,
      MAILPIT_UI_PORT: String(PORT + 2),
      TIX_WEB_PROCESSES: '1',
      // + the test image (docker-compose.e2e.yml).
      COMPOSE_FILE:
        'docker-compose.yml:docker-compose.override.yml:docker-compose.tunnel.yml:docker-compose.e2e.yml',
      // Linux uses ':' anyway; Windows (a developer machine) would expect ';'.
      COMPOSE_PATH_SEPARATOR: ':',
      // cloudflared is started separately below (a dummy token cannot connect).
      COMPOSE_PROFILES: '',
      TUNNEL_TOKEN: 'not-a-real-token',
      DEMO_LOCAL_PORT: String(PORT),
      DEMO_TUNNEL_SUBNET: SUBNET,
      DEMO_TUNNEL_PROXY_IP: PROXY_IP,
      DEMO_TUNNEL_TRUSTED: `${PROXY_IP}/32`,
    };
    const seen = new Set();
    const lines = readFileSync(join(root, 'docker/demo/env.demo.example'), 'utf8')
      .split(/\r?\n/)
      .map((line) => {
        const m = /^#?\s*([A-Z0-9_]+)=/.exec(line);
        if (m && m[1] in overrides && !seen.has(m[1])) {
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
      `services:\n  tix:\n    image: ${IMAGE}\n    pull_policy: never\n`,
    );

    // COMPOSE_FILE from .env decides the files: Caddy must publish its loopback port only.
    const config = JSON.parse(compose(['config', '--format', 'json'], { capture: true }));
    const caddyPorts = (config.services.caddy.ports ?? []).map(
      (p) => `${p.host_ip ?? ''}:${p.published}:${p.target}`,
    );
    check(
      'Caddy publishes only the loopback port',
      caddyPorts.length === 1 && caddyPorts[0] === `127.0.0.1:${PORT}:80`,
      caddyPorts.join(', '),
    );
    check(
      'demo mode is on in the effective configuration',
      config.services.tix.environment?.TIX_DEMO_MODE === '1',
    );
    check('cloudflared stays off without its profile', !('cloudflared' in config.services));

    started = true;
    log('starting the stack (tunnel mode)');
    compose(['up', '-d', '--wait', '--wait-timeout', '600']);

    log(`requests as cloudflared (${PROXY_IP})`);
    const trusted = fetchFrom(PROXY_IP, [
      {
        path: '/',
        headers: {
          host: 'demo.example.org',
          'cf-connecting-ip': VISITOR,
          'x-forwarded-for': `${FORGED}, ${VISITOR}`,
          'x-forwarded-proto': 'https',
        },
      },
      {
        path: '/admin/login',
        headers: { host: 'demo.example.org', 'cf-connecting-ip': VISITOR },
      },
      cspReport({ host: 'demo.example.org', 'cf-connecting-ip': VISITOR }),
    ]);
    const [home, login, report] = trusted;
    check('shop answers through Caddy', home.status === 200, `status ${home.status ?? home.error}`);
    check('X-Robots-Tag noindex', /noindex/.test(home.headers?.['x-robots-tag'] ?? ''));
    check(
      'https CSP (upgrade-insecure-requests)',
      /upgrade-insecure-requests/.test(home.headers?.['content-security-policy'] ?? ''),
    );
    const cookies = [...(home.cookies ?? []), ...(login.cookies ?? [])];
    check(
      'cookies are Secure',
      cookies.length > 0 && cookies.every((c) => /;\s*secure/i.test(c)),
      cookies.map((c) => c.split(';')[0].split('=')[0]).join(', ') || 'no cookies',
    );
    check('CSP report accepted', report.status === 204, `status ${report.status ?? report.error}`);

    log('requests with forged headers from untrusted sources');
    // Host: through the loopback port (Docker's port forwarding, not the cloudflared address).
    const res = await fetch(`http://127.0.0.1:${PORT}/api/csp-report`, {
      method: 'POST',
      headers: {
        'content-type': 'application/csp-report',
        'cf-connecting-ip': SPOOF_HOST,
        'x-forwarded-for': SPOOF_HOST,
        'x-real-ip': SPOOF_HOST,
      },
      body: JSON.stringify({ 'csp-report': {} }),
    });
    check('loopback port answers', res.status === 204, `status ${res.status}`);
    // Another container on the tunnel network.
    const [other] = fetchFrom(OTHER_IP, [
      cspReport({ 'cf-connecting-ip': SPOOF_OTHER, 'x-forwarded-for': SPOOF_OTHER }),
    ]);
    check(
      'other container answered',
      other.status === 204,
      `status ${other.status ?? other.error}`,
    );

    const keys = compose(
      ['exec', '-T', 'redis', 'redis-cli', '--scan', '--pattern', '*rl:csp-report:*'],
      { capture: true },
    )
      .split(/\r?\n/)
      .filter(Boolean);
    const ips = keys.map((k) => k.slice(k.indexOf('rl:csp-report:') + 'rl:csp-report:'.length));
    log(`rate-limit subjects seen by TIX: ${ips.join(', ')}`);
    check('visitor address from CF-Connecting-IP is used', ips.includes(VISITOR));
    check('forged X-Forwarded-For prefix is ignored', !ips.includes(FORGED));
    check('spoofed headers via the loopback port are ignored', !ips.includes(SPOOF_HOST));
    check('spoofed headers from another container are ignored', !ips.includes(SPOOF_OTHER));

    log('reset page while the application is down');
    compose(['stop', 'tix']);
    const [down] = fetchFrom(PROXY_IP, [{ path: '/', headers: { 'cf-connecting-ip': VISITOR } }]);
    check(
      '503 "being reset" with Retry-After',
      down.status === 503 &&
        down.headers?.['retry-after'] === '60' &&
        /being reset/.test(down.body ?? ''),
      `status ${down.status ?? down.error}`,
    );
    compose(['start', 'tix']);

    log('cloudflared image with a dummy token');
    compose(['--profile', 'cloudflared', 'up', '-d', '--no-deps', 'cloudflared']);
    let cfLogs = '';
    for (let i = 0; i < 20 && !/token/i.test(cfLogs); i++) {
      spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']);
      cfLogs = compose(['logs', '--no-color', 'cloudflared'], { capture: true, allowFail: true });
    }
    check(
      'cloudflared starts and refuses the dummy token',
      /token/i.test(cfLogs),
      cfLogs
        .split(/\r?\n/)
        .filter((l) => /token/i.test(l))
        .slice(-1)[0]
        ?.trim() ?? 'no output',
    );
    // The configured address (the container exits and restarts with a dummy token, so it may
    // hold no live address at this moment).
    const ip = run(
      'docker',
      [
        'inspect',
        '--format',
        `{{(index .NetworkSettings.Networks "${PROJECT}_tunnel").IPAMConfig.IPv4Address}}`,
        `${PROJECT}-cloudflared-1`,
      ],
      { capture: true, allowFail: true },
    ).trim();
    check('cloudflared uses its fixed address', ip === PROXY_IP, ip);

    return failures.length === 0 ? 0 : 1;
  } finally {
    if (failures.length) log(`failed: ${failures.join('; ')}`);
    if (started && process.env.E2E_KEEP === '1') {
      log(`E2E_KEEP=1: stack left running (files in ${dir})`);
      log(
        `stop with: docker ${base.map((a) => JSON.stringify(a)).join(' ')} --profile cloudflared down -v`,
      );
    } else {
      if (started) {
        log('tearing down');
        compose(['--profile', 'cloudflared', 'down', '-v', '--remove-orphans'], {
          allowFail: true,
        });
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`[e2e-tunnel] ${err instanceof Error ? err.stack : err}`);
    process.exit(1);
  },
);
