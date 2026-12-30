// The blue band on top of the picture that src/preview.js draws for a shared trip: the mark and the name of the site.
//   NODE_PATH=$(npm root -g) node tools/preview_band.mjs      only when the look is changed; writes src/preview_band.js
// The server has neither a browser nor fonts, so the band is drawn once here and kept as shades from the blue of the sign to white.
import { createRequire } from 'node:module';
import { deflateRawSync, inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { SIGN, mark } from './logo.mjs';
const WIDE = 1000, HIGH = 98, SHADES = 32;
const read = p => readFileSync(new URL(`../${p}`, import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const font = `@font-face { font-family: Overpass; font-weight: 100 900; src: url(data:font/woff2;base64,${read('vendor/overpass/overpass-latin-wght-normal.woff2').toString('base64')}); }`;
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: WIDE, height: HIGH } });
await page.setContent(`<style>${font} * { margin: 0; } body { box-sizing: border-box; height: ${HIGH}px; padding: 0 34px; display: flex; align-items: center; background: ${SIGN}; color: #fff; font: 700 32px Overpass; } svg { height: 64px; margin-inline-end: 13px; } span { margin-inline-start: auto; font: 600 24px Overpass; }</style>
<svg viewBox="11 3 42 58">${mark}</svg>RoadTrip Butler<span>roadtripbutler.com</span>`);
await page.evaluate(() => document.fonts.ready);
const png = await page.screenshot();
await browser.close();
// The picture, unpacked: only the red of each point is needed, because all of them lie between the blue and white.
const parts = [];
for (let at = 8; at < png.length;) { const n = png.readUInt32BE(at); if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + n)); at += n + 12; }
const by = png[25] === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(parts)), row = WIDE * by, out = Buffer.alloc(WIDE * HIGH), low = parseInt(SIGN.slice(1, 3), 16);
const last = new Uint8Array(row + by), now = new Uint8Array(row + by);
for (let y = 0; y < HIGH; y++) {
  const kind = raw[y * (row + 1)];
  for (let i = 0; i < row; i++) {
    const a = now[i], b = last[i + by], c = last[i], p = a + b - c, [pa, pb, pc] = [a, b, c].map(v => Math.abs(p - v));
    now[i + by] = raw[y * (row + 1) + 1 + i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind];
  }
  for (let x = 0; x < WIDE; x++) out[y * WIDE + x] = Math.round((now[(x + 1) * by] - low) / (255 - low) * (SHADES - 1));
  last.set(now);
}
writeFileSync(new URL('../src/preview_band.js', import.meta.url), `// Made by tools/preview_band.mjs.\nexport const BAND = { wide: ${WIDE}, high: ${HIGH}, shades: ${SHADES}, data: '${deflateRawSync(out, { level: 9 }).toString('base64')}' };\n`);
