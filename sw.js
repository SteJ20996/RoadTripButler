// Keeps the site on the device, so that it opens at once and without a signal: the page, and the files with the data that it has brought in (parts/, see
// src/load.js). The map tiles, the weather and the exchange rates belong to others and come from them.
// Every opening asks for version.txt first. A new version is fetched at once; when no answer comes in time the kept page opens, and a new one is fetched
// behind it for the next time.
// The address of a data file changes with what is in it. So one that is kept never has to be asked for again, and a new version brings only the files that are
// not the same as before. The page that is kept is given up for a new one only when all the files are there that go with it: until then the new one waits
// under NEXT, and without a signal the old one still opens with everything it had.
const HOME = new URL('./', location).href, NEXT = `${HOME}?next`, STORE = 'page', DATA = 'parts', WAIT = 1500;
const page = async (at = HOME) => (await caches.open(STORE)).match(at);
const filesOf = r => JSON.parse(r?.headers.get('x-files') || 'null'); // { part: [addresses] }; null for a page from before there were files, or kept by the script of that time
const versionOf = r => filesOf(r) && r.headers.get('x-version');
const latest = ms => fetch('version.txt', { cache: 'no-store', ...(ms && { signal: AbortSignal.timeout(ms) }) }).then(r => r.ok ? r.text() : '').then(s => s.trim().slice(0, 40), () => '');
const spare = () => !!navigator.connection?.saveData;
let busy = Promise.resolve();
const inTurn = job => busy = busy.then(job).catch(() => {});
// A file wanted by the page and by us at the same time is fetched once.
const coming = new Map();
const arriving = (file, job) => { const done = job.catch(() => {}).then(() => coming.delete(file)); coming.set(file, done); return job; };
async function bring(file, how) {
  const data = await caches.open(DATA);
  await coming.get(file);
  if (!await data.match(file)) await arriving(file, data.add(new Request(file, { signal: AbortSignal.timeout(12e4), ...how })));
}
// A page that broke off on the way is not kept.
async function keep(response) {
  const html = await response.text(), version = /<meta name="version" content="(\w+)">/.exec(html.slice(0, 5000))?.[1], list = /id="data-files">(.*?)<\/script>/.exec(html)?.[1];
  if (!response.ok || !version || !list || !html.trimEnd().endsWith('</html>')) return;
  if (version === versionOf(await page())) return (await caches.open(STORE)).delete(NEXT);
  if (version === versionOf(await page(NEXT))) return;
  const files = Object.fromEntries(Object.entries(JSON.parse(list)).map(([part, x]) => [part, Object.keys(x).map(f => new URL(`parts/${f}`, HOME).href)]));
  await (await caches.open(STORE)).put(NEXT, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-version': version, 'x-files': JSON.stringify(files) } }));
}
// Brings in the files the waiting page lacks and the kept one has, and puts it in its place. A page from before there were files had everything.
async function turnOver() {
  const store = await caches.open(STORE), data = await caches.open(DATA), next = await page(NEXT);
  if (!next) return;
  const old = await page(), new_ = filesOf(next), had = filesOf(old), all = new Set((await data.keys()).map(r => r.url)), whole = list => list?.every(f => all.has(f));
  const parts = !old ? ['roads', 'routes', 'common'] : Object.keys(new_).filter(part => !had || whole(had[part]));
  for (const part of parts) if (!whole(new_[part])) {
    if (old && spare()) return;
    for (const f of new_[part]) await bring(f);
  }
  await store.put(HOME, next);
  await store.delete(NEXT);
  const wanted = new Set(Object.values(new_).flat());
  for (const f of all) if (!wanted.has(f)) await data.delete(f);
}
async function load(e) {
  const r = await fetch(e.request);
  if (r.ok) { const copy = r.clone(); e.waitUntil(inTurn(() => keep(copy))); }
  return r;
}
async function refresh(old) {
  const now = await latest();
  if (now && now !== versionOf(old) && !spare()) { await keep(await fetch(HOME, { cache: 'no-cache' })); await turnOver(); }
}
async function open(e) {
  const old = await page(), next = await page(NEXT);
  if (!old && !next) return load(e);
  const now = await latest(WAIT);
  if (now && now === versionOf(next)) return next;
  if (now && now !== versionOf(old)) try {
    const r = await load(e);
    if (r.ok) return r;
  } catch { /* the signal went in between */ }
  if (!now) e.waitUntil(inTurn(() => refresh(old)));
  return old || next;
}
async function part(e) {
  const data = await caches.open(DATA), { url } = e.request;
  await coming.get(url);
  const had = await data.match(url);
  if (had) return had;
  const r = await fetch(e.request);
  if (r.ok && !spare()) { const copy = r.clone(); e.waitUntil(arriving(url, data.put(url, copy)).catch(() => {})); }
  return r;
}
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  if (!e.request.url.startsWith(HOME)) return;
  if (e.request.url.startsWith(`${HOME}parts/`)) return e.respondWith(part(e));
  if (e.request.mode !== 'navigate') return;
  if (e.request.url.split(/[?#]/)[0] === HOME) return e.respondWith(open(e));
  // The pages per language only lead to the app, so without a signal that is what opens.
  e.respondWith(fetch(e.request).catch(async () => await page() || await page(NEXT) ? Response.redirect(HOME) : Response.error()));
});
// The page says which version it is and which parts it has. The first time they came past this script, and are taken from the browser's own cache.
// The answer: which parts of the kept page are kept with it.
addEventListener('message', e => e.waitUntil((async () => {
  await inTurn(async () => {
    const { version, parts } = e.data, versions = async () => [versionOf(await page()), versionOf(await page(NEXT))], have = await versions();
    // What is kept may be newer than the page that asks, when it was fetched behind it.
    if (!have.includes(version) && !spare() && (!have.some(Boolean) || await latest(WAIT) === version)) await keep(await fetch(HOME, { cache: 'force-cache' }));
    const at = (await versions()).indexOf(version), files = at < 0 ? null : filesOf(await page([HOME, NEXT][at]));
    if (!files || spare()) return;
    for (const f of parts.flatMap(p => files[p] || [])) await bring(f, { cache: 'force-cache' });
    await turnOver();
  });
  const now = await page(), files = filesOf(now) || {}, all = new Set((await (await caches.open(DATA)).keys()).map(r => r.url));
  e.source.postMessage({ kept: !!now, parts: Object.keys(files).filter(p => files[p].every(f => all.has(f))) });
})().catch(() => {})));
