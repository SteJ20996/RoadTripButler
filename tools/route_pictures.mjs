// The picture shown with a link to a suggested route: its own map, and three of its stops. share/<language>/<route>.jpg, one for each page.
//   node build.mjs && node tools/route_pictures.mjs && node build.mjs      only those whose route or words have changed; `all` draws every one
// Needs Playwright, the map tiles and Google Fonts. data/route_pictures.json keeps what each was drawn from, so that a test can tell the old ones.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readWords } from './cn_words.mjs';
import { SIGN } from './logo.mjs';
import { ROUTE_PAGES, tripsOf } from './pages.mjs';
import { slugOf } from './route_pages.mjs';
import { CREDIT, leaflet, paint, pictureHtml } from './picture.mjs';

const LOOK = 1; // one more whenever the drawing itself is changed: then all are drawn again
const NAME = /^(.*[\u2e80-\u9fff\uff00-\uffef])\s*([^\u2e80-\u9fff\uff00-\uffef]+)$/;
const plainText = s => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
// free: what the site is | the days, the distance when a part is flown or sailed, the flights, the ferries | the days at a stop | driving on the right, on the left | alcohol | the emergency number, the number of the police | a route through several countries | on a picture without a map
const WORDS = {
  'zh-TW': { free: '免費自駕行程規劃', sum: ['{n} 天', '開車 {dist}', '搭機 {n} 段', '渡輪 {n} 段'], days: ['第 {a} 天', '第 {a} 天'], R: '靠右行駛', L: '靠左行駛', alcohol: '酒測上限 {n}%', all: '緊急電話 {n}', police: '報警 {n}', lands: '經過 {n} 國', sketch: '路線示意圖，不按比例', comma: '、' },
  'zh-CN': { free: '免费自驾游路线规划', sum: ['{n} 天', '开车 {dist}', '乘机 {n} 段', '渡轮 {n} 段'], days: ['第 {a} 天', '第 {a} 天'], R: '靠右行驶', L: '靠左行驶', alcohol: '酒驾标准 {n}%', all: '紧急电话 {n}', police: '报警 {n}', lands: '经过 {n} 国', sketch: '路线示意图，不按比例', comma: '、' },
  en: { free: 'Free road trip planner', sum: ['{n} days', '{dist} by car', '{n} flights', '{n} ferries'], days: ['Day {a}', 'Days {a}'], R: 'Drive on the right', L: 'Drive on the left', alcohol: 'Alcohol limit {n}%', all: 'Emergency {n}', police: 'Police {n}', lands: '{n} countries', sketch: 'Route sketch, not to scale', comma: ' · ' },
};
const put = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
// Where the limit is not the same all over the country, or for everyone at the wheel of a car, see the notes in data/driving.json.
const VARIES = new Set(['CA', 'GB', 'MX', 'AR']);
// On a route with one of these the lands are not counted: it is not a country of its own, or not everyone counts it as one.
const UNCOUNTED = new Set(['PF', 'NC', 'CK', 'GU', 'MP', 'PR', 'HK', 'MO', 'TW']);

// What stands on every picture, by its path. read: a file of the site by its name; toSimplified: src/simplified.js. The names are those of the pages.
export function routePictures({ core, data, read, toSimplified }) {
  // For a stop whose page lists no sights, the ones its text names: id, Chinese, English.
  const named = Object.fromEntries(read('data/route_sights.txt').trim().split('\n').map(l => l.split('\t')).map(([id, zh, en]) => [id, { 'zh-TW': zh.split('、'), 'zh-CN': toSimplified(zh).split('、'), en: en.split(' · ') }]));
  const { POIS, DAY_COLORS, DRIVING } = data, out = {}, trips = tripsOf(core, POIS);
  const at = id => [POIS[id].lat, POIS[id].lon], round = pts => pts.map(p => p.map(v => +v.toFixed(3)));
  for (const { path, lang, tag } of ROUTE_PAGES) {
    const w = WORDS[lang], zh = lang !== 'en', list = read(`${path}.html`);
    for (const x of trips) {
      const slug = slugOf(x.id), html = read(`${path}/${slug}.html`), days = x.trip.days, route = [...new Set(x.trip.route)];
      const [, name, facts] = list.match(new RegExp(`<li><a href="/${path}/${slug}">([^<]+)</a>.*\\n<small>.*\\n<small>(.*?)</small>`));
      const season = x.months ? plainText(facts.match(/<b>(.*?)<\/b>/)[1]) : '', told = html.match(/<meta name="description" content="([^"]*)"/)[1];
      // The distance is the one the page of the route gives, by car: 28 miles on Hawaii, not the 713 with the flights between the islands. A route from island to island by ferry alone has none.
      const dist = told.match(/([\d,]+ ?(?:公里|英里|km|mi))(?:，[約约]| by car)/)?.[1].replace(/(\d)(\p{Script=Han})/u, '$1 $2');
      const [flights, ferries] = [/(?:搭機 |乘机 |flights: )(\d+)/, /(?:渡[輪轮] |ferries: )(\d+)/].map(r => +(told.match(r)?.[1] || 0));
      const sum = [put(w.sum[0], { n: days.length }), dist && (flights || ferries) ? put(w.sum[1], { dist }) : dist, ...[flights, ferries].map((n, i) => n && put(w.sum[i + 2], { n }).replace(/^1 (flight|ferr)(s|ies)/, (_, a) => a === 'ferr' ? '1 ferry' : `1 ${a}`))].filter(Boolean).join(' · ');
      const stop = Object.fromEntries([...html.matchAll(/<section class="stop" id="(\w+)">\n<h3>\d+\. (.*?)(?: <small>.*?<\/small>)?<\/h3>([\s\S]*?)<\/section>/g)].map(([, id, title, body]) => {
        const sights = [...body.matchAll(/<li><b>([\s\S]*?)<\/b>/g)].map(m => plainText(m[1])).map(s => zh ? (s.match(NAME)?.[1] || s).replace(/[與与]$/, '') : s); // "沙丘停車場與 Medano Creek"
        return [id, { id, name: plainText(title), sights: sights.length ? sights : named[id]?.[lang] || [] }];
      }));
      const short = id => stop[id].name.split(zh ? /[與与・]|（| \/ / : / & | and |, | \(| \/ /)[0].trim();
      const daysAt = id => { const n = days.flatMap((d, i) => d.legs.some(l => l.to === id && l.part === l.parts) || d.stay === id ? [i + 1] : []); return n.length ? [...new Set([n[0], n.at(-1)])] : [1]; };
      // The end of a route that does not come back, then the stops worth it most, in the order they are visited.
      const last = x.end && x.end !== x.origin ? [x.end] : [], rest = route.filter(id => id !== x.origin);
      const shown = [...new Set([...last, ...(x.see || []), ...rest])].filter(id => rest.includes(id)).slice(0, 3).sort((a, b) => route.indexOf(a) - route.indexOf(b));
      const rules = x.lands.map(c => DRIVING.countries[c]), one = f => { const all = new Set(rules.map(f)); return all.size === 1 ? [...all][0] : null; };
      const side = one(r => r?.side), all = one(r => r?.emergency.all), police = x.lands.length === 1 && !all && rules[0].emergency.police;
      const alcohol = x.lands.some(c => VARIES.has(c)) || x.stops.some(id => POIS[id].state === 'UT') ? null : one(r => r?.alcohol?.limit ?? null);
      // The lines as the app draws them, a crossing of the date line in one piece.
      let lines = days.flatMap((d, i) => d.legs.flatMap(l => (l.way ? core.crossingPaths(l.way) : l.sea ? l.part === 1 ? core.seaPaths(l.from, l.to).slice(0, 1).map(pts => ({ pts, sea: true })) : [] : core.drivePaths(l)).filter(p => !p.again && p.pts.length > 1)
        .map(p => ({ pts: p.pts, sea: !!p.sea, color: DAY_COLORS[i % DAY_COLORS.length] }))));
      const lons = [...lines.flatMap(l => l.pts), ...route.map(at)].map(p => p[1]), over = Math.max(...lons) - Math.min(...lons) > 180, wrap = ([a, o]) => [a, over && o < 0 ? o + 360 : o];
      // Routes in China go without a map, and those that run east to west are drawn taller, to fill the space.
      const plain = x.lands.includes('CN');
      let tall = p => p;
      if (plain) {
        const la = route.map(id => POIS[id].lat), lo = route.map(id => POIS[id].lon), h = Math.max(...la) - Math.min(...la), wide = (Math.max(...lo) - Math.min(...lo)) * Math.cos(la[0] * Math.PI / 180), k = Math.min(3, Math.max(1, wide * .75 / h)), mid = (Math.max(...la) + Math.min(...la)) / 2;
        tall = ([a, o]) => [mid + (a - mid) * k, o];
      }
      const place = pts => round(pts.map(p => tall(wrap(p)))), spot = id => place([at(id)])[0];
      lines = lines.map(l => ({ ...l, pts: place(l.pts) }));
      out[`${path}/${slug}`] = {
        lang, tag, name: plainText(name), sum, free: w.free, comma: w.comma, credit: plain ? w.sketch : CREDIT,
        stops: shown.map(id => { const d = daysAt(id); return { ...stop[id], short: short(id), days: put(w.days[d.length - 1], { a: d.join('–') }) }; }),
        chips: [season, x.lands.length > 1 && !x.lands.some(c => UNCOUNTED.has(c)) && put(w.lands, { n: x.lands.length }), side && w[side], all ? put(w.all, { n: all }) : police ? put(w.police, { n: police }) : '', alcohol !== null && put(w.alcohol, { n: alcohol })].filter(Boolean),
        map: { plain, sign: SIGN, lines, rest: rest.filter(id => !shown.includes(id)).map(spot), pins: [{ at: spot(x.origin), mark: '★', name: short(x.origin), look: 'from' }, ...shown.map((id, i) => ({ at: spot(id), mark: i + 1, name: short(id), look: '' }))] },
      };
    }
  }
  return out;
}
export const markOf = picture => createHash('sha256').update(JSON.stringify([LOOK, picture])).digest('hex').slice(0, 10);

const STYLE = `h1{font-size:42px;white-space:normal;text-wrap:balance;word-break:keep-all;overflow-wrap:anywhere}header{padding:26px 40px 22px}header b small{margin-left:auto;font:600 20px/1 var(--face);opacity:.85}
.stop{grid-template-columns:44px minmax(0,1fr) auto}.stop h3,.stop span{white-space:nowrap}.stop p{min-height:30px;font-size:23px;white-space:nowrap;color:#333}.facts{display:flex;gap:8px}.facts span{padding:6px 11px;border-radius:9px;background:#e9eefb;color:${SIGN};font-size:20px;font-weight:700;white-space:nowrap}
h2{white-space:nowrap}.plain #map{background:#eef1f5}.plain .by{font:500 13px/1.3 var(--face)}`;
// In the page: what does not fit is left out or written smaller, never cut.
const fit = P => {
  const $ = s => [...document.querySelectorAll(s)], h1 = $('h1')[0], bad = [], wide = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width; };
  for (let size = 42; size > 30 && h1.getBoundingClientRect().height > size * 1.22 * 2 + 4; size -= 2) h1.style.fontSize = `${size - 2}px`;
  for (let size = 27; size > 21 && wide($('h2')[0]) > 556; size--) $('h2')[0].style.fontSize = `${size - 1}px`;
  P.stops.forEach((s, i) => {
    const box = $('.stop')[i], h3 = box.querySelector('h3'), p = box.querySelector('p'), room = () => h3.getBoundingClientRect().width;
    for (const [text, size] of [[s.name, 29], [s.name, 26], [s.short, 29], [s.short, 26], [s.short, 23]]) { h3.textContent = text; h3.style.fontSize = `${size}px`; if (wide(h3) <= room()) break; }
    const taken = []; // as many sights as the line holds
    for (const x of s.sights) { p.textContent = [...taken, x].join(P.comma); if (taken.length < 3 && wide(p) <= 556) taken.push(x); }
    p.textContent = taken.join(P.comma);
    if (!taken.length) bad.push(`nothing said of ${s.name}`);
  });
  const facts = $('.facts')[0];
  while (facts.scrollWidth > facts.clientWidth) facts.lastElementChild.remove();
  return bad;
};
// Each name goes to the side of its pin where it touches nothing and hides little of the route; the pins themselves move apart when they lie on one another.
const settle = P => {
  const pins = [...document.querySelectorAll('.pin')], spots = pins.map(p => [parseFloat(p.style.left), parseFloat(p.style.top)]), size = pins.map(p => { const r = p.querySelector('span').getBoundingClientRect(); return [r.width, r.height]; });
  for (let turn = 0; turn < 60; turn++) for (let i = 0; i < pins.length; i++) for (let j = 0; j < i; j++) {
    const [a, b] = [spots[i], spots[j]], dx = a[0] - b[0], dy = a[1] - b[1], gap = Math.hypot(dx, dy), push = (56 - gap) / 2;
    if (push > 0) for (const [s, sign] of [[a, 1], [b, -1]]) { s[0] = Math.min(530, Math.max(30, s[0] + sign * push * (gap ? dx / gap : 1))); s[1] = Math.min(566, Math.max(30, s[1] + sign * push * (gap ? dy / gap : 0))); }
  }
  // Left, top, right and bottom of a name on each side of its pin: beside it, above it and below it, and beside it a little higher or lower.
  const sides = ([x, y], [w, h]) => [[x + 27, y - h / 2], [x - 27 - w, y - h / 2], [x - 23, y - 29 - h], [x + 23 - w, y - 29 - h], [x - w / 2, y - 29 - h], [x - 23, y + 29], [x + 23 - w, y + 29], [x - w / 2, y + 29], ...[-24, 24].flatMap(d => [[x + 27, y - h / 2 + d], [x - 27 - w, y - h / 2 + d]])].map(([l, t]) => [l, t, l + w, t + h]);
  const names = spots.map((s, i) => sides(s, size[i])), marks = spots.map(([x, y]) => [x - 23, y - 23, x + 23, y + 23]);
  const meet = (r, t) => { const w = Math.min(r[2], t[2]) - Math.max(r[0], t[0]) + 3, h = Math.min(r[3], t[3]) - Math.max(r[1], t[1]) + 3; return w > 0 && h > 0 ? 100 + Math.min(w, h) : 0; };
  const road = P.lines.flatMap(l => l.pts.map(q => { const c = map.latLngToContainerPoint(q); return [c.x, c.y]; })).filter((q, i, all) => !i || Math.hypot(q[0] - all[i - 1][0], q[1] - all[i - 1][1]) > 2), dots = P.rest.map(q => { const c = map.latLngToContainerPoint(q); return [c.x, c.y]; });
  // What a name costs by itself: outside the map, on another pin, on the route, on the dot of another stop.
  const alone = names.map((all, i) => all.map((r, k) => { const inside = ([x, y]) => x > r[0] - 3 && x < r[2] + 3 && y > r[1] - 3 && y < r[3] + 3;
    return (Math.max(0, 6 - r[0]) + Math.max(0, r[2] - 554) + Math.max(0, 6 - r[1]) + Math.max(0, r[3] - 592)) * 20 + marks.reduce((n, m, j) => n + (j === i ? 0 : meet(r, m)), 0) + Math.min(40, road.filter(inside).length * .5) + dots.filter(inside).length * 4 + k * .1; }));
  // Where there is no room at all, one stop keeps its number alone: its name stands on the right. That of the start is only here.
  names.forEach((all, i) => { all.push(null); alone[i].push(i ? 80 : 400); });
  let best = [Infinity];
  const seek = (i, picked, n) => {
    if (n >= best[0]) return;
    if (i === pins.length) { best = [n, picked]; return; }
    for (let k = 0; k < names[i].length; k++) seek(i + 1, [...picked, k], n + alone[i][k] + picked.reduce((m, q, j) => m + (names[j][q] && names[i][k] ? meet(names[j][q], names[i][k]) : 0), 0));
  };
  seek(0, [], 0);
  pins.forEach((p, i) => { const [l, t] = names[i][best[1][i]] || [], e = p.querySelector('span'); p.style.left = `${spots[i][0]}px`; p.style.top = `${spots[i][1]}px`; e.style.cssText = l === undefined ? 'display:none' : `inset:${t - spots[i][1] + 20}px auto auto ${l - spots[i][0] + 20}px;transform:none`; });
  return best[0];
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { pageData } = await import('./english.mjs'), { chromium } = createRequire(import.meta.url)('playwright');
  const file = p => fileURLToPath(new URL(`../${p}`, import.meta.url)), read = p => readFileSync(file(p), 'utf8'), app = read('index.html'), data = pageData(app), core = new Function(`${read('src/core.js')};return createCore`)()(data);
  const { toSimplified } = new Function(`${read('src/simplified.js')};return makeSimplified`)()(JSON.parse(read('data/t2s_chars.json')), readWords(read('data/cn_words.txt')));
  const pictures = routePictures({ core, data, read, toSimplified }), LIST = 'data/route_pictures.json', had = existsSync(file(LIST)) ? JSON.parse(read(LIST)) : {}, want = process.argv.slice(2), have = {};
  const jobs = Object.entries(pictures).filter(([path, p]) => want.includes('all') || want.some(s => path.endsWith(`/${s}`) || path === s) || !want.length && (had[path] !== markOf(p) || !existsSync(file(`share/${path}.jpg`))));
  for (const { path } of ROUTE_PAGES) { mkdirSync(file(`share/${path}`), { recursive: true }); for (const f of readdirSync(file(`share/${path}`))) if (!pictures[`${path}/${f.replace(/\.jpg$/, '')}`]) rmSync(file(`share/${path}/${f}`)); }
  const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 1200, height: 630 } }), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'), wrong = [];
  // The three languages show the same map: each tile is asked for once.
  const tiles = new Map();
  await context.route('https://services.arcgisonline.com/**', async r => {
    const url = r.request().url();
    if (!tiles.has(url)) tiles.set(url, r.fetch().then(async a => ({ status: a.status(), contentType: 'image/jpeg', body: await a.body(), headers: { 'access-control-allow-origin': '*' } })));
    await tiles.get(url).then(a => r.fulfill(a), () => { tiles.delete(url); return r.abort(); });
  });
  const save = () => writeFileSync(file(LIST), `${JSON.stringify(Object.fromEntries(Object.keys(pictures).flatMap(k => have[k] || had[k] ? [[k, have[k] || had[k]]] : [])), null, 1)}\n`);
  let next = 0;
  const work = async () => {
    const page = await context.newPage();
    while (next < jobs.length) {
      const [path, P] = jobs[next++];
      for (let turn = 1; ; turn++) try {
        await page.setContent(pictureHtml({ app, lang: P.lang, tag: P.tag, style: STYLE, credit: P.credit,
          main: `<header><b>RoadTrip Butler<small>${P.free}</small></b><h1>${esc(P.name.replace(/\//g, '/\u2060'))}</h1></header><section><h2>${esc(P.sum)}</h2>${P.stops.map((s, i) => `<div class="stop"><i>${i + 1}</i><h3>${esc(s.name)}</h3><span>${s.days}</span><p>${esc(s.sights.join(' '))}</p></div>`).join('')}<div class="facts">${P.chips.map(c => `<span>${esc(c.replace(/^./, a => a.toUpperCase()))}</span>`).join('')}</div></section>` }), { waitUntil: 'networkidle' });
        if (P.map.plain) await page.evaluate(() => document.body.classList.add('plain'));
        await page.addScriptTag({ content: leaflet });
        const bad = await page.evaluate(fit, P);
        await page.evaluate(paint, P.map);
        const cost = await page.evaluate(settle, P.map);
        if (cost > 180) bad.push(`names on the map are in each other's way: ${cost.toFixed(0)}`);
        bad.push(...await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,p,.stop span,.facts span')].filter(e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return b.right > 1164 || b.bottom > 624; }).map(e => `too long: ${e.textContent}`)));
        if (bad.length) wrong.push(`${path}: ${bad.join(' | ')}`);
        await page.screenshot({ path: file(`share/${path}.jpg`), type: 'jpeg', quality: 74 });
        have[path] = markOf(P);
        break;
      } catch (e) { if (turn === 3) throw e; }
      if (next % 40 === 0) { save(); console.log(`${next} of ${jobs.length}`); }
    }
    await page.close();
  };
  try { await Promise.all([1, 2, 3, 4].map(work)); } finally { save(); }
  await browser.close();
  console.log(`${jobs.length} pictures drawn${wrong.length ? `\nlook at these:\n${wrong.join('\n')}` : ''}`);
}
