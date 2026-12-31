// Assembles src/, data/ and vendor/ into one self-contained HTML file: node build.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { addStops, addAreas, addCampuses, addNames, addPorts, addRoads, addSights, markMedia, movePins } from './tools/add_stops.mjs';
import { readTickets } from './tools/costs.mjs';
import { ferriesFor, shortFerries } from './tools/ferries.mjs';
import { lodgingFor } from './tools/lodging.mjs';
import { noEmoji, cardTexts, readEnglish } from './tools/english.mjs';
import { readWords } from './tools/cn_words.mjs';
import { LOGO_CSS, logoCss } from './tools/logo.mjs';
import { headOf, introOf, makePages, serverPlaces, SITE_NAME } from './tools/pages.mjs';
import { lines, makeNames, nameAll } from './tools/tw_names.mjs';
import { addWinter } from './tools/winter.mjs';
import { setIceZooms, setSightZooms, setZooms } from './tools/zoom_from.mjs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const b64 = p => readFileSync(new URL(p, import.meta.url)).toString('base64');

const all = JSON.parse(read('data/sjrt01_full_geo_data.json'));
const keep = ['POIS', 'CITY_MICRO', 'HWY_CORRIDORS', 'CITY_ATTRACTIONS', 'REGION_PRESETS', 'DAY_COLORS', 'WEEK_COLORS'];
// One name for a place: the original cards often write the mainland's, the texts added later the one used in Taiwan.
const data = nameAll(Object.fromEntries(keep.map(k => [k, all[k]])), makeNames(read('data/tw_names.txt')));
// Later research is kept apart from the original catalogue and may only add to it.
const more = JSON.parse(read('data/expansion_eu_ea.json'));
for (const [id, city] of Object.entries(more.cities)) {
  for (const [key, value] of [['CITY_MICRO', city.micro], ['CITY_ATTRACTIONS', city.attractions]]) {
    if (!value) continue;
    if (data[key][id]) throw new Error(`${key}.${id} already exists in the original data`);
    data[key][id] = value;
  }
  if (city.notice) (data.NOTICES ||= {})[id] = city.notice;
}
// Safety zones and photo spots for large cities whose original cards had none.
for (const [id, { micro, notice }] of Object.entries(JSON.parse(read('data/big_cities.json')).cities)) {
  if (data.CITY_MICRO[id]) throw new Error(`big_cities.json: ${id} already has a city map`);
  data.CITY_MICRO[id] = micro;
  if (notice) (data.NOTICES ||= {})[id] = notice;
}
addStops(data, JSON.parse(read('data/east_parks.json')));
addStops(data, JSON.parse(read('data/world_stops.json')));
addStops(data, JSON.parse(read('data/more_stops.json')));
addStops(data, JSON.parse(read('data/asia_stops.json')));
addStops(data, JSON.parse(read('data/extra_stops.json')));
addSights(data, JSON.parse(read('data/city_sights.json')));
addSights(data, JSON.parse(read('data/asia_sights.json')));
// Which stops the map leaves out when it is zoomed out, and from which zoom each comes in.
setZooms(data, Object.fromEntries(read('data/fame.txt').split('\n').filter(l => l && l[0] !== '#').map(l => [l.split('|')[0], +l.split('|')[2]])));
// Food beyond the Asian places the catalogue lists, for its cities elsewhere: what to eat, and the page that says so.
const foods = JSON.parse(read('data/foods.json'));
for (const [id, list] of Object.entries(foods.cities)) {
  const micro = data.CITY_MICRO[id];
  if (!micro) throw new Error(`foods.json: ${id} has no city map`);
  micro.foods = [...(micro.foods || []), ...list.map(({ name, why, lat, lon, url, title, checked = foods.checked }) => ({ name, why, lat, lon, url, title, checked }))];
}

// Two original texts name the project's internal code or a map standard; visitors get plain words. Temple Square has a new address.
for (const [o, key, from, to] of [
  [data.CITY_MICRO.shanghai.zones[0], 'note', 'Google 路圖有 GCJ-02 偏移，SJRT01 已自動校正', 'Google 路圖在中國大陸會偏移，本站已自動校正'],
  [data.CITY_ATTRACTIONS.slc[0], 'resUrl', 'https://www.templesquare.com/', 'https://www.templesquare.org/eng/home'],
  [data.POIS.beijing, 'summary', 'Google 地圖中國大陸路網採用 GCJ-02 偏移且更新滯後', 'Google 地圖在中國大陸的道路位置會偏移，更新也較慢'],
]) {
  if (!o[key].includes(from)) throw new Error(`text to reword not found: ${from}`);
  o[key] = o[key].replace(from, to);
}

// The original cards came undated. Each was checked again: what was wrong is replaced here, never in the catalogue itself.
const checks = JSON.parse(read('data/card_checks.json'));
data.CHECKS = { checked: checks.checked, stops: {} };
for (const [id, c] of Object.entries(checks.stops)) {
  const p = data.POIS[id];
  for (const [key, text] of Object.entries(c.fix || {})) {
    const o = key in p.truth ? p.truth : p;
    if (!(key in o) || o[key] === text) throw new Error(`card_checks.json: nothing to correct in ${id}.${key}`);
    o[key] = text;
  }
  if (c.notice) (data.NOTICES ||= {})[id] = { ...c.notice, checked: checks.checked };
  data.CHECKS.stops[id] = { ...(c.sources && { sources: c.sources }), ...(c.open && { open: true }) };
}
markMedia(data);
movePins(data, checks); // and the corridors that end at a corrected pin

// Park guides and campgrounds. Stations with neither simply show no park section.
data.GUIDES = JSON.parse(read('data/parks.json')).parks;
data.PARK_ROADS = JSON.parse(read('data/park_roads.json'));
data.ROAD_LINES = JSON.parse(read('data/road_lines.json'));
data.ROAD_COUNTRIES = JSON.parse(read('data/road_countries.json'));
if (data.ROAD_COUNTRIES.roads.split(',').length !== data.ROAD_LINES.roads.length) throw new Error('road_countries.json is out of step with road_lines.json: run tools/road_countries.mjs');
addRoads(data, JSON.parse(read('data/east_roads.json')), JSON.parse(read('data/gap_roads.json')), JSON.parse(read('data/road_times.json')), JSON.parse(read('data/near_roads.json')));
addWinter(data, JSON.parse(read('data/winter_roads.json')), JSON.parse(read('data/winter_ways.json')).ways);
data.STAYS = JSON.parse(read('data/stays.json'));
const { top, trips } = JSON.parse(read('data/tours.json'));
data.TOURS = { top, trips };
// Sightseeing helicopters, planes, seaplanes and balloons, by stop.
{
  const { rides, places, operators } = JSON.parse(read('data/air_tours.json'));
  data.AIR = { rides, places, operators };
}
// Scheduled flights to and between islands.
{
  const { airports, airlines, routes, eu } = JSON.parse(read('data/island_flights.json'));
  data.HOPS = { airports, airlines, routes, eu };
}
// Public toilets of the cities, as tools/toilets.py wrote them down. They stay apart from the sights: another source, another licence.
data.TOILETS = JSON.parse(read('data/toilets.json'));
for (const id of Object.keys(data.TOILETS.cities)) if (!data.POIS[id]) throw new Error(`toilets.json: unknown stop ${id}`);
// Antarctica: where ships land, the ways to get there, and the rules. No stop of a road trip.
data.ICE = JSON.parse(read('data/antarctica.json'));
setIceZooms(data.ICE.sites, ['portlockroy', 'whalersbay', 'lemairechannel', 'nekoharbour', 'paradiseharbour', 'grytviken', 'stanley', 'capeevans', 'capeadare', 'fildespeninsula', 'brownbluff', 'detailleisland', 'pointwild', 'halfmoonisland', 'petermannisland', 'cuvervilleisland']);
// The ferries: ports, companies and lines.
data.FERRIES = ferriesFor(JSON.parse(read('data/ferries.json')), data.POIS);
Object.assign(data, shortFerries(data, JSON.parse(read('data/ferry_ways.json')), JSON.parse(read('data/road_ferries.json')).ferries));
// Every sight needs a time: from a page that says so (it has an address), or our estimate.
for (const line of read('data/sight_times.txt').split('\n')) {
  if (!line || line[0] === '#') continue;
  const [stop, name, min, max, url, title, note, day] = line.split('|');
  const a = data.CITY_ATTRACTIONS[stop]?.find(x => x.name === name);
  if (!a) throw new Error(`sight_times.txt: no sight ${stop} ${name}`);
  data.STAYS.sights[a.id] ||= { min: +min, ...(max && { max: +max }), ...(url && { url, title, checked: day || '2026-12-24' }), ...(note && { note }) };
}
for (const [stop, list] of Object.entries(data.CITY_ATTRACTIONS)) for (const a of list) if (!data.STAYS.sights[a.id]) throw new Error(`sight_times.txt: no time for ${stop} ${a.name}`);
data.PASSES = JSON.parse(read('data/passes.json'));
for (const [id, city] of Object.entries(JSON.parse(read('data/rv_cities.json')).cities)) {
  if (data.GUIDES[id]) throw new Error(`${id} has both a park guide and a city RV guide`);
  data.GUIDES[id] = city;
}
data.US_CAMPS = JSON.parse(read('data/campgrounds_us.json'));
// What the park pages say and the NPS list does not: a campground shut with no date to reopen, or a warning. Such a notice replaces the
// list's own dates, which end with the year and would make the campground look open again.
for (const { stops, name, shut, off, closed, text, url } of JSON.parse(read('data/campgrounds_us_notes.json')).camps) for (const id of stops) {
  const camp = data.US_CAMPS.parks[id]?.find(c => c.name === name);
  if (!camp) throw new Error(`campgrounds_us_notes.json: no campground ${id} ${name}`);
  Object.assign(camp, { url }, text && { season: text }, shut && { shut }, off && { off }, closed && { closed: [...camp.closed || [], ...closed].sort() });
  if (shut) delete camp.closed;
}
// Only what the estimate reads goes into the page; how each figure was found stays in the file.
data.COSTS = JSON.parse(read('data/costs.json'));
for (const list of [data.COSTS.fuel, data.COSTS.tolls]) for (const c of Object.values(list)) for (const k of ['basis', 'weak', 'unsure', 'raw', 'grade', 'car', 'year']) delete c[k];
data.COSTS.tickets = readTickets(read('data/tickets.txt'));
for (const id of Object.keys(data.COSTS.tickets)) if (!data.POIS[id]) throw new Error(`tickets.txt: unknown stop ${id}`);
// A photo for a stop, and what allows its use. Where the original lies and how it was cut stays in the file.
{
  const { photos, more = {}, elsewhere, terms, sites } = JSON.parse(read('data/photos.json'));
  // Further photos of a stop, for the journal: photos/<stop>-2.webp, -3 and so on. `sight` is the sight (its id) or the viewpoint (its name) it shows, `cover` says it may open a journal.
  data.MORE_PHOTOS = Object.fromEntries(Object.entries(more).map(([id, list]) => [id, list.map(({ sight, cover, by, author, title, caption, page, size, terms }) => ({ ...(sight && { sight }), ...(cover && { cover }), by, ...(author && { author }), ...(title && { title }), caption, page, size, terms }))]));
  data.PHOTOS = Object.fromEntries(Object.entries(photos).map(([id, { by, author, title, caption, page, size, terms }]) => [id, { by, ...(author && { author }), ...(title && { title }), caption, ...(page && { page }), size, terms }]));
  data.PHOTO_TERMS = Object.fromEntries(Object.entries(terms).map(([k, { name, url, alike }]) => [k, { name, url, ...(alike && { alike }) }]));
  data.OFFICIAL_PHOTOS = elsewhere; // places whose rules keep our photos off: where official ones stand
  data.PHOTO_SITES = Object.fromEntries(Object.entries(sites).map(([host, { name }]) => [host, name]));
}
for (const id of Object.keys({ ...data.PHOTOS, ...data.MORE_PHOTOS, ...data.OFFICIAL_PHOTOS })) if (!data.POIS[id]) throw new Error(`photos.json: unknown stop ${id}`);
// What a stop looks like, in words of its own: on its card and in the journal, there with what one sees from its viewpoints. One line of sources for all of it.
{
  const { checked, stops } = JSON.parse(read('data/intros.json'));
  data.INTROS = {};
  for (const [id, { text, sources = [], views = {} }] of Object.entries(stops)) {
    if (!data.POIS[id]) throw new Error(`intros.json: unknown stop ${id}`);
    for (const name of Object.keys(views)) if (!data.GUIDES[id]?.viewpoints.some(v => v.name === name)) throw new Error(`intros.json: no viewpoint ${id} ${name}`);
    const all = [...sources, ...Object.values(views).flatMap(v => v.sources)];
    data.INTROS[id] = { ...(text && { text }), ...(Object.keys(views).length && { views: Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v.text])) }), checked, sources: all.filter((x, i) => all.findIndex(y => y.url === x.url) === i) };
  }
}
data.DRIVING = JSON.parse(read('data/driving.json'));
for (const c of Object.values(data.DRIVING.countries)) { delete c.why; delete c.unsure; } // for whoever checks the data, not for the page
// What helps on the road there, by country: renting, fuel, parking and so on. The kinds are named in src/app.js.
{
  const { countries, licences } = JSON.parse(read('data/drive_tips.json'));
  const brief = ({ text, url, seen }) => ({ text, url, ...(seen && { unread: true }) });
  for (const [code, x] of Object.entries(licences)) data.DRIVING.countries[code].licence = { ...brief(x), ...(x.states && { states: Object.fromEntries(Object.entries(x.states).map(([s, y]) => [s, brief(y)])) }) };
  for (const [code, kinds] of Object.entries(countries)) data.DRIVING.countries[code].tips = Object.fromEntries(Object.entries(kinds).map(([k, list]) => [k, list.map(brief)]));
}
// Where cars are limited by hour, by permit or altogether. The quotes and doubts stay in the file.
{
  const { checked, stops } = JSON.parse(read('data/city_limits.json'));
  for (const id of Object.keys(stops)) if (!data.POIS[id]) throw new Error(`city_limits.json: unknown stop ${id}`);
  data.LIMITS = { checked, stops: Object.fromEntries(Object.entries(stops).map(([id, { page_date, until, quote, note, ...x }]) => [id, x])) };
}
// Where to leave the car, for stops that said nothing about it.
{
  const { checked, stops } = JSON.parse(read('data/parking.json'));
  for (const id of Object.keys(stops)) if (!data.POIS[id]) throw new Error(`parking.json: unknown stop ${id}`);
  data.PARKING = { checked, stops: Object.fromEntries(Object.entries(stops).map(([id, { page_date, quote, note, ...x }]) => [id, x])) };
}
data.TRANSIT = JSON.parse(read('data/transit.json'));
for (const id of Object.keys(data.TRANSIT.cities)) if (data.POIS[id]?.type !== 'city') throw new Error(`transit.json: ${id} is not a city`);

const names = {};
for (const line of read('data/names_extra.txt').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [id, ko, ja, fr, es] = line.split('|');
  if (id[0] === '=') {
    Object.assign(data.POIS[id.slice(1)].i18n, Object.fromEntries(Object.entries({ ko, ja, fr, es }).filter(([, v]) => v)));
    continue;
  }
  names[id] = { ko, ja, ...(fr && { fr }), ...(es && { es }) };
}

const rows = p => read(p).trim().split('\n').filter(l => l[0] !== '#').map(l => l.split('|'));
const hour = v => v.includes(':') ? +v.slice(0, 2) + v.slice(3) / 60 : v;
data.VISIT_HOURS = {};
for (const [id, opens, until, kind, months] of rows('data/visit_hours.txt')) {
  if (!data.POIS[id]) throw new Error(`visit_hours.txt: unknown stop ${id}`);
  (data.VISIT_HOURS[id] ||= []).push({ opens: hour(opens), until: hour(until), kind, ...(months && { months: months.split('-').map(Number) }) });
}
data.CLIMATE = Object.fromEntries(rows('data/climate.txt').map(([id, at, place, ...table]) => {
  const [hi, lo, rain] = table.map(r => r.split(',').map(Number));
  return [id, { at: at.split(',').map(Number), ...(place && { place }), hi, lo, rain }];
}));
data.ZONES = Object.fromEntries(rows('data/timezones.txt').flatMap(([zone, ids]) => ids.split(',').map(id => [id, zone])));
addCampuses(data, JSON.parse(read('data/universities.json')));
addPorts(data, JSON.parse(read('data/cruise.json')), JSON.parse(read('data/port_roads.json')), JSON.parse(read('data/cruise_calls.json')), JSON.parse(read('data/road_times.json')));
setSightZooms(data);
// Emergency numbers and what to do after a breakdown on a motorway: by country, then by the state, province or city a stop is in
// where its rules differ (admin1.txt names each stop's region), and the lines travellers' own countries keep open for them.
const sos = JSON.parse(read('data/emergency.json'));
const regionOf = Object.fromEntries(rows('data/admin1.txt').map(([id, code, , wide]) => [id, [code, wide]]));
data.SOS = { checked: sos.checked, countries: sos.countries, regions: sos.regions, cities: sos.cities, consular: sos.consular, at: {} };
for (const [id, p] of Object.entries(data.POIS)) {
  if (!regionOf[id]) throw new Error(`admin1.txt: no region for ${id}`);
  // A US state or Canadian province is the catalogue's own, not the shapes', which are coarse along borders (St. Louis would fall in Illinois).
  const own = !p.state.includes('-') ? `US-${p.state}` : p.state.startsWith('CA-') ? p.state : '';
  const [code, wide] = own ? [own, ''] : regionOf[id], key = sos.regions[code] ? code : wide && sos.regions[`${code.slice(0, 2)}:${wide}`] ? `${code.slice(0, 2)}:${wide}` : '';
  if (key) data.SOS.at[id] = key;
}
// What a night costs around every stop: the line of the stop itself, of its region or of its country.
const landOf = p => p.id === 'macau' ? 'MO' : !p.state.includes('-') ? 'US' : /^(CA|MX)-/.test(p.state) ? p.state.slice(0, 2) : p.state.split('-')[1].replace(/^UK$/, 'GB');
data.LODGING = lodgingFor(read('data/lodging.txt'), Object.fromEntries(Object.entries(regionOf).map(([id, [code]]) => [id, code])), Object.fromEntries(Object.values(data.POIS).map(p => [p.id, landOf(p)])));
for (const id of Object.keys(sos.cities)) if (!data.POIS[id]) throw new Error(`emergency.json: unknown city ${id}`);
for (const [code, c] of Object.entries(sos.countries)) {
  if (!data.DRIVING.countries[code]) throw new Error(`emergency.json: ${code} has no driving rules`);
  if (!c.core) continue;
  // An official source that differs from the general numbers replaces them, and is cited beside them.
  const { all, police, ambulance, fire, url, title } = c.core;
  data.DRIVING.countries[code].emergency = { all, police, ambulance, fire };
  data.DRIVING.countries[code].sources.push({ title, url });
  delete c.core;
}

const states = Object.fromEntries(read('data/states.txt').trim().split('\n').filter(l => l[0] !== '#').map(l => {
  const [code, area, ...labels] = l.split('|');
  return [code, { area, names: labels }];
}));

Object.assign(states, addAreas(data, rows('data/areas.txt')));
addNames(data, states, rows('data/names_pt_ar.txt'));

const font = (file, range) => `@font-face{font-family:Overpass;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${b64(`vendor/overpass/${file}`)}) format("woff2");unicode-range:${range}}`;
// U+00B7 is left to the system font: Overpass draws the middle dot too small for Korean text.
const fonts = font('overpass-latin-wght-normal.woff2', 'U+0000-00B6,U+00B8-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212') +
  font('overpass-latin-ext-wght-normal.woff2', 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1E9F,U+1EF2-1EFF');
// The app never uses Leaflet's bundled images; drop the references so nothing 404s.
const leafletCss = read('vendor/leaflet/leaflet.css').replace(/background-image:\s*url\(images[^)]*\);?/g, '');

const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
const script = code => `<script>\n${code.replace(/<\/script/gi, '<\\/script')}\n</script>`;
// The data in the order they are needed, see src/load.js. What comes last leaves empty lists behind, for the app to begin with.
const CARD_ONLY = ['sources', 'truth', 'cutoff', 'summary', 'why', 'reserve', 'resUrl', 'hours', 'tour', 'url'];
const EMPTY = { INTROS: {}, CITY_ATTRACTIONS: {}, GUIDES: {}, PARK_ROADS: { parks: {} }, AIR: { rides: {}, places: {}, operators: {} }, US_CAMPS: { parks: {} }, DRIVING: { countries: {} }, TRANSIT: { cities: {} }, LIMITS: { stops: {} }, PARKING: { stops: {} },
  CLIMATE: {}, UNI_LISTS: {}, SOS: { countries: {}, regions: {}, cities: {}, consular: [], at: {} }, CHECKS: { stops: {} }, NOTICES: {}, PHOTOS: {}, MORE_PHOTOS: {}, PHOTO_TERMS: {}, PHOTO_SITES: {}, OFFICIAL_PHOTOS: {}, TOILETS: { hours: [], cities: {} } };
const ROUTING = { ROAD_LINES: null, ROAD_COUNTRIES: null, PORT_ROADS: null, WINTER: null, LODGING: null, VISIT_HOURS: {}, STAYS: { stops: {}, sights: {} }, HOPS: { airports: {}, airlines: {}, routes: {}, eu: {} }, FERRIES: { ports: {}, firms: {}, lines: [] }, FERRY_WAYS: {},
  PASSES: { atb: {}, passes: {}, stops: {} }, COSTS: { fuel: {}, tolls: {}, tickets: {}, areas: {}, crossings: [] }, CRUISE: { lines: {}, ports: {} } };
const parts = { places: {}, routes: { SIGHT_COUNTS: Object.fromEntries(Object.entries(data.CITY_ATTRACTIONS).map(([id, list]) => [id, list.length])) }, cards: {} };
for (const [key, value] of Object.entries(data)) {
  if (key === 'POIS') {
    const pick = keep => Object.fromEntries(Object.entries(value).map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([k]) => CARD_ONLY.includes(k) !== keep))]));
    parts.places.POIS = pick(true);
    parts.cards.POIS = pick(false);
  } else if (key === 'CITY_MICRO') {
    // where a city stands comes first; its zones, foods and photo spots are only drawn close by
    parts.places.CITY_MICRO = Object.fromEntries(Object.entries(value).map(([id, { center, zoom }]) => [id, { center, zoom }]));
    parts.cards.CITY_MICRO = Object.fromEntries(Object.entries(value).map(([id, { center, zoom, ...rest }]) => [id, rest]));
  } else if (key === 'ICE') {
    // what the map and the lists need comes first, what only the cards say comes later
    const LATER = ['what', 'rule', 'sources', 'firms', 'prices'], pick = later => Object.fromEntries(['sites', 'ways'].map(kind => [kind,
      Object.fromEntries(Object.entries(value[kind]).map(([id, x]) => [id, Object.fromEntries(Object.entries(x).filter(([k]) => LATER.includes(k) === later))]))]));
    parts.places.ICE = { checked: value.checked, ...pick(false), rules: [] };
    parts.cards.ICE = { ...pick(true), rules: value.rules };
  } else if (key === 'STAYS') {
    const { sights, ...rest } = value;
    parts.places.STAYS = ROUTING.STAYS;
    parts.routes.STAYS = rest;
    parts.cards.STAYS = { sights };
  } else if (key in EMPTY) {
    parts.places[key] = EMPTY[key];
    parts.cards[key] = value;
  } else if (key in ROUTING) {
    if (ROUTING[key]) parts.places[key] = ROUTING[key];
    parts.routes[key] = value;
  } else parts.places[key] = value;
}
// The English of what the cards say, for everyone who does not read Chinese. A text without one stops the build.
const text = new Function(read('src/i18n.js') + ';return { STRINGS, PRESET_NAMES, LANG_COL, textKey }')();
const english = readEnglish(read('data/english.txt')), texts = [...new Set(cardTexts(data).flatMap(([, rows]) => rows.map(([, zh]) => zh)))], bare = texts.filter(zh => !english.get(zh));
if (bare.length) throw new Error(`data/english.txt: ${bare.length} texts have no English, first: ${bare[0]}`);
const ENGLISH = Object.fromEntries(texts.map(zh => [text.textKey(zh), english.get(zh)]));
if (Object.keys(ENGLISH).length !== texts.length) throw new Error('two texts share a key: change textKey in src/i18n.js');
parts.places.ENGLISH = {};
// A sight whose name has no Latin letters keeps its English name with it: a search in Chinese must not have to read all the English first.
for (const a of [...Object.values(data.CITY_ATTRACTIONS).flat(), ...Object.values(data.CITY_MICRO).flatMap(m => [...(m.viral || []), ...(m.foods || [])])]) {
  const en = english.get(noEmoji(a.name));
  if (en && !a.i18n?.en && !/[a-z]{3}/i.test(a.name)) a.i18n = { ...a.i18n, en };
}
parts.english = { ENGLISH };
const store = (id, value) => `<script type="application/json" id="data-${id}">${json(value)}</script>`;
const say = (event, id) => `<script>dispatchEvent(new CustomEvent('${event}', { detail: '${id}' }))</script>`;
// A large part in pieces of up to 2 MB; the page puts them together again (src/load.js). Lists are never cut, only what has names.
const PIECE = 2e6;
const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
function piecesOf(value) {
  const all = [{}];
  let size = 0;
  const add = (key, sub, x) => {
    const n = JSON.stringify(x).length;
    if (size && size + n > PIECE) { all.push({}); size = 0; }
    size += n;
    if (sub === null) all.at(-1)[key] = x; else (all.at(-1)[key] ||= {})[sub] = x;
  };
  for (const [key, x] of Object.entries(value)) isMap(x) && Object.keys(x).length ? Object.entries(x).forEach(([sub, y]) => add(key, sub, y)) : add(key, null, x);
  return all;
}
const later = part => {
  const all = part === 'english' ? [parts.english] : piecesOf(parts[part]); // the English is read in one go, or not at all
  return all.map((x, i) => i < all.length - 1 ? `${store(`${part}-${i + 1}`, x)}\n${say('piece', `${part}-${i + 1}`)}` : `${store(part, x)}\n${say('data', part)}`).join('\n');
};
const cnWords = readWords(read('data/cn_words.txt'));
const findWords = read('data/find_words.txt').split('\n').filter(l => l && l[0] !== '#').flatMap(l => { const [typed, used] = l.split(' = '); return typed.split(', ').map(x => [x, used]); });
const app = `(() => {\n'use strict';\nfunction startApp() {\nconst EXTRA_NAMES = ${json(names)};\nconst STATES = ${json(states)};\nconst T2S = ${read('data/t2s_chars.json').trim()};\nconst CN_WORDS = ${json(cnWords)};\nconst SPELLINGS = ${json(lines(read('data/tw_names.txt')).map(l => l.slice(0, 2)))};\nconst FIND_WORDS = ${json(findWords)};\n${read('src/simplified.js')}\n${read('src/core.js')}\n${read('src/i18n.js')}\n${read('src/share.js')}\n${read('src/app.js')}\n}\n${read('src/load.js')}\n})();`;

const routes = Object.keys(trips).length;
// The bow tie has the colour of the sign it stands on, also in the other colours to choose from.
const style = read('src/style.css'), logos = [...style.matchAll(/^(:root\[data-hue=\w+\]) \{ --sign: (#\w{6});/gm)].map(m => `${m[1]} { --logo: ${logoCss(m[2])}; }`).join('\n');
const page = read('src/index.html')
  .replace('<!-- build:head -->', () => `${headOf({ lang: 'en', tag: 'en', title: 'RoadTrip Butler: Free Road Trip Planner and Map' }, routes)}\n<link rel="manifest" href="manifest.webmanifest">\n${SITE_NAME}`)
  .replace('<!-- build:intro -->', () => `${introOf(routes)}\n${script(read('src/intro.js'))}`)
  .replace('<!-- build:styles -->', () => `<style>\n${leafletCss}\n${fonts}\n:root { --logo: ${LOGO_CSS}; }\n${logos}\n${style}</style>`)
  .replace('<!-- build:scripts -->', () => `${script(read('vendor/leaflet/leaflet.js').replace(/\/\/# sourceMappingURL.*/, ''))}\n${store('places', parts.places)}\n${script(app)}\n${later('routes')}\n${later('cards')}\n${later('english')}`);
// Which version this is, for sw.js to see that there is a new one without fetching it.
const version = createHash('sha256').update(page).digest('hex').slice(0, 12), html = page.replace('<meta charset="UTF-8">\n', m => `${m}<meta name="version" content="${version}">\n`);
writeFileSync(new URL('version.txt', import.meta.url), `${version}\n`);
writeFileSync(new URL('index.html', import.meta.url), html); // the site root is the app itself
console.log(`index.html  ${(html.length / 1024).toFixed(0)} KB`);

// The pages for search engines, one per language, from the same data.
const { toSimplified } = new Function(`${read('src/simplified.js')};return makeSimplified`)()(JSON.parse(read('data/t2s_chars.json')), cnWords);
const createCore = new Function(read('src/core.js') + ';return createCore')(), core = createCore(data);
const NAME = /^(.*[\u2e80-\u9fff\uff00-\uffef])\s*([^\u2e80-\u9fff\uff00-\uffef]+)$/; // as src/app.js takes a stop's two names apart
for (const p of Object.values(data.POIS)) {
  const m = p.name.replace(' (一號公路)', '').match(NAME);
  p.zh = m ? m[1] : p.name;
  p.latinName = p.latin || (m ? m[2] : p.name);
}
// For src/trips.js, which runs on the server.
const known = `// Made by build.mjs: what the server knows of the places. See serverPlaces() in tools/pages.mjs.\nexport default ${JSON.stringify(serverPlaces({ core, data, names, text, toSimplified })).replaceAll('],', '],\n')};\n`;
writeFileSync(new URL('src/places.js', import.meta.url), known);
console.log(`src/places.js  ${(Buffer.byteLength(known) / 1024).toFixed(0)} KB`);
for (const [file, body] of Object.entries(makePages({ core, data, names, text, toSimplified, english }))) {
  if (file.includes('/')) mkdirSync(new URL(file.slice(0, file.indexOf('/') + 1), import.meta.url), { recursive: true });
  writeFileSync(new URL(file, import.meta.url), body);
  if (!file.includes('/')) console.log(`${file}  ${(Buffer.byteLength(body) / 1024).toFixed(0)} KB`);
}
