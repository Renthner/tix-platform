// Renders the promo images docs/img/promo-reddit.png (1600x900) and docs/img/social-preview.png
// (1280x640) from the documentation screenshots (docs/img/*.webp). Needs no running stack:
//
//   node scripts/screenshots/promo.mjs
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const IMG = join(root, 'docs/img');
const FONTS = join(root, 'packages/core/assets/fonts');
const sharp = createRequire(join(root, 'packages/core/package.json'))('sharp');

const uri = (file, mime) => `data:${mime};base64,${readFileSync(file).toString('base64')}`;
const shot = (name) => uri(join(IMG, `${name}.webp`), 'image/webp');
const font = (file) => uri(join(FONTS, file), 'font/ttf');

const LOGO = `<svg viewBox="0 0 48 48" width="1em" height="1em" aria-hidden="true"><path d="M6 12a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v7a5 5 0 0 0 0 10v7a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4v-7a5 5 0 0 0 0-10z" fill="#fff"/><path d="M17 16h14a2 2 0 0 1 2 2v3H15v-3a2 2 0 0 1 2-2zm-2 8h18v6a2 2 0 0 1-2 2H17a2 2 0 0 1-2-2z" fill="#0f766e"/></svg>`;

/** Browser-like frame around a screenshot; `h` crops from the top. */
const browserFrame = (name, s) => `
  <div class="frame browser" style="left:${s.x}px;top:${s.y}px;width:${s.w}px;transform:rotate(${s.r ?? 0}deg);z-index:${s.z}">
    <div class="bar"><i></i><i></i><i></i></div>
    <div class="shot" style="height:${s.h}px;background-image:url(${shot(name)})"></div>
  </div>`;

const phoneFrame = (name, s) => `
  <div class="frame phone" style="left:${s.x}px;top:${s.y}px;width:${s.w}px;transform:rotate(${s.r ?? 0}deg);z-index:${s.z}">
    <div class="shot" style="aspect-ratio:540/1200;background-image:url(${shot(name)})"></div>
  </div>`;

const pill = (t) => `<span class="pill">${t}</span>`;

const VARIANTS = {
  'promo-reddit': {
    w: 1600,
    h: 900,
    pad: 80,
    title: 78,
    tagline: 32,
    textW: 600,
    pills: ['Seating plans', 'Waiting room', 'Bank reconciliation', 'Offline scanner app'],
    footer: true,
    collage: [
      ['b', 'shop-dark', { x: 690, y: 62, w: 560, h: 330, r: -3, z: 1 }],
      ['b', 'admin-dashboard', { x: 990, y: 112, w: 540, h: 360, r: 3, z: 2 }],
      ['b', 'shop-seat-selection', { x: 740, y: 280, w: 660, h: 470, r: 0, z: 3 }],
      ['p', 'app-result', { x: 1368, y: 300, w: 190, r: 4, z: 4 }],
    ],
  },
  'social-preview': {
    w: 1280,
    h: 640,
    pad: 60,
    title: 58,
    tagline: 25,
    textW: 480,
    pills: ['AGPL-3.0', 'Beta'],
    footer: false,
    collage: [
      ['b', 'shop-dark', { x: 560, y: 56, w: 420, h: 250, r: -3, z: 1 }],
      ['b', 'shop-seat-selection', { x: 600, y: 200, w: 520, h: 370, r: 0, z: 3 }],
      ['p', 'app-result', { x: 1040, y: 150, w: 150, r: 4, z: 4 }],
    ],
  },
};

function html(v) {
  const items = v.collage.map(([k, n, s]) => (k === 'b' ? browserFrame(n, s) : phoneFrame(n, s)));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Noto;font-weight:400;src:url(${font('NotoSans-Regular.ttf')})}
@font-face{font-family:Noto;font-weight:700;src:url(${font('NotoSans-Bold.ttf')})}
*{box-sizing:border-box;margin:0}
body{width:${v.w}px;height:${v.h}px;overflow:hidden;font-family:Noto,sans-serif;color:#fff;position:relative;
 background:radial-gradient(900px 700px at 85% 15%,#14998c55,transparent 70%),radial-gradient(700px 600px at 0% 100%,#0f766e66,transparent 70%),linear-gradient(135deg,#04302d,#06201f 55%,#041514)}
.text{position:absolute;left:${v.pad}px;top:${v.footer ? 0 : 0}px;bottom:${v.footer ? 70 : 0}px;width:${v.textW}px;display:flex;flex-direction:column;justify-content:center;z-index:5}
.brand{white-space:nowrap;display:flex;align-items:center;gap:${v.title * 0.14}px;font-weight:700;font-size:${v.title}px;line-height:1;letter-spacing:-2px}
.brand .mark{font-size:${v.title * 0.82}px;display:flex;filter:drop-shadow(0 4px 14px #0006)}
.brand b{color:#5eead4;font-weight:700}
.tag{text-wrap:balance;margin-top:${v.title * 0.3}px;font-size:${v.tagline}px;line-height:1.35;color:#d7efec;font-weight:400}
.pills{display:flex;flex-wrap:wrap;gap:${v.tagline * 0.3}px;margin-top:${v.tagline * 1.1}px}
.pill{font-size:${v.tagline * 0.62}px;font-weight:700;padding:${v.tagline * 0.2}px ${v.tagline * 0.5}px;border-radius:99px;background:#ffffff1c;border:1.5px solid #5eead499;color:#e8fffb;white-space:nowrap}
.frame{position:absolute;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 30px 60px -12px #000a,0 8px 20px #0007,0 0 0 1px #ffffff26}
.bar{height:22px;background:#e9edef;display:flex;align-items:center;gap:6px;padding-left:10px}
.bar i{width:9px;height:9px;border-radius:50%;background:#b8c0c4}
.shot{width:100%;background-size:cover;background-position:top left}
.phone{border-radius:26px;border:5px solid #0b0f10;background:#0b0f10}
.phone .shot{border-radius:21px}
.footer{position:absolute;left:0;right:0;bottom:0;height:70px;display:flex;align-items:center;justify-content:space-between;padding:0 ${v.pad}px;background:#02100fcc;border-top:1px solid #ffffff1f;font-size:23px;color:#bfe3de;z-index:6}
.footer b{color:#fff}
</style></head><body>
<div class="text"><div class="brand"><span class="mark">${LOGO}</span><span>TIX <b>Platform</b></span></div>
<div class="tag">Self-hosted ticketing with seating plans, a fair waiting room &amp; an offline check-in app</div>
<div class="pills">${v.pills.map(pill).join('')}</div></div>
${items.join('')}
${v.footer ? '<div class="footer"><span>AGPL-3.0 · Beta · Docker (amd64 + arm64)</span><b>github.com/Renthner/tix-platform</b></div>' : ''}
</body></html>`;
}

const browser = await chromium.launch();
try {
  for (const [name, v] of Object.entries(VARIANTS)) {
    const page = await browser.newPage({
      viewport: { width: v.w, height: v.h },
      deviceScaleFactor: 1,
    });
    await page.setContent(html(v), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ type: 'png' });
    await page.close();
    const file = join(IMG, `${name}.png`);
    await sharp(png).png({ palette: true, quality: 90, effort: 10, colours: 256 }).toFile(file);
    console.log(`${name}.png ${Math.round(statSync(file).size / 1024)} KB`);
  }
} finally {
  await browser.close();
}
