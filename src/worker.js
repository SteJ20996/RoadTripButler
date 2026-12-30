// What the site takes in: a visitor's note that something on a card is wrong, below, and a trip to be found under a short link, in
// trips.js. Both go into a database that only the owner of the Cloudflare account can open. Everything else on the site is a file,
// which Cloudflare serves without coming here.
import { keepTrip, openTrip } from './trips.js';
export const ABOUT = ['price', 'hours', 'place', 'closed', 'drive', 'text', 'other'];
const PER_DAY = 300, MOST = 8000; // reports in 24 hours, so that nobody can fill the table; characters in one request
const TABLE = 'CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, time_utc TEXT, card TEXT, about TEXT, message TEXT, source TEXT, lang TEXT, version TEXT, key TEXT, site TEXT)';
const ADD = `INSERT INTO reports (time_utc, card, about, message, source, lang, version, key, site) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
  WHERE COALESCE((SELECT time_utc FROM reports ORDER BY id DESC LIMIT 1 OFFSET ${PER_DAY - 1}), '') < ?10`;

const answer = (status, headers) => new Response(null, { status, headers });
const minute = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
// Text only: line breaks stay, other control characters go.
const line = (x, most) => typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, most) : '';

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    if (url.pathname === '/api/trip') return keepTrip(request, env, url);
    if (url.pathname.startsWith('/t/')) return openTrip(request, env, url, context);
    if (url.pathname !== '/api/report') return answer(404);
    if (request.method !== 'POST') return answer(405, { allow: 'POST' });
    // Only from the site's own pages; another site's page cannot send this in a visitor's name.
    if (request.headers.get('origin') !== url.origin || !/^application\/json\b/.test(request.headers.get('content-type'))) return answer(403);
    if (+request.headers.get('content-length') > MOST) return answer(413);
    const body = await request.text();
    if (body.length > MOST) return answer(413);
    let r;
    try { r = JSON.parse(body); } catch { return answer(400); }
    const card = line(r?.card, 200), message = line(r?.message, 1000);
    if (!card || !message || !ABOUT.includes(r.about)) return answer(400);
    try {
      // The address of the sender only counts how many came within a minute. It is not kept.
      if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || '' })).success) return answer(429);
      if (r.website) return answer(201); // a field no person sees: a program filled it in, and need not know
      const now = Date.now(), row = [minute(now), card, r.about, message, line(r.source, 300), line(r.lang, 10), line(r.version, 40), line(r.key, 120), url.hostname, minute(now - 864e5)];
      const add = () => env.DB.prepare(ADD).bind(...row).run();
      const { meta } = await add().catch(async e => {
        if (!/no such table/.test(e.message)) throw e;
        await env.DB.prepare(TABLE).run(); // the first report ever
        return add();
      });
      return answer(meta.changes ? 201 : 429);
    } catch (e) {
      console.error('report not kept', e);
      return answer(503);
    }
  }
};
