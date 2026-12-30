// What the site takes in: a visitor's note that something on a card is wrong, below, a trip to be found under a short link, in trips.js,
// and a route a visitor offers to everybody, in routes.js. All go into a database that only the owner of the Cloudflare account can open. Everything else on the site is a file,
// which Cloudflare serves without coming here.
import { offerRoute, reviewPage, reviewRoutes, shownRoutes } from './routes.js';
import { answer, line, minute, take, tooMany, withTable } from './server.js';
import { keepTrip, openTrip } from './trips.js';
export const ABOUT = ['price', 'hours', 'place', 'closed', 'drive', 'text', 'other'];
const PER_DAY = 300, MOST = 8000; // reports in 24 hours, so that nobody can fill the table; characters in one request
const TABLE = 'CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, time_utc TEXT, card TEXT, about TEXT, message TEXT, source TEXT, lang TEXT, version TEXT, key TEXT, site TEXT)';
const ADD = `INSERT INTO reports (time_utc, card, about, message, source, lang, version, key, site) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
  WHERE COALESCE((SELECT time_utc FROM reports ORDER BY id DESC LIMIT 1 OFFSET ${PER_DAY - 1}), '') < ?10`;

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    if (url.pathname === '/api/trip') return keepTrip(request, env, url);
    if (url.pathname.startsWith('/t/')) return openTrip(request, env, url, context);
    if (url.pathname === '/api/routes') return request.method === 'POST' ? offerRoute(request, env, url) : shownRoutes(request, env, url, context);
    if (url.pathname === '/api/review') return reviewRoutes(request, env, url);
    if (url.pathname === '/review') return reviewPage(request);
    if (url.pathname !== '/api/report') return answer(404);
    const { r, no } = await take(request, url, MOST);
    if (no) return no;
    const card = line(r.card, 200), message = line(r.message, 1000);
    if (!card || !message || !ABOUT.includes(r.about)) return answer(400);
    try {
      if (await tooMany(request, env, 'report')) return answer(429);
      if (r.website) return answer(201); // a field no person sees: a program filled it in, and need not know
      const now = Date.now(), row = [minute(now), card, r.about, message, line(r.source, 300), line(r.lang, 10), line(r.version, 40), line(r.key, 120), url.hostname, minute(now - 864e5)];
      const { meta } = await withTable(env, TABLE, () => env.DB.prepare(ADD).bind(...row).run());
      return answer(meta.changes ? 201 : 429);
    } catch (e) {
      console.error('report not kept', e);
      return answer(503);
    }
  }
};
