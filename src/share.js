// ===================================================================== the trip as a picture or a PDF, to send to others
// Both are drawn in the browser from what the app already has, so nothing of the trip goes to a server. The way is a drawing without a map under
// it: the terms of the map providers do not cover pictures handed on by anyone, and mainland China asks a permit for maps that are published.

// A QR code of up to 520 bytes (versions 1 to 15, correction level L) as rows of true and false. ISO/IEC 18004.
const QR_FIX = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22], QR_BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6];
function qrCode(text) {
  const bytes = [...new TextEncoder().encode(text)], marks = v => v < 2 ? 0 : Math.floor(v / 7) + 2;
  const room = v => Math.floor(((16 * v + 128) * v + 64 - (marks(v) && (25 * marks(v) - 10) * marks(v) - 55) - (v > 6 ? 36 : 0)) / 8), kept = v => room(v) - QR_FIX[v - 1] * QR_BLOCKS[v - 1];
  const v = QR_FIX.findIndex((_, i) => bytes.length + (i < 9 ? 2 : 3) <= kept(i + 1)) + 1;
  if (!v) return null;
  const bits = [], push = (n, len) => { for (let i = len - 1; i >= 0; i--) bits.push(n >> i & 1); };
  push(4, 4); push(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => push(b, 8));
  push(0, Math.min(4, kept(v) * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xEC; data.length < kept(v); pad ^= 0xEC ^ 0x11) data.push(pad);
  // Reed-Solomon in blocks, the later ones a byte longer, then all of them interleaved.
  const times = (a, b) => { let z = 0; for (let i = 7; i >= 0; i--) z = z << 1 ^ (z >> 7) * 0x11D ^ (b >> i & 1) * a; return z; };
  const fix = QR_FIX[v - 1], many = QR_BLOCKS[v - 1], short = Math.floor(room(v) / many) - fix, longer = room(v) % many;
  const divisor = Array(fix).fill(0); divisor[fix - 1] = 1;
  for (let i = 0, root = 1; i < fix; i++, root = times(root, 2)) for (let j = 0; j < fix; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] || 0);
  const blocks = []; let from = 0;
  for (let i = 0; i < many; i++) {
    const part = data.slice(from, from += short + (i >= many - longer)), rest = Array(fix).fill(0);
    for (const b of part) { const f = b ^ rest.shift(); rest.push(0); divisor.forEach((c, j) => rest[j] ^= times(c, f)); }
    blocks.push({ part, rest });
  }
  const all = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.part.length) all.push(b.part[i]);
  for (let i = 0; i < fix; i++) for (const b of blocks) all.push(b.rest[i]);
  // The fixed signs, then the data in columns of two from the right, up and down.
  const n = 17 + 4 * v, grid = Array.from({ length: n }, () => Array(n).fill(null)), set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) grid[y][x] = !!on; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 < 1); set(i, 6, i % 2 < 1); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y < 5; y++) for (let x = -4; x < 5; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  const count = marks(v), step = count && Math.floor((v * 8 + count * 3 + 5) / (count * 4 - 4)) * 2, spots = count ? [6, ...Array.from({ length: count - 1 }, (_, i) => n - 7 - (count - 2 - i) * step)] : [];
  spots.forEach((cx, i) => spots.forEach((cy, j) => { if ((!i && !j) || (!i && j === count - 1) || (i === count - 1 && !j)) return; for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1); }));
  const format = (to, mask) => {
    let rest = 8 | mask; for (let i = 0; i < 10; i++) rest = rest << 1 ^ (rest >> 9) * 0x537;
    const f = ((8 | mask) << 10 | rest) ^ 0x5412, bit = i => f >> i & 1;
    for (let i = 0; i < 6; i++) to(8, i, bit(i));
    to(8, 7, bit(6)); to(8, 8, bit(7)); to(7, 8, bit(8));
    for (let i = 9; i < 15; i++) to(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) to(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) to(8, n - 15 + i, bit(i));
    to(8, n - 8, 1);
  };
  format(set, 0);
  if (v > 6) { let rest = v; for (let i = 0; i < 12; i++) rest = rest << 1 ^ (rest >> 11) * 0x1F25; const f = v << 12 | rest; for (let i = 0; i < 18; i++) { const a = n - 11 + i % 3, b = Math.floor(i / 3); set(a, b, f >> i & 1); set(b, a, f >> i & 1); } }
  const free = []; let up = true;
  for (let right = n - 1; right > 0; right -= 2, up = !up) { if (right === 6) right = 5; for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (grid[y][x] === null) free.push([x, y]); } }
  // Of the eight masks the one with the fewest long runs and blocks of one colour, which are hard to read.
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
  let best = null;
  MASKS.forEach((mask, k) => {
    const g = grid.map(row => [...row]);
    free.forEach(([x, y], i) => g[y][x] = !!((all[i >> 3] >> 7 - (i & 7) & 1) ^ !mask(x, y)));
    format((x, y, on) => g[y][x] = !!on, k);
    let bad = 0, dark = 0;
    for (let a = 0; a < n; a++) for (const at of [b => g[a][b], b => g[b][a]]) for (let b = 1, run = 1; b <= n; b++) { if (b < n && at(b) === at(b - 1)) run++; else { if (run > 4) bad += run - 2; run = 1; } }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += g[y][x]; if (x && y && g[y][x] === g[y - 1][x] && g[y][x] === g[y][x - 1] && g[y][x] === g[y - 1][x - 1]) bad += 3; }
    bad += Math.floor(Math.abs(dark * 20 / n / n - 10)) * 10;
    if (!best || bad < best.bad) best = { g, bad };
  });
  return best.g;
}

// Pages of JPEG pictures as one PDF. links: { x, y, w, h, url } on a page, in the measure of the picture.
function pdfOf(pages, title) {
  const enc = new TextEncoder(), parts = [], at = [], W = 595.28, H = 841.89;
  let size = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, head, body) => { at[n] = size; put(`${n} 0 obj\n${head}\n`); if (body) { put('stream\n'); put(body); put('\nendstream\n'); } put('endobj\n'); };
  const hex = s => `<FEFF${[...s].flatMap(c => c.length > 1 ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)]).map(n => n.toString(16).padStart(4, '0')).join('')}>`, f = n => +n.toFixed(2);
  put('%PDF-1.4\n%\u00e2\u00e3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${hex(title)} /Creator (RoadTrip Butler) >>`);
  pages.forEach(({ jpg, w, h, wide, links }, i) => {
    const n = 4 + i * 3, k = W / wide, draw = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /P Do Q`);
    const notes = links.map(l => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${f(l.x * k)} ${f(H - (l.y + l.h) * k)} ${f((l.x + l.w) * k)} ${f(H - l.y * k)}] /A << /S /URI /URI (${l.url.replace(/[()\\]/g, c => `\\${c}`)}) >> >>`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R /Annots [${notes.join(' ')}] >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  });
  const start = size, n = 4 + pages.length * 3;
  put(`xref\n0 ${n}\n0000000000 65535 f \n${at.slice(1).map(x => `${String(x).padStart(10, 0)} 00000 n \n`).join('')}trailer\n<< /Size ${n} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// Paper to draw on. Across is measured from where the lines begin, which is the right in Arabic.
const INK = { ink: '#15181d', soft: '#565d68', line: '#d9dee5', wash: '#f1f4f8', warn: '#9a3412' };
function paper(wide, high, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(wide * scale);
  canvas.height = Math.round(high * scale);
  const ctx = canvas.getContext('2d', { alpha: false }), family = getComputedStyle(document.body).fontFamily, turned = rtl();
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, wide, high);
  ctx.direction = turned ? 'rtl' : 'ltr';
  const font = (size, weight = 400) => ctx.font = `${weight} ${size}px ${family}`;
  const box = (x, y, w, h, color, round = 0) => { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(turned ? wide - x - w : x, y, w, h, round); ctx.fill(); };
  // Chinese and Japanese break between any two signs, but no line begins with a comma; other writing breaks at spaces.
  const lines = (text, width, most = 99) => {
    const out = [''], wideOf = s => ctx.measureText(s.trimEnd()).width, small = /[\u2e80-\u9fff\uf900-\uffef]|[^\s\u2e80-\u9fff\uf900-\uffef]+\s*|\s+/g;
    // from one place to the next a line rather ends at the arrow
    const bits = String(text).split(/(?<=[→←] )/).flatMap((x, i, all) => all.length > 1 && wideOf(x) <= width ? [x] : x.match(small) || []);
    for (let bit of bits) {
      if (wideOf(out.at(-1) + bit) > width && !/^[，。、；：）」』！？…]/.test(bit)) {
        if (out.at(-1)) out.push('');
        while (wideOf(bit) > width) { let n = bit.length - 1; while (n > 1 && wideOf(bit.slice(0, n)) > width) n--; out[out.length - 1] = bit.slice(0, n); out.push(''); bit = bit.slice(n); }
        bit = bit.trimStart();
      }
      out[out.length - 1] += bit;
    }
    if (out.length > most) { let last = out[most - 1].trimEnd(); while (last && wideOf(`${last}…`) > width) last = last.slice(0, -1); out.splice(most - 1, out.length, `${last}…`); }
    return out.map(s => s.trimEnd()).filter((s, i) => s || !i);
  };
  // One piece of text, broken to a width. Tells how high it is, and draws it where `y` is given.
  const text = (s, x, y, { size = 24, weight = 400, color = INK.ink, width = wide - 2 * x, most, end = false, lead = 1.35 } = {}) => {
    font(size, weight);
    const rows = lines(s, width, most);
    if (y !== null) {
      ctx.fillStyle = color;
      ctx.textAlign = end ? 'end' : 'start';
      ctx.textBaseline = 'alphabetic';
      rows.forEach((row, i) => ctx.fillText(row, turned ? wide - x : x, y + size * (lead * i + .5 + lead / 2 - .15)));
    }
    return rows.length * size * lead;
  };
  return { canvas, ctx, wide, high, font, box, text, lines };
}
// One under the other: rows of { t, gap, ...how }. Without `y` it only measures.
function stack(p, rows, x, y, width) {
  let h = 0;
  for (const { t: s, gap = 0, ...how } of rows) if (s) { h += h ? gap : 0; h += p.text(s, x, y === null ? null : y + h, { width, ...how }); }
  return h;
}
const signColor = () => getComputedStyle(document.documentElement).getPropertyValue('--sign').trim();
const pictureAt = src => new Promise(done => { const img = new Image(); img.onload = () => done(img); img.onerror = () => done(null); img.src = src; });
const markPicture = () => pictureAt(getComputedStyle(document.documentElement).getPropertyValue('--logo').trim().replace(/^url\(["']?|["']?\)$/g, ''));
// The line of the way in a box, with a dot for every stop and as many names as there is room for.
function drawSketch(p, x, y, w, h) {
  const { ctx } = p, left = rtl() ? p.wide - x - w : x, pad = 34, shape = sketchShape(w - 2 * pad, h - 2 * pad), at = ([a, b]) => [left + pad + a, y + pad + b];
  p.box(x, y, w, h, INK.wash, 18);
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const [wide, casing] of [[9, '#fff'], [5, '']]) for (const l of shape.lines) {
    ctx.strokeStyle = casing || l.color;
    ctx.lineWidth = wide;
    ctx.setLineDash(l.sea && !casing ? [2, 11] : []);
    ctx.beginPath();
    l.pts.map(at).forEach(([a, b], i) => i ? ctx.lineTo(a, b) : ctx.moveTo(a, b));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const ids = [...new Set(plan.route)], taken = [], sign = signColor();
  const dot = (id, r) => { const [a, b] = at(shape.at(id)); ctx.beginPath(); ctx.arc(a, b, r, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = sign; ctx.stroke(); taken.push([a - r, b - r, a + r, b + r]); };
  ids.forEach(id => dot(id, ids.length > 40 ? 4 : 7));
  { const [a, b] = at(shape.at(ids[0])); ctx.beginPath(); ctx.arc(a, b, 12, 0, 7); ctx.fillStyle = sign; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke(); }
  p.font(21, 700);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  // The start and the end first, then the stops where most time is spent.
  const days = id => plan.days.filter(d => d.stay === id || d.legs.at(-1)?.to === id).length, ways = shape.lines.flatMap(l => { const pts = l.pts.map(at); return pts.flatMap(([a, b], i) => { const [c, d] = pts[i + 1] || [a, b], n = Math.ceil(Math.hypot(c - a, d - b) / 8) || 1; return Array.from({ length: n }, (_, k) => [a + (c - a) * k / n, b + (d - b) * k / n]); }); });
  const crossed = r => ways.filter(([a, b]) => a > r[0] && a < r[2] && b > r[1] && b < r[3]).length, clear = r => r[0] > left + 6 && r[2] < left + w - 6 && r[1] > y + 6 && r[3] < y + h - 6 && taken.every(o => r[2] < o[0] || r[0] > o[2] || r[3] < o[1] || r[1] > o[3]);
  for (const id of [ids[0], ids.at(-1), ...ids.slice(1, -1).toSorted((a, b) => days(b) - days(a))].slice(0, 26)) {
    const name = shortStop(id), wide = ctx.measureText(name).width, [a, b] = at(shape.at(id));
    const r = [[a + 15, b - 14], [a - 15 - wide, b - 14], [a - wide / 2, b - 42], [a - wide / 2, b + 14], [a + 12, b - 38], [a + 12, b + 10], [a - 12 - wide, b - 38], [a - 12 - wide, b + 10]].map(([u, v]) => [u - 3, v, u + wide + 3, v + 28]).filter(clear).map((r, i) => [crossed(r) * 9 + i, r]).sort((x, y) => x[0] - y[0])[0]?.[1];
    if (!r) continue;
    taken.push(r);
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK.wash;
    ctx.strokeText(name, r[0] + 3, r[1] + 15);
    ctx.fillStyle = INK.ink;
    ctx.fillText(name, r[0] + 3, r[1] + 15);
  }
  ctx.restore();
}
const shortStop = id => (POIS[id].stop ? innerName(POIS[id]) : nameOf(POIS[id])).replace(/\s*[（(].*$/, '');
function drawCode(p, code, x, y, side) { // black on white, or some phones do not read it
  const n = code.length, one = Math.floor(side / n), slack = side - one * n; // the paper round it is white already
  x += slack;
  code.forEach((row, b) => row.forEach((on, a) => on && p.box(rtl() ? x + (n - 1 - a) * one : x + a * one, y + b * one, one, one, '#000')));
}
// The band on top of both, as on the pictures of the site: the mark, the way, and how much there is of it.
function drawBand(p, mark, pad) {
  const inner = p.wide - 2 * pad, rows = [{ t: shareTitle(), size: 46, weight: 800, color: '#fff', most: 3, lead: 1.25 }, { t: shareFacts(), size: 26, weight: 600, color: 'rgba(255,255,255,.86)', gap: 10, most: 2 }], h = 118 + stack(p, rows, pad, null, inner) + 34;
  p.box(0, 0, p.wide, h, signColor());
  if (mark) p.ctx.drawImage(mark, rtl() ? p.wide - pad - 40 : pad, 34, 40, 55);
  p.text('RoadTrip Butler', pad + 54, 42, { size: 28, weight: 700, color: '#fff' });
  stack(p, rows, pad, 110, inner);
  return h;
}
const shareTitle = () => { const r = thisRoute(); return routeNames(r).join(` ${arrow()} `); };
const shareFacts = () => [daysText(plan.days.length), t('placesN', { n: tripStops().length }), distText(tourMiles(plan)), `${Math.round(plan.days.reduce((s, d) => s + d.driveHours, 0))} ${t('driveUnit')}`, state.startDate && runDates(0, plan.days.length)].filter(Boolean).join(' · ');
// Days in a row at one stop are one row.
const shareRuns = () => plan.days.map((d, i) => ({ d, i, run: d.cruise ? +(d.cruise.night === 1) && plan.voyage.nights || +!!d.cruise.ashore : runAt(plan.days, i) })).filter(x => x.run);
// Nights on board go by the name of the cruise.
const runTitle = ({ d, run }) => (d.cruise?.night ? [...dayParts(d, run).slice(0, -1), t('crCruiseOf', { name: cruiseName(voyageTrip(state.voyage)) })] : dayParts(d, run)).join(` ${arrow()} `);
const runWay = d => d.legs.length ? [distText(d.miles), hoursText(d.driveHours + d.seaHours)].join(' · ') : '';
const daysLeft = (runs, n) => runs.slice(n).reduce((s, x) => s + x.run, 0);
// Photos that anyone may hand on in a picture of their own: those whose license would then hold for the whole picture stay out, and so do our own.
function sharePhotos() {
  const away = id => core.straightMiles(POIS[plan.route[0]], POIS[id]), ids = [...new Set(plan.route.map(id => homeOf(id)))].filter(id => { const x = DATA.PHOTOS[id]; return x && x.terms !== 'own' && !DATA.PHOTO_TERMS[x.terms].alike; });
  return ids.toSorted((a, b) => (POIS[b].type === 'park') - (POIS[a].type === 'park') || away(b) - away(a)).slice(0, 2);
}
const photoCredit = x => [x.title && t('photoName', { name: x.title }), photoBy(x), x.page && t('photoFrom', { site: DATA.PHOTO_SITES[new URL(x.page).host] }), DATA.PHOTO_TERMS[x.terms].url ? t('photoTerms', { name: DATA.PHOTO_TERMS[x.terms].name }) : t('photoFree'), /^by/.test(x.terms) && t('photoCut')].filter(Boolean).join(' · ');
const sharedNote = () => [t('shMap'), onOsm() && `${t('roadData')} © OpenStreetMap contributors`].filter(Boolean).join(' · ');

// ---- the picture: 3 to 4, which the photo apps take as it is. The way and the days, photos of two sights, and the site small in the corner.
async function tripPicture(withCode) {
  const p = paper(1080, 1440), pad = 40, inner = p.wide - 2 * pad, gap = 24, ids = sharePhotos();
  const [mark, ...photos] = await Promise.all([markPicture(), ...ids.map(id => pictureAt(`photos/${id}-l.webp`))]);
  const shown = ids.map((id, i) => ({ x: DATA.PHOTOS[id], img: photos[i] })).filter(s => s.img), code = withCode && qrCode(routeLink()), side = 190;
  const top = drawBand(p, mark, pad) + gap, footY = p.high - pad - (code ? side + 28 : 104);
  // photos from below, as high as what is said of them allows
  let low = footY - gap;
  if (shown.length) {
    const w = (inner - gap * (shown.length - 1)) / shown.length, high = shown.length > 1 ? 250 : 300, told = shown.map(({ x }) => [{ t: content(x.caption), size: 22, weight: 600, most: 1 }, { t: photoCredit(x), size: 15, color: INK.soft, gap: 2, most: 3 }]), h = high + 12 + Math.max(...told.map(rows => stack(p, rows, pad, null, w)));
    low -= h;
    shown.forEach(({ img }, i) => {
      const x = pad + i * (w + gap), k = Math.max(w / img.width, high / img.height), { ctx } = p;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rtl() ? p.wide - x - w : x, low, w, high, 14);
      ctx.clip();
      ctx.drawImage(img, (img.width - w / k) / 2, (img.height - high / k) / 2, w / k, high / k, rtl() ? p.wide - x - w : x, low, w, high);
      ctx.restore();
      stack(p, told[i], x, low + high + 12, w);
    });
    low -= gap;
  }
  const half = Math.round((inner - gap) * .5), listX = pad + half + gap, listW = inner - half - gap, high = low - top;
  drawSketch(p, pad, top, half, high);
  // as many days as there is room for, and how many more there are
  const runs = shareRuns(), rows = runs.map(x => [{ t: [runName(x.i, x.run), runWay(x.d)].filter(Boolean).join(' · '), size: 19, weight: 600, color: INK.soft, most: 1 }, { t: runTitle(x), size: 24, weight: 700, most: 2, lead: 1.28 }]), heights = rows.map(r => stack(p, r, listX, null, listW - 22));
  let n = 0, y = top;
  const fits = () => y + heights[n] + (n < runs.length - 1 ? 44 : 0) <= top + high;
  while (n < runs.length && fits()) { p.box(listX, y + 4, 6, heights[n] - 6, runs[n].d.color, 3); stack(p, rows[n], listX + 22, y, listW - 22); y += heights[n++] + 14; }
  if (n < runs.length) p.text(t('shMore', { days: daysText(daysLeft(runs, n)) }), listX + 22, y, { size: 21, weight: 600, color: INK.soft, width: listW - 22, most: 2 });
  // the corner
  const words = inner - (code ? side + gap : 0);
  stack(p, [{ t: 'roadtripbutler.com', size: 26, weight: 700, color: signColor() }, { t: t('shEstimate'), size: 18, color: INK.soft, gap: 6 }, { t: sharedNote(), size: 16, color: INK.soft, gap: 6 }], pad, footY, words);
  if (code) { drawCode(p, code, p.wide - pad - side, footY, side); p.text(t('shScan'), p.wide - pad, footY + side + 6, { size: 16, color: INK.soft, end: true, width: side + 200, most: 1 }); }
  return p.canvas;
}
// What to write beside it.
function shareWords() {
  const runs = shareRuns(), some = runs.slice(0, 14);
  return [`${shareTitle()}`, shareFacts(), '', ...some.map(x => `${runName(x.i, x.run)}${colon()}${runTitle(x)}`), runs.length > some.length && t('shMore', { days: daysText(daysLeft(runs, some.length)) }), '', `${t('shPlanned')} ${routeLink()}`].filter(x => x || x === '').join('\n');
}

// ---- the PDF: the way and what it takes on the first page, then day by day where to be when, and whom to call.
async function tripPdf(tell) {
  const W = 1240, H = 1754, pad = 80, inner = W - 2 * pad, scale = plan.days.length > 90 ? 1.25 : 1.5, mark = await markPicture(), pages = [], link = routeLink();
  let p, y;
  const next = () => { p = paper(W, H, scale); p.links = []; pages.push(p); y = pad; };
  const linked = (x, at, w, h, url) => p.links.push({ x: rtl() ? W - x - w : x, y: at, w, h, url });
  next();
  y = drawBand(p, mark, pad) + 34;
  const half = Math.round(inner * .56), side = inner - half - 34, spent = plan.days.some(d => d.legs.length) && costsNow(), costs = spent && totalOf(spent.sums), lands = tripLands().order;
  const facts = [costs && [t('cost'), costs, `${t('costLeft')}${colon()}${costParts(spent).left.slice(0, 3).join(' ')}`], ...lands.slice(0, 7).map(code => [`${t('shCall')} ${landName(code)}`, sosNumbers(RULES[code]?.emergency || {}).map(([n, what]) => `${digits(n)} (${what})`).join(semi())])].filter(x => x && x[1]);
  const told = facts.flatMap(([k, v, more], i) => [{ t: k, size: 20, weight: 700, color: INK.soft, gap: i ? 14 : 0 }, { t: v, size: 23, weight: 600 }, { t: more, size: 17, color: INK.soft, most: 6, gap: 4 }]), high = Math.min(620, Math.max(440, stack(p, told, 0, null, side)));
  drawSketch(p, pad, y, half, high);
  stack(p, told, pad + half + 34, y, side);
  y += high + 12;
  y += p.text(sharedNote(), pad, y, { size: 17, color: INK.soft }) + 6;
  const open = `${t('xpOpen')}${colon()}${link}`, openH = p.text(open, pad, y, { size: 19, weight: 600, color: signColor(), most: 3 });
  linked(pad, y, inner, openH, link);
  y += openH + 26;
  const known = new Set(), brief = plan.days.length > 60;
  for (const x of shareRuns()) {
    const rows = pdfDay(x, known, brief), h = stack(p, rows, 0, null, inner - 34);
    if (y + h > H - pad - 60) next();
    p.box(pad, y + 5, 8, h - 8, x.d.color, 4);
    stack(p, rows, pad + 34, y, inner - 34);
    y += h + 26;
    if (y > H - pad - 140) tell?.(pages.length);
  }
  const last = [{ t: t('xpMade', { d: new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date()) }), size: 19, color: INK.soft }, { t: t('sosNote'), size: 19, color: INK.soft, gap: 8 }], lastH = stack(p, last, 0, null, inner);
  if (y + lastH > H - pad - 60) next();
  stack(p, last, pad, y, inner);
  const done = [];
  for (const [i, page] of pages.entries()) {
    page.text('roadtripbutler.com', pad, H - pad - 8, { size: 20, weight: 700, color: signColor(), width: inner / 2 });
    page.text(`${i + 1} / ${pages.length}`, W - pad, H - pad - 8, { size: 20, color: INK.soft, end: true, width: 200 });
    page.links.push({ x: rtl() ? W - pad - inner / 2 : pad, y: H - pad - 12, w: inner / 2, h: 34, url: link });
    const blob = await new Promise(ok => page.canvas.toBlob(ok, 'image/jpeg', .86)), { width: w, height: h } = page.canvas;
    done.push({ jpg: new Uint8Array(await blob.arrayBuffer()), w, h, wide: W, links: page.links });
    page.canvas.width = page.canvas.height = 0; // a phone has little room for so many
  }
  return { blob: pdfOf(done, `RoadTrip Butler | ${shareTitle()}`), jpgs: done.map(x => x.jpg) };
}
// A day, or some at one stop: when to leave and arrive, what to see, what to book, and where to sleep.
function pdfDay({ d, i, run }, known, brief) {
  const line = (s, more) => ({ t: s, size: 23, gap: 4, ...more }), rows = [{ t: [runName(i, run), state.startDate && runDates(i, run)].filter(Boolean).join(' · '), size: 20, weight: 700, color: d.color }, { t: runTitle({ d, run }), size: 30, weight: 800, gap: 2, lead: 1.25 }];
  if (runWay(d)) rows.push(line(runWay(d), { size: 21, color: INK.soft }));
  const see = id => {
    if (known.has(id)) return;
    known.add(id);
    const p = POIS[id], sights = p.stop ? [] : (CITY_ATTRACTIONS[id] || []).filter(a => !order.has(core.insideId(id, 'sight', a))).slice(0, 4), book = sights.filter(a => a.book === 'must');
    if (sights.length) rows.push(line(`${t('legSights')}${colon()}${sights.map(sightName).join(listSep())}`, { size: 21, color: INK.soft }));
    if (book.length) rows.push(line(`${t('bookMust')}${colon()}${book.map(sightName).join(listSep())}`, { size: 21, weight: 600, color: INK.warn }));
    if (!p.stop && p.type === 'park' && p.reserve && !/^(無需|不需)/.test(p.reserve) && !brief) rows.push(line(`${t('booking')}${colon()}${content(p.reserve)}`, { size: 21, color: INK.soft, most: 2 }));
  };
  if (d.stay) see(d.stay);
  else if (d.legs.length) {
    const f = dayFacts(d, i);
    if (!f.onWay && !brief) rows.push(line(/^(zh|ja)/.test(state.lang) ? `${nameOf(POIS[f.from])} ${t('leaveAt', { t: timeText(f.rec.start) })}` : `${t('leaveAt', { t: timeText(f.rec.start) })} · ${nameOf(POIS[f.from])}`));
    if (i === 0) see(homeOf(f.from));
    for (const { l, at, stay, notes, borders, shut } of f.legs) if (l.part === l.parts) {
      if (!brief) rows.push(line([`${timeText(at)} ${nameOf(POIS[l.to])}`, stay].filter(Boolean).join(' · ')));
      for (const n of [...borders, ...shut, ...notes.filter(n => !n.lot && !n.info)]) rows.push(line(n.text, { size: 21, color: INK.warn }));
      see(l.to);
    }
  }
  const night = i + run < plan.days.length && !d.cruise && !brief && nightPicks(d, i), where = night && (isRv() ? night.camps?.map(x => guideName(x.c.name)) : night.zones.map(z => content(z.name)))?.join(listSep()), told = where ? `${t(isRv() ? 'nightCamp' : 'nightArea')}${colon()}${where}` : night && !isRv() && night.remote;
  if (told) rows.push(line(told, { size: 21, color: INK.soft }));
  return rows;
}
