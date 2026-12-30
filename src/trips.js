// Short links to trips: /t/Ab3dE6gH instead of an address with every stop in it. Kept are the codes of the stops, the days, the date
// to set off and the preferences, all of them words this script knows; nothing a visitor wrote, no picture, nor who it was.
// The page behind such a link carries what a chat shows of it, and hands whoever opens it on to the map.
import PLACES from './places.js';
import { H, picture, W } from './preview.js';

const PER_DAY = 3000, MOST = 12000; // new trips in 24 hours, so that nobody can fill the table; characters in one request
const TABLE = 'CREATE TABLE IF NOT EXISTS trips (n INTEGER PRIMARY KEY, id TEXT UNIQUE, made_utc TEXT, trip TEXT, way TEXT, lang TEXT, days INTEGER, dist TEXT, tour TEXT)';
const ADD = `INSERT OR IGNORE INTO trips (id, made_utc, trip, way, lang, days, dist, tour) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
  WHERE COALESCE((SELECT made_utc FROM trips WHERE n = (SELECT MAX(n) FROM trips) - ${PER_DAY - 1}), '') < ?9`;
const FIND = 'SELECT trip, way, lang, days, dist, tour FROM trips WHERE id = ?1';

// What a trip may be made of, as in the link of the app (shareLink() in src/app.js). Anything else is turned away, so that no page of
// this site can be made to say something of its own.
const number = v => /^-?\d{1,5}(\.\d{1,2})?$/.test(v), yes = v => /^(true|false)$/.test(v);
const place = id => { const [stop, inside, more] = id.split('~'); return Object.hasOwn(PLACES.at, stop) && more === undefined && (inside === undefined || /^\w{1,60}$/.test(inside)); };
const list = v => v.length > 0 && v.split('.').every(place);
export const PARTS = {
  o: place, s: list, e: place, tripDays: number, reverse: yes, timed: yes, planned: yes, via: place, tour: v => Object.hasOwn(PLACES.tours, v), way: number, radius: number, detour: number, rangeSet: yes,
  idealHours: number, limitHours: number, restDays: number, mixPct: number, safetyWeight: number, travel: v => /^(car|rv)$/.test(v), startDate: v => /^2\d{3}-\d\d-\d\d$/.test(v), departHour: number, originPlay: yes, keepCar: yes,
  stays: v => v.split('.').every(x => { const [id, n, more] = x.split('-'); return more === undefined && place(id) && /^\d{1,2}$/.test(n); }),
  cruise: v => { const [port, nights, ...name] = v.split('~'); return Object.hasOwn(PLACES.cruises, port) && /^\d{1,3}$/.test(nights) && PLACES.cruises[port].includes(name.join('~')); }
};
export function cleanTrip(text) {
  const q = new URLSearchParams(text), out = new URLSearchParams();
  for (const k of q.keys()) if (!Object.hasOwn(PARTS, k) || q.getAll(k).length > 1 || !PARTS[k](q.get(k))) return '';
  for (const k of Object.keys(PARTS)) if (q.has(k)) out.set(k, q.get(k)); // always in one order, so that one trip has one address
  return q.has('o') && q.has('s') ? String(out).replaceAll('%7E', '~') : '';
}
// The way as it is driven: codes with a dot before each that is driven to, and an exclamation mark where a ship or a plane goes.
const cleanWay = v => typeof v === 'string' && /^[^.!]+([.!][^.!]+)*$/.test(v) && v.split(/[.!]/).every(place) && v.split(/[.!]/).length <= 900;

const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; // none that look alike
async function names(kept) { // the address comes out of the trip itself: the same trip always gets the same
  let n = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(kept)))).reduce((s, b) => s * 256n + BigInt(b), 0n), out = '';
  while (out.length < 12) { out += LETTERS[Number(n % 57n)]; n /= 57n; }
  return [8, 9, 10, 12].map(k => out.slice(0, k)); // a longer one should another trip have it already
}
const answer = (status, body = null, headers = {}) => new Response(body && JSON.stringify(body), { status, headers: { ...(body && { 'content-type': 'application/json' }), ...headers } });
const minute = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const COLUMNS = ['trip', 'way', 'lang', 'days', 'dist', 'tour'], same = (a, b) => COLUMNS.every(k => a[k] === b[k]);

// POST /api/trip: takes a trip in and says by which letters it is found again.
export async function keepTrip(request, env, url) {
  if (request.method !== 'POST') return answer(405, null, { allow: 'POST' });
  if (request.headers.get('origin') !== url.origin || !/^application\/json\b/.test(request.headers.get('content-type'))) return answer(403);
  if (+request.headers.get('content-length') > MOST) return answer(413);
  const body = await request.text();
  if (body.length > MOST) return answer(413);
  let r;
  try { r = JSON.parse(body); } catch { return answer(400); }
  const trip = typeof r?.trip === 'string' ? cleanTrip(r.trip) : '', { way, lang, days, dist, tour = '' } = r || {};
  if (!trip || !cleanWay(way) || !Object.hasOwn(PLACES.words, lang) || !Number.isInteger(days) || days < 1 || days > 400 || !/^\d{1,6}(mi|km)$/.test(dist) || tour && !Object.hasOwn(PLACES.tours, tour)) return answer(400);
  const kept = { trip, way, lang, days, dist, tour };
  try {
    // The address of the sender only counts how many came within a minute. It is not kept.
    if (env.LIMIT && !(await env.LIMIT.limit({ key: `trip ${request.headers.get('cf-connecting-ip') || ''}` })).success) return answer(429);
    for (const id of await names(kept)) {
      const find = () => env.DB.prepare(FIND).bind(id).first();
      const old = await find().catch(async e => {
        if (!/no such table/.test(e.message)) throw e;
        await env.DB.prepare(TABLE).run(); // the first trip ever
        return null;
      });
      if (old) { if (same(old, kept)) return answer(200, { id }); continue; }
      const now = Date.now(), { meta } = await env.DB.prepare(ADD).bind(id, minute(now), ...COLUMNS.map(k => kept[k]), minute(now - 864e5)).run();
      if (meta.changes) return answer(201, { id });
      const other = await find(); // someone else sent the same at the same moment, or the day is full
      return other && same(other, kept) ? answer(200, { id }) : answer(429);
    }
    return answer(503);
  } catch (e) {
    console.error('trip not kept', e);
    return answer(503);
  }
}

// ---- the page behind a short link
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const stopOf = id => id.split('~')[0], known = id => Object.hasOwn(PLACES.at, stopOf(id)), VIEWS = ['picture', 'plain', 'pdf'];
const nameIn = lang => id => { const row = PLACES.at[stopOf(id)], i = PLACES.langs.indexOf(lang); return row[2 + i] || (lang === 'zh-CN' ? row[2] : row[2 + PLACES.langs.indexOf('en')]); };
const unit = (lang, n, unit, unitDisplay) => new Intl.NumberFormat(lang === 'ar' ? 'ar-u-nu-latn' : lang, { style: 'unit', unit, unitDisplay, maximumFractionDigits: 0 }).format(n);
const miles = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 7918 * Math.asin(Math.sqrt(h)); };
// What it is called: a suggested route by its name, any other by where it begins, turns and ends, as in the app.
export function tellTrip({ trip, way, lang, days, dist, tour }) {
  const q = new URLSearchParams(trip), say = nameIn(lang), name = id => known(id) ? say(id) : '', rtl = lang === 'ar', list = /^(zh|ja)/.test(lang) ? '、' : rtl ? '، ' : ', ';
  const from = q.get('o'), at = id => PLACES.at[stopOf(id)], far = id => known(from) && known(id) ? miles(at(from), at(id)) : -1, stops = [...new Set(way.split(/[.!]/).filter(known).map(stopOf))]; // a stop may have left the map since
  const turn = q.get('via') || (q.get('e') ? '' : q.get('s').split('.').reduce((a, b) => far(b) > far(a) ? b : a, from));
  const ends = [from, turn, q.get('e') || from].filter(Boolean).map(name).filter(Boolean).filter((x, i, all) => x !== all[i - 1]);
  const title = `${tour ? PLACES.tours[tour][PLACES.langs.indexOf(lang)] : ends.join(rtl ? ' ← ' : ' → ')} | ${unit(lang, days, 'day', 'long')}`;
  const seen = stops.filter(id => id !== stopOf(from)), some = seen.slice(0, 8);
  return { title, about: `${unit(lang, parseInt(dist), dist.endsWith('mi') ? 'mile' : 'kilometer', 'short')}${some.length ? ` · ${some.map(name).join(list)}${seen.length > some.length ? '…' : ''}` : ''}` };
}
const LANG_TAG = { 'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans' };
const pageOf = (lang, head, body) => `<!DOCTYPE html>
<html lang="${LANG_TAG[lang] || lang}"${lang === 'ar' ? ' dir="rtl"' : ''}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${head}
<style>body { margin: 0; min-height: 90vh; display: grid; place-content: center; justify-items: center; gap: 14px; padding: 20px; font: 17px/1.5 system-ui, sans-serif; text-align: center; color: #172033; background: #fff; } a { color: #173f8a; font-weight: 700; } @media (prefers-color-scheme: dark) { body { color: #e6e9ef; background: #14171d; } a { color: #9db9f2; } }</style>
</head>
<body>
${body}
</body>
</html>
`;
const HTML = { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' };
// The language of a visitor whose link leads nowhere: the first of the browser's that we speak, else English.
function spoken(request) {
  for (const x of (request.headers.get('accept-language') || '').split(',')) {
    const tag = x.split(';')[0].trim().toLowerCase();
    if (tag.startsWith('zh')) return /cn|sg|hans/.test(tag) ? 'zh-CN' : 'zh-TW';
    const lang = PLACES.langs.find(l => l.slice(0, 2) === tag.slice(0, 2));
    if (lang) return lang;
  }
  return 'en';
}
function sorry(request, status) {
  const lang = spoken(request), w = PLACES.words[lang];
  return new Response(pageOf(lang, '<title>RoadTrip Butler</title>', `<p>${esc(status === 404 ? w.gone : w.later)}</p>\n<a href="/">RoadTrip Butler</a>`), { status, headers: HTML });
}

// GET /t/<letters>, with ?pdf or ?picture for whoever is to see that first, and /t/<letters>.png
export async function openTrip(request, env, url, context) {
  if (!['GET', 'HEAD'].includes(request.method)) return answer(405, null, { allow: 'GET, HEAD' });
  const [, id, png] = url.pathname.match(/^\/t\/([2-9A-HJ-NP-Za-km-z]{8,12})(\.png)?$/) || [];
  if (!id) return sorry(request, 404);
  const key = url.origin + url.pathname, cache = png && globalThis.caches?.default, before = cache && await cache.match(key);
  if (before) return before;
  let kept;
  try { kept = await env.DB.prepare(FIND).bind(id).first(); } catch (e) {
    if (!/no such table/.test(e.message)) { console.error('trip not read', e); return sorry(request, 503); }
  }
  if (!kept) return png ? answer(404) : sorry(request, 404);
  if (!Object.hasOwn(PLACES.tours, kept.tour)) kept.tour = '';
  if (png) {
    const marks = kept.way.match(/[.!]/g) || [], stops = kept.way.split(/[.!]/).map((x, i) => ({ at: PLACES.at[stopOf(x)], sea: i > 0 && marks[i - 1] === '!' })).filter(x => x.at).filter((x, i, all) => !i || x.at !== all[i - 1].at);
    if (!stops.length) return answer(404);
    const made = new Response(await picture(stops), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
    if (cache) context?.waitUntil(cache.put(key, made.clone()));
    return made;
  }
  const { lang, tour } = kept, { title, about } = tellTrip(kept), view = VIEWS.find(v => url.search === `?${v}`), path = PLACES.pages[lang] || 'en';
  const drawn = new Set(kept.way.split(/[.!]/).filter(known).map(stopOf)).size > 1, image = tour ? `/share/${path}/${tour.replaceAll('_', '-')}.jpg` : drawn ? `/t/${id}.png` : `/share/${PLACES.pages[lang] || lang.slice(0, 2)}.jpg`;
  const to = `/#trip?${kept.trip}${view ? `&view=${view}` : ''}&t=${id}`, meta = Object.entries({ 'og:type': 'website', 'og:site_name': 'RoadTrip Butler', 'og:url': `${url.origin}/t/${id}`, 'og:title': title + (view === 'pdf' ? ' (PDF)' : ''), 'og:description': about, 'og:image': url.origin + image, 'og:image:width': image.endsWith('png') ? W : 1200, 'og:image:height': image.endsWith('png') ? H : 630 });
  return new Response(pageOf(lang, `<script>location.replace(${JSON.stringify(to).replaceAll('<', '\\u003c')})</script>
<title>${esc(title)} | RoadTrip Butler</title>
<meta name="description" content="${esc(about)}">
${meta.map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('\n')}
<meta name="twitter:card" content="summary_large_image">`, `<b>${esc(title)}</b>\n<a href="${esc(to)}">${esc(PLACES.words[lang].open)}</a>`), { headers: { ...HTML, 'cache-control': 'public, max-age=3600' } });
}
