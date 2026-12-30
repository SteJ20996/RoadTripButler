// The picture a chat shows with the short link to a trip: the way as a sketch under the name of the site. The server draws it from
// the places of the trip alone. There is no map under it, no words and nothing a visitor could have written or drawn.
// A free account gets ten milliseconds of a processor for a request, so it is a PNG of one byte a point, with few colours
// and no larger than it has to be: packing half a million points takes most of that time.
import { BAND } from './preview_band.js';
export const W = 1000, H = 525;
const PAD = 66, STEPS = 8; // STEPS: shades between two colours along an edge
const NAVY = [23, 63, 138], WHITE = [255, 255, 255], GROUND = [231, 238, 247];
const LINES = ['#38bdf8', '#818cf8', '#a855f7', '#06b6d4', '#6366f1', '#c084fc', '#0ea5e9', '#8b5cf6', '#2563eb', '#7c3aed'].map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))); // the days, as on the map
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
// The colours: the band from blue to white, the ground to white, then white to each colour of a line, and to the blue of the stops.
const AT_GROUND = BAND.shades, AT_INK = AT_GROUND + STEPS, INKS = [...LINES, NAVY];
const PALETTE = Uint8Array.from([
  ...Array.from({ length: BAND.shades }, (_, i) => mix(NAVY, WHITE, i / (BAND.shades - 1))),
  ...Array.from({ length: STEPS }, (_, i) => mix(GROUND, WHITE, i / (STEPS - 1))),
  ...INKS.flatMap(c => Array.from({ length: STEPS }, (_, i) => mix(WHITE, c, i / (STEPS - 1)))),
].flat());
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n; });
const crc = bytes => { let c = -1; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
async function through(bytes, { writable, readable }) {
  const to = writable.getWriter();
  to.write(bytes).catch(() => {}); // whatever goes wrong shows on the other side
  to.close().catch(() => {});
  return new Uint8Array(await new Response(readable).arrayBuffer());
}
function chunk(kind, data) {
  const out = new Uint8Array(data.length + 12), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc(out.subarray(4, data.length + 8)));
  return out;
}
let band; // unpacked once, for as long as the server keeps this script

// stops: [latitude, longitude] in the order of the trip; `sea` marks one that is reached by ship or plane.
export async function picture(stops) {
  band ||= await through(Uint8Array.from(atob(BAND.data), c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  const row = W + 1, px = new Uint8Array(row * H); // each row begins with a zero: no filter
  for (let y = 0; y < H; y++) if (y < BAND.high) px.set(band.subarray(y * W, (y + 1) * W), y * row + 1); else px.fill(AT_GROUND, y * row + 1, (y + 1) * row);
  // On the map: Mercator, and a trip across the date line in one piece.
  const up = lat => -Math.log(Math.tan((45 + lat / 2) * Math.PI / 180)) * 180 / Math.PI;
  let east = stops[0].at[1];
  const flat = stops.map(({ at: [lat, lon] }) => [east = lon + 360 * Math.round((east - lon) / 360), up(lat)]);
  const range = k => { let lo = Infinity, hi = -Infinity; for (const p of flat) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); } return [lo, hi]; };
  const [x0, x1] = range(0), [y0, y1] = range(1), top = BAND.high + PAD - 12, k = Math.min((W - 2 * PAD) / (x1 - x0 || 1e-6), (H - PAD - top + 12) / (y1 - y0 || 1e-6));
  const pts = flat.map(([x, y]) => [W / 2 + (x - (x0 + x1) / 2) * k, (top + H - PAD + 12) / 2 + (y - (y0 + y1) / 2) * k]);
  // One point of a colour that begins at `first`; `edge` tells how far inside it lies: 0 at the edge, 1 a point further in.
  const last = STEPS - 1;
  const put = (x, y, first, edge) => {
    if (x < 0 || x >= W || y < BAND.high || y >= H) return;
    const i = y * row + 1 + x, shade = first + (edge >= 1 ? last : edge * last + .5 | 0);
    if (px[i] < shade || first > AT_GROUND && px[i] > first + last) px[i] = shade; // never lighter than it was in the same colour
  };
  const disc = ([cx, cy], r, first, out) => { // out: from the colour back to white
    const far = r + .5;
    for (let y = Math.ceil(cy - far); y < cy + far; y++) {
      const half = Math.sqrt(far * far - (y - cy) * (y - cy));
      for (let x = Math.ceil(cx - half); x < cx + half; x++) {
        const d = far - Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
        if (!out) put(x, y, first, d); else if (d >= 1) px[y * row + 1 + x] = first; else px[y * row + 1 + x] = first + ((1 - d) * last + .5 | 0);
      }
    }
  };
  // Along the longer of its two directions, step by step, as wide as it is there.
  const line = (a, b, r, first, dashed) => {
    const flatter = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]), m = flatter ? 0 : 1, n = 1 - m, long = b[m] - a[m];
    if (Math.abs(long) < .5) return;
    const slope = (b[n] - a[n]) / long, stretch = Math.sqrt(1 + slope * slope), reach = (r + .5) * stretch, to = Math.max(a[m], b[m]);
    for (let u = Math.ceil(Math.min(a[m], b[m])); u <= to; u++) {
      const mid = a[n] + (u - a[m]) * slope;
      for (let v = Math.ceil(mid - reach); v < mid + reach; v++) {
        if (dashed && Math.abs(u - a[m] + (v - a[n]) * slope) / stretch % 22 > 12) continue;
        const d = r + .5 - Math.abs(v - mid) / stretch; if (flatter) put(u, v, first, d); else put(v, u, first, d);
      }
    }
  };
  const many = pts.length > 60, ink = AT_INK + LINES.length * STEPS;
  if (!many) for (let i = 1; i < pts.length; i++) if (!stops[i].sea) line(pts[i - 1], pts[i], 7, AT_GROUND); // the white beside the lines
  for (let i = 1; i < pts.length; i++) line(pts[i - 1], pts[i], many ? 2 : 4, AT_INK + (i - 1) % LINES.length * STEPS, stops[i].sea);
  for (const p of pts.slice(1)) { disc(p, many ? 5 : 9.5, ink); disc(p, many ? 3 : 5.5, ink, true); }
  disc(pts[0], many ? 11 : 15, ink);
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, W); view.setUint32(4, H); head[8] = 8; head[9] = 3;
  const packed = await through(px, new CompressionStream('deflate')); // with the wrapping a PNG asks for
  return new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('PLTE', PALETTE), chunk('IDAT', packed), chunk('IEND', new Uint8Array())], { type: 'image/png' });
}
