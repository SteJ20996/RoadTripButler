// Routes that visitors offer to everybody. Each waits until the owner has read it, on /review; only then it is on the site's list.
// Kept are the codes of the trip without its date, the name, the reason and the nickname the visitor wrote. No account, no picture.
import PLACES from './places.js';
import { REVIEW } from './review.js';
import { answer, line, minute, take, tooMany, withTable } from './server.js';
import { cleanFacts, cleanTrip, HTML, tellTrip } from './trips.js';

const MOST = 12000, WAITING = 300, SHOWN = 300; // characters in one request; routes that may wait at a time, and that the list holds
const TABLE = 'CREATE TABLE IF NOT EXISTS routes (n INTEGER PRIMARY KEY AUTOINCREMENT, made_utc TEXT, trip TEXT UNIQUE, lang TEXT, days INTEGER, dist TEXT, month INTEGER, title TEXT, note TEXT, nick TEXT, shown_utc TEXT)';
const ADD = `INSERT OR IGNORE INTO routes (made_utc, trip, lang, days, dist, month, title, note, nick) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
  WHERE (SELECT COUNT(*) FROM routes WHERE shown_utc IS NULL) < ${WAITING}`;
const LIST = `SELECT n, trip, lang, days, dist, month, title, note, nick FROM routes WHERE shown_utc IS NOT NULL ORDER BY shown_utc DESC, n DESC LIMIT ${SHOWN}`;
const ALL = `SELECT * FROM (SELECT * FROM routes WHERE shown_utc IS NULL ORDER BY n LIMIT ${WAITING}) UNION ALL SELECT * FROM (SELECT * FROM routes WHERE shown_utc IS NOT NULL ORDER BY shown_utc DESC, n DESC LIMIT ${SHOWN})`;

// Addresses of pages, e-mail and telephone numbers: no place for advertising, and nobody gives their own away by mistake. As in src/app.js.
export const CONTACT = /https?:|www\.|\b[\w-]+\.(com|net|org|cn|tw|hk|jp|kr|io|me|app|co|shop|top|xyz)\b|\S@\S+\.\w|(\d[\s().-]*){9,}/i;
const words = r => ({ title: line(r.title, 60).replace(/\s+/g, ' '), note: line(r.note, 500), nick: line(r.nick, 30).replace(/\s+/g, ' ') });
const stopsOf = trip => { const q = new URLSearchParams(trip); return [q.get('o'), ...q.get('s').split('.'), q.get('via'), q.get('e')].filter(Boolean); };

// POST /api/routes
export async function offerRoute(request, env, url) {
  const { r, no } = await take(request, url, MOST);
  if (no) return no;
  const trip = cleanTrip(r.trip), { title, note, nick } = words(r), month = r.month || 0;
  if (!trip || new URLSearchParams(trip).has('startDate') || !cleanFacts(r) || !title || !note || !Number.isInteger(month) || month < 0 || month > 12 || CONTACT.test([title, note, nick].join('\n'))) return answer(400);
  if (stopsOf(trip).some(id => PLACES.away.includes(id.split('~')[0]))) return answer(400); // where governments advise not to go
  try {
    if (await tooMany(request, env, 'route')) return answer(429);
    if (r.website) return answer(201); // a field no person sees: a program filled it in, and need not know
    const { meta } = await withTable(env, TABLE, () => env.DB.prepare(ADD).bind(minute(Date.now()), trip, r.lang, r.days, r.dist, month, title, note, nick).run());
    if (meta.changes) return answer(201);
    return answer(await env.DB.prepare('SELECT 1 yes FROM routes WHERE trip = ?1').bind(trip).first() ? 200 : 429); // offered before, or too many wait
  } catch (e) {
    console.error('route not kept', e);
    return answer(503);
  }
}

// GET /api/routes: what everybody sees. Asked of the database at most every five minutes in each place Cloudflare answers from.
const FRESH = 'public, max-age=300', listAt = url => `${url.origin}/api/routes`;
export async function shownRoutes(request, env, url, context) {
  if (request.method !== 'GET') return answer(405, null, { allow: 'GET, POST' });
  const cache = globalThis.caches?.default, before = cache && await cache.match(listAt(url));
  if (before) return before;
  let list = [];
  try { list = (await env.DB.prepare(LIST).all()).results; } catch (e) {
    if (!/no such table/.test(e.message)) { console.error('routes not read', e); return answer(503); }
  }
  const made = answer(200, list, { 'cache-control': FRESH });
  if (cache) context?.waitUntil(cache.put(listAt(url), made.clone()));
  return made;
}

// POST /api/review: the owner's side, for whoever knows the secret REVIEW_KEY of the Worker. The key comes in the request, never in an address,
// and only once: it is traded for a pass that holds for half a day. Every try at the key counts, right or wrong, so guessing is slow; a pass
// cannot be guessed, so the work itself is not slowed. A new key ends all passes.
const HOLDS = 12 * 36e5, bytes = s => new TextEncoder().encode(s), hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const signer = env => crypto.subtle.importKey('raw', bytes(env.REVIEW_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const signed = async (env, text) => hex(await crypto.subtle.sign('HMAC', await signer(env), bytes(text)));
const isSigned = async (env, text, by) => /^[0-9a-f]{64}$/.test(by) && crypto.subtle.verify('HMAC', await signer(env), Uint8Array.from(by.match(/../g), x => parseInt(x, 16)), bytes(text)); // in the same time whatever is wrong
async function isKey(env, key) { // two signatures are compared, as the key itself would tell by the time it takes how much of it is right
  const one = crypto.randomUUID(), by = await crypto.subtle.importKey('raw', bytes(`${key}` || ' '), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return isSigned(env, one, hex(await crypto.subtle.sign('HMAC', by, bytes(one))));
}
async function holds(env, pass) {
  const [until, by = ''] = `${pass}`.split('.');
  return +until > Date.now() && isSigned(env, `pass ${until}`, by);
}
const DO = {
  show: 'UPDATE routes SET title = ?2, note = ?3, nick = ?4, shown_utc = COALESCE(shown_utc, ?5) WHERE n = ?1',
  hide: 'UPDATE routes SET shown_utc = NULL WHERE n = ?1',
  drop: 'DELETE FROM routes WHERE n = ?1'
};
export async function reviewRoutes(request, env, url) {
  const { r, no } = await take(request, url, MOST);
  if (no) return no;
  if (typeof env.REVIEW_KEY !== 'string' || env.REVIEW_KEY.length < 16) return answer(501); // not set up yet, or too easy to guess
  try {
    if ('key' in r) {
      if (await tooMany(request, env, 'review')) return answer(429);
      if (typeof r.key !== 'string' || !await isKey(env, r.key)) return answer(401);
      const until = Date.now() + HOLDS;
      return answer(200, { pass: `${until}.${await signed(env, `pass ${until}`)}` }, { 'cache-control': 'no-store' });
    }
    if (!await holds(env, r.pass)) return answer(401);
    if (Object.hasOwn(DO, r.do)) {
      if (!Number.isInteger(r.n)) return answer(400);
      const { title, note, nick } = words(r);
      if (r.do === 'show' && (!title || !note)) return answer(400);
      const { meta } = await env.DB.prepare(DO[r.do]).bind(r.n, ...(r.do === 'show' ? [title, note, nick, minute(Date.now())] : [])).run();
      await globalThis.caches?.default?.delete(listAt(url));
      return answer(meta.changes ? 200 : 404);
    }
    if (r.do !== 'list') return answer(400);
    const { results } = await withTable(env, TABLE, () => env.DB.prepare(ALL).all());
    return answer(200, results.map(x => ({ ...x, ...tellTrip({ trip: x.trip, way: stopsOf(x.trip).join('.'), lang: 'zh-TW', days: x.days, dist: x.dist, tour: '' }), said: x.title })), { 'cache-control': 'no-store' });
  } catch (e) {
    console.error('review failed', e);
    return answer(503);
  }
}
// GET /review
export function reviewPage(request) {
  if (!['GET', 'HEAD'].includes(request.method)) return answer(405, null, { allow: 'GET, HEAD' });
  const nonce = crypto.randomUUID();
  return new Response(REVIEW.replaceAll('NONCE', nonce), { headers: { ...HTML, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'` } });
}
