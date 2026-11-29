// Abstract artwork for the screenshot demo (logo, favicon, event covers). Drawn as SVG and
// rasterised with the Playwright browser, so no font or image tooling is needed. Deterministic:
// the same code always produces the same pictures.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 1600;
const H = 900;

/** Small seeded PRNG (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n) => Math.round(n * 10) / 10;

function stars(rand, count, { minY = 0, maxY = H, maxR = 2.2 } = {}) {
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const x = rand() * W;
    const y = minY + rand() * (maxY - minY);
    const r = 0.5 + rand() ** 3 * maxR;
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff" opacity="${f(0.35 + rand() * 0.65)}"/>`;
  }
  return out;
}

/** Sine wave band from x=0 to W, filled down to the bottom. */
function wave(y, amp, length, phase, color, opacity = 1) {
  let d = `M0 ${H} L0 ${f(y)}`;
  for (let x = 0; x <= W; x += 20) {
    d += ` L${x} ${f(y + Math.sin((x / length) * Math.PI * 2 + phase) * amp)}`;
  }
  d += ` L${W} ${H} Z`;
  return `<path d="${d}" fill="${color}" opacity="${opacity}"/>`;
}

function starcatchers() {
  const rand = rng(7);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="sky" cx="70%" cy="40%" r="90%">
      <stop offset="0" stop-color="#3b1a78"/><stop offset="0.45" stop-color="#1b1550"/><stop offset="1" stop-color="#070a1f"/>
    </radialGradient>
    <linearGradient id="planet" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fcd34d"/><stop offset="0.45" stop-color="#f472b6"/><stop offset="1" stop-color="#6d28d9"/>
    </linearGradient>
    <radialGradient id="shade" cx="35%" cy="30%" r="75%">
      <stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#0b0620" stop-opacity="0.75"/>
    </radialGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#f0abfc" stop-opacity="0.55"/><stop offset="1" stop-color="#f0abfc" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="comet" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0.95"/>
    </linearGradient>
    <filter id="blur"><feGaussianBlur stdDeviation="6"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  ${stars(rand, 420)}
  <circle cx="1080" cy="380" r="360" fill="url(#glow)"/>
  <g transform="rotate(-16 1080 380)">
    <ellipse cx="1080" cy="380" rx="420" ry="92" fill="none" stroke="#fde68a" stroke-opacity="0.35" stroke-width="26"/>
  </g>
  <circle cx="1080" cy="380" r="210" fill="url(#planet)"/>
  <circle cx="1080" cy="380" r="210" fill="url(#shade)"/>
  <path d="M 880 330 Q 1080 290 1282 345" stroke="#fff" stroke-opacity="0.18" stroke-width="16" fill="none"/>
  <path d="M 872 410 Q 1080 380 1288 425" stroke="#fff" stroke-opacity="0.12" stroke-width="22" fill="none"/>
  <g transform="rotate(-16 1080 380)">
    <path d="M 660 380 A 420 92 0 0 0 1500 380" fill="none" stroke="#fde68a" stroke-opacity="0.9" stroke-width="10"/>
    <path d="M 690 380 A 390 80 0 0 0 1470 380" fill="none" stroke="#f9a8d4" stroke-opacity="0.6" stroke-width="5"/>
  </g>
  <circle cx="560" cy="250" r="46" fill="#c4b5fd"/>
  <circle cx="545" cy="238" r="46" fill="#1b1550" opacity="0.55"/>
  <ellipse cx="800" cy="560" rx="760" ry="250" fill="none" stroke="#a5b4fc" stroke-opacity="0.18" stroke-width="2"/>
  <ellipse cx="800" cy="560" rx="620" ry="190" fill="none" stroke="#a5b4fc" stroke-opacity="0.14" stroke-width="2"/>
  <g transform="rotate(24 300 120)">
    <rect x="80" y="118" width="260" height="4" rx="2" fill="url(#comet)"/>
    <circle cx="340" cy="120" r="5" fill="#fff"/>
    <circle cx="340" cy="120" r="14" fill="#fff" opacity="0.35" filter="url(#blur)"/>
  </g>
  ${[
    [210, 640],
    [1420, 760],
    [690, 120],
    [1480, 140],
  ]
    .map(
      ([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="3" fill="#fff"/><circle cx="${x}" cy="${y}" r="16" fill="#e9d5ff" opacity="0.5" filter="url(#blur)"/>`,
    )
    .join('')}
  ${wave(800, 18, 900, 1, '#0b0f2b', 0.9)}
  ${wave(830, 14, 600, 2.4, '#060818', 1)}
</svg>`;
}

function jazz() {
  const rand = rng(11);
  let bokeh = '';
  for (let i = 0; i < 26; i += 1) {
    const x = rand() * W;
    const y = 80 + rand() * 420;
    bokeh += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(8 + rand() * 34)}" fill="${rand() < 0.5 ? '#fde68a' : '#fbcfe8'}" opacity="${f(0.08 + rand() * 0.2)}"/>`;
  }
  let stripes = '';
  for (let i = 0; i < 7; i += 1) {
    stripes += `<rect x="0" y="${470 + i * 26 + i * i * 2}" width="${W}" height="${6 + i * 2}" fill="#000"/>`;
  }
  let reflections = '';
  for (let i = 0; i < 16; i += 1) {
    const y = 640 + i * 16;
    const w = 420 - i * 18 + rand() * 60;
    reflections += `<rect x="${f(800 - w / 2 + (rand() - 0.5) * 40)}" y="${y}" width="${f(w)}" height="5" rx="2.5" fill="#fdba74" opacity="${f(0.75 - i * 0.04)}"/>`;
  }
  const crane = (x, flip) =>
    `<g transform="translate(${x} 0) scale(${flip ? -1 : 1} 1)" fill="#1a0b2e">
      <rect x="0" y="300" width="18" height="330"/>
      <path d="M-10 630 L28 630 L9 600 Z"/>
      <rect x="-60" y="300" width="330" height="14"/>
      <path d="M9 300 L9 240 L120 300 Z" fill="none" stroke="#1a0b2e" stroke-width="6"/>
      <rect x="200" y="314" width="3" height="150"/>
      <rect x="186" y="462" width="30" height="20"/>
    </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2e1065"/><stop offset="0.35" stop-color="#9d174d"/><stop offset="0.62" stop-color="#f97316"/><stop offset="0.7" stop-color="#fdba74"/>
    </linearGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fef3c7"/><stop offset="1" stop-color="#fb923c"/>
    </linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4c1d95"/><stop offset="1" stop-color="#1e0b3a"/>
    </linearGradient>
    <mask id="cut"><rect width="${W}" height="${H}" fill="#fff"/>${stripes}</mask>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  ${bokeh}
  <circle cx="800" cy="560" r="230" fill="url(#sun)" mask="url(#cut)"/>
  <rect x="0" y="628" width="${W}" height="${H - 628}" fill="url(#sea)"/>
  ${reflections}
  ${crane(150, false)}
  ${crane(1450, true)}
  <path d="M0 630 L${W} 630" stroke="#1a0b2e" stroke-width="8"/>
  <g fill="#1a0b2e">
    <rect x="420" y="560" width="160" height="70"/><rect x="440" y="540" width="40" height="20"/>
    <rect x="1040" y="575" width="220" height="55"/><rect x="1100" y="548" width="60" height="27"/>
  </g>
  <g fill="#fde68a" opacity="0.9">
    <rect x="452" y="580" width="10" height="10"/><rect x="480" y="580" width="10" height="10"/><rect x="530" y="595" width="10" height="10"/>
    <rect x="1070" y="590" width="10" height="10"/><rect x="1120" y="590" width="10" height="10"/><rect x="1200" y="600" width="10" height="10"/>
  </g>
</svg>`;
}

function neon() {
  let grid = '';
  const horizon = 520;
  for (let i = -24; i <= 24; i += 1) {
    grid += `<line x1="${800 + i * 22}" y1="${horizon}" x2="${800 + i * 190}" y2="${H}" stroke="#ff2bd6" stroke-width="2" opacity="0.7"/>`;
  }
  for (let i = 1; i <= 12; i += 1) {
    const y = horizon + (H - horizon) * (i / 12) ** 2;
    grid += `<line x1="0" y1="${f(y)}" x2="${W}" y2="${f(y)}" stroke="#ff2bd6" stroke-width="2" opacity="${f(0.35 + i * 0.05)}"/>`;
  }
  let sunStripes = '';
  for (let i = 0; i < 6; i += 1) {
    sunStripes += `<rect x="0" y="${380 + i * 24}" width="${W}" height="${5 + i * 3}" fill="#000"/>`;
  }
  const rand = rng(3);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#05010f"/><stop offset="0.55" stop-color="#1a0536"/><stop offset="0.58" stop-color="#05010f"/>
    </linearGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fde047"/><stop offset="0.5" stop-color="#fb7185"/><stop offset="1" stop-color="#c026d3"/>
    </linearGradient>
    <mask id="cut"><rect width="${W}" height="${H}" fill="#fff"/>${sunStripes}</mask>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="40"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${stars(rand, 160, { maxY: 480, maxR: 1.6 })}
  <circle cx="800" cy="400" r="260" fill="#c026d3" opacity="0.35" filter="url(#soft)"/>
  <circle cx="800" cy="400" r="200" fill="url(#sun)" mask="url(#cut)"/>
  <rect x="0" y="${horizon - 4}" width="${W}" height="8" fill="#22d3ee" filter="url(#glow)"/>
  <g filter="url(#glow)">${grid}</g>
  <g fill="none" stroke-width="5" filter="url(#glow)">
    <path d="M0 250 C 260 180, 420 330, 700 240 S 1180 150, 1600 260" stroke="#22d3ee" opacity="0.85"/>
    <path d="M0 300 C 300 230, 480 380, 760 290 S 1220 210, 1600 310" stroke="#a78bfa" opacity="0.6"/>
  </g>
  <g filter="url(#glow)" stroke-linecap="round">
    <line x1="1290" y1="150" x2="1290" y2="${horizon}" stroke="#f0abfc" stroke-width="8"/>
    <rect x="1262" y="120" width="56" height="40" rx="8" fill="none" stroke="#fde047" stroke-width="6"/>
    <path d="M1318 140 L1600 90 L1600 190 Z" fill="#fde047" opacity="0.18"/>
  </g>
</svg>`;
}

function captainGull() {
  const cloud = (x, y, s) =>
    `<g transform="translate(${x} ${y}) scale(${s})" fill="#fff"><ellipse cx="0" cy="0" rx="90" ry="40"/><ellipse cx="60" cy="-25" rx="70" ry="50"/><ellipse cx="130" cy="0" rx="80" ry="38"/></g>`;
  const gull = (x, y, s) =>
    `<path transform="translate(${x} ${y}) scale(${s})" d="M-30 0 Q -15 -18 0 0 Q 15 -18 30 0" fill="none" stroke="#1e3a5f" stroke-width="5" stroke-linecap="round"/>`;
  let stripes = '';
  for (let i = 0; i < 4; i += 1) {
    const y = 330 + i * 70;
    const t = (y - 300) / 300;
    const half = 34 + t * 26;
    stripes += `<path d="M ${f(1220 - half)} ${y} L ${f(1220 + half)} ${y} L ${f(1220 + half + 4)} ${y + 35} L ${f(1220 - half - 4)} ${y + 35} Z" fill="#dc2626"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#e0f2fe"/>
    </linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fef08a" stop-opacity="0.85"/><stop offset="1" stop-color="#fef08a" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <circle cx="260" cy="190" r="90" fill="#fde047"/>
  <circle cx="260" cy="190" r="130" fill="#fde047" opacity="0.25"/>
  ${cloud(520, 160, 1)}
  ${cloud(880, 250, 0.7)}
  ${cloud(140, 420, 0.6)}
  <path d="M1250 255 L1600 160 L1600 330 Z" fill="url(#beam)"/>
  <path d="M1150 610 Q 1220 560 1330 600 L 1400 680 L 1080 680 Z" fill="#78716c"/>
  <path d="M 1186 300 L 1254 300 L 1280 610 L 1160 610 Z" fill="#fff"/>
  ${stripes}
  <rect x="1176" y="250" width="88" height="52" rx="6" fill="#1e3a5f"/>
  <rect x="1190" y="258" width="60" height="38" rx="4" fill="#fde047"/>
  <path d="M1170 252 L1220 212 L1270 252 Z" fill="#dc2626"/>
  ${gull(700, 330, 1.2)}
  ${gull(780, 300, 0.9)}
  ${gull(950, 380, 1.1)}
  ${wave(640, 16, 520, 0, '#7dd3fc', 1)}
  ${wave(690, 18, 430, 1.3, '#0ea5e9', 1)}
  ${wave(750, 20, 380, 2.6, '#0284c7', 1)}
  ${wave(820, 16, 300, 0.7, '#075985', 1)}
  <g transform="translate(470 700) rotate(-6)">
    <path d="M -110 0 L 110 0 L 80 50 L -80 50 Z" fill="#b45309"/>
    <rect x="-4" y="-170" width="8" height="170" fill="#78350f"/>
    <path d="M 6 -165 L 100 -40 L 6 -40 Z" fill="#fff"/>
    <path d="M -6 -150 L -80 -40 L -6 -40 Z" fill="#fde68a"/>
    <path d="M 4 -170 L 50 -160 L 4 -150 Z" fill="#dc2626"/>
  </g>
</svg>`;
}

/** Leaf + wave mark (white on the brand colour). */
const MARK = `<path d="M 0 -34 C 26 -24 30 6 0 30 C -30 6 -26 -24 0 -34 Z" fill="#ffffff"/>
  <path d="M 0 -26 L 0 24" stroke="#0f766e" stroke-width="3" stroke-linecap="round"/>
  <path d="M 0 -6 L 11 -16 M 0 6 L -11 -4 M 0 14 L 10 6" stroke="#0f766e" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M -40 42 Q -27 32 -14 42 T 12 42 T 38 42" fill="none" stroke="#99f6e4" stroke-width="5" stroke-linecap="round"/>`;

function logo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="680" height="160" viewBox="0 0 680 160">
  <rect x="0" y="0" width="680" height="160" rx="40" fill="#0f766e"/>
  <g transform="translate(82 74)">${MARK}</g>
  <text x="150" y="98" font-family="'Segoe UI', 'Helvetica Neue', Arial, sans-serif" font-size="62" textLength="460" lengthAdjust="spacingAndGlyphs"><tspan font-weight="700" fill="#ffffff">Lindenhafen</tspan><tspan font-weight="300" fill="#99f6e4" dx="14">Live</tspan></text>
</svg>`;
}

function favicon() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="56" fill="#0f766e"/>
  <g transform="translate(128 118) scale(2)">${MARK}</g>
</svg>`;
}

export const COVERS = {
  starcatchers,
  jazz,
  neon,
  'captain-gull': captainGull,
};

/**
 * Renders logo.png, favicon.png and cover-<name>.jpg into `dir` with a Playwright browser.
 * Returns the file paths by key.
 */
export async function renderArtwork(browser, dir) {
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const shoot = async (svg, width, height, file, transparent) => {
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`,
    );
    const path = join(dir, file);
    await page.locator('svg').screenshot({
      path,
      omitBackground: transparent,
      ...(file.endsWith('.jpg') ? { type: 'jpeg', quality: 90 } : {}),
    });
    return path;
  };
  const files = {
    logo: await shoot(logo(), 680, 160, 'logo.png', true),
    favicon: await shoot(favicon(), 256, 256, 'favicon.png', true),
    covers: {},
  };
  for (const [name, draw] of Object.entries(COVERS)) {
    files.covers[name] = await shoot(draw(), W, H, `cover-${name}.jpg`, false);
  }
  writeFileSync(join(dir, 'artwork.json'), JSON.stringify(files, null, 2));
  await page.close();
  return files;
}
