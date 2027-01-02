// The Chinese texts that data/english.txt gives in English: everything on the cards of stops and universities, the safety zones, the
// driving rules, the emergency numbers, the park guides, park-and-ride, the ferries, the sights, the flights, the cruises and Antarctica. Exactly as the page asks for them, so a text that
// changes loses its translation, and `node build.mjs` stops until it has a new one.
//   node build.mjs && node tools/english.mjs      lists what has no translation, by stop or country
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const HAN = /[\u3400-\u9fff]/;
export const noEmoji = s => s.replace(/^[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D\s★]+/u, ''); // as in src/app.js
const LATIN_TAIL = /[A-Za-zÀ-ž][^\u2e80-\u9fff\uff00-\uffef]*$/; // a name that ends in Latin letters is shown by those, see guideName
const only = s => LATIN_TAIL.test(s || '') ? '' : s;
const own = x => /[\u3040-\u9fff]/.test(x.latin) ? x.name : ''; // shown when a name of their own is in Chinese or Japanese script, see ownName

// [group, [kind, text]...]: a stop, a country, or a region of one
export function cardTexts(d) {
  const groups = [], add = (id, list) => { const rows = list.filter(([, s]) => s && HAN.test(s)); if (rows.length) groups.push([id, rows]); };
  const lines = list => (list || []).flatMap(x => [['line', x.name], ['number', x.show], ['line note', x.note]]);
  const guide = g => !g ? [] : [...(g.access ? (g.access.note.match(/[^。]+。?/g) || []).map(x => ['getting in', x]) : []), // shown sentence by sentence
    ...(g.rules || []).flatMap(x => [['driving zone', x.name], ['driving zone rule', x.note]]),
    ...(g.entrances || []).flatMap(x => [['entrance', only(x.name)], ['entrance road', x.road], ['entrance season', x.season], ['entrance note', x.note]]),
    ...(g.viewpoints || []).flatMap(x => [['viewpoint', only(x.name)], ['viewpoint note', x.note], ['walk', x.walk]]),
    ...(g.wildlife || []).flatMap(x => [['animal', x.name], ['animal warning', x.note]]),
    ...(g.hazards || []).flatMap(x => [['hazard', x.name], ['hazard warning', x.note]]),
    ...(g.camps || []).flatMap(x => [['campground', only(x.name)], ['campground season', x.season], ['campground price', x.price], ['campground booking', x.reserve]])];
  const ride = r => !r ? [] : [['park and ride', r.verdict], ...r.park.flatMap(x => [['parking lot', x.name], ['ride into town', x.ride], ['parking cost', x.cost], ['height limit', x.tall]]), ['transit ticket', r.ticket], ['last train', r.last],
    ...(r.trips || []).flatMap(x => [['day trip', only(x.to)], ['day trip by', x.by]])];
  const road = h => h ? [['breakdown', h.how], ['towing cost', h.cost]] : [];
  for (const [id, p] of Object.entries(d.POIS)) {
    const micro = d.CITY_MICRO[id], roads = d.PARK_ROADS.parks[id], fee = d.PASSES.stops[id];
    add(id, [['summary', p.summary], ['hours', p.hours], ['before you go', p.cutoff], ['booking', p.reserve], ['reality headline', p.truth && noEmoji(p.truth.badge)], ['reality', p.truth?.fact],
      ['why visit', p.why], ['access', p.tour], ['town', p.town], ['advisory', p.advisory?.text], ['notice', d.NOTICES?.[id]?.text], ['time to allow', d.STAYS.stops[id]?.note], ['fees', fee?.note],
      ['ticket', d.COSTS.tickets[id]?.label], ['weather station', d.CLIMATE[id]?.place], ['photo', d.PHOTOS[id]?.caption], ['photo by', !d.PHOTOS[id]?.title && d.PHOTOS[id]?.by], ...(d.MORE_PHOTOS[id] || []).flatMap(p => [['photo', p.caption], ['photo by', !p.title && p.by]]),
      ['what it looks like', d.INTROS[id]?.text], ...Object.values(d.INTROS[id]?.views || {}).map(x => ['what one sees there', x]),
      ...(micro?.zones || []).flatMap(z => [['zone', z.name], ['zone note', z.note], ['zone hotels', z.hotels], ['zone advice', z.advice]]), ...(micro?.foods || []).flatMap(f => [['food', noEmoji(f.name)], ['food why', f.why]]),
      ...(micro?.viral || []).map(v => ['photo spot', noEmoji(v.name)]),
      ...(roads?.roads || []).flatMap(r => [['road', only(r.name)], ['stretch', r.stretch], ['closure', r.how], ['closure note', r.note]]),
      ...(roads?.gate ? [['entrance', only(roads.gate.name)], ['entrance why', roads.gate.why], ['entrance avoid', roads.gate.avoid]] : []),
      ...(roads?.drive ? [['drive', only(roads.drive.name)], ['drive note', roads.drive.note], ...(roads.drive.stops || []).map(x => ['drive stop', only(typeof x === 'string' ? x : x.name)])] : []), ...guide(d.GUIDES[id]), ['at the sea', d.SEA?.stops[id]?.text], ['sea rescue', d.SEA?.stops[id]?.number?.what], ['limits for cars', d.LIMITS.stops[id]?.text], ['parking', d.PARKING.stops[id]?.text], ...ride(d.TRANSIT.cities[id]),
      ...(d.AIR.places[id] ? [[d.AIR.rides[id] ? 'sightseeing flights' : 'no sightseeing flights', d.AIR.places[id].note], ...d.AIR.places[id].rules.map(x => ['flight rule', x.what])] : [])]);
  }
  for (const [code, c] of Object.entries(d.DRIVING.countries)) {
    const s = d.SOS.countries[code];
    add(`country ${code}`, [['alcohol', c.alcohol.note], ['speed', c.speed.note], ['tolls', c.toll.text], ['toll page', c.toll.site], ...c.rules.map(x => ['rule', x.text]), ['licence', c.licence?.text], ...Object.values(c.licence?.states || {}).map(x => ['licence', x.text]), ...Object.values(c.tips || {}).flatMap(list => list.map(x => ['driving tip', x.text])), ...road(s?.highway), ...lines(s?.lines), ...(s?.tips || []).map(x => ['tip', x])]);
  }
  for (const [code, r] of Object.entries(d.SOS.regions)) add(`region ${code}`, [['region', r.name?.zh], ...road(r.highway), ...lines(r.lines)]);
  for (const [id, r] of Object.entries(d.SOS.cities)) add(`city ${id}`, [...road(r.highway), ...lines(r.lines)]);
  add('offices abroad', d.SOS.consular.flatMap(x => [['office', x.name], ['number', x.show], ['office note', x.note]]));
  for (const [id, camps] of Object.entries(d.US_CAMPS.parks)) add(`NPS campgrounds ${id}`, camps.map(c => ['campground season', c.season]));
  for (const x of Object.values(d.PASSES.passes)) add(`pass ${x.name}`, [['pass name', x.name], ['price', x.price], ['covers', x.covers]]);
  add('roads shut in winter', d.WINTER.roads.map(r => ['road', only(r.name)]));
  add('ferry companies', Object.values(d.FERRIES.firms).flatMap(c => [['vehicle rules', c.limits], ['safety record', c.safety]]));
  for (const l of d.FERRIES.lines) add(`ferry ${l.a}-${l.b}`, [['no longer sails', l.stopped], ['vehicle rules', l.limits], ['rental car', l.rental], ['border', l.border], ['note', l.note], ...l.firms.flatMap(f => [['how often', f.often], ['season', f.season], ['fare', f.price]])]);
  for (const [id, list] of Object.entries(d.CITY_ATTRACTIONS)) add(`sights ${id}`, list.flatMap(x => [['sight', only(x.name)], ['sight why', x.why], ['sight note', x.note],
    ['sight review', x.review?.replace(/^客觀真實評價：/, '')], ['sight hours', x.hours], ['sight last entry', x.cutoff], ['sight booking', x.reserve], ['sight time to allow', d.STAYS.sights[x.id]?.note]]));
  const firm = o => [['phone', o.phone?.show], ['phone note', o.phone?.note], ['licence', o.licence?.what], ['baggage', o.bags?.what], ['small planes', o.small], ['help', o.help?.what], ['banned', o.banned],
    ...o.accidents.map(x => ['accident', x.what]), ['safety record', o.safety_note]];
  for (const [id, list] of Object.entries(d.AIR.rides)) add(`flights ${id}`, list.flatMap(r => [['flight', own(r)], ['what you see', r.sees], ['when', r.when], ['takes off from', r.from.name], ['price note', r.price?.note],
    ['limits', r.limits], ['weather', r.weather], ['booking', r.book], ['flight note', r.note]]));
  for (const o of Object.values(d.AIR.operators)) add(`flight company ${o.latin}`, [['company', own(o)], ...firm(o)]);
  for (const [code, a] of Object.entries(d.HOPS.airports)) add(`airport ${code}`, [['rental car', a.rental?.what], ['way into town', a.town?.what]]);
  for (const o of Object.values(d.HOPS.airlines)) add(`airline ${o.latin}`, firm(o));
  for (const [key, r] of Object.entries(d.HOPS.routes)) add(`flight ${key}`, [['stops', r.stops !== '直飛' && r.stops], ['route note', r.note], ['with a car', r.alt?.what], ['rental car', r.alt?.rental],
    ...r.airlines.flatMap(x => [['operated by', only(x.operated_by)], ['how often', x.flights], ['price note', x.price?.note]])]);
  for (const [id, p] of Object.entries(d.CRUISE.ports)) add(`cruise port ${id}`, [...p.terminals.map(x => ['terminal', only(x.name)]), ['parking', p.parking?.text], ['parking', p.parking_none], ...(p.tips || []).map(x => ['tip', x]), ['timetable', p.schedule_none],
    ...p.trips.flatMap(x => [['cruise', x.name], ...[...x.calls, ...(x.scenic || []), x.ends_at].map(y => ['port of call', only(y)]), ['where it ends', x.to_note], ['cruise note', x.plan_note], ['sailing', x.price?.sailing], ...(x.others || []).map(y => ['other company', y])])]);
  for (const l of Object.values(d.CRUISE.lines)) add(`cruise line ${l.latin}`, [...l.emergency.flatMap(e => [['phone hours', e.hours], ['phone note', e.note]]), ['no emergency number', l.emergency_note], ['on board', l.onboard?.text],
    ...l.incidents.map(x => ['accident', x.what]), ...l.actions.map(x => ['penalty', x.what])]);
  for (const [id, s] of Object.entries(d.ICE.sites)) add(`antarctica ${id}`, [['what there is', s.what], ['rules here', s.rule]]);
  for (const [id, w] of Object.entries(d.ICE.ways)) add(`way to antarctica ${id}`, [['way', w.name], ['what it is', w.what], ...w.firms.map(f => ['company note', f.note]), ...(w.prices || []).map(p => ['price of', p.what])]);
  for (const g of d.ICE.rules) add(`antarctica ${g.key}`, g.list.map(r => ['rule', r.zh]));
  // The nights: rules by country or region, places, and what the entries of a long official list share.
  for (const [code, r] of Object.entries(d.NIGHTS.rules)) add(`nights ${code}`, Object.entries(r).map(([k, x]) => [k, x.text]));
  for (const [id, r] of Object.entries(d.NIGHTS.cities)) for (const [k, x] of Object.entries(r)) add(`night rule ${id} ${k}`, [['rule', x.text]]);
  for (const x of [...d.NIGHTS.places, ...d.NIGHTS.lists]) add(`night at ${x.name || x.title}`, [['place', only(x.name)], ['price', x.price], ['season', x.open], ['note', x.note], ...Object.values(x.at || {}).map(y => ['note', y.note])]);
  for (const x of d.ANIME.places) add(`anime ${x.id}`, [['place', only(x.name)], ['what it has to do with the anime', x.text], ['photo', x.photo?.caption]]);
  add('road numbers', Object.values(d.HWY_CORRIDORS).map(c => ['road', c.hwy]));
  return groups;
}
export const readEnglish = text => new Map(text.split('\n').filter(l => l && !l.startsWith('# ')).map(l => l.split('\t')).map(([zh, en]) => [zh, en]));

// The data as the app has them once all has come: those in the page and those in the files it names (parts/, see build.mjs), put together again.
// `parts`: 'places', 'routes' with the roads, 'cards' for what is common to them and on every shelf, 'english', or the name of one part.
export function filesIn(page) { return JSON.parse(/id="data-files">(.*?)<\/script>/.exec(page)[1]); }
export function pageData(page, parts = ['places', 'routes', 'cards', 'english']) {
  const data = {}, files = filesIn(page), all = Object.keys(files), english = all.filter(x => x.endsWith('-en'));
  const which = { routes: ['roads', 'routes'], cards: all.filter(x => !['roads', 'routes', ...english].includes(x)), english };
  const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x), fill = (a, b) => { for (const [k, v] of Object.entries(b)) if (isMap(a[k]) && isMap(v)) fill(a[k], v); else if (k.endsWith('+')) a[k.slice(0, -1)].push(...v); else a[k] = v; };
  for (const part of parts) {
    if (part === 'places') fill(data, JSON.parse(/id="data-places">(.*?)<\/script>/.exec(page)[1]));
    else for (const name of which[part] || [part]) for (const file of Object.keys(files[name])) fill(data, JSON.parse(readFileSync(new URL(`../parts/${file}`, import.meta.url), 'utf8')));
  }
  // what the page leaves out because it has said it already, see build.mjs
  for (const [id, p] of Object.entries(data.POIS || {})) {
    if (p.name) p.id = id;
    if (p.i18n?.ko) for (const l of ['fr', 'es']) p.i18n[l] ||= p.latin || p.name.match(/^.*[\u2e80-\u9fff\uff00-\uffef]\s*([^\u2e80-\u9fff\uff00-\uffef]+)$/)?.[1] || p.name;
  }
  return data;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let known = new Map();
  try { known = readEnglish(readFileSync(new URL('../data/english.txt', import.meta.url), 'utf8')); } catch { /* none yet */ }
  for (const [id, rows] of cardTexts(pageData(readFileSync(new URL('../index.html', import.meta.url), 'utf8')))) for (const [kind, text] of rows) if (!known.has(text)) console.log(`${id}\t${kind}\t${text}`);
}
