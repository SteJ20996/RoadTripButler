import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { addStops, addAreas, addCampuses, addPorts, addRoads, addSights, markMedia, movePins } from '../tools/add_stops.mjs';
import { readTickets } from '../tools/costs.mjs';
import { ferriesFor, shortFerries } from '../tools/ferries.mjs';
import { lodgingFor, readLodging } from '../tools/lodging.mjs';
import { cardTexts, filesIn, pageData, readEnglish, HAN } from '../tools/english.mjs';
import { ICON_CSS, LOGO_CSS } from '../tools/logo.mjs';
import { PAGES, ROUTE_PAGES, SITE, TEXTS } from '../tools/pages.mjs';
import { markOf, routePictures } from '../tools/route_pictures.mjs';
import { slugOf } from '../tools/route_pages.mjs';
import { readWords } from '../tools/cn_words.mjs';
import { makeNames, nameAll } from '../tools/tw_names.mjs';
import { finishWarnings, warnOriginals, warnStops } from '../tools/warnings.mjs';
import { addWinter } from '../tools/winter.mjs';
import { setZooms, setSightZooms, pixelsApart, gap, FIRST, SMALL_FROM, LAST, APART, CLOSE, WELL_KNOWN } from '../tools/zoom_from.mjs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const EAST = JSON.parse(read('data/east_parks.json'));
const WORLD = JSON.parse(read('data/world_stops.json'));
const MORE = JSON.parse(read('data/more_stops.json'));
const ASIA = JSON.parse(read('data/asia_stops.json'));
const EXTRA = JSON.parse(read('data/extra_stops.json'));
const WARN = JSON.parse(read('data/travel_warnings.json')), warned = p => !!WARN.countries[/-/.test(p.state) ? p.state.split('-')[1] : ''];
const D = JSON.parse(read('data/sjrt01_full_geo_data.json'));
warnOriginals(D, WARN); // as build.mjs does
for (const batch of [EAST, WORLD, MORE, ASIA, EXTRA]) { warnStops(batch.stops, WARN); addStops(D, batch); }
finishWarnings(D, WARN);
movePins(D, JSON.parse(read('data/card_checks.json'))); // the other corrections are texts
D.ROAD_LINES = JSON.parse(read('data/road_lines.json'));
D.ROAD_COUNTRIES = JSON.parse(read('data/road_countries.json'));
addRoads(D, JSON.parse(read('data/east_roads.json')), JSON.parse(read('data/gap_roads.json')), JSON.parse(read('data/road_times.json')), JSON.parse(read('data/near_roads.json')));
const WAYS = JSON.parse(read('data/winter_ways.json'));
D.PARK_ROADS = JSON.parse(read('data/park_roads.json'));
addWinter(D, JSON.parse(read('data/winter_roads.json')), WAYS.ways);
const DRIVING = JSON.parse(read('data/driving.json'));
const LODGING = read('data/lodging.txt'), REGIONS = Object.fromEntries(read('data/admin1.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|')));

D.PASSES = JSON.parse(read('data/passes.json'));
D.COSTS = JSON.parse(read('data/costs.json'));
D.COSTS.tickets = readTickets(read('data/tickets.txt'));
// both files of sights as one, the later one after the earlier
const SEE = JSON.parse(read('data/city_sights.json')), SEE_ASIA = JSON.parse(read('data/asia_sights.json'));
const FIRST_SIGHTS = structuredClone(SEE.cities);
for (const [id, list] of Object.entries(SEE_ASIA.cities)) SEE.cities[id] = [...(SEE.cities[id] || []), ...list];
D.LODGING = {};
D.TOURS = JSON.parse(read('data/tours.json'));
D.AIR = JSON.parse(read('data/air_tours.json'));
D.HOPS = JSON.parse(read('data/island_flights.json'));
D.FERRIES = ferriesFor(JSON.parse(read('data/ferries.json')), D.POIS);
Object.assign(D, shortFerries(D, JSON.parse(read('data/ferry_ways.json')), JSON.parse(read('data/road_ferries.json')).ferries));
const createCore = new Function(read('src/core.js') + ';return createCore')(), core = createCore(D);
const FAME = Object.fromEntries(read('data/fame.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|')).map(([id, , n]) => [id, +n]));
setZooms(D, FAME);
const text = new Function(read('src/i18n.js') + ';return { STRINGS, PRESET_NAMES, LICENCE_NOTES, LANG_COL, textKey }')();
const CHARS = JSON.parse(read('data/t2s_chars.json')), WORDS = readWords(read('data/cn_words.txt'));
const { toChars, toSimplified } = new Function(read('src/simplified.js') + ';return makeSimplified')()(CHARS, WORDS);
const P = Object.values(D.POIS);
Object.assign(D.LODGING, lodgingFor(LODGING, REGIONS, Object.fromEntries(P.map(p => [p.id, core.countryAt(p)])))); // which country a stop is in, the core says

test('nothing from the catalogue is missing', () => {
  const original = P.filter(p => !p.estimated);
  assert.equal(original.length, 317);
  const by = {};
  original.forEach(p => { by[core.continentOf(p)] = (by[core.continentOf(p)] || 0) + 1; });
  assert.deepEqual(by, { NA: 181, EU: 39, EA: 40, OC: 24, SEA: 12, MEA: 10, SA: 11 });
  assert.equal(Object.keys(D.CITY_MICRO).length, 48);
  const presets = JSON.parse(read('data/sjrt01_full_geo_data.json')).REGION_PRESETS.map(r => r.id);
  assert.equal(presets.length, 33);
  assert.deepEqual(D.REGION_PRESETS.map(r => r.id).filter(id => presets.includes(id)), presets);
  assert.equal(D.REGION_PRESETS.length, 33 + MORE.presets.length + ASIA.presets.length);
  assert.equal(Object.keys(D.HWY_CORRIDORS).length, 186);
  for (const k of Object.keys(D.HWY_CORRIDORS)) assert.ok(k.split('|').every(id => D.POIS[id]), k);
  for (const id of Object.keys(D.CITY_MICRO)) assert.ok(D.POIS[id], id);
});

test('stops added later say where they come from and that their safety score is an estimate', () => {
  const { parks } = JSON.parse(read('data/parks.json')), added = P.filter(p => EAST.stops[p.id]);
  assert.equal(added.length, 39);
  assert.match(EAST.checked, /^\d{4}-\d\d-\d\d$/);
  const known = Object.values(D.POIS).filter(p => !p.estimated && p.type === 'park').map(p => p.safety);
  for (const p of added) {
    for (const k of ['name', 'state', 'summary', 'hours', 'cutoff', 'reserve', 'resUrl']) assert.ok(p[k], `${p.id} ${k}`);
    assert.ok(p.truth.badge && p.truth.fact && parks[p.id], p.id);
    assert.ok(p.sources.length >= 2 && p.sources.every(s => s.title && /^https:/.test(s.url)), p.id);
    assert.ok(known.includes(p.safety), p.id);
    // east of the Mississippi, and none of them is a second pin for a place the catalogue has
    assert.ok(p.lon > -94 && ['US', 'CA'].includes(core.countryOf(p)), p.id);
    // (the boat to Dry Tortugas leaves from Key West, which is where the drive ends)
    for (const q of P) if (q !== p && !['drytortugaskeywest', 'biscayneeverglades', 'watkinsglenithaca'].includes(p.id + q.id)) assert.ok(core.straightMiles(p, q) > 20, `${p.id} sits on ${q.id}`);
  }
});

test('stops added in Europe, East Asia and Oceania are complete, sourced and apart from each other', () => {
  const added = P.filter(p => WORLD.stops[p.id]), stays = JSON.parse(read('data/stays.json')).stops;
  assert.equal(P.filter(p => p.estimated).length, [EAST, WORLD, MORE, ASIA, EXTRA].reduce((n, f) => n + Object.keys(f.stops).length, 0));
  // Ukraine, Israel and Ciudad Juárez stay out of the overviews, and that of East Asia does not go on to Central Asia and Mongolia
  const by = Object.fromEntries(['EU', 'EA', 'OC'].map(g => [g, P.filter(p => core.continentOf(p) === g && !['EU-UA', 'EA-KZ', 'EA-KG', 'EA-UZ', 'EA-MN'].includes(p.state)).length]));
  assert.ok(by.EU >= 120 && by.EA >= 180 && by.OC >= 50, JSON.stringify(by));
  for (const type of ['city', 'park']) {
    const known = P.filter(p => !p.estimated && p.type === type).map(p => p.safety);
    for (const p of added.filter(p => p.type === type)) assert.ok(known.includes(p.safety), p.id);
  }
  for (const p of added) {
    assert.ok(['EU', 'EA', 'OC'].includes(core.continentOf(p)) && ['city', 'park'].includes(p.type), p.id);
    for (const k of ['name', 'local', 'summary', 'hours', 'cutoff', 'reserve']) assert.ok(p[k]?.length > 1, `${p.id} ${k}`);
    assert.match(p.name, /^[^A-Za-z]*\p{Script=Han}\S* .*\p{Script=Latin}/u, p.id);
    assert.match(p.resUrl, /^https?:/, p.id);
    for (const l of ['ko', 'ja', 'fr', 'es']) assert.ok(p.i18n[l], `${p.id} ${l}`);
    assert.ok(p.truth.badge && p.truth.fact, p.id);
    assert.ok(p.sources.length >= 2 && p.sources.every(s => s.title && /^https?:/.test(s.url)), p.id);
    assert.ok(SEE.cities[p.id]?.length >= 5, `${p.id} has ${SEE.cities[p.id]?.length || 0} sights`);
    assert.ok(!stays[p.id] || stays[p.id].min > 0, p.id);
    for (const q of P) if (q !== p) assert.ok(core.straightMiles(p, q) > 4, `${p.id} sits on ${q.id}`);
  }
  // the overviews take them all; the classic loops stay as they were
  const of = id => core.presetStops(D.REGION_PRESETS.find(r => r.id === id)).length;
  assert.deepEqual([of('eu_all'), of('ea_all'), of('oc_all'), of('all_global')], [by.EU, by.EA, by.OC, P.filter(p => !['EU-UA', 'MX-CHH'].includes(p.state) && !warned(p)).length]);
  assert.deepEqual(['eu_west', 'eu_north', 'ea_jp', 'ea_tw', 'oc_nz'].map(of), [18, 7, 13, 7, 10]);
  for (const r of D.REGION_PRESETS) for (const [, n] of r.label.matchAll(/(\d+) 站/g)) assert.equal(+n, of(r.id), r.label);
});

const LARGE = {
  eu_all: ['frankfurt', 'dusseldorf', 'stuttgart', 'manchester', 'bratislava'], sea_all: ['jakarta'], sas_all: ['bangalore', 'chennai', 'hyderabad'],
  mea_all: ['doha', 'antalya', 'izmir', 'bodrum', 'nairobi', 'casablanca'], sa_all: ['saopaulo']
};
// the next sixteen; those of North America belong to its overviews, as the stops in the north do
const LARGE_NA = ['sanantonio', 'tampa', 'memphis', 'cincinnati', 'sacramento', 'edmonton'];
const LARGER = { eu_all: ['glasgow', 'birmingham', 'turin', 'toulouse', 'leipzig'], mea_all: ['ankara'], sa_all: ['curitiba'], sas_all: ['colombo'], sea_all: ['cebu', 'surabaya'] };
// and the sixteen after those
const THIRD_NA = ['raleigh', 'richmond', 'puebla'];
const THIRD = { sa_all: ['belohorizonte'], eu_all: ['liverpool', 'cardiff', 'antwerp', 'gothenburg', 'bern', 'genoa', 'bari', 'zaragoza', 'tirana'], mea_all: ['alexandria', 'rabat'], sea_all: ['bandung'] };
// the fourth batch of sixteen cities (2026-12-31)
const FOURTH_NA = ['buffalony', 'virginiabeach', 'spokane', 'queretaro'];
const FIFTH_NA = ['jacksonville', 'birminghamal', 'tulsa', 'rochester', 'leonmx'];
const FIFTH = { sa_all: ['brasilia', 'portoalegre'], eu_all: ['hanover', 'poznan', 'catania', 'lille', 'leeds'], mea_all: ['bursa'], sas_all: ['kolkata', 'ahmedabad'], sea_all: ['haiphong'] };
// and the sixth, most of them in countries the map did not have (2027-01-01). Central Asia, Mongolia, Central America and the Caribbean are in the
// overview of the whole world only: nobody drives there from the stops of East Asia or of North America.
const SIXTH = { eu_all: ['tbilisi', 'yerevan', 'baku'], all_global: ['tashkent', 'samarkand', 'bukhara', 'almaty', 'bishkek', 'ulaanbaatar'], mea_all: ['tunis', 'kigali', 'accra'] };
const AFAR = ['panamacity', 'sanjosecr', 'sanjuan', 'santodomingo'];
// the seventh, between the cities that are there already, and two more countries: Senegal and Paraguay (2027-01-01)
const SEVENTH = { eu_all: ['skopje', 'bremen', 'utrecht', 'bristol', 'oxford', 'cambridge', 'trieste', 'cork'], all_global: ['astana'], mea_all: ['dakar'], sea_all: ['pattaya'], sas_all: ['pune'], sa_all: ['asuncion', 'salvador'] };
const SEVENTH_NA = ['portlandme', 'littlerock'];
// the eighth, four small countries of Europe and cities that people travel to for themselves (2027-01-01)
const EIGHTH = { eu_all: ['monaco', 'sanmarino', 'andorra', 'vaduz', 'cagliari', 'coimbra', 'alicante', 'batumi', 'acoruna', 'cadiz', 'dijon', 'luebeck', 'heraklion'], mea_all: ['agadir'], sas_all: ['mysore'] };
const EIGHTH_NA = ['burlington'];
// sixteen seaside towns (2027-01-01); the Caribbean beside Cancún belongs to the overviews of North America, Punta Cana's island to the world's
const SEASIDE = { sa_all: ['puntadeleste', 'mardelplata', 'buzios'], all_global: ['puntacana'], all_na: ['playadelcarmen'], eu_all: ['brighton', 'saintmalo', 'ibiza', 'varna'], mea_all: ['fethiye', 'hurghada'], sea_all: ['huahin', 'muine'], ea_all: ['weihai', 'zhoushan'] };
const SEASIDE_US = ['myrtlebeach'];
// sixteen more of them (2027-01-01); Costa Rica's Pacific coast belongs to the world's overview, like San José
const SHORE = { sa_all: ['recife'], all_global: ['tamarindo'], eu_all: ['bournemouth', 'larochelle', 'grancanaria', 'mykonos', 'vlore'], mea_all: ['hermanus'], sea_all: ['phuquoc'], oc_all: ['coffsharbour', 'coromandel'], ea_all: ['dongshan', 'rizhao'] };
const SHORE_US = ['pismobeach', 'newportor', 'destin'];
// and a third sixteen (2027-01-01)
const BEACH = { all_global: ['manuelantonio'], sa_all: ['maceio'], eu_all: ['lanzarote', 'ruegen', 'klaipeda', 'zakynthos'], mea_all: ['alanya'], sea_all: ['quynhon', 'khaolak'], sas_all: ['puducherry'], oc_all: ['tauranga'], ea_all: ['dongtou', 'shanwei'] };
const BEACH_US = ['staugustine', 'capemay', 'corpuschristi'];
// and a fourth sixteen (2027-01-02)
const BAY = { all_global: ['puertoplata'], sa_all: ['portoseguro'], eu_all: ['torquay', 'sainttropez', 'menorca', 'gijon', 'tropea', 'kalamata', 'constanta'], sas_all: ['varkala'], sea_all: ['kuantan'], ea_all: ['putian', 'xingcheng'], oc_all: ['merimbula'] };
const BAY_US = ['naplesfl', 'southpadre'];
// nine ordinary towns and thirty-five parks of the American West: monuments, recreation areas, state parks and a national seashore (2027-01-02)
// seventeen ordinary towns and thirty-one parks of the Midwest, the South, the East and the U.S. Virgin Islands (2027-01-02)
// eight ordinary towns and twenty-eight parks of Canada (2027-01-02)
const NORTH_TOWNS = ['kamloops', 'lethbridge', 'sudbury', 'saultstemarieon', 'kingston', 'sherbrooke', 'moncton', 'saintjohn'];
const NORTH_PARKS = ['kootenay', 'revelstoke', 'wellsgray', 'mtrobson', 'garibaldi', 'manning', 'strathcona', 'kananaskis', 'elkisland', 'dinosaurpp', 'writingonstone', 'cypresshills', 'grasslands', 'princealbert', 'ridingmountain', 'lakesuperiorpp', 'pukaskwa', 'pointpelee', 'sandbanks', 'gaspesie', 'bic', 'saguenay', 'jacquescartier', 'mingan', 'terranova', 'lanseauxmeadows', 'peinp', 'tombstone'];
const EAST_TOWNS = ['duluth', 'madison', 'siouxfalls', 'fargo', 'springfieldmo', 'springfieldil', 'bentonville', 'lexington', 'chattanooga', 'knoxville', 'huntsville', 'greenvillesc', 'roanoke', 'charlottesville', 'lafayettela', 'ithaca', 'albany'];
const EAST_PARKS = ['northshore', 'itasca', 'porcupine', 'tahquamenon', 'devilslake', 'effigymounds', 'shawnee', 'ozarkriverways', 'buffaloriver', 'petitjean', 'tallgrass', 'chickasaw', 'wichitamountains', 'bigthicket', 'enchantedrock', 'natchez', 'vicksburg', 'ocmulgee', 'cloudland', 'fallcreekfalls', 'blueridge', 'chimneyrock', 'monongahela', 'naturalbridgeva', 'rickettsglen', 'cherrysprings', 'catskills', 'berkshires', 'myakka', 'crystalriver', 'virginislands'];
const WEST_TOWNS = ['rapidcity', 'billings', 'grandjunction', 'stgeorge', 'amarillo', 'fresno', 'redding', 'bend', 'missoula'];
const WEST_PARKS = ['custersp', 'scottsbluff', 'canyondechelly', 'littlebighorn', 'bighorncanyon', 'thermopolis', 'makoshika', 'coloradonm', 'dinosaurnm', 'flaminggorge', 'goblinvalley', 'escalante', 'cedarbreaks', 'deadhorse', 'naturalbridges', 'paloduro', 'guadalupemtns', 'bandelier', 'chaco', 'mammothlakes', 'monolake', 'mojave', 'anzaborrego', 'mtshasta', 'humboldtredwoods', 'pointreyes', 'channelislands', 'johnday', 'mtsthelens', 'palouse', 'silverfalls', 'sawtooth', 'cityofrocks', 'chiricahua', 'organpipe'];
const FOURTH = { sa_all: ['cordobaar'], eu_all: ['thehague', 'newcastle', 'nantes', 'montpellier', 'basel', 'graz', 'brno', 'aarhus'], mea_all: ['tangier', 'konya'], sea_all: ['nhatrang'] };
test('the stops added one by one are complete, sourced and joined to the roads', () => {
  assert.match(EXTRA.checked, /^\d{4}-\d\d-\d\d$/);
  const all = pageData(read('index.html')), app = createCore(all), ids = Object.keys(EXTRA.stops);
  const island = ['huntington', 'stonybrook', 'riverhead', 'montauk'], north = ['dawsoncreek', 'princegeorge', 'liardhotsprings', 'watsonlake', 'whitehorse', 'dawsoncity', 'kluane', 'tok', 'fairbanks', 'wrangellstelias', 'haines', 'skagway', 'juneau'];
  const g318 = ['litang', 'markam', 'baxoi', 'ranwu', 'bomi'], famous = { stonehenge: 'eu_all', ephesus: 'mea_all', pamukkale: 'mea_all', boracay: 'sea_all' };
  for (const [r, l] of Object.entries(LARGE)) for (const id of l) famous[id] = r;
  const first = Object.keys(famous);
  for (const [r, l] of [LARGER, THIRD, FOURTH, FIFTH, SIXTH, { all_global: [...AFAR, 'virginislands'] }, SEVENTH, EIGHTH, SEASIDE, SHORE, BEACH, BAY].flatMap(Object.entries)) for (const id of l) famous[id] = r;
  assert.deepEqual(ids, [...island, ...north, 'elpaso', 'ciudadjuarez', 'thunderbay', ...g318, ...first, ...LARGE_NA, ...Object.values(LARGER).flat(), ...THIRD_NA, ...Object.values(THIRD).flat(), ...FOURTH_NA, ...Object.values(FOURTH).flat(), ...FIFTH_NA, ...Object.values(FIFTH).flat(), ...Object.values(SIXTH).flat(), ...AFAR, ...Object.values(SEVENTH).flat(), ...SEVENTH_NA, ...Object.values(EIGHTH).flat(), ...EIGHTH_NA, ...Object.values(SEASIDE).flat(), ...SEASIDE_US, ...Object.values(SHORE).flat(), ...SHORE_US, ...Object.values(BEACH).flat(), ...BEACH_US, ...Object.values(BAY).flat(), ...BAY_US, ...WEST_TOWNS, ...WEST_PARKS, ...EAST_TOWNS, ...EAST_PARKS, ...NORTH_TOWNS, ...NORTH_PARKS]);
  for (const id of ids) {
    const p = all.POIS[id];
    for (const k of ['name', 'summary', 'hours', 'cutoff', 'reserve']) assert.ok(p[k]?.length > 1, `${id} ${k}`);
    assert.match(p.name, /^[\p{Script=Han}—（）]+ [\p{Script=Latin} .'&–-]+$/u);
    for (const l of ['ko', 'ja', 'fr', 'es', 'pt', 'ar']) assert.ok(p.i18n[l] || l === 'pt', `${id} ${l}`);
    assert.ok(p.truth.badge && p.truth.fact && /^https:/.test(p.resUrl), id);
    assert.ok(p.sources.length >= 5 && p.sources.every(s => s.title && /^https?:/.test(s.url)), id); // two of Tibet's news sites only answer on http
    assert.ok((SEE.cities[id] || []).length + (all.GUIDES[id]?.viewpoints?.length || 0) >= 5, id); // a park names its viewpoints in its guide
    for (const q of P) if (q.id !== id) if (![id, q.id].includes('ciudadjuarez')) assert.ok(core.straightMiles(p, q) > 4, `${id} sits on ${q.id}`); // Juárez faces El Paso across the river
    assert.ok(all.CLIMATE[id] && all.STAYS.stops[id].min >= 1, id);
    assert.ok(all.LODGING.stops[id] != null, id);
    const of = r => app.presetStops(all.REGION_PRESETS.find(x => x.id === r)).includes(id), red = id === 'ciudadjuarez';
    assert.equal(p.safety < 45, red || warned(p), `${id} ${p.safety}`);
    const china = [...g318, ...SEASIDE.ea_all, ...SHORE.ea_all, ...BEACH.ea_all, ...BAY.ea_all].includes(id);
    assert.deepEqual([of('all50'), of('all_na'), of('ea_all')], [app.countryOf(p) === 'US' && famous[id] !== 'all_global', !red && !china && (!famous[id] || famous[id] === 'all_na'), china], id);
    if (famous[id]) assert.ok(of(famous[id]) === !warned(p) && p.safety <= Math.min(...P.filter(q => !q.estimated && q.type === p.type && q.state === p.state).map(q => q.safety)), id);
  }
  assert.equal(app.presetStops(all.REGION_PRESETS.find(x => x.id === 'northeast')).length, 23); // the classic loop stays as it was
  // Real roads, with the hours of the traced way: no straight lines. Rhode Island and Boston are reached by the ferry from Orient Point.
  for (const [a, b, miles, hours] of [['nyc', 'huntington', 33, 0.85], ['nyc', 'montauk', 113, 2.6], ['huntington', 'stonybrook', 21, 0.6], ['stonybrook', 'riverhead', 33, 0.8], ['riverhead', 'montauk', 43, 1.2], ['hartford', 'montauk', 210, 4.5], ['montauk', 'providence', 142, 4.8], ['boston', 'montauk', 191, 5.75]]) {
    const leg = app.legInfo(a, b);
    assert.ok(!leg.sea && Math.abs(leg.miles - miles) < miles * 0.06 && Math.abs(leg.hours - hours) < hours * 0.12, `${a} ${b}: ${leg.miles} miles, ${leg.hours} h`);
    assert.ok(app.roadBetween(a, b).pts().length > 10, `${a} ${b}`);
  }
});

test('nine towns and thirty-five parks of the American West: guides for the parks, quarters for the towns, real roads and routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, wc = JSON.parse(read('data/toilets.json')).cities;
  assert.deepEqual([WEST_TOWNS.length, WEST_PARKS.length], [9, 35]);
  for (const id of WEST_TOWNS) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 2 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 8 && all.PARKING.stops[id] && rv[id].camps.length && wc[id]?.list.length, id);
  }
  for (const id of WEST_PARKS) {
    const g = all.GUIDES[id];
    assert.ok(all.POIS[id].type === 'park' && g.viewpoints.length >= 5 && g.hazards.length && all.PARK_ROADS.parks[id] && !rv[id], id);
    assert.ok(g.camps?.length || all.US_CAMPS.parks[id]?.length || [].includes(id), `${id}: a place to camp`);
  }
  for (const id of [...WEST_TOWNS, ...WEST_PARKS]) {
    assert.ok(all.INTROS[id].text.length > 60 && (all.PASSES.stops[id] || WEST_TOWNS.includes(id)) && all.NIGHTS.cities[id], id);
    assert.equal(app.countryOf(all.POIS[id]), 'US', id);
  }
  // every park that had only a list of camps or nothing at all has a guide now
  for (const id of ['bigsur', 'blackcanyon', 'cannonbeach', 'carlsbad', 'cratersmoon', 'devilstower', 'gardengods', 'greatbasin', 'hb', 'hoover', 'multnomah', 'petrified', 'pinnacles', 'rrc', 'saguaro', 'shoshone', 'tahoe', 'vof', 'whitesands', 'windcave']) assert.ok(all.GUIDES[id].viewpoints.length >= 4 && all.GUIDES[id].entrances.length && all.PARK_ROADS.parks[id] && !rv[id], id);
  const routes = {
    us_blackhills: ['rapidcity', 'badlands', 'windcave', 'custersp', 'devilstower'],
    us_plains: ['denver', 'scottsbluff', 'custersp', 'rapidcity', 'badlands', 'devilstower'],
    us_bighorn: ['billings', 'littlebighorn', 'thermopolis', 'bighorncanyon'],
    us_dinosaur: ['grandjunction', 'coloradonm', 'dinosaurnm', 'flaminggorge', 'goblinvalley', 'deadhorse'],
    us_byway12: ['stgeorge', 'zion', 'cedarbreaks', 'bryce', 'escalante', 'capitolreef', 'goblinvalley', 'grandjunction'],
    us_ancients: ['abq', 'canyondechelly', 'mv', 'naturalbridges', 'mesaverde', 'chaco'],
    us_395: ['la', 'mammothlakes', 'monolake', 'tahoe', 'reno'],
    us_deserts: ['sd', 'anzaborrego', 'palmsprings', 'jt', 'mojave', 'lv'],
    us_redwoods: ['sf', 'pointreyes', 'humboldtredwoods', 'redwood', 'mtshasta', 'redding', 'lassen'],
    us_johnday: ['portland', 'multnomah', 'johnday', 'bend', 'craterlake', 'silverfalls'],
    us_volcanoes: ['seattle', 'rainier', 'mtsthelens', 'portland'],
    us_sonora: ['tucson', 'chiricahua', 'saguaro', 'organpipe'],
    us_guadalupe: ['elpaso', 'guadalupemtns', 'carlsbad', 'whitesands']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) assert.ok(!app.legInfo(way[i - 1], way[i]).sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`);
  }
  for (const [id, stops] of Object.entries({ us_route66: ['amarillo', 'paloduro'], us_caparks: ['fresno'], us_ca1: ['channelislands'], us_nm: ['bandelier'], us_inlandnw: ['palouse', 'missoula'], us_id: ['sawtooth', 'cityofrocks'], us_or: ['silverfalls'], us_dakota: ['makoshika'] })) for (const s of stops) assert.ok(app.tour(id).stops.includes(s) || app.tour(id).end === s, `${id} by way of ${s}`);
  // the islands and the canyon are reached on foot or by boat: the pin stands where the car stays
  assert.match(all.PARKING.stops.channelislands.text + all.LIMITS.stops.channelislands?.text, /船|上島/);
});

test('seventeen towns and thirty-one parks of the Midwest, the South and the East: guides for the parks, quarters for the towns, real roads and routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, wc = JSON.parse(read('data/toilets.json')).cities;
  assert.deepEqual([EAST_TOWNS.length, EAST_PARKS.length], [17, 31]);
  for (const id of EAST_TOWNS) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 2 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 8 && all.PARKING.stops[id] && rv[id].camps.length && wc[id]?.list.length, id);
  }
  for (const id of EAST_PARKS) {
    const g = all.GUIDES[id];
    assert.ok(all.POIS[id].type === 'park' && g.viewpoints.length >= 5 && g.hazards.length && all.PARK_ROADS.parks[id] && !rv[id], id);
    assert.ok(g.camps?.length || all.US_CAMPS.parks[id]?.length || [].includes(id), `${id}: a place to camp`);
  }
  for (const id of [...EAST_TOWNS, ...EAST_PARKS]) {
    assert.ok(all.INTROS[id].text.length > 60 && (all.PASSES.stops[id] || EAST_TOWNS.includes(id)), id);
    assert.equal(app.countryOf(all.POIS[id]), 'US', id);
  }
  // what the towns and parks say of a night in the car was looked up for all; these say nothing
  assert.deepEqual([...EAST_TOWNS, ...EAST_PARKS].filter(id => !all.NIGHTS.cities[id]), ['springfieldmo', 'springfieldil', 'chattanooga', 'knoxville', 'lafayettela', 'petitjean']);
  // all national parks of the United States that a road, a ferry or a day trip reaches have a guide now
  for (const id of ['congaree', 'glacierbay', 'hotsprings', 'mammothcave', 'wrangellstelias']) assert.ok(all.GUIDES[id].viewpoints.length >= 4 && all.GUIDES[id].entrances.length && all.PARK_ROADS.parks[id] && !rv[id], id);
  const routes = {
    us_superior: ['duluth', 'apostleislands', 'porcupine', 'picturedrocks', 'tahquamenon', 'mackinac'],
    us_driftless: ['chicago', 'madison', 'devilslake', 'effigymounds', 'starvedrock'],
    us_il: ['chicago', 'starvedrock', 'springfieldil', 'stlouis', 'shawnee'],
    us_prairie: ['minneapolis', 'siouxfalls', 'badlands', 'rapidcity', 'theodoreroosevelt', 'fargo'],
    us_ozarks: ['littlerock', 'petitjean', 'buffaloriver', 'bentonville', 'springfieldmo', 'ozarkriverways'],
    us_ok: ['okc', 'wichitamountains', 'chickasaw', 'tulsa', 'tallgrass', 'wichita'],
    us_cajun: ['houston', 'bigthicket', 'lafayettela', 'natchez', 'neworleans'],
    us_trace: ['nashville', 'huntsville', 'jackson_ms', 'vicksburg', 'natchez'],
    us_plateau: ['chattanooga', 'cloudland', 'fallcreekfalls', 'knoxville', 'smokies'],
    us_foothills: ['greenvillesc', 'chimneyrock', 'blueridge', 'asheville', 'tallulah'],
    us_ga: ['atlanta', 'ocmulgee', 'okefenokee', 'cumberlandisland', 'savannah'],
    us_manatee: ['tampa', 'crystalriver', 'myakka', 'naplesfl', 'everglades'],
    us_hudson: ['nyc', 'catskills', 'albany', 'berkshires', 'hartford']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) assert.ok(!app.legInfo(way[i - 1], way[i]).sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`);
  }
  for (const [id, stops] of Object.entries({ us_mn: ['duluth', 'northshore', 'itasca'], us_mi: ['tahquamenon'], us_route66: ['springfieldmo'], us_tx: ['enchantedrock'], us_arkansas: ['petitjean'], us_ky: ['lexington'], us_blueridge: ['charlottesville', 'naturalbridgeva', 'roanoke', 'blueridge'], us_wv: ['monongahela'], us_ny: ['catskills', 'ithaca', 'albany'], us_pa: ['cherrysprings', 'rickettsglen'], us_newengland: ['berkshires'] })) for (const s of stops) assert.ok(app.tour(id).stops.includes(s) || app.tour(id).end === s, `${id} by way of ${s}`);
  // the Virgin Islands: by plane only, and the one place of the country where cars keep to the left
  assert.equal(all.DRIVING.countries.US.sides.VI, 'L');
  for (const id of ['miami', 'sanjuan']) assert.equal(app.legInfo(id, 'virginislands').sea, 'flight', id);
  assert.match(all.GUIDES.virginislands.access.note, /聖湯瑪斯島/);
  // the two Springfields are told apart, in names and on the way
  assert.ok(/密蘇里/.test(all.POIS.springfieldmo.name) && /伊利諾/.test(all.POIS.springfieldil.name) && app.legInfo('springfieldmo', 'springfieldil').miles > 250);
});

test('eight towns and twenty-eight parks of Canada: guides for the parks, quarters for the towns, real roads, the ferries of the St. Lawrence and routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, wc = JSON.parse(read('data/toilets.json')).cities;
  assert.deepEqual([NORTH_TOWNS.length, NORTH_PARKS.length], [8, 28]);
  for (const id of NORTH_TOWNS) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 2 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 8 && all.PARKING.stops[id] && rv[id].camps.length && wc[id]?.list.length, id);
  }
  for (const id of NORTH_PARKS) {
    const g = all.GUIDES[id];
    assert.ok(all.POIS[id].type === 'park' && g.viewpoints.length >= 5 && g.hazards.length && g.camps.length && all.PARK_ROADS.parks[id] && !rv[id], id);
    assert.ok(all.PASSES.stops[id] && !all.PASSES.stops[id].atb, `${id}: no pass of the United States`);
  }
  for (const id of [...NORTH_TOWNS, ...NORTH_PARKS]) assert.ok(all.INTROS[id].text.length > 60 && app.countryOf(all.POIS[id]) === 'CA', id);
  // what the towns and parks say of a night in the car was looked up for all; these say nothing
  assert.deepEqual([...NORTH_TOWNS, ...NORTH_PARKS].filter(id => !all.NIGHTS.cities[id]), ['kamloops', 'gaspesie', 'bic', 'jacquescartier', 'lanseauxmeadows']);
  // the six parks of Canada that had no guide
  for (const id of ['drumheller', 'kluane', 'liardhotsprings', 'monttremblant', 'niagara_ca', 'whistler']) assert.ok(all.GUIDES[id].viewpoints.length >= 4 && all.GUIDES[id].entrances.length && all.PARK_ROADS.parks[id] && !rv[id], id);
  const routes = {
    ca_badlands: ['calgary', 'drumheller', 'dinosaurpp', 'cypresshills', 'writingonstone', 'lethbridge', 'waterton'],
    ca_bc: ['vancouver', 'manning', 'kelowna', 'revelstoke', 'wellsgray', 'kamloops', 'whistler', 'garibaldi'],
    ca_island: ['victoria_bc', 'tofino', 'strathcona'],
    ca_prairie: ['winnipeg', 'ridingmountain', 'princealbert', 'saskatoon', 'cypresshills', 'grasslands', 'regina'],
    ca_superior: ['sudbury', 'saultstemarieon', 'lakesuperiorpp', 'pukaskwa', 'thunderbay'],
    ca_swon: ['toronto', 'niagara_ca', 'pointpelee', 'bruce'],
    ca_whales: ['quebec_city', 'jacquescartier', 'saguenay', 'mingan'],
    ca_nl: ['stjohns', 'terranova', 'grosmorne', 'lanseauxmeadows'],
    ca_klondike: ['whitehorse', 'kluane', 'tok', 'dawsoncity', 'tombstone']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) assert.ok(!app.legInfo(way[i - 1], way[i]).sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`);
  }
  for (const [id, stops] of Object.entries({ ca_rockies: ['kananaskis', 'kootenay', 'mtrobson'], ca_alberta: ['elkisland'], ca_ontario: ['sudbury', 'kingston', 'sandbanks'], ca_quebec: ['jacquescartier', 'bic', 'gaspesie', 'sherbrooke'], ca_maritimes: ['saintjohn', 'moncton', 'peinp'] })) for (const s of stops) assert.ok(app.tour(id).stops.includes(s) || app.tour(id).end === s, `${id} by way of ${s}`);
  // the two towns called Saint John and Sainte Marie are told apart from St. John's and the one in Michigan
  assert.ok(/新布藍茲維/.test(all.POIS.saintjohn.name) && /安大略/.test(all.POIS.saultstemarieon.name) && app.legInfo('saintjohn', 'stjohns').sea);
  // Strathcona lies on Vancouver Island, Terra Nova and L'Anse aux Meadows on Newfoundland, Prince Edward Island is joined by its bridge
  for (const id of ['victoria_bc', 'tofino']) assert.ok(!app.legInfo(id, 'strathcona').sea, id);
  assert.ok(app.legInfo('vancouver', 'strathcona').sea === 'ferry' && !app.legInfo('stjohns', 'terranova').sea && !app.legInfo('grosmorne', 'lanseauxmeadows').sea && app.legInfo('capebreton', 'terranova').sea && !app.legInfo('moncton', 'peinp').sea);
  // over the lower St. Lawrence a ferry spares the way round by Québec City
  for (const [a, b] of [['bic', 'saguenay'], ['gaspesie', 'mingan'], ['forillon', 'mingan']]) { const x = app.byFerry(a, b); assert.ok(x && x.hours < x.road - 2, `${a} ${b}`); }
  // Highwood Pass is shut from December 1 to June 14: what the map says of the road and what a trip in winter does
  const pass = all.PARK_ROADS.parks.kananaskis.roads.find(r => /Highwood Pass/.test(r.name)); assert.deepEqual([pass.from, pass.to, pass.kind, pass.through], ['12-01', '06-14', 'shut', true]);
});

test('Stonehenge, Ephesus, Pamukkale and Boracay: by the road that is there, with fees, camps and what may not be driven', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities;
  for (const [a, b, miles, hours] of [['london', 'stonehenge', 88, 1.75], ['bath', 'stonehenge', 34, 0.8], ['ephesus', 'istanbul', 321, 4.9], ['ephesus', 'pamukkale', 119, 1.9], ['cappadocia', 'pamukkale', 381, 7.9]]) {
    const leg = app.legInfo(a, b);
    assert.ok(!leg.sea && Math.abs(leg.miles - miles) < miles * 0.06 && Math.abs(leg.hours - hours) < hours * 0.12, `${a} ${b}: ${leg.miles} miles, ${leg.hours} h`);
    assert.ok(app.roadBetween(a, b).pts().length > 10, `${a} ${b}`);
  }
  // Boracay lets no visitor's car on: the nearest airport is on the next island, and the card says where the car stays.
  for (const id of ['manila', 'palawan', 'bohol']) assert.equal(app.legInfo(id, 'boracay').sea, 'flight', id);
  assert.ok(all.PARKING.stops.boracay && /不能上/.test(all.LIMITS.stops.boracay.text) && !rv.boracay);
  for (const id of ['stonehenge', 'ephesus', 'pamukkale']) assert.ok(rv[id].camps.length && all.PARKING.stops[id], id);
  for (const id of ['stonehenge', 'ephesus', 'pamukkale', 'boracay']) assert.ok(all.PASSES.stops[id], id);
  const loop = app.tour('tr_loop'), trip = app.wholeTrip({ origin: 'istanbul', idealHours: 6.5, limitHours: 9, departHour: 9, today: '2027-05-10', tour: 'tr_loop' }, loop.stops, 1);
  assert.deepEqual(trip.route, ['istanbul', 'ephesus', 'pamukkale', 'konya', 'cappadocia', 'ankara', 'istanbul']);
  assert.ok(app.tour('gb_southwest').stops.includes('stonehenge'));
});

test('sixteen large cities: quarters, food and parking on the card, real roads to their neighbors and three routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = Object.values(LARGE).flat();
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length === 2 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70, id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
  }
  assert.match(all.NOTICES.doha.text, /Level 4/);
  // Doha: Saudi Arabia lies across the only road, so the way in is by air.
  assert.equal(app.legInfo('dubai', 'doha').sea, 'flight');
  const last = { tr_coast: 'alanya', in_south: 'hyderabad', br_coast: 'buzios' };
  for (const [id, end] of Object.entries(last)) {
    const x = app.tour(id); assert.equal(x.stops.at(-1), end);
    for (let i = 1; i < x.stops.length; i++) { const leg = app.legInfo(x.stops[i - 1], x.stops[i]); assert.ok(!leg.sea && app.roadBetween(x.stops[i - 1], x.stops[i]).pts().length > 10, `${id} ${x.stops[i]}`); }
  }
  assert.ok(app.tour('eu_danube').stops.includes('bratislava') && app.tour('ma_loop').stops.includes('casablanca'));
});

test('sixteen more large cities: quarters, food, parking and toilets, real roads, new routes, and Cebu across the water', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...LARGE_NA, ...Object.values(LARGER).flat()];
  const wc = JSON.parse(read('data/toilets.json')).cities;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length === 2 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id], id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
  }
  // the new routes follow roads that were traced, from the first stop to the last
  const routes = { us_music: ['nashville', 'neworleans'], us_norcal: ['sf', 'sf'], ca_alberta: ['edmonton', 'edmonton'], de_saxony: ['berlin', 'berlin'], gb_heart: ['london', 'manchester'], it_northwest: ['turin', 'turin'], br_south: ['saopaulo', 'portoalegre'], lk_south: ['colombo', 'colombo'] };
  for (const [id, [from, to]] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops.filter(s => s !== x.origin && s !== x.end), x.end || x.origin]; assert.deepEqual([way[0], way.at(-1)], [from, to], id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 8, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, city] of Object.entries({ us_tx: 'sanantonio', us_oh: 'cincinnati', us_fl: 'tampa', gb_highlands: 'glasgow', fr_southwest: 'toulouse', tr_loop: 'ankara', id_java: 'surabaya' })) assert.ok([app.tour(id).origin, ...app.tour(id).stops].includes(city), id);
  // Cebu is an island: by air from Manila, by boat from Bohol
  assert.deepEqual([app.legInfo('manila', 'cebu').sea, app.legInfo('cebu', 'bohol').sea], ['flight', 'ferry']);
});

test('a third sixteen: the same for each, sights that waited at a neighbour now stand in their own city, and no road joins a country to the wrong shore', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...THIRD_NA, ...Object.values(THIRD).flat()];
  const wc = JSON.parse(read('data/toilets.json')).cities;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id], id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
  }
  const routes = { us_tidewater: ['dc', 'raleigh'], mx_oaxaca: ['cdmx', 'oaxaca'], gb_wales: ['liverpool', 'cardiff'], eu_kattegat: ['copenhagen', 'oslo'], se_south: ['stockholm', 'copenhagen'], eu_riviera: ['nice', 'cinqueterre'], es_ebro: ['madrid', 'barcelona'], id_westjava: ['jakarta', 'yogyakarta'] };
  for (const [id, [from, to]] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops.filter(s => s !== x.origin && s !== x.end), x.end || x.origin]; assert.deepEqual([way[0], way.at(-1)], [from, to], id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 8, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, city] of Object.entries({ us_nc: 'raleigh', br_gold: 'belohorizonte', be_flanders: 'antwerp', eu_benelux: 'antwerp', ch_grand: 'bern', it_northwest: 'genoa', it_south: 'bari', ma_loop: 'rabat', al_south: 'tirana' })) assert.ok([app.tour(id).origin, ...app.tour(id).stops].includes(city), id);
  // three sights stood on the card of a neighbour before
  const see = id => all.CITY_ATTRACTIONS[id].map(a => a.name).join();
  for (const [from, to, name] of [['manchester', 'liverpool', 'Royal Albert Dock'], ['casablanca', 'rabat', 'Hassan Tower'], ['casablanca', 'rabat', 'Kasbah des Oudayas']]) { assert.ok(!see(from).includes(name), `${name} is still in ${from}`); assert.ok(see(to).includes(name), `${name} is not in ${to}`); }
});

test('a fourth sixteen: the same for each, new routes on roads that were traced, and one Córdoba on either side of the ocean', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...FOURTH_NA, ...Object.values(FOURTH).flat()];
  const wc = JSON.parse(read('data/toilets.json')).cities;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id], id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
  }
  const routes = { us_inlandnw: ['seattle', 'glacier'], ar_center: ['buenosaires', 'mendoza'], gb_northeast: ['york', 'edinburgh'], fr_sea2sea: ['montpellier', 'nantes'], eu_upperrhine: ['basel', 'basel'], at_styria: ['vienna', 'bled'], cz_moravia: ['prague', 'vienna'], dk_jutland: ['copenhagen', 'hamburg'], ma_north: ['tangier', 'tangier'], vn_south: ['hcmc', 'hcmc'], nl_cities: ['amsterdam', 'amsterdam'] };
  for (const [id, [from, to]] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops.filter(s => s !== x.origin && s !== x.end), x.end || x.origin]; assert.deepEqual([way[0], way.at(-1)], [from, to], id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 8, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, city] of Object.entries({ us_ny: 'buffalony', us_tidewater: 'virginiabeach', mx_bajio: 'queretaro', eu_benelux: 'thehague', tr_loop: 'konya', ma_loop: 'tangier' })) assert.ok([app.tour(id).origin, ...app.tour(id).stops].includes(city), id);
  // two cities share a name: each keeps its own country, and both answer to either way of writing it
  assert.deepEqual(['cordoba_es', 'cordobaar'].map(id => app.countryAt(all.POIS[id])), ['ES', 'AR']);
  assert.notEqual(all.POIS.cordoba_es.name, all.POIS.cordobaar.name);
});

test('a fifth sixteen: the same for each, a night in the car looked up for all of them, and two Birminghams told apart', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...FIFTH_NA, ...Object.values(FIFTH).flat()];
  const wc = JSON.parse(read('data/toilets.json')).cities, nights = JSON.parse(read('data/night_stops.json'));
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70, id);
    // no public toilet is on the map around the centre of León
    assert.equal(!!wc[id], id !== 'leonmx', id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
    assert.ok(nights.cities[id] || nights.places.some(p => p.stop === id), `${id}: neither a rule nor a place for the night`);
  }
  const routes = { us_rights: ['atlanta', 'memphis'], us_route66: ['stlouis', 'abq'], us_a1a: ['savannah', 'miami'], br_planalto: ['rio', 'brasilia'], de_north: ['hamburg', 'hamburg'], it_sicily: ['palermo', 'catania'], eu_northsea: ['paris', 'brussels'], gb_north: ['liverpool', 'york'], tr_aegean: ['istanbul', 'ephesus'], in_ganges: ['delhi', 'kolkata'], in_gujarat: ['udaipur', 'mumbai'] };
  for (const [id, [from, to]] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops.filter(s => s !== x.origin && s !== x.end), x.end || x.origin]; assert.deepEqual([way[0], way.at(-1)], [from, to], id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 8, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, city] of Object.entries({ us_ny: 'rochester', pl_loop: 'poznan', vn_north: 'haiphong', br_south: 'portoalegre' })) assert.ok([app.tour(id).origin, ...app.tour(id).stops, app.tour(id).end].includes(city), id);
  // the UK advises against part of the state around León: no suggested route goes there
  assert.ok(Object.keys(all.TOURS.trips).every(id => ![app.tour(id).origin, ...app.tour(id).stops, app.tour(id).end].includes('leonmx')));
  assert.deepEqual(['birmingham', 'birminghamal'].map(id => app.countryAt(all.POIS[id])), ['GB', 'US']);
  assert.notEqual(all.POIS.birmingham.name, all.POIS.birminghamal.name);
});

test('a sixth sixteen, most of them in new countries: the same for each, and no drive across a border that is shut or that no rental car may cross', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(SIXTH).flat(), ...AFAR];
  const wc = JSON.parse(read('data/toilets.json')).cities, driving = JSON.parse(read('data/driving.json')).countries, costs = JSON.parse(read('data/costs.json')), help = JSON.parse(read('data/emergency.json')).countries;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier), c = app.countryAt(all.POIS[id]);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id].list.length, id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
    assert.ok(driving[c] && costs.fuel[c] && help[c], `${id}: what a driver has to know about ${c}`);
  }
  assert.deepEqual([...new Set(ids.map(id => app.countryAt(all.POIS[id])))].sort(), ['AM', 'AZ', 'CR', 'DO', 'GE', 'GH', 'KG', 'KZ', 'MN', 'PA', 'RW', 'TN', 'US', 'UZ']);
  // what is joined by road, and what is not
  for (const [a, b] of [['tbilisi', 'yerevan'], ['almaty', 'bishkek'], ['tashkent', 'samarkand'], ['samarkand', 'bukhara'], ['tashkent', 'bukhara']]) {
    const leg = app.legInfo(a, b); assert.ok(!leg.sea && app.roadBetween(a, b).pts().length > 8, `${a} ${b}`);
  }
  for (const [a, b] of [['tbilisi', 'baku'], ['yerevan', 'baku'], ['almaty', 'tashkent'], ['almaty', 'urumqi'], ['ulaanbaatar', 'beijing'], ['tunis', 'palermo'], ['panamacity', 'sanjosecr'], ['sanjuan', 'santodomingo'], ['sanjuan', 'miami'], ['kigali', 'nairobi'], ['panamacity', 'cartagena']]) {
    assert.equal(app.legInfo(a, b).sea, 'flight', `${a} ${b}`);
  }
  const way = [app.tour('uz_silk').origin, ...app.tour('uz_silk').stops, app.tour('uz_silk').end].filter((s, i, l) => !i || s !== l[i - 1]);
  assert.deepEqual(way, ['tashkent', 'samarkand', 'bukhara']);
  // the car ferries of Tunis and San Juan are on the cards of both ends
  const { ports, lines } = all.FERRIES, at = id => lines.filter(l => [l.a, l.b].some(k => ports[k].near === id));
  assert.deepEqual(['tunis', 'sanjuan', 'santodomingo'].map(id => at(id).length), [4, 1, 1]);
  assert.match(all.POIS.sanjosecr.name, /哥斯大黎加/);
});

test('a seventh sixteen: the same for each, most of them on a suggested route, and the two far ones by air only', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(SEVENTH).flat(), ...SEVENTH_NA];
  const wc = JSON.parse(read('data/toilets.json')).cities, driving = JSON.parse(read('data/driving.json')).countries, costs = JSON.parse(read('data/costs.json')), help = JSON.parse(read('data/emergency.json')).countries;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier), c = app.countryAt(all.POIS[id]);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 10 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id].list.length, id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
    assert.ok(driving[c] && costs.fuel[c] && help[c], `${id}: what a driver has to know about ${c}`);
  }
  const routes = {
    gb_west: ['london', 'cambridge', 'oxford', 'cotswolds', 'bath', 'bristol'], eu_istria: ['venice', 'trieste', 'piran', 'rovinj'], eu_vardar: ['sofia', 'skopje', 'ohrid', 'tirana'],
    th_east: ['bangkok', 'pattaya', 'khaoyai', 'ayutthaya'], in_west: ['mumbai', 'pune', 'goa'], us_arkansas: ['dallas', 'hotsprings', 'littlerock', 'petitjean', 'memphis']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => !i || s !== l[i - 1]); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 3, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, city] of Object.entries({ nl_cities: 'utrecht', de_north: 'bremen', ie_ring: 'cork', us_newengland: 'portlandme' })) assert.ok(app.tour(id).stops.includes(city), id);
  // joined by road, however long the way; Dakar is too far from the next stop, and its neighbors are left out
  for (const [a, b] of [['almaty', 'astana'], ['asuncion', 'iguazu'], ['salvador', 'belohorizonte']]) assert.ok(!app.legInfo(a, b).sea && app.roadBetween(a, b).pts().length > 8, `${a} ${b}`);
  for (const [a, b] of [['dakar', 'rabat'], ['dakar', 'accra'], ['astana', 'tashkent'], ['cork', 'bristol']]) assert.ok(app.legInfo(a, b).sea, `${a} ${b}`);
  assert.equal(app.legInfo('dakar', 'casablanca').sea, 'flight');
  // three names that two places share: each says which one it is
  assert.match(all.POIS.salvador.name, /巴西/); assert.match(all.POIS.portlandme.name, /緬因/);
  assert.notEqual(all.POIS.portland.name, all.POIS.portlandme.name);
});

test('an eighth sixteen: the same for each, every one of them but an island on a suggested route, and the sights next door moved to their own city', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(EIGHTH).flat(), ...EIGHTH_NA];
  const wc = JSON.parse(read('data/toilets.json')).cities, driving = JSON.parse(read('data/driving.json')).countries, costs = JSON.parse(read('data/costs.json')), help = JSON.parse(read('data/emergency.json')).countries;
  const tips = JSON.parse(read('data/drive_tips.json')), rules = JSON.parse(read('data/night_stops.json')).rules;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier), c = app.countryAt(all.POIS[id]);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 9 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id].list.length, id);
    if (rv[id]) assert.ok(rv[id].camps.length, id);
    assert.ok(driving[c] && costs.fuel[c] && help[c] && tips.licences[c] && (rules[c] || c === 'IN'), `${id}: what a driver has to know about ${c}`);
  }
  for (const [id, c] of [['monaco', 'MC'], ['sanmarino', 'SM'], ['andorra', 'AD'], ['vaduz', 'LI']]) assert.equal(app.countryAt(all.POIS[id]), c);
  const routes = {
    eu_pyrenees: ['toulouse', 'carcassonne', 'andorra', 'barcelona'], eu_fourlands: ['zurich', 'vaduz', 'innsbruck', 'neuschwanstein'], it_sanmarino: ['bologna', 'sanmarino', 'valdorcia', 'florence'],
    fr_burgundy: ['paris', 'champagne', 'dijon', 'lyon'], es_levante: ['barcelona', 'valencia', 'alicante', 'granada', 'malaga'], eu_caucasus: ['batumi', 'tbilisi', 'yerevan'], in_ghats: ['bangalore', 'mysore', 'munnar', 'kochi_in']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 3, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, city] of Object.entries({ eu_riviera: 'monaco', pt_all: 'coimbra', es_north: 'acoruna', es_andalusia: 'cadiz', ma_loop: 'agadir', us_newengland: 'burlington', de_north: 'luebeck', in_south: 'mysore' })) assert.ok(app.tour(id).stops.includes(city), id);
  // Cagliari shares Sardinia and Heraklion shares Crete with the stop that was there; Santorini is a ship away, the mainland a flight
  for (const [a, b] of [['cagliari', 'sardinia'], ['crete', 'heraklion']]) assert.ok(!app.legInfo(a, b).sea && app.roadBetween(a, b).pts().length > 3, `${a} ${b}`);
  assert.deepEqual([['heraklion', 'santorini'], ['crete', 'santorini'], ['heraklion', 'athens'], ['cagliari', 'rome']].map(([a, b]) => app.legInfo(a, b).sea), ['ferry', 'ferry', 'flight', app.legInfo('sardinia', 'rome').sea]);
  // the five sights of Monaco left the card of Nice, which got four of its own, and the Roman lighthouse left Santiago's
  const shown = id => SEE.cities[id].filter(x => !x.gone).map(x => x.name).join(' ');
  assert.ok(!/摩納哥|蒙地卡羅/.test(shown('nice')) && /海洋博物館/.test(shown('monaco')) && /蒙地卡羅賭場/.test(shown('monaco')) && /城堡山/.test(shown('nice')));
  assert.ok(!/海克力士塔/.test(shown('santiago_es')) && /海克力士塔/.test(shown('acoruna')));
});

test('sixteen seaside towns: the same for each, with the sea beside them, real roads, ships to Ibiza and Saint-Malo, and five routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(SEASIDE).flat(), ...SEASIDE_US];
  const wc = JSON.parse(read('data/toilets.json')).cities, driving = JSON.parse(read('data/driving.json')).countries, costs = JSON.parse(read('data/costs.json')), help = JSON.parse(read('data/emergency.json')).countries;
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier), c = app.countryAt(all.POIS[id]);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 3 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 9 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70 && wc[id].list.length, id);
    assert.ok(all.SEA.stops[id] && all.CLIMATE[id].sea, `${id}: the sea`);
    assert.ok(rv[id]?.camps.length || id === 'hurghada', `${id}: a place to camp`);
    assert.ok(driving[c] && costs.fuel[c] && help[c], `${id}: what a driver has to know about ${c}`);
  }
  const routes = {
    fr_normandy: ['paris', 'normandy', 'montstmichel', 'saintmalo', 'loire'], bg_loop: ['sofia', 'rila', 'plovdiv', 'varna', 'velikotarnovo'], tr_coast: ['izmir', 'ephesus', 'bodrum', 'pamukkale', 'fethiye', 'antalya', 'alanya'],
    vn_south: ['hcmc', 'muine', 'nhatrang', 'dalat'], mx_yucatan: ['cancun', 'chichenitza', 'merida', 'bacalar', 'tulum', 'playadelcarmen'], br_coast: ['saopaulo', 'paraty', 'rio', 'buzios'],
    cn_shandong: ['jinan', 'taishan', 'rizhao', 'qingdao', 'weihai', 'yantai', 'weifang', 'dongying'], cn_zhejiang: ['hangzhou', 'shaoxing', 'ningbo', 'zhoushan', 'xianju', 'yandangshan', 'dongtou', 'lishui', 'jianglangshan', 'qiandaohu'],
    gb_south: ['london', 'brighton', 'bournemouth', 'stonehenge', 'bath'], uy_coast: ['colonia', 'montevideo', 'puntadeleste'], us_beaches: ['virginiabeach', 'outerbanks', 'myrtlebeach', 'charleston', 'savannah'], th_gulf: ['bangkok', 'huahin', 'kanchanaburi'], eg_redsea: ['cairo', 'hurghada', 'luxor']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(!leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  // Ibiza is a ship away from four ports; the mouth of the Río de la Plata lies between Mar del Plata and Uruguay; Mount Putuo's island has its bridge only as far as Zhoushan
  const sea = pairs => pairs.map(([a, b]) => app.legInfo(a, b).sea);
  assert.deepEqual(sea([['ibiza', 'valencia'], ['ibiza', 'barcelona'], ['ibiza', 'mallorca'], ['ibiza', 'alicante'], ['weihai', 'dalian']]), Array(5).fill('ferry'));
  assert.deepEqual(sea([['mardelplata', 'puntadeleste'], ['mardelplata', 'montevideo'], ['mardelplata', 'buenosaires'], ['puntadeleste', 'montevideo'], ['zhoushan', 'ningbo'], ['weihai', 'yantai']]), ['ferry', 'ferry', null, null, null, null]);
  // Liugong Island left the card of Yantai for that of Weihai, where its ferry sails from, and the sights after it kept their number
  const shown = id => all.CITY_ATTRACTIONS[id].map(x => x.name).join(' ');
  assert.ok(!/劉公島/.test(shown('yantai')) && /劉公島/.test(shown('weihai')));
  assert.equal(new Set(all.CITY_ATTRACTIONS.yantai.map(x => x.id)).size, all.CITY_ATTRACTIONS.yantai.length);
});

test('sixteen more seaside towns: the same for each, real roads, ships to Mykonos, Phú Quốc and Gran Canaria, and five routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(SHORE).flat(), ...SHORE_US];
  const wc = JSON.parse(read('data/toilets.json')).cities, ferries = JSON.parse(read('data/ferries.json'));
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 2 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 9 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70, id);
    assert.ok(all.SEA.stops[id] && all.CLIMATE[id].sea, `${id}: the sea`);
    assert.ok(rv[id]?.camps.length || ['recife', 'phuquoc'].includes(id), `${id}: a place to camp`);
    assert.ok(wc[id]?.list.length || ['dongshan', 'rizhao'].includes(id), `${id}: toilets`); // the open map knows one in Dongshan and none to speak of in Rizhao
  }
  const routes = {
    us_or: ['portland', 'silverfalls', 'craterlake', 'newportor', 'cannonbeach', 'multnomah'], us_gulf: ['neworleans', 'gulfislands', 'destin'], fr_atlantic: ['nantes', 'larochelle', 'bordeaux', 'biarritz'],
    gr_islands: ['athens', 'mykonos', 'santorini', 'heraklion'], vn_mekong: ['hcmc', 'mekong', 'phuquoc'], cn_minnan: ['xiamen', 'tulou', 'dongshan', 'chaozhou']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(leg.sea === 'ferry' || !leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, stop] of [['us_ca1', 'pismobeach'], ['al_south', 'vlore'], ['za_garden', 'hermanus'], ['au_pacific', 'coffsharbour'], ['nz_north', 'coromandel']]) assert.ok(app.tour(id).stops.includes(stop), `${id} by way of ${stop}`);
  // three islands: a ship from the mainland or the next island, and a flight where there is water for two days; Dongshan has its bridge, Coromandel is on Auckland's island
  const sea = pairs => pairs.map(([a, b]) => app.legInfo(a, b).sea);
  assert.deepEqual(sea([['mykonos', 'athens'], ['mykonos', 'santorini'], ['mykonos', 'heraklion'], ['phuquoc', 'mekong'], ['phuquoc', 'hcmc'], ['grancanaria', 'tenerife']]), Array(6).fill('ferry'));
  assert.deepEqual(sea([['grancanaria', 'madrid'], ['dongshan', 'xiamen'], ['coromandel', 'auckland']]), ['flight', null, null]);
  const lines = (a, b) => ferries.lines.filter(l => [l.a, l.b].every(x => [a, b].includes(ferries.ports[x].near)) && ferries.ports[l.a].near !== ferries.ports[l.b].near);
  assert.ok(lines('athens', 'mykonos').length >= 2 && lines('tenerife', 'grancanaria').length >= 2, 'two ways to sail');
  // the temple on Dongshan left the card of Xiamen for the island's own; maps of mainland China are shifted there too
  const shown = id => all.CITY_ATTRACTIONS[id].map(x => x.name).join(' ');
  assert.ok(!/東山關帝廟/.test(shown('xiamen')) && /東山關帝廟/.test(shown('dongshan')));
  for (const id of SHORE.ea_all) for (const x of [all.POIS[id], ...all.CITY_ATTRACTIONS[id]]) assert.ok(app.isInMainlandChina(x.lat, x.lon), `${id} ${x.name || ''}`);
  // the Canary Islands have a rule of their own on camping
  for (const id of ['grancanaria', 'tenerife', 'lanzarote']) assert.match(all.NIGHTS.rules[all.NIGHTS.at[id]].land.text, /2027 年 2 月 9 日起/, id);
});

test('a third sixteen seaside towns: the same for each, real roads, ships to Zakynthos, Lanzarote and Klaipėda, and seven routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(BEACH).flat(), ...BEACH_US];
  const wc = JSON.parse(read('data/toilets.json')).cities, ferries = JSON.parse(read('data/ferries.json'));
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 2 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 9 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70, id);
    assert.ok(all.SEA.stops[id] && all.CLIMATE[id].sea, `${id}: the sea`);
    assert.ok(rv[id]?.camps.length || ['maceio', 'quynhon', 'puducherry'].includes(id), `${id}: a place to camp`);
    assert.ok(wc[id]?.list.length || id === 'dongtou', `${id}: toilets`); // the open map knows none on Dongtou's islands
  }
  const routes = {
    us_delmarva: ['philadelphia', 'capemay', 'assateague', 'virginiabeach'], gr_west: ['athens', 'nafplio', 'kalamata', 'zakynthos', 'delphi'], es_canaries: ['tenerife', 'grancanaria', 'lanzarote'],
    vn_coast: ['danang', 'hoian', 'quynhon', 'nhatrang', 'muine', 'hcmc'], th_andaman: ['phuket', 'khaolak', 'krabi'], br_northeast: ['salvador', 'maceio', 'recife'], cr_pacific: ['sanjosecr', 'manuelantonio', 'tamarindo']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(leg.sea === 'ferry' || !leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, stop] of [['us_a1a', 'staugustine'], ['us_tx', 'corpuschristi'], ['de_north', 'ruegen'], ['eu_baltic', 'klaipeda'], ['tr_coast', 'alanya'], ['in_south', 'puducherry'], ['nz_north', 'tauranga'], ['cn_guangdong', 'shanwei'], ['cn_zhejiang', 'dongtou']]) assert.ok([...app.tour(id).stops, app.tour(id).end].includes(stop), `${id} by way of ${stop}`);
  // two islands: a ship from the mainland or the next one, a flight from further away; a ship over the Baltic Sea too, while Rügen, Dongtou and Khao Lak have their bridges and Tauranga is on Auckland's island
  const sea = pairs => pairs.map(([a, b]) => app.legInfo(a, b).sea);
  assert.deepEqual(sea([['zakynthos', 'athens'], ['zakynthos', 'delphi'], ['lanzarote', 'grancanaria'], ['klaipeda', 'stockholm'], ['klaipeda', 'copenhagen']]), Array(5).fill('ferry'));
  assert.deepEqual(sea([['lanzarote', 'madrid'], ['ruegen', 'berlin'], ['dongtou', 'yandangshan'], ['khaolak', 'phuket'], ['tauranga', 'rotorua'], ['klaipeda', 'vilnius']]), ['flight', null, null, null, null, null]);
  // no road to Klaipėda runs through Russia's exclave south of it
  for (const to of ['vilnius', 'riga', 'warsaw', 'gdansk']) { const road = app.roadBetween('klaipeda', to); assert.ok(road && !road.lands.some(([code]) => ['RU', 'BY'].includes(code)) && road.pts().every(([lat, lon]) => !(lat < 54.95 && lat > 54.45 && lon > 19.9 && lon < 22.5)), `klaipeda ${to}`); }
  const quay = (a, b) => ferries.lines.filter(l => [l.a, l.b].every(x => [a, b].includes(ferries.ports[x].near)) && ferries.ports[l.a].near !== ferries.ports[l.b].near);
  assert.ok(quay('athens', 'zakynthos').length && quay('grancanaria', 'lanzarote').length, 'a ship of their own');
  // the castle of St. Augustine left the card of Jacksonville for the town's own; maps of mainland China are shifted on its islands too
  const shown = id => all.CITY_ATTRACTIONS[id].map(x => x.name).join(' ');
  assert.ok(!/聖馬可斯/.test(shown('jacksonville')) && /聖馬可斯/.test(shown('staugustine')));
  // a card gives the day its own fees were read, not the day the list was begun
  for (const id of [...Object.values(BEACH).flat(), ...BEACH_US]) if (all.PASSES.stops[id]) assert.equal(all.PASSES.stops[id].checked, '2027-01-01', id);
  for (const id of BEACH.ea_all) for (const x of [all.POIS[id], ...all.CITY_ATTRACTIONS[id]]) assert.ok(app.isInMainlandChina(x.lat, x.lon), `${id} ${x.name || ''}`);
});

test('a fourth sixteen seaside towns: the same for each, real roads, ships to Menorca, and ten routes of their own', () => {
  const all = pageData(read('index.html')), app = createCore(all), rv = JSON.parse(read('data/rv_cities.json')).cities, ids = [...Object.values(BAY).flat(), ...BAY_US];
  const wc = JSON.parse(read('data/toilets.json')).cities, ferries = JSON.parse(read('data/ferries.json'));
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const m = all.CITY_MICRO[id], tiers = m.zones.map(z => z.tier);
    assert.ok(tiers.filter(t => t === 'safe').length > 1 && tiers.length >= 2 && m.foods.length === 5 && m.viral.length === 2, id);
    assert.ok(SEE.cities[id].length >= 9 && all.PARKING.stops[id] && all.INTROS[id].text.length > 70, id);
    assert.ok(all.SEA.stops[id] && all.CLIMATE[id].sea, `${id}: the sea`);
    assert.ok(rv[id]?.camps.length || ['varkala'].includes(id), `${id}: a place to camp`);
    assert.equal(!!wc[id]?.list.length, id !== 'putian', `${id}: toilets`); // the open map has none around Putian and Meizhou Island
  }
  const routes = {
    it_calabria: ['naples', 'amalfi', 'tropea', 'etna', 'catania'], ro_blacksea: ['bucharest', 'constanta', 'varna', 'velikotarnovo'], es_balearic: ['barcelona', 'ibiza', 'mallorca', 'menorca'], in_kerala: ['kochi_in', 'munnar', 'varkala'],
    my_east: ['kualalumpur', 'kuantan', 'malacca'], cn_minhai: ['xiamen', 'quanzhou', 'putian', 'pingtan', 'fuzhou', 'xiapu'], cn_liaoxi: ['beijing', 'shanhaiguan', 'xingcheng', 'panjin', 'dalian'],
    au_sapphire: ['sydney', 'jervisbay', 'merimbula', 'wilsonsprom', 'phillipisland', 'melbourne'], br_bahia: ['rio', 'buzios', 'portoseguro', 'salvador'], do_loop: ['santodomingo', 'puntacana', 'puertoplata']
  };
  for (const [id, want] of Object.entries(routes)) {
    const x = app.tour(id), way = [x.origin, ...x.stops, x.end].filter((s, i, l) => s && (!i || s !== l[i - 1])); assert.deepEqual(way, want, id);
    for (let i = 1; i < way.length; i++) { const leg = app.legInfo(way[i - 1], way[i]); assert.ok(leg.sea === 'ferry' || !leg.sea && app.roadBetween(way[i - 1], way[i]).pts().length > 5, `${id} ${way[i - 1]} ${way[i]}`); }
  }
  for (const [id, stop] of [['us_fl', 'naplesfl'], ['us_tx', 'southpadre'], ['gb_southwest', 'torquay'], ['fr_provence', 'sainttropez'], ['es_north', 'gijon'], ['gr_west', 'kalamata']]) assert.ok([...app.tour(id).stops, app.tour(id).end].includes(stop), `${id} by way of ${stop}`);
  // Menorca: a ship from Barcelona or Mallorca, the same as from Mallorca for everywhere further away; the others stand on the mainland or on the island of their neighbors
  const sea = pairs => pairs.map(([a, b]) => app.legInfo(a, b).sea);
  assert.deepEqual(sea([['menorca', 'barcelona'], ['menorca', 'mallorca']]), ['ferry', 'ferry']);
  for (const far of ['madrid', 'paris', 'rome', 'lisbon', 'london', 'marrakech', 'nyc', 'catania']) assert.ok(app.legInfo('menorca', far).sea && app.legInfo('menorca', far).sea === app.legInfo('mallorca', far).sea, far);
  assert.deepEqual(sea([['puertoplata', 'santodomingo'], ['southpadre', 'corpuschristi'], ['torquay', 'bath'], ['merimbula', 'canberra'], ['kuantan', 'singapore']]), [null, null, null, null, null]);
  const quay = (a, b) => ferries.lines.filter(l => [l.a, l.b].every(x => [a, b].includes(ferries.ports[x].near)) && ferries.ports[l.a].near !== ferries.ports[l.b].near);
  assert.ok(quay('barcelona', 'menorca').length && quay('mallorca', 'menorca').length, 'ships of their own');
  // no road to Constanța runs through Ukraine or Moldova, and none to South Padre Island through the part of Tamaulipas that the Foreign Office warns against
  for (const to of ['bucharest', 'varna', 'transylvania']) { const road = app.roadBetween('constanta', to); assert.ok(road && !road.lands.some(([code]) => ['UA', 'MD', 'RU'].includes(code)), `constanta ${to}`); }
  for (const to of ['corpuschristi', 'sanantonio']) assert.ok(app.roadBetween('southpadre', to).lands.every(([code]) => code === 'US'), `southpadre ${to}`);
  for (const id of ids) if (all.PASSES.stops[id]) assert.equal(all.PASSES.stops[id].checked, '2027-01-02', id);
  for (const id of BAY.ea_all) for (const x of [all.POIS[id], ...all.CITY_ATTRACTIONS[id]]) assert.ok(app.isInMainlandChina(x.lat, x.lon), `${id} ${x.name || ''}`);
});

test('the sea by month: a plausible year of water for stops on the shore, warmest when summer ends, and said where it was read', () => {
  const rows = read('data/sea_temps.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|')), page = pageData(read('index.html'));
  assert.ok(rows.length >= 400, rows.length);
  assert.equal(new Set(rows.map(r => r[0])).size, rows.length);
  for (const [id, km, list] of rows) {
    const t = list.split(',').map(Number), p = page.POIS[id], top = t.indexOf(Math.max(...t)) + 1, low = t.indexOf(Math.min(...t)) + 1;
    assert.ok(p && t.length === 12 && t.every(x => x >= -2 && x <= 35), id);
    assert.ok(+km >= 0 && +km <= 35, `${id}: read ${km} km away`);
    assert.deepEqual(page.CLIMATE[id].sea, { km: +km, t }, id);
    // outside the tropics the water lags behind the sun by one to three months
    if (p.lat > 30) assert.ok(top >= 7 && top <= 9 && (low <= 4 || low === 12), `${id}: warmest in ${top}, coldest in ${low}`);
    if (p.lat < -30 && id !== 'capetown') assert.ok(top <= 4 && low >= 7 && low <= 10, `${id}: warmest in ${top}, coldest in ${low}`);
  }
  // what is said elsewhere: cold upwelling off California and, from the summer winds, on Cape Town's Atlantic side (which is as cold in April as in August), the bath of the Red Sea and the Caribbean
  const at = (id, m) => page.CLIMATE[id].sea.t[m - 1];
  assert.ok(at('sf', 8) < 16 && at('honolulu', 9) > 26 && at('hurghada', 8) > 27 && at('cancun', 8) > 28 && at('brighton', 2) < 10 && at('mallorca', 8) > 24 && page.CLIMATE.capetown.sea.t.every(x => x < 18), 'known waters');
  for (const id of ['kyoto', 'madrid', 'denver', 'slc']) assert.equal(page.CLIMATE[id]?.sea, undefined, `${id} has no sea`);
  assert.match(read('data/sea_temps.txt'), /NOAA/);
});

test('temperatures at the shore come from a weather station where there is one, and the card can name it', () => {
  const page = pageData(read('index.html')), list = Object.entries(page.CLIMATE), seen = list.filter(([, c]) => c.station), usual = list.filter(([, c]) => c.usual);
  assert.ok(seen.length >= 290 && usual.length >= 80, `${seen.length} ${usual.length}`);
  for (const [id, c] of seen) {
    assert.ok(/\p{L}{3}/u.test(c.station) && !/\s\d+\.\d$|^[A-Z]{2}[A-Z0-9]{9}/.test(c.station), `${id}: ${c.station}`);
    const [from, to] = c.years.split('–').map(Number); assert.ok(from >= 1970 && to <= 2026 && to - from >= 7, `${id}: ${c.years}`);
    assert.ok(!c.usual, id);
  }
  for (const [id, c] of list) for (let m = 0; m < 12; m++) assert.ok(c.hi[m] > c.lo[m], `${id}: the days are warmer than the nights`);
});

test('before going into the sea: what the place itself says, with its pages, and dates that can be read', () => {
  const { checked, stops } = JSON.parse(read('data/sea.json')), page = pageData(read('index.html')), day = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  assert.match(checked, /^\d{4}-\d\d-\d\d$/);
  assert.ok(Object.keys(stops).length >= 127);
  // one page is enough for Cagliari: it is the order of the harbor office itself
  for (const [id, x] of Object.entries(stops)) {
    assert.ok(page.POIS[id] && x.text.length >= 60 && x.text.length <= 200 && x.text.endsWith('。'), `${id}: ${x.text.length}`);
    assert.ok(x.sources.length >= (id === 'cagliari' ? 1 : 2) && x.sources.every(s => s.title && /^https?:\/\//.test(s.url)), id);
    if (x.guards) assert.ok(day.test(x.guards.from) && day.test(x.guards.to) && /^https?:/.test(x.guards.url) && (!x.guards.hours || /^\d{1,2}:\d\d-\d{1,2}:\d\d$/.test(x.guards.hours)), `${id}: ${JSON.stringify(x.guards)}`);
    if (x.number) assert.ok(/^[+\d][\d ]+$/.test(x.number.tel) && x.number.what && /^https?:/.test(x.number.url), `${id}: ${JSON.stringify(x.number)}`);
    assert.deepEqual(Object.keys(page.SEA.stops[id].sources[0]), ['title', 'url'], 'the quotes and notes stay in data/');
  }
});

test('the third batch is complete and sourced, its safety no higher than its country and the UK Foreign Office allow', () => {
  const added = P.filter(p => MORE.stops[p.id]), stays = JSON.parse(read('data/stays.json')).stops, scored = P.filter(p => !p.estimated);
  assert.ok(added.length >= 200, added.length);
  assert.ok(MORE.capByCountry && /^\d{4}-\d\d-\d\d$/.test(MORE.checked));
  for (const p of added) {
    assert.ok(['city', 'park'].includes(p.type), p.id);
    for (const k of ['name', 'summary', 'hours', 'cutoff', 'reserve']) assert.ok(p[k]?.length > 1, `${p.id} ${k}`);
    assert.match(p.name, /^[^A-Za-z]*\p{Script=Han}\S* .*\p{Script=Latin}/u, p.id);
    assert.match(p.resUrl, /^https:/, p.id);
    for (const l of ['ko', 'ja', 'fr', 'es']) assert.ok(p.i18n[l], `${p.id} ${l}`);
    assert.ok(p.truth.badge && p.truth.fact, p.id);
    assert.ok(p.sources.length >= 2 && p.sources.every(s => s.title && /^https?:/.test(s.url)), p.id);
    assert.ok(SEE.cities[p.id]?.length >= 5, `${p.id} has ${SEE.cities[p.id]?.length || 0} sights`);
    assert.ok(!stays[p.id] || stays[p.id].min > 0, p.id);
    for (const q of P) if (q !== p) assert.ok(core.straightMiles(p, q) > 4, `${p.id} sits on ${q.id}`);
    assert.ok(!['RU', 'BY', 'KP', 'IR'].includes(core.countryOf(p)), p.id);
    const same = scored.filter(q => q.type === p.type && core.countryOf(q) === core.countryOf(p));
    if (same.length) assert.ok(p.safety <= Math.min(...same.map(q => q.safety)), `${p.id} ${p.safety}`);
    if (p.advisory) {
      const { level, text, url, updated, far } = p.advisory;
      assert.ok(['essential', 'parts'].includes(level) && text.length <= 80 && /^https:\/\/www\.gov\.uk\/foreign-travel-advice\//.test(url) && /^\d{4}-\d\d-\d\d$/.test(updated), p.id);
      // A warning about places well away from the city has to say that the city is not among them. Any other one holds the score down.
      if (far) assert.ok(level === 'parts' && /不在|不含/.test(text), `${p.id}: ${text}`);
      else assert.ok(p.safety <= { essential: 25, parts: 60 }[level], `${p.id} ${p.safety}`);
    }
  }
  // Ukraine: the western regions only, red, and never picked for a trip that does not already go there
  const ua = added.filter(p => p.state === 'EU-UA'), il = added.filter(p => p.state === 'MEA-IL');
  assert.ok(ua.length >= 3 && ua.every(p => p.advisory?.level === 'essential' && p.lon < 27 && p.safety < 40), ua.map(p => p.id).join());
  assert.ok(il.length >= 3 && il.every(p => p.advisory), il.map(p => p.id).join());
  for (const r of D.REGION_PRESETS) for (const id of core.presetStops(r)) assert.ok(!['EU-UA', 'MEA-IL'].includes(D.POIS[id].state) || r.id === 'all_global' && D.POIS[id].state === 'MEA-IL', `${r.id} ${id}`);
  for (const p of P.filter(p => ['EU-PL', 'EU-SK', 'EU-HU', 'EU-RO'].includes(p.state))) {
    assert.ok(!core.nearbyIds(p.id).some(id => D.POIS[id].state === 'EU-UA'), p.id);
    assert.ok(!core.autoSelect({ origin: p.id, activeStates: ['EU-PL', 'EU-UA'], safetyWeight: 50, mixPct: 50, flexPct: 300 }).some(id => D.POIS[id].state === 'EU-UA'), p.id);
  }
  assert.ok(core.nearbyIds(ua[0].id).some(id => D.POIS[id].state === 'EU-UA'));
  // the new presets and the overviews that grew
  const of = id => core.presetStops(D.REGION_PRESETS.find(r => r.id === id));
  for (const r of MORE.presets) assert.ok(of(r.id).length >= 5 && of(r.id).includes(r.origin), r.id);
  for (const [id, states] of Object.entries(MORE.overviews)) for (const st of states) assert.ok(of(id).some(x => D.POIS[x].state === st), `${id} ${st}`);
});

test('a warning for a whole country reaches its cards, scores, presets and suggested routes, and goes away with its entry', () => {
  const all = pageData(read('index.html')), app = createCore(all), raw = JSON.parse(read('data/sjrt01_full_geo_data.json')), here = Object.values(all.POIS).filter(warned);
  assert.ok(/^\d{4}-\d\d-\d\d$/.test(WARN.checked) && here.length >= 14 && new Set(here.map(p => p.state)).size === Object.keys(WARN.countries).length);
  for (const [code, { warning: w, notice }] of Object.entries(WARN.countries)) {
    assert.ok(['all', 'essential'].includes(w.level) && /^https:\/\/www\.gov\.uk\/foreign-travel-advice\/[a-z-]+$/.test(w.url) && w.updated <= WARN.checked, code);
    assert.ok(notice.sources.length && notice.sources.every(x => x.title && /^https:/.test(x.url)), code);
  }
  for (const t of [...Object.values(WARN.countries).map(c => c.warning.text), ...Object.values(WARN.stops).map(x => x.warning)]) assert.ok(t.length <= 80, t);
  for (const id of Object.keys(WARN.stops)) assert.ok(warned(all.POIS[id]), id);
  for (const p of here) {
    assert.ok(p.advisory.level === WARN.countries[p.state.split('-')[1]].warning.level && all.NOTICES[p.id].checked === WARN.checked, p.id);
    if (p.type !== 'campus') assert.ok(p.safety <= 25 && p.safetyCap === 'advisory', p.id);
    for (const r of all.REGION_PRESETS) assert.ok(!app.presetStops(r).includes(p.id) && r.origin !== p.id, `${r.id} ${p.id}`);
    for (const x of app.TOURS) assert.equal(x.stops.includes(p.id) && !x.held, false, `${x.id} ${p.id}`);
  }
  // the routes nobody is offered are the ones through these countries, and no others; their own page says why
  const held = app.TOURS.filter(x => x.held);
  assert.deepEqual(held.map(x => x.id), ['jo_south']);
  assert.ok(held.every(x => x.note && !x.top));
  const js = read('src/app.js');
  assert.ok(js.includes('const offeredTours = core.TOURS.filter(x => !x.held);') && js.split('core.TOURS').length === 2);
  // the catalogue keeps its own scores, and without the entries everything is as it was
  assert.deepEqual(['dubai', 'abudhabi', 'petra'].map(id => raw.POIS[id].safety), [97, 98, 89]);
  const none = { ...WARN, countries: {}, stops: {}, origins: {} }, free = structuredClone(raw), label = raw.REGION_PRESETS.map(r => r.label);
  warnOriginals(free, none); finishWarnings(free, none);
  assert.deepEqual(free, raw); assert.deepEqual(free.REGION_PRESETS.map(r => r.label), label);
  // an estimate next door is made from the score of the catalogue, not from the lowered one
  assert.ok(all.POIS.paphos.safety > 60 && all.POIS.baku.safety > 60);
});

test('the East Asia batch fills the gaps, is complete and sourced, and its small stops never push a better-known one out of a trip', () => {
  const added = P.filter(p => ASIA.stops[p.id]), stays = JSON.parse(read('data/stays.json')).stops, scored = P.filter(p => !p.estimated);
  const count = Object.fromEntries(['EA-CN', 'EA-JP', 'EA-KR', 'EA-TW'].map(s => [s, P.filter(p => p.state === s).length]));
  assert.ok(count['EA-CN'] >= 200 && count['EA-JP'] >= 120 && count['EA-KR'] >= 34 && count['EA-TW'] >= 28, JSON.stringify(count));
  assert.ok(ASIA.capByCountry && /^\d{4}-\d\d-\d\d$/.test(ASIA.checked));
  const script = { 'EA-CN': /\p{Script=Han}/u, 'EA-JP': /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, 'EA-KR': /\p{Script=Hangul}/u, 'EA-TW': /\p{Script=Han}/u };
  for (const p of added) {
    assert.ok(script[p.state] && ['city', 'park'].includes(p.type), p.id);
    for (const k of ['name', 'summary', 'hours', 'cutoff', 'reserve']) assert.ok(p[k]?.length > 1, `${p.id} ${k}`);
    assert.match(p.name, /^[^A-Za-z]*\p{Script=Han}\S* .*\p{Script=Latin}/u, p.id);
    if (p.local) assert.match(p.local, script[p.state], p.id);
    assert.match(p.resUrl, /^https?:/, p.id);
    for (const l of ['ko', 'ja', 'fr', 'es']) assert.ok(p.i18n[l], `${p.id} ${l}`);
    assert.ok(p.truth.badge && p.truth.fact, p.id);
    assert.ok(p.sources.length >= 2 && p.sources.every(s => s.title && /^https?:/.test(s.url)), p.id);
    assert.ok(SEE.cities[p.id]?.length >= 5, `${p.id} has ${SEE.cities[p.id]?.length || 0} sights`);
    assert.ok(stays[p.id]?.min > 0, p.id);
    for (const q of P) if (q !== p) assert.ok(core.straightMiles(p, q) > 4, `${p.id} sits on ${q.id}`);
    const same = scored.filter(q => q.type === p.type && core.countryOf(q) === core.countryOf(p));
    assert.ok(p.safety <= Math.min(...same.map(q => q.safety)), `${p.id} ${p.safety}`);
  }
  // whoever plans a trip gets the stops they got without the small places, and small places only besides
  const big = structuredClone(D);
  for (const p of added) if (p.minor) delete big.POIS[p.id];
  delete big.FERRIES; // some quays belong to the small places
  const before = createCore(big), ask = { idealHours: 5, limitHours: 8, originPlay: true, safetyWeight: 75, mixPct: 50 };
  let more = 0;
  for (const [origin, days, radius, end] of [['tokyo', 5, 250], ['kyoto', 4, 150], ['fukuoka', 6, 200], ['shanghai', 5, 250], ['chengdu', 7, 300], ['seoul', 5, 200], ['taipei', 6, 250], ['beijing', 12, 200, 'guangzhou'], ['chengdu', 14, 200, 'lhasa']]) {
    const [was, now] = [before, core].map(c => c.planTrip({ ...ask, origin, days, radius, ...(end && { end }) }).stops);
    for (const id of was) assert.ok(now.includes(id), `${origin} ${days} days: ${id} is gone`);
    assert.ok(now.every(id => was.includes(id) || D.POIS[id].minor), `${origin} ${days} days: ${now}`);
    more += now.length - was.length;
  }
  assert.ok(more >= 5, `only ${more} small places joined`);
  assert.ok(P.every(p => p.type === 'port' || !core.nearbyIds(p.id).some(id => D.POIS[id].minor)), 'nor does a new start begin with one');
  // the regional trips stay in their region and need no ferry or flight
  for (const r of ASIA.presets) {
    assert.ok(r.ids.length >= 7 && r.ids[0] === r.origin && new Set(r.ids).size === r.ids.length, r.id);
    for (const id of r.ids) assert.ok(D.POIS[id].state === D.POIS[r.origin].state && core.seaLegType(r.origin, id) === null, `${r.id} ${id}`);
  }
});

test('sights added later go on counting, so a saved trip still names the ones it had', () => {
  const data = structuredClone(D);
  addSights(data, { checked: '-', cities: FIRST_SIGHTS });
  const first = structuredClone(data.CITY_ATTRACTIONS);
  addSights(data, SEE_ASIA);
  for (const [id, list] of Object.entries(first)) assert.deepEqual(data.CITY_ATTRACTIONS[id].slice(0, list.length), list, id);
  const ids = Object.values(data.CITY_ATTRACTIONS).flat().map(a => a.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a sight that has shut leaves the map, and the ones after it keep their number', () => {
  const sight = name => ({ name, lat: 0, lon: 0, kind: 'museum', why: '-' });
  const three = [sight('A'), { ...sight('B'), gone: '2026 年永久停業' }, sight('C')];
  const list = addSights({ POIS: D.POIS, CITY_ATTRACTIONS: { kyoto: [] } }, { checked: '-', cities: { kyoto: three } }).CITY_ATTRACTIONS.kyoto;
  assert.deepEqual(list.map(a => a.id), ['see_kyoto_1', 'see_kyoto_3']);
  for (const [id, sights] of Object.entries(SEE_ASIA.cities)) for (const a of sights) if (a.gone) assert.ok(/\p{Script=Han}/u.test(a.gone) && a.sources?.length, `${id} ${a.name}: what says that it has shut?`);
});

test('zoomed out, the map leaves out the stops that would crowd others, and the small ones until zoom 7', () => {
  const later = P.filter(p => p.estimated), rows = read('data/fame.txt').split('\n').filter(l => l && l[0] !== '#');
  assert.equal(rows.length, later.length);
  for (const r of rows) assert.match(r, /^[a-z0-9_]+\|Q\d+\|[1-9]\d*$/);
  assert.ok(P.every(p => p.estimated ? p.zoom >= FIRST && p.zoom <= LAST : p.zoom === undefined), 'the original catalogue is always there');
  assert.ok(P.filter(p => p.minor).every(p => p.zoom >= SMALL_FROM));
  const shown = z => P.filter(p => !(p.zoom > z)), known = p => FAME[p.id] || 0;
  for (let z = FIRST; z < LAST; z++) {
    const now = shown(z);
    for (const p of now) if (p.zoom) for (const q of now) if (q !== p) assert.ok(pixelsApart(p, q, z) >= gap(Math.max(known(p), known(q))), `${p.id} crowds ${q.id} at zoom ${z}`);
    // whatever is left out has a reason: it is small, or it would crowd one that is shown or that comes before it
    const first = (q, p) => !q.estimated || !!q.minor < !!p.minor || !!q.minor === !!p.minor && known(q) >= known(p);
    for (const p of later) if (p.zoom > z && !(p.minor && z < SMALL_FROM)) assert.ok(P.some(q => q !== p && pixelsApart(p, q, z) < gap(known(p)) && (!(q.zoom > z) || first(q, p))), `${p.id} could be shown at zoom ${z}`);
  }
  assert.equal(shown(LAST).length, P.length);
  // of two stops that would crowd each other the better known comes first, even while it waits itself
  const stop = (id, lat, lon, more) => ({ id, type: 'city', estimated: true, lat, lon, ...more }), zooms = (stops, fame) => { const POIS = structuredClone(stops); setZooms({ POIS }, fame); return POIS.map(p => p.zoom); };
  const paris = stop('a', 48.86, 2.34), near = stop('b', 48.7, 2.5), small = stop('c', 10, 2.5, { minor: true });
  assert.deepEqual(zooms([near, paris, small], { a: 300, b: 20, c: 500 }), [zooms([near, paris], { a: 300, b: 20 })[0], FIRST, SMALL_FROM]);
  assert.ok(zooms([near, paris], { a: 300, b: 20 })[0] > 5);
  assert.ok(D.POIS.kaohsiung.zoom < D.POIS.liuqiu.zoom, 'the island off Kaohsiung does not take its place');
  const beside = pages => zooms([D.POIS.tainan, { ...D.POIS.kaohsiung, zoom: undefined }], { kaohsiung: pages })[1];
  assert.ok(beside(WELL_KNOWN) < beside(WELL_KNOWN - 1) && CLOSE < APART, 'a well-known place needs less room');
  // across the date line two stops are near each other as well
  assert.ok(pixelsApart({ lat: -17, lon: 179.9 }, { lat: -17, lon: -179.9 }, 4) < 3);
  assert.throws(() => zooms([paris], {}), /no line for a/);
});

test('from zoom 7 on, sights fill the gaps between the stops without touching one', () => {
  const data = structuredClone(D);
  addSights(data, SEE);
  addPorts(Object.assign(data, { ZONES: {} }), CRUISE, JSON.parse(read('data/port_roads.json')), CALLS, JSON.parse(read('data/road_times.json')));
  setSightZooms(data);
  const all = Object.values(data.CITY_ATTRACTIONS).flat(), early = all.filter(a => a.zoom), dots = Object.values(data.POIS);
  assert.ok(early.length > 1500 && early.every(a => a.zoom >= SMALL_FROM && a.zoom <= LAST) && early.length < all.length, `${early.length} of ${all.length}`);
  for (const a of early) for (const p of dots) if (Math.abs(p.lat - a.lat) < 1) assert.ok(pixelsApart(a, p, a.zoom) >= APART, `${a.name} crowds ${p.id}`);
  for (const [i, a] of early.entries()) for (const b of early.slice(i + 1)) if (Math.abs(b.lat - a.lat) < 1) assert.ok(pixelsApart(a, b, Math.max(a.zoom, b.zoom)) >= APART, `${a.name} crowds ${b.name}`);
  // every region has some
  const group = {};
  for (const [id, list] of Object.entries(data.CITY_ATTRACTIONS)) for (const a of list) if (a.zoom) group[core.continentOf(D.POIS[id])] = (group[core.continentOf(D.POIS[id])] || 0) + 1;
  for (const g of ['NA', 'EU', 'EA', 'OC', 'SEA', 'MEA', 'SA']) assert.ok(group[g] >= 40, `${g} ${group[g]}`);
});

test('the largest countries are split into regions, each with a name in every language', () => {
  const data = structuredClone(D);
  addCampuses(data, UNI);
  const lines = read('data/areas.txt').trim().split('\n').filter(l => l[0] !== '#').map(l => l.split('|')), names = addAreas(data, lines);
  const all = Object.values(data.POIS), list = all.filter(p => p.type !== 'campus'), count = f => list.reduce((m, p) => (m[f(p)] = (m[f(p)] || 0) + 1, m), {});
  for (const [code, n] of Object.entries(count(p => p.area || p.state))) assert.ok(n <= 30, `${code} lists ${n}`); // 24 until Italy had 25
  for (const [code, { names: l }] of Object.entries(names)) assert.ok(l.length === 7 && l.every(x => x.length > 1), code);
  assert.deepEqual([...new Set(all.filter(p => p.area).map(p => p.state))].sort(), ['EA-CN', 'EA-JP', 'EA-KR', 'EA-TW', 'OC-AU', 'OC-NZ']);
  assert.ok(all.every(p => p.area || !['EA-CN', 'EA-JP', 'EA-KR', 'EA-TW', 'OC-AU', 'OC-NZ'].includes(p.state)));
  const split = createCore(data);
  assert.equal(split.poisInStates(['EA-JP']).length, count(p => p.state)['EA-JP']);
  assert.ok(split.poisInStates(['EA-JP-H']).every(p => p.state === 'EA-JP' && p.lat > 41));
});

test('park and ride: a place to leave the car near each city, with its sources', () => {
  const { cities, checked } = JSON.parse(read('data/transit.json'));
  assert.match(checked, /^20\d\d-\d\d-\d\d$/);
  assert.ok(Object.keys(cities).length >= 60, `only ${Object.keys(cities).length} cities`);
  for (const [id, c] of Object.entries(cities)) {
    const p = P.find(x => x.id === id);
    assert.equal(p?.type, 'city', id);
    assert.ok(c.verdict && c.park.length >= 1 && c.park.length <= 3 && c.sources.length >= 2, id);
    for (const x of c.park) {
      assert.ok(core.straightMiles(p, x) < 45, `${id}: ${x.name} is far from the city`);
      assert.ok(x.name && x.ride && x.title && [true, false, null].includes(x.overnight), `${id}: ${x.name}`);
    }
    for (const u of [...c.park.map(x => x.url), ...c.sources.map(x => x.url), ...(c.trips || []).map(x => x.url), ...(c.ticket ? [c.ticketUrl] : []), ...(c.last ? [c.lastUrl] : [])]) assert.match(u, /^https?:\/\//, id);
  }
});

test('food: local and world cuisines for cities the catalogue left without them, each with what to eat and a page', () => {
  const { cities, checked } = JSON.parse(read('data/foods.json')), big = JSON.parse(read('data/big_cities.json')).cities;
  assert.match(checked, /^20\d\d-\d\d-\d\d$/);
  assert.ok(Object.keys(cities).length >= 39, `only ${Object.keys(cities).length} cities`);
  for (const [id, list] of Object.entries(cities)) {
    const m = D.CITY_MICRO[id] || big[id]?.micro, [lat, lon] = m?.center || [];
    assert.ok(m && list.length >= 1 && list.length <= 5, id);
    const red = m.zones.filter(z => z.tier === 'danger').map(z => [Math.min(...z.coords.map(c => c[0])), Math.max(...z.coords.map(c => c[0])), Math.min(...z.coords.map(c => c[1])), Math.max(...z.coords.map(c => c[1]))]);
    const names = new Set((m.foods || []).map(f => f.name));
    for (const f of list) {
      assert.match(f.name, /^\p{Extended_Pictographic}.*\p{Script=Han}/u, `${id}: ${f.name}`);
      assert.match(f.name, /[A-Za-zÀ-ž]/, `${id}: ${f.name} needs its local name`);
      assert.ok(!names.has(f.name), `${id}: ${f.name} twice`);
      names.add(f.name);
      assert.ok(/\p{Script=Han}/u.test(f.why) && f.why.length <= 40, `${id}: ${f.why}`);
      assert.ok(/^https:\/\//.test(f.url) && f.title, `${id}: ${f.name}`);
      assert.ok(['area', 'market', 'restaurant'].includes(f.kind) && f.cuisine, `${id}: ${f.name}`);
      assert.ok(core.straightMiles({ lat, lon }, f) < 28, `${id}: ${f.name} is far from the city`);
      assert.ok(!red.some(([s, n, w, e]) => f.lat >= s && f.lat <= n && f.lon >= w && f.lon <= e), `${id}: ${f.name} is in a red zone`);
    }
  }
});

test('emergency numbers: every country, the states, provinces and cities whose motorway rules differ, and consular lines', () => {
  const sos = JSON.parse(read('data/emergency.json'));
  assert.match(sos.checked, /^20\d\d-\d\d-\d\d$/);
  assert.deepEqual(Object.keys(sos.countries).sort(), Object.keys(DRIVING.countries).sort(), 'one entry for every country with driving rules');
  const kinds = Object.keys(text.STRINGS).filter(k => k.startsWith('sosKind_')).map(k => k.slice(8));
  const line = (where, x) => {
    assert.match(x.tel, /^\+?[0-9#*]+$/, `${where}: ${x.tel} must dial as written`);
    assert.ok(x.show && /\p{Script=Han}/u.test(x.name), `${where}: ${x.name}`);
    assert.ok(/^https?:\/\//.test(x.url) && x.title, `${where}: ${x.name} needs its page`);
    if (where !== 'consular') assert.ok(kinds.includes(x.kind), `${where}: ${x.kind} has no label`);
  };
  const road = (where, h) => assert.ok(h.how && h.cost && /^https:\/\//.test(h.url) && h.title, `${where}: what to do on a motorway, what it costs, and the page`);
  for (const [code, c] of Object.entries(sos.countries)) {
    road(code, c.highway);
    (c.lines || []).forEach(x => line(code, x));
  }
  // Every region reaches a stop: US states and Canadian provinces by the catalogue's state, the others by where the pin lies.
  const admin = Object.fromEntries(read('data/admin1.txt').trim().split('\n').filter(l => l[0] !== '#').map(l => l.split('|')).map(([id, code, , wide]) => [id, [code, wide]]));
  const regionAt = p => !p.state.includes('-') ? `US-${p.state}` : p.state.startsWith('CA-') ? p.state : null;
  const reached = new Set(P.flatMap(p => { const [code, wide] = admin[p.id]; return [regionAt(p) || code, wide && `${code.slice(0, 2)}:${wide}`]; }));
  for (const [key, r] of Object.entries(sos.regions)) {
    assert.ok(reached.has(key), `${key} reaches no stop`);
    assert.ok(r.highway || r.lines?.length, key);
    if (r.highway) road(key, r.highway);
    (r.lines || []).forEach(x => line(key, x));
    if (!/^(US|CA)-/.test(key)) assert.ok(/\p{Script=Han}/u.test(r.name.zh) && /^[\p{Script=Latin} .'-]+$/u.test(r.name.latin), `${key} needs a name`);
  }
  for (const p of P.filter(regionAt)) assert.ok(sos.regions[regionAt(p)], `${p.id}: no entry for ${regionAt(p)}`);
  for (const [id, c] of Object.entries(sos.cities)) {
    assert.ok(D.POIS[id] && (c.highway || c.lines?.length), id);
    if (c.highway) road(id, c.highway);
    (c.lines || []).forEach(x => line(id, x));
  }
  sos.consular.forEach(x => { line('consular', x); assert.match(x.for, /^[A-Z]{2}$/); });
  // An official source that differs from the general numbers replaces them: Zimbabwe's ambulance is 994, Sri Lanka's fire 110.
  assert.deepEqual([sos.countries.ZW.core.ambulance, sos.countries.ZW.core.all, sos.countries.LK.core.fire], ['994', '112', '110']);
  for (const c of Object.values(sos.countries).filter(c => c.core)) assert.ok(c.core.police && /^https:/.test(c.core.url) && c.core.title);
});

test('the note on foreign licences covers East Asia in every language', () => {
  assert.deepEqual(Object.keys(text.LICENCE_NOTES).sort(), ['CN', 'HK', 'JP', 'KR', 'MO', 'TW']);
  for (const [iso, n] of Object.entries(text.LICENCE_NOTES)) {
    assert.ok(P.some(p => core.countryAt(p) === iso), iso);
    assert.ok(n.text.length === 8 && new Set(n.text).size === 8 && n.text.every(s => s.length > 30), iso);
    assert.match(n.url, /^https:/);
  }
});

test('new countries and islands: where there is a road, and where there is not', () => {
  for (const [kind, pairs] of Object.entries({
    null: 'rovaniemi|abisko rovaniemi|tromso tromso|lofoten helsinki|rovaniemi tallinn|vilnius stockholm|copenhagen copenhagen|hamburg dublin|giantscauseway skye|edinburgh palermo|naples hakodate|furano takamatsu|osaka kagoshima|fukuoka hobart|freycinet auckland|waitomo vik|reykjavik haikou|sanya kaohsiung|taipei incheon|seoul kotor|dubrovnik sapporo|wakkanai sanya|wuzhishan haikou|wanning osaka|awaji kumamoto|amakusa fuzhou|pingtan harbin|mohe kaohsiung|liuqiu tainan|liuqiu',
    ferry: 'helsinki|tallinn helsinki|stockholm wakkanai|rishiri niigata|sado izumo|oki takamatsu|shodoshima nagasaki|goto fukuoka|tsushima kagoshima|tanegashima okinawa|zamami pohang|ulleungdo taitung|greenisland taitung|lanyu zhanjiang|haikou crete|santorini heraklion|santorini aomori|hakodate osorezan|hakodate xiamen|kinmen fuzhou|matsu tanegashima|yakushima busan|tsushima',
    flight: 'abisko|stockholm helsinki|copenhagen riga|stockholm giantscauseway|edinburgh dublin|london crete|athens sanya|guangzhou hakodate|sendai yakushima|kagoshima ishigaki|okinawa freycinet|melbourne waitomo|christchurch vik|london penghu|tainan kinmen|taipei jeju|suncheon tokyo|rishiri okinawa|miyakojima kagoshima|amami taipei|matsu zhanjiang|taipei guangzhou|haikou'
  })) for (const pair of pairs.split(' ')) {
    const [a, b] = pair.split('|');
    assert.equal(String(core.seaLegType(a, b)), kind, pair);
    assert.equal(core.seaLegType(b, a), core.seaLegType(a, b), pair);
  }
});

test('islands that take a whole day by boat are visited only when asked for', () => {
  const boats = P.filter(p => p.byBoat).map(p => p.id);
  assert.deepEqual(boats.sort(), ['cumberlandisland', 'drytortugas', 'isleroyale', 'mackinac']);
  const plan = more => core.planTrip({ days: 9, radius: 900, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50, ...more }).stops;
  for (const origin of ['miami', 'chicago', 'savannah', 'detroit']) {
    assert.ok(D.POIS[origin], origin);
    assert.ok(!plan({ origin }).some(id => boats.includes(id)), origin);
    assert.ok(!core.nearbyIds(origin).some(id => boats.includes(id)), origin);
  }
  assert.ok(plan({ origin: 'chicago', via: 'mackinac' }).includes('mackinac'));
});

test('every text on the cards of the stops is there in English, with the same figures, prices and prohibitions', () => {
  const page = pageData(read('index.html')), english = readEnglish(read('data/english.txt')), groups = cardTexts(page), used = new Set(), wrong = [];
  // The English may name the money where the Chinese leaves it out, never the other way round.
  const priced = (s, cur) => core.findPrices(s, cur).map(x => `${x.code} ${x.low} ${x.high || ''}`), kept = (zh, en) => { const left = [...en]; return zh.every(x => left.includes(x) && left.splice(left.indexOf(x), 1)); };
  const figures = s => new Set((s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+/g) || []).map(Number));
  for (const [id, rows] of groups) for (const [kind, zh] of rows) {
    const en = english.get(zh), at = page.POIS[id.split(' ').at(-1)], cur = at ? core.currencyOf(at) : null; // 「sights helsinki」 too
    if (!en) { wrong.push(`${id}: no English for ${zh}`); continue; }
    used.add(zh);
    if (page.ENGLISH[text.textKey(zh)] !== en) wrong.push(`${id}: not in the page: ${en}`);
    if (HAN.test(en.replace(/["“][^"”]*["”]/g, '')) || /[—;\t]|undefined/.test(en) || en !== en.trim()) wrong.push(`${id}: ${en}`);
    if (cur && !kept(priced(zh, cur), priced(en, cur))) wrong.push(`${id} ${kind}: prices [${priced(zh, cur)}] and [${priced(en, cur)}] in ${zh} / ${en}`);
    if (/^(region|city|country)|offices/.test(id) && kind === 'number') { const a = figures(zh), b = figures(en); if (a.size !== b.size || [...a].some(x => !b.has(x))) wrong.push(`${id}: ${zh} / ${en}`); }
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([...english.keys()].filter(zh => !used.has(zh)), [], 'lines nothing asks for any more');
  assert.equal(new Set([...used].map(text.textKey)).size, used.size);
});

test('every string, preset and station has a name in every language', () => {
  for (const [k, v] of Object.entries(text.STRINGS)) {
    assert.equal(v.length, 8, k);
    if (!['contentNote', 'englishNote'].includes(k)) assert.ok(v.every(Boolean), k);
    const vars = s => [...s.matchAll(/\{\w+\}/g)].map(m => m[0]).sort().join();
    assert.ok(v.every(s => !s || vars(s) === vars(v[0])), `placeholders differ: ${k}`);
  }
  for (const r of D.REGION_PRESETS) assert.equal(text.PRESET_NAMES[r.id]?.filter(Boolean).length, 7, r.id);
  const lines = read('data/names_extra.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|'));
  const names = Object.fromEntries(P.map(p => [p.id, { ...p.i18n }]));
  for (const [id, ko, ja] of lines) Object.assign(names[id.replace('=', '')], ko && { ko }, ja && { ja });
  for (const [id, n] of Object.entries(names)) {
    assert.doesNotMatch(n.ja, /[\uac00-\ud7af]/, `Korean text in a Japanese name: ${id}`);
    assert.doesNotMatch(n.ko.replaceAll('・', ''), /[\u3040-\u30ff\u4e00-\u9fff]/, `Japanese text in a Korean name: ${id}`);
  }
  const extra = new Set(read('data/names_extra.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|')[0]));
  for (const p of P) assert.ok(p.i18n || extra.has(p.id), p.id);
});

test('Portuguese and Arabic: every name is there, each in its own script', () => {
  // the build stops when a stop, university, region, trip or bridge has none (addNames)
  const rows = read('data/names_pt_ar.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|')), stops = new Set(P.map(p => p.id));
  assert.equal(new Set(rows.map(r => r.slice(0, 2).join())).size, rows.length);
  assert.ok(P.every(p => rows.some(r => r[0] === 'stop' && r[1] === p.id)) && rows.filter(r => r[0] === 'stop' && !stops.has(r[1])).every(r => r[1].startsWith('port_')));
  const arabic = /[\u0621-\u064a]/, chinese = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/, others = text.LANG_COL;
  const check = (pt, ar, where) => {
    assert.ok(arabic.test(ar) && !chinese.test(ar) && !/[٠-٩۰-۹]/.test(ar), `${where}: ${ar}`);
    assert.ok(!arabic.test(pt) && !chinese.test(pt), `${where}: ${pt}`);
  };
  for (const [kind, id, pt, ar, ...rest] of rows) { assert.equal(rest.length, 0); check(pt, ar, `${kind} ${id}`); }
  for (const [k, v] of Object.entries(text.STRINGS)) if (v[others.ar] && v[others.ar] !== v[others.en] && /[A-Za-z]{4}/.test(v[others.en].replace(/\{\w+\}|https?:\S+/g, ''))) check(v[others['pt-BR']], v[others.ar], k);
  for (const [k, v] of Object.entries(text.PRESET_NAMES)) check(v[5], v[6], k);
  for (const [k, n] of Object.entries(text.LICENCE_NOTES)) check(n.text[6], n.text[7], k);
});

test('only mainland China is shifted to GCJ-02', () => {
  for (const p of P) assert.equal(core.isInMainlandChina(p.lat, p.lon), p.state === 'EA-CN', p.id);
  const inside = { Dandong: [40.13, 124.37], XiamenNorthEast: [24.534, 118.174], XiamenEast: [24.47, 118.19], Huangqi: [26.33, 119.88], Pingtan: [25.5, 119.79], Mohe: [53.48, 122.35], Heixiazi: [48.3, 134.6], Taxkorgan: [37.77, 75.23], Harbin: [45.8, 126.53], Urumqi: [43.82, 87.62], Kashgar: [39.47, 75.99], Sanya: [18.25, 109.51], Shenzhen: [22.54, 114.06], Zhuhai: [22.27, 113.57], Xiamen: [24.48, 118.09], Qingdao: [36.07, 120.38], Nanning: [22.82, 108.32] };
  const outside = { Pyongyang: [39.02, 125.75], Ulaanbaatar: [47.89, 106.91], Vladivostok: [43.12, 131.89], Kathmandu: [27.71, 85.32], Kinmen: [24.44, 118.38], Lieyu: [24.43, 118.24], Dadan: [24.383, 118.165], Nangan: [26.15, 119.93], Beigan: [26.22, 119.99], Dongyin: [26.37, 120.49], HongKongIsland: [22.28, 114.16], HKAirport: [22.31, 113.92], Macau: [22.19, 113.55], Taichung: [24.15, 120.67], Almaty: [43.24, 76.89] };
  for (const [n, c] of Object.entries(inside)) assert.ok(core.isInMainlandChina(...c), n);
  for (const [n, c] of Object.entries(outside)) assert.ok(!core.isInMainlandChina(...c), n);
  for (const [id, m] of Object.entries(D.CITY_MICRO)) {
    const pts = [...m.zones.flatMap(z => z.coords), ...[...(m.viral || []), ...(m.foods || [])].map(s => [s.lat, s.lon])];
    assert.ok(pts.every(c => core.isInMainlandChina(...c) === (D.POIS[id].state === 'EA-CN')), id);
  }
  for (const [id, l] of Object.entries(SEE.cities)) for (const q of l) assert.equal(core.isInMainlandChina(q.lat, q.lon), D.POIS[id].state === 'EA-CN', `${id} ${q.name}`);
  // Tiananmen, a published reference pair
  const g = core.wgs84ToGcj02(39.90734, 116.39089);
  assert.ok(Math.abs(g.lat - 39.90874) < 2e-4 && Math.abs(g.lng - 116.39713) < 2e-4, JSON.stringify(g));
});

test('legs over water are never drawn as roads', () => {
  const sea = [['honolulu', 'la'], ['reykjavik', 'london'], ['okinawa', 'tokyo'], ['jeju', 'seoul'], ['taipei', 'hongkong'], ['santorini', 'athens'], ['bali', 'singapore'], ['hobart', 'melbourne'], ['galapagos', 'lima'], ['wellington', 'christchurch'], ['london', 'paris'], ['anchorage', 'seattle'], ['stjohns', 'halifax'], ['vancouver', 'victoria_bc'], ['lapaz', 'guadalajara'], ['cairo', 'petra'], ['cancun', 'miami'], ['cancun', 'toronto'], ['maui', 'honolulu'], ['paris', 'nyc']];
  const road = [['maui', 'haleakala'], ['victoria_bc', 'tofino'], ['la', 'lv'], ['singapore', 'kualalumpur'], ['stjohns', 'grosmorne'], ['cancun', 'cdmx'], ['auckland', 'rotorua'], ['tijuana', 'lapaz'], ['hongkong', 'macau'], ['london', 'edinburgh']];
  for (const l of sea) assert.ok(core.seaLegType(...l), l.join());
  for (const l of road) assert.equal(core.seaLegType(...l), null, l.join());
  // The Thai-Cambodian land border is shut, so that one corridor is flown until it opens again.
  for (const k of Object.keys(D.HWY_CORRIDORS)) assert.equal(core.seaLegType(...k.split('|')), k === 'bangkok|siemreap' ? 'flight' : null, k);
});

test('later research only adds to the catalogue, and every entry has a source', () => {
  const big = JSON.parse(read('data/big_cities.json')).cities, cities = { ...JSON.parse(read('data/expansion_eu_ea.json')).cities, ...big };
  const inBox = ([lat, lon], z) => lat <= z.coords[0][0] && lat >= z.coords[2][0] && lon >= z.coords[0][1] && lon <= z.coords[1][1];
  const ids = new Set(Object.values(D.CITY_ATTRACTIONS).flat().map(a => a.id));
  for (const [id, c] of Object.entries(cities)) {
    assert.ok(big[id] ? !c.attractions : /^(EU|EA)-/.test(D.POIS[id].state), id);
    assert.ok(!D.CITY_ATTRACTIONS[id] && !(c.micro && D.CITY_MICRO[id]), `${id} would replace original data`);
    const near = o => Math.abs(o.lat - D.POIS[id].lat) < 1.2 && Math.abs(o.lon - D.POIS[id].lon) < 1.2;
    for (const o of [...(c.attractions || []), ...(c.micro?.zones || [])]) {
      assert.ok(o.sources.length && o.sources.every(s => /^https?:\/\//.test(s.url) && s.title), o.name);
      assert.match(o.checked, /^\d{4}-\d\d-\d\d$/);
    }
    for (const a of c.attractions || []) {
      assert.ok(!ids.has(a.id), a.id);
      ids.add(a.id);
      for (const k of ['hours', 'cutoff', 'reserve', 'resUrl', 'review']) assert.ok(a[k], `${a.name}: ${k}`);
      assert.equal(a.tags.length, 5, a.name);
      assert.ok(near(a), a.name);
    }
    if (!c.micro) continue;
    const { zones, viral, foods } = c.micro;
    assert.ok(zones.some(z => z.tier === 'safe'), id);
    for (const s of [...viral, ...foods]) assert.ok(near(s), s.name);
    for (const z of zones) {
      const [lo, hi] = { safe: [80, 100], warn: [45, 69], danger: [10, 39] }[z.tier];
      assert.ok(z.score >= lo && z.score <= hi, z.name);
      // a place to sleep must not sit inside a zone with a warning
      if (z.tier === 'safe') for (const w of zones) if (w.tier !== 'safe') assert.ok(!w.coords.some(p => inBox(p, z)) && !z.coords.some(p => inBox(p, w)), `${z.name} overlaps ${w.name}`);
    }
    const china = D.POIS[id].state === 'EA-CN';
    for (const p of [...zones.flatMap(z => z.coords), ...[...viral, ...foods, ...(c.attractions || [])].map(s => [s.lat, s.lon])]) assert.equal(core.isInMainlandChina(...p), china, `${id} ${p}`);
  }
  assert.ok(Object.keys(big).length >= 11);
});

test('what a stop looks like is told from pages that were read, and nothing in it is about prices or bookings', () => {
  const { checked, stops } = JSON.parse(read('data/intros.json')), seen = new Set();
  assert.match(checked, /^20\d\d-\d\d-\d\d$/);
  assert.ok(Object.keys(stops).length >= 12);
  for (const [id, { text, sources, views }] of Object.entries(stops)) {
    for (const [where, x] of [[id, { text, sources }], ...Object.entries(views || {}).map(([k, v]) => [`${id} ${k}`, v])]) {
      assert.ok(/\p{Script=Han}/u.test(x.text) && x.text.endsWith('。') && x.text.length <= 180, `${where}: ${x.text}`);
      assert.ok(x.sources.length && x.sources.every(s => /^https?:\/\//.test(s.url) && s.title), where);
      assert.doesNotMatch(x.text, /門票|預約|停車|[$€£]/, where);
      assert.ok(!seen.has(x.text), where);
      seen.add(x.text);
    }
    assert.ok(D.POIS[id], id);
  }
});

test('every state has a name in the first seven languages, and a new start gets stops nearby', () => {
  const rows = Object.fromEntries(read('data/states.txt').trim().split('\n').filter(l => l[0] !== '#').map(l => { const [c, ...r] = l.split('|'); return [c, r]; }));
  for (const p of Object.values(D.POIS)) {
    if (!['US', 'CA', 'MX'].includes(core.countryOf(p))) continue;
    assert.ok(rows[p.state]?.length === 8 && rows[p.state].slice(1).every(Boolean), p.state);
    assert.equal(core.countryOf(p) === 'US', 'WMSN'.includes(rows[p.state][0]) && !!rows[p.state][0], p.state);
  }
  const trip = id => core.autoSelect({ origin: id, pool: core.nearbyIds(id), safetyWeight: 75, mixPct: 30, flexPct: 150 });
  assert.ok(trip('seoul').every(x => D.POIS[x].state === 'EA-KR'), 'Japan is not a drive from Seoul');
  for (const id of Object.keys(D.POIS)) for (const x of trip(id)) assert.ok(core.straightMiles(D.POIS[id], D.POIS[x]) < 700, `${id} to ${x}`);
});

test('visitors never see the internal project code', () => {
  const page = read('index.html');
  assert.ok(!page.includes('SJRT') && !page.includes('GCJ-02 偏移'));
  assert.match(page, /<title>RoadTrip Butler/);
});

test('practical tips cover every region, each with its source, and the rules on licenses name the state where they differ', () => {
  const { countries, licences, checked } = JSON.parse(read('data/drive_tips.json')), page = pageData(read('index.html')).DRIVING.countries, KINDS = read('src/app.js').match(/const TIP_KINDS = \[(.*?)\]/)[1].match(/\w+/g);
  assert.match(checked, /^\d{4}-\d\d-\d\d$/);
  for (const c of ['CN', 'JP', 'KR', 'TW', 'HK', 'MO']) {
    assert.ok(countries[c], c);
    for (const k of ['rent', 'fuel', 'park', ...(c === 'MO' ? [] : ['nav'])]) assert.ok(countries[c][k]?.length, `${c} ${k}`);
  }
  // Every country of a finished region says whose licence is good there, and what a visitor at the wheel has to know. Asia also says what renting is like.
  const europe = new Set(P.filter(p => p.state.startsWith('EU-') && !['campus', 'port', 'cruise'].includes(p.type)).map(p => core.countryAt(p)));
  assert.equal(europe.size, 44);
  const ocean = new Set(P.filter(p => p.state.startsWith('OC-') && !['campus', 'port', 'cruise'].includes(p.type)).map(p => core.countryAt(p)));
  assert.deepEqual([...ocean].sort(), ['AU', 'CK', 'FJ', 'NC', 'NZ', 'PF', 'TO', 'VU', 'WS']);
  const africa = new Set(P.filter(p => p.state.startsWith('MEA-') && !['campus', 'port', 'cruise'].includes(p.type)).map(p => core.countryAt(p)));
  assert.deepEqual([...africa].sort(), ['AE', 'BW', 'EG', 'GH', 'IL', 'JO', 'KE', 'MA', 'MU', 'NA', 'QA', 'RE', 'RW', 'SN', 'SZ', 'TN', 'TR', 'TZ', 'ZA', 'ZM']);
  const south = new Set(P.filter(p => p.state.startsWith('SA-') && !['campus', 'port', 'cruise'].includes(p.type)).map(p => core.countryAt(p)));
  assert.deepEqual([...south].sort(), ['AR', 'BO', 'BR', 'CL', 'CO', 'EC', 'PE', 'PY', 'UY']);
  const north = new Set(P.filter(p => core.continentOf(p) === 'NA' && !['campus', 'port', 'cruise'].includes(p.type)).map(p => core.countryAt(p)));
  assert.deepEqual([...north].sort(), ['CA', 'CR', 'DO', 'MX', 'PA', 'US']);
  const central = ['KG', 'KZ', 'MN', 'UZ'];
  for (const c of central) assert.ok(P.some(p => core.countryAt(p) === c && p.type === 'city'), c);
  // States and provinces write their own rules. Each one listed has stops, a page of its own and a line on the card.
  const kept = Object.entries(licences).filter(([, x]) => x.states);
  assert.deepEqual(kept.map(([c]) => c).sort(), ['CA', 'US']);
  for (const [c, x] of kept) for (const [state, r] of Object.entries(x.states)) {
    assert.ok(P.some(p => p.state === state && core.countryAt(p) === c), `${c} ${state}`);
    assert.ok(r.text.endsWith('。') && r.text.length <= 100 && /^https:/.test(r.url), `${state}: ${r.text}`);
    assert.equal(page[c].licence.states[state].text, r.text);
  }
  for (const c of new Set([...europe, ...ocean, ...africa, ...south, ...north, ...central, ...P.filter(p => p.state.startsWith('SEA-') && !['campus', 'port'].includes(p.type)).map(p => core.countryAt(p))])) {
    assert.ok(licences[c] && countries[c] && (europe.has(c) || ocean.has(c) || africa.has(c) || south.has(c) || north.has(c) || countries[c].rent?.length), c);
    assert.ok(Object.values(countries[c]).flat().length >= (ocean.has(c) && !['AU', 'NZ'].includes(c) ? 3 : 6), c); // little is written about driving on the smallest islands
    const x = licences[c];
    assert.ok(x.title && x.text.endsWith('。') && x.text.length <= 160, `${c}: ${x.text}`);
    assert.match(x.url, /^https?:\/\//);
    assert.equal(page[c].licence.text, x.text);
  }
  for (const c of Object.keys(licences)) assert.ok(!text.LICENCE_NOTES[c], c);
  assert.match(licences.AT.text, /不承認中國大陸駕照/); // the one country of Europe that says so in writing
  for (const [c, kinds] of Object.entries(countries)) for (const [k, list] of Object.entries(kinds)) {
    assert.ok(DRIVING.countries[c] && KINDS.includes(k), `${c} ${k}`);
    for (const x of list) {
      assert.match(x.url, /^https?:\/\//);
      assert.ok(x.title && x.text.endsWith('。') && x.text.length <= 130, `${c} ${k}: ${x.text}`);
    }
  }
});

test('limits for cars name the place, the hours and the source', () => {
  const { stops, checked } = JSON.parse(read('data/city_limits.json')), hour = h => /^([01]\d|2[0-4]):[0-5]\d$/.test(h);
  assert.match(checked, /^\d{4}-\d\d-\d\d$/);
  for (const id of ['beijing', 'shanghai', 'chengdu']) assert.ok(stops[id].hours, id);
  for (const [id, x] of Object.entries(stops)) {
    assert.ok(D.POIS[id], id);
    assert.ok(x.text.endsWith('。') && x.text.length <= 160 && x.title, id);
    assert.match(x.url, /^https?:\/\//);
    assert.equal(!!x.days, !!x.hours, id);
    if (x.days) assert.ok(x.days.length && x.days.every(d => d >= 0 && d <= 6), id);
    for (const [a, b] of x.season || []) assert.ok(/^\d\d-\d\d$/.test(a) && /^\d\d-\d\d$/.test(b) && a <= b, id);
    assert.ok(!(x.quiet && (x.hours || x.season)), id);
    if (x.ends) assert.match(x.ends, /^20\d\d-\d\d-\d\d$/, id);
    for (const [a, b] of x.hours || []) assert.ok(hour(a) && hour(b) && a < b, `${id} ${a}`);
  }
});

test('where to leave the car: short, sourced, and honest about who says so', () => {
  const { stops, checked } = JSON.parse(read('data/parking.json')), page = pageData(read('index.html')).PARKING;
  assert.match(checked, /^\d{4}-\d\d-\d\d$/);
  for (const [id, x] of Object.entries(stops)) {
    assert.ok(D.POIS[id], id);
    assert.ok(x.text.endsWith('。') && x.text.length <= 125 && x.title, id);
    assert.ok(x.gone ? !x.url : /^https?:\/\//.test(x.url), id); // gone: the page was taken down and nothing else was found
    assert.ok([x.hearsay, x.unread, x.gone].filter(Boolean).length < 2, id); // the card shows one note, the strongest one
    for (const k of ['note', 'quote', 'page_date']) assert.ok(!(k in page.stops[id]), `${id}: ${k} is for whoever checks the data`);
  }
});

test('park guides are complete, sourced and safe to act on', () => {
  const { parks } = JSON.parse(read('data/parks.json')), { cities: rv } = JSON.parse(read('data/rv_cities.json')), us = JSON.parse(read('data/campgrounds_us.json')).parks;
  const near = (o, p) => Math.hypot(o.lat - p.lat, (o.lon - p.lon) * Math.cos(p.lat * Math.PI / 180)) < 1.4; // about 150 km
  const https = u => assert.match(u, /^https:\/\//);
  for (const [id, g] of Object.entries(parks)) {
    const p = D.POIS[id];
    assert.ok(p, id);
    assert.match(g.checked, /^\d{4}-\d\d-\d\d$/);
    assert.ok(['none', 'timed', 'permit', 'seasonal'].includes(g.access.need) && g.access.note, id);
    https(g.access.url);
    assert.ok(g.sources.length >= 3 && g.entrances.length && g.viewpoints.length >= 4, id);
    assert.ok(g.wildlife.length || id === 'watkinsglen', id); // Watkins Glen publishes no animal warning
    for (const o of [...g.entrances, ...g.viewpoints]) assert.ok(near(o, p), `${id}: ${o.name}`); // the campsites are checked below
    for (const o of [...g.entrances, ...g.viewpoints, ...(g.camps || [])]) if ('approx' in o) assert.ok(o.approx.length > 8, `${o.name} needs a searchable name`);
    for (const e of g.entrances) assert.ok(e.road && e.season, e.name);
    for (const v of g.viewpoints) {
      assert.ok(['drive', 'shuttle', 'walk'].includes(v.reach) && ['ok', 'no', 'unknown'].includes(v.rv) && v.note, v.name);
      assert.ok([undefined, 'sunrise', 'sunset'].includes(v.light), v.name);
    }
    for (const w of g.wildlife) {
      assert.ok(w.name && w.note, id);
      // the distance shown in other languages is calculated, so it has to match the quoted one
      if (w.distance_m) assert.ok(w.distance_m >= 4 && w.distance_m <= 1000 && w.distance_text.includes(String(w.distance_m)) || /碼|呎/.test(w.distance_text), `${id}: ${w.name}`);
    }
  }
  for (const [id, c] of Object.entries(rv)) {
    assert.ok(D.POIS[id] && !parks[id], id);
    assert.match(c.checked, /^\d{4}-\d\d-\d\d$/);
    assert.ok(c.sources.length && c.camps.length + c.rules.length, id);
    for (const r of c.rules) { assert.ok(r.name && r.note, id); https(r.url); }
    for (const x of c.camps) assert.ok(x.rv || x.tent, `${x.name} takes an RV, or a car with a tent`);
  }
  for (const [id, camps] of [...Object.entries(us), ...Object.entries({ ...parks, ...rv }).map(([id, g]) => [id, g.camps || []])]) {
    for (const c of camps) {
      if (c.find) assert.ok(c.lat === undefined && c.lon === undefined && (!c.km || c.km <= 150), `${c.name} has no position`); // told by name only
      else assert.ok(near(c, D.POIS[id]), `${id}: ${c.name}`);
      assert.ok(c.name, id);
      const feet = c.rvMaxFt || c.rvMaxM / 0.3048;
      if (feet) assert.ok(c.rv && feet >= 12 && feet <= 121, `${c.name}: ${feet} ft`);
      for (const u of [c.bookUrl, c.url]) if (u) id in rv ? assert.match(u, /^https?:\/\//) : https(u); // a few sites in China and Japan have no https
      for (const [a, b] of c.closed || []) assert.ok(a <= b, c.name);
    }
  }
});

test('a campground shut with no date to reopen says so after the year ends', () => {
  const { camps } = JSON.parse(read('data/campgrounds_us_notes.json')), { parks } = pageData(read('index.html')).US_CAMPS;
  assert.ok(camps.filter(c => c.shut).length >= 14);
  for (const c of camps) {
    assert.match(c.url, /^https:\/\/www\.nps\.gov\//); assert.match(c.checked, /^\d{4}-\d\d-\d\d$/); assert.ok(c.quote && (c.text || c.closed), c.name);
    if (c.off) assert.ok(c.off.length === 2 && c.off.every(m => m >= 1 && m <= 12) && !c.shut, c.name);
    for (const id of c.stops) {
      const camp = parks[id].find(x => x.name === c.name);
      assert.equal(camp.season, c.text); assert.equal(!!camp.shut, !!c.shut, c.name); assert.deepEqual(camp.off, c.off);
      if (c.shut) { assert.match(c.text, /^關閉/); assert.ok(!camp.closed, c.name); } // dates of its own would look like the day it opens
      for (const x of c.closed || []) assert.ok(x[0] <= x[1] && camp.closed.some(y => `${y}` === `${x}`), c.name);
    }
  }
  // A park may call its closed months anything: "Off Season" and "Winter Season" have to be read as well as "Winter Closure".
  const shutOn = (id, name, day) => parks[id].find(c => c.name === name).closed.some(([a, b]) => a <= day && day <= b);
  for (const [id, name] of [['acadia', 'Blackwoods Campground'], ['grandteton', 'Lizard Creek Campground'], ['rmnp', 'Timber Creek Campground'], ['bryce', 'Sunset Campground']]) assert.ok(shutOn(id, name, '2027-01-15'), name);
  assert.ok(!parks.sleepingbear.find(c => c.name === 'Platte River Campground').closed, 'only its office closes');
});

test('a leg across the Pacific is drawn as two short lines', () => {
  const paths = core.seaPaths('auckland', 'la');
  assert.equal(paths.length, 2);
  for (const p of paths) assert.ok(Math.abs(p[0][1] - p.at(-1)[1]) < 180);
  assert.equal(core.seaPaths('paris', 'nyc').length, 1);
});

test('ready-made trips: every preset that is one journey, all of it in the days suggested, and only its stops in fewer', () => {
  const { top, trips } = D.TOURS, overviews = ['all50', 'all_na', 'all_global', 'ca_all10', 'eu_all', 'ea_all', 'oc_all', 'sea_all', 'mea_all', 'sa_all'];
  // Collections that no month suits, that need several flights, or that a government advises against driving: only under "Places".
  overviews.push('mx_all', 'sa_patagonia', 'south', 'ea_jp', 'ea_kr', 'ea_cnhk', 'eu_north', 'eu_south', 'oc_au', 'alaska', 'sas_all');
  const presets = D.REGION_PRESETS.map(r => r.id);
  assert.deepEqual([...Object.keys(trips).filter(id => !trips[id].stops), ...overviews].sort(), [...presets].sort(), 'each preset is either offered or left out on purpose');
  assert.ok(Object.keys(trips).every(id => !trips[id].stops || !presets.includes(id)), 'a route with stops of its own has a name of its own');
  assert.equal(top.length, 6);
  assert.ok(new Set(top.map(id => core.continentOf(D.POIS[core.tour(id).origin]))).size >= 5, 'the best are spread over the world');
  assert.deepEqual(new Set(core.TOURS.map(x => core.continentOf(D.POIS[x.origin]))), new Set(['NA', 'EU', 'EA', 'OC', 'SEA', 'MEA', 'SA']), 'every continent has one');
  const ask = { idealHours: 6.5, limitHours: 9, safetyWeight: 75, mixPct: 30, departHour: 9, today: '2027-06-01' };
  for (const x of core.TOURS) {
    for (const id of [...x.see, x.origin, ...(x.end ? [x.end] : [])]) assert.ok(x.stops.includes(id), `${x.id}: ${id}`);
    assert.equal(x.see.length, new Set(x.see).size);
    for (const id of x.stops) assert.ok(!['EU-UA', 'MEA-IL'].includes(D.POIS[id].state), `${x.id}: ${id}`);
    const opts = { ...ask, origin: x.origin, end: x.end, tour: x.id, keepCar: !!x.keepCar }, whole = core.wholeTrip(opts, x.stops), n = whole.days.length;
    const all = core.planTrip({ ...opts, only: x.stops, days: n });
    assert.deepEqual(new Set(all.route), new Set(x.stops), `${x.id} in ${n} days`);
    assert.equal(all.days.length, n, x.id);
    for (const l of all.days.flatMap(d => d.legs)) for (const [code] of core.milesByLand(l)) assert.ok(!['RU', 'BY', 'KP', 'IR', 'UA'].includes(code), `${x.id}: ${l.from} to ${l.to} through ${code}`);
    const few = Math.max(2, Math.ceil(n / 2)), part = core.planTrip({ ...opts, only: x.stops, days: few });
    if (part.minDays >= few) continue; // one way, and the drive alone takes that long or longer
    assert.ok(part.days.length <= few && (part.route.length > 2 || x.stops.length < 4), `${x.id} in ${few}`);
    assert.ok(part.route.every(id => x.stops.includes(id)), x.id);
  }
  // From a start that is not one of its stops, the route is still visited in full.
  const x = core.tour('cn_shanxi'), opts = { ...ask, origin: 'beijing', end: '' }, days = core.wholeTrip(opts, x.stops).days.length;
  assert.deepEqual(new Set(core.planTrip({ ...opts, only: x.stops, days }).route), new Set(['beijing', ...x.stops]));
});

test('ready-made trips: a route for each country and state with three stops or more, by road, with its season and sources', () => {
  const places = Object.values(D.POIS).filter(p => p.type !== 'campus' && p.type !== 'port'), count = (list, key) => list.reduce((n, p) => { const k = key(p); n[k] = (n[k] || 0) + 1; return n; }, {});
  // Ukraine and Israel are left out on purpose, and Bolivia for its roadblocks and lack of fuel (UK Foreign Office, December 2026).
  // The stops of the Philippines and French Polynesia are islands apart.
  for (const [code, n] of Object.entries(count(places, core.countryOf))) {
    const own = core.TOURS.filter(x => x.stops.filter(id => core.countryOf(D.POIS[id]) === code).length > x.stops.length / 2).length;
    if (['UA', 'IL', 'BO', 'PH', 'PF'].includes(code)) assert.equal(own, 0, code);
    else if (n >= 3) assert.ok(own, `${code} has ${n} stops and no route of its own`);
  }
  const area = p => p.area || p.state, split = ['US', 'CA', 'CN', 'JP', 'AU', 'NZ'];
  for (const [code, n] of Object.entries(count(places.filter(p => split.includes(core.countryOf(p))), area))) {
    if (n < 3 || code === 'EA-JP-O') continue; // Okinawa's islands are flights apart
    assert.ok(core.TOURS.some(x => x.stops.length <= 13 && x.stops.filter(id => area(D.POIS[id]) === code).length >= 2), `${code} has ${n} stops and no route through it`);
  }
  const why = ['snow', 'rain', 'storm', 'heat', 'cold', 'closed', 'leaves', 'bloom', 'wildlife', 'mild', 'seasons'], own = core.TOURS.filter(x => x.names);
  for (const x of core.TOURS) {
    assert.ok(x.months.length && x.months.every((m, i) => m >= 1 && m <= 12 && (!i || m > x.months[i - 1])), `${x.id}: ${x.months}`);
    assert.ok(x.why.length <= 2 && x.why.every(w => why.includes(w)) && (x.why.length || x.months.length === 12), `${x.id}: ${x.why}`);
    assert.ok(x.sources.length && x.sources.every(([name, url]) => name && /^https?:\/\/[^\s]+$/.test(url)), x.id);
    assert.match(x.checked, /^(2026-12|2027-\d\d)-\d\d$/);
    if (x.note) assert.ok(x.note.length === 4 && /\p{Script=Han}/u.test(x.note[0]) && !/\p{Script=Han}/u.test(x.note[1]) && x.note[2] && /^https?:\/\/[^\s]+$/.test(x.note[3]), `${x.id}: note`);
  }
  // The road to Voyageurs runs along the American shore of Rainy Lake.
  for (const l of core.wholeTrip({ origin: 'minneapolis', idealHours: 6.5, limitHours: 9 }, core.tour('us_mn').stops).days.flatMap(d => d.legs)) assert.deepEqual(core.milesByLand(l).map(([code]) => code), ['US'], `${l.from} to ${l.to}`);
  for (let i = 0; i < 6; i++) assert.equal(new Set(own.map(x => x.names[i])).size, own.length, `names in language ${i}`);
  for (const x of own) {
    assert.ok(x.names.length === 6 && x.names.every(Boolean) && x.stops.length >= 3 && x.see.length >= 3, x.id);
    const { days } = core.wholeTrip({ origin: x.origin, end: x.end, idealHours: 6.5, limitHours: 9, departHour: 9, today: '2027-06-01', tour: x.id, keepCar: !!x.keepCar }, x.stops, 1);
    assert.ok(days.every(d => d.legs.every(l => l.sea !== 'flight')), `${x.id} is driven, with a ferry at most`);
  }
});

test('sightseeing flights: every one has a source, a take-off point near its stop, and an operator with a searched record', () => {
  const { rides, operators, places } = D.AIR, day = /^20\d\d-\d\d-\d\d$/, link = /^https?:\/\/\S+$/, months = m => m.length && m.every((x, i) => x >= 1 && x <= 12 && (!i || x > m[i - 1]));
  for (const [stop, list] of Object.entries(rides)) {
    assert.ok(D.POIS[stop], stop);
    assert.ok(!['RU', 'BY', 'KP', 'IR', 'UA', 'IL'].includes(core.countryOf(D.POIS[stop])), `${stop}: no flights offered there`);
    for (const r of list) {
      const at = `${stop}/${r.latin}`;
      assert.ok(operators[r.op] && r.name && r.latin && r.sees && r.from.name, at);
      assert.ok(['helicopter', 'plane', 'seaplane', 'balloon'].includes(r.kind), at);
      assert.match(r.url, link, at);
      assert.match(r.checked, day, at);
      if (r.from.lat != null) assert.ok(core.straightMiles(D.POIS[stop], r.from) < 140, `${at}: the take-off point is in the same region`); // the card says how far, from 30 miles on
      else assert.match(r.from.name, /訂|問/, `${at}: told after booking`);
      if (r.price) assert.ok(r.price.amount > 0 && /^[A-Z]{3}$/.test(r.price.cur) && ['person', 'aircraft'].includes(r.price.per) && day.test(r.price.asOf), `${at}: a price has a currency and a date`);
      if (r.months) assert.ok(months(r.months), at);
      if (r.air_min) assert.ok(r.air_min >= 3 && r.air_min <= 600, at);
    }
  }
  for (const [id, o] of Object.entries(operators)) {
    assert.match(o.url, link, id);
    if (o.phone) assert.match(o.phone.tel, /^\+?\d{3,15}$/, id);
    if (o.licence) assert.match(o.licence.url, link, id);
    for (const x of o.accidents) assert.ok(day.test(x.date) && x.date > '2006-12' && link.test(x.url) && x.what && x.title && [x.deaths, x.injured, x.missing || 0].every(n => Number.isInteger(n) && n >= 0), `${id} ${x.date}`);
    if (!o.accidents.length) assert.ok(o.safety_note, `${id}: an empty list says where we looked`);
    assert.ok(Object.values(rides).flat().some(r => r.op === id), `${id} flies somewhere on the map`);
  }
  assert.ok(!/，air_min|留空|座標|自動讀取|待查/.test(JSON.stringify(D.AIR)), 'written for travellers, not for whoever collected it');
  for (const id of ['hanoi', 'dc', 'yellowstone']) assert.ok(places[id].note && !rides[id], `${id}: says why there is nothing to book`);
  for (const [stop, x] of Object.entries(places)) assert.ok(D.POIS[stop] && x.rules.every(r => r.what && link.test(r.url)), stop);
});
test('ferries: every line has a company, a page and a believable speed, and every crossing on the map finds its ship', () => {
  const { ports, firms, lines } = D.FERRIES, raw = JSON.parse(read('data/ferries.json')), day = /^20\d\d-\d\d-\d\d$/;
  assert.ok(Object.keys(ports).length >= 250 && Object.keys(firms).length >= 100 && lines.length >= 175, `${Object.keys(ports).length} ports, ${Object.keys(firms).length} companies, ${lines.length} lines`);
  for (const [key, p] of Object.entries(ports)) {
    const near = D.POIS[p.near], land = p.land || core.countryOf(near);
    assert.ok(core.straightMiles(p, near) < 450 && !['RU', 'BY', 'KP', 'IR'].includes(land), `${key} by ${p.near}`);
    assert.ok(!p.land || p.land !== core.countryOf(near) && !core.seaLegType(p.near, p.near), key);
  }
  for (const l of lines) {
    const name = `${l.a}-${l.b}`, [a, b] = [l.a, l.b].map(k => ports[k].near);
    assert.ok(day.test(l.checked) && l.checked <= '2027-12-31' && (l.stopped || l.min >= 5 && l.min <= 72 * 60), name);
    if (l.rv) assert.ok(l.car, `${name}: what takes motorhomes takes cars`);
    if (l.stopped) assert.match(l.stopped, /20\d\d|沒有|停/, name);
    if (l.months) assert.ok(l.months.length && l.months.length < 12, name);
    // from two people and a car upwards, never cheaper for more people
    if (l.fare) { const one = core.partyFare(l, l.fare, 1, false), two = core.partyFare(l, l.fare, 2, false); assert.ok(one === null || two === null || two >= one && one >= 0, name); }
  }
  assert.ok(!/留空|座標|自動讀取|待查|null|quote|undefined|TODO/.test(JSON.stringify(raw)), 'written for travellers, not for whoever collected it');
  // every pair of stops that a ferry joins within 700 miles, wherever we send people by sea
  const all = P.filter(p => p.type !== 'campus'), bare = [];
  let crossings = 0;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const [a, b] = [all[i], all[j]];
    if (Math.abs(a.lat - b.lat) > 10.2 || core.seaLegType(a.id, b.id) !== 'ferry' || core.straightMiles(a, b) > 700) continue;
    crossings++;
    const way = core.legInfo(a.id, b.id).way;
    if (!way) { bare.push(`${a.id} ${b.id}`); continue; }
    assert.ok(way.some(x => !x.road) && way.every(x => x.hours >= 0 && Number.isFinite(x.miles)), `${a.id} ${b.id}`);
    assert.ok(way.every(x => x.road || !lines[x.line].stopped), `${a.id} ${b.id} sails with a line that has stopped`);
  }
  assert.ok(crossings > 1300, String(crossings));
  assert.deepEqual(bare, []);
  const ships = (a, b) => core.legInfo(a, b).way.filter(x => !x.road).map(x => `${x.from.port}>${x.to.port}`).join(' ');
  assert.equal(ships('split', 'hvar'), 'split>stari_grad');
  assert.equal(ships('hvar', 'split'), 'stari_grad>split');
  assert.equal(ships('wellington', 'abeltasman'), 'wellington>picton');
  // on foot where the car would go a day's way round, unless the traveller wants to keep it
  assert.equal(ships('tanegashima', 'yakushima'), 'nishinoomote>miyanoura');
  core.keepCar(true);
  assert.equal(ships('tanegashima', 'yakushima'), 'nishinoomote>kagoshima_s kagoshima_s>miyanoura');
  assert.equal(core.legInfo('london', 'paris').sea, 'ferry');
  core.keepCar(false);
  assert.equal(core.legInfo('siemreap', 'kohsamui').sea, 'flight', 'the border is shut');
});
test('ferry fares: everyone pays, the driver only where the vehicle fare leaves them out, and what is not known stays out of the sum', () => {
  const car = { car: 1 }, foot = {}, pay = (l, f, n, rv) => core.partyFare(l, f, n, rv);
  assert.equal(pay(car, { cur: 'EUR', person: 10, car: 50, rv: 90 }, 2, false), 70);
  assert.equal(pay(car, { cur: 'EUR', person: 10, car: 50, rv: 90 }, 2, true), 110);
  assert.equal(pay(car, { cur: 'JPY', person: 10, car: 50, driver: 1 }, 2, false), 60);
  assert.equal(pay(car, { cur: 'JPY', car: 50, driver: 1 }, 1, false), 50, 'the driver alone, though the fare of a second person is not known');
  assert.equal(pay(car, { cur: 'JPY', car: 50, driver: 1 }, 2, false), null);
  assert.equal(pay(car, { cur: 'GBP', person: 0, car: 59 }, 5, false), 59);
  assert.equal(pay(car, { cur: 'EUR', person: 10 }, 2, false), null, 'no fare for the car');
  assert.equal(pay(foot, { cur: 'EUR', person: 10 }, 3, true), 30);
  assert.equal(pay(car, undefined, 2, false), null);
  // on a trip: the sum, the fare typed in, and the motorhome kept apart from the car
  const plan = core.buildItinerary({ origin: 'split', selectedIds: ['hvar'], idealHours: 6, limitHours: 9 }), ask = { people: 2, litres: 7, tollRoads: true, beds: null, dated: false, clock: core.clock(plan, { origin: 'split' }) };
  const line = D.FERRIES.lines.findIndex(l => l.a === 'split' && l.b === 'stari_grad'), l = D.FERRIES.lines[line], usual = core.tripCosts(plan, ask), one = core.partyFare(l, l.fare, 2, false);
  assert.deepEqual([usual.ferries.length, usual.ferries[0].line, usual.ferries[0].times, usual.ferries[0].cost], [1, line, 2, 2 * one]);
  const own = core.tripCosts(plan, { ...ask, ferries: { 'split-stari_grad': 100 } });
  assert.ok(own.ferries[0].cost === 200 && Math.abs(own.sums.EUR - usual.sums.EUR - 200 + 2 * one) < 1e-6 && own.ferries[0].usual === one);
  assert.notEqual(core.tripCosts(plan, { ...ask, rv: true, ferries: { 'split-stari_grad': 100 } }).ferries[0].cost, 200);
});
test('flights between islands: every fact has a page, and the trip uses the airports', () => {
  const { airports, airlines, routes, eu } = D.HOPS, link = /^https?:\/\/[^\s]+$/, day = /^20\d\d-\d\d-\d\d$/;
  assert.ok(Object.keys(routes).length >= 140 && Object.keys(airlines).length >= 80, `${Object.keys(routes).length} routes, ${Object.keys(airlines).length} airlines`);
  assert.match(eu.date, day);
  for (const [code, a] of Object.entries(airports)) {
    assert.ok(/^[A-Z]{3}$/.test(code) && a.city[0] && a.city[1] && D.POIS[a.near], code);
    assert.ok(core.straightMiles(a, D.POIS[a.near]) < 450, `${code} is far from ${a.near}`);
    for (const x of [a.rental, a.town]) if (x) assert.ok(x.what && link.test(x.url), code);
  }
  for (const [key, r] of Object.entries(routes)) {
    const [a, b] = key.split('-');
    assert.ok(airports[a] && airports[b] && r.airlines.length && day.test(r.checked) && !routes[`${b}-${a}`], key);
    for (const x of r.airlines) {
      assert.ok(airlines[x.code] && link.test(x.url), `${key} ${x.code}`);
      if (x.min) assert.ok(x.min >= 5 && x.min <= 780, `${key} ${x.code} ${x.min} min`);
      if (x.days) assert.ok(x.days.every(d => d >= 1 && d <= 7), key);
      if (x.months) assert.ok(x.months.every(m => m >= 1 && m <= 12), key);
      if (x.price) assert.ok(x.price.amount > 0 && /^[A-Z]{3}$/.test(x.price.cur) && day.test(x.price.asOf), `${key} ${x.code}`);
    }
    if (r.alt) assert.ok(r.alt.url ? r.alt.what && link.test(r.alt.url) : r.alt.kind === 'none' && r.alt.what.startsWith('沒有查到'), `${key}: the way by sea has a source, or says that we found none`);
    assert.ok((r.note_urls || []).every(u => link.test(u)), key);
    // a figure in the note comes with a page, unless it only says how far apart the clocks are
    if (/\d/.test((r.note || '').replace(/[快慢晚早]\s?\d+(\.\d+)? 小時/g, ''))) assert.ok(r.note_urls?.length, `${key}: ${r.note}`);
    for (const x of r.airlines) if (x.price?.url) assert.match(x.price.url, link, key);
  }
  for (const [code, o] of Object.entries(airlines)) {
    assert.ok(o.name && o.latin && link.test(o.url) && !['RU', 'BY', 'KP', 'IR'].includes(o.country), code);
    if (o.phone) assert.match(o.phone.tel, /^[+\d]\d{2,}$/, code);
    for (const x of [o.bags, o.help]) if (x) assert.ok(x.what && link.test(x.url), code);
    for (const x of o.accidents) assert.ok(day.test(x.date) && x.what && x.title && link.test(x.url) && x.date >= '2006-12', `${code} ${x.date}`);
    assert.ok(o.accidents.length || o.safety_note, `${code}: no accident found, so it says where we looked`);
    assert.equal(!!o.banned, o.country === 'TZ', `${code}: the EU bans every airline of Tanzania`);
  }
  assert.ok(!/留空(?!檔)|座標|自動讀取|待查|null|quote/.test(JSON.stringify(D.HOPS)), 'written for travellers, not for whoever collected it');

  // The time from stop to stop covers the airport as well, not only the flight.
  const hop = core.hopBetween('honolulu', 'maui'), leg = core.legInfo('honolulu', 'maui');
  assert.deepEqual(hop.legs, [{ key: 'HNL-OGG', from: 'HNL', to: 'OGG' }]);
  assert.ok(leg.sea === 'flight' && leg.hours === hop.hours && leg.hours > 2.5 && leg.hours < 4, String(leg.hours));
  assert.deepEqual([core.hopBetween('maui', 'honolulu').legs[0].from, core.legInfo('maui', 'honolulu').hours], ['OGG', leg.hours]);
  assert.equal(core.hopBetween('osaka', 'okinawa').legs[0].key, 'KIX-OKA');
  assert.equal(core.hopBetween('paris', 'nyc'), null); // not a hop between islands: the general estimate stays
  assert.equal(core.hopBetween('la', 'lv'), null); // a road
  const ferry = core.legInfo('vancouver', 'victoria_bc');
  assert.ok(ferry.sea === 'ferry' && core.hopBetween('vancouver', 'victoria_bc')?.legs[0].key === 'YVR-YYJ', 'by ferry with the car; the flight is only named');
  for (const id of ['liuqiu', 'kaohsiung']) assert.ok(core.airportsOf(id).some(x => x.code === 'KHH'), id);
});
test('New Zealand: the car goes from one island to the other by ferry', () => {
  assert.equal(core.seaLegType('wellington', 'abeltasman'), 'ferry');
  assert.equal(core.seaLegType('kaikoura', 'wellington'), 'ferry');
  assert.equal(core.seaLegType('auckland', 'christchurch'), 'flight');
  const x = core.tour('oc_nz'), legs = core.wholeTrip({ origin: x.origin, end: x.end, idealHours: 6.5, limitHours: 9 }, x.stops).days.flatMap(d => d.legs).filter(l => l.sea);
  assert.deepEqual(legs.map(l => [l.from, l.to, l.sea]), [['wellington', 'abeltasman', 'ferry']]);
});

test('every preset gives a complete plan inside the driving limit', () => {
  for (const r of D.REGION_PRESETS) {
    for (const [ideal, limit] of [[6.5, 9], [3, 4], [10, 14]]) {
      const ids = core.presetStops(r);
      const { route, days } = core.buildItinerary({ origin: r.origin, selectedIds: ids, idealHours: ideal, limitHours: limit, colorMode: 'day' });
      assert.equal(route[0], r.origin);
      assert.equal(route.at(-1), r.origin);
      assert.deepEqual(new Set(route), new Set([r.origin, ...ids]), r.id);
      for (const d of days) assert.ok(d.driveHours <= limit + 1e-9, `${r.id}: ${d.driveHours}`);
      // legs chain without a gap and each split leg is driven in full
      const legs = days.flatMap(d => d.legs);
      assert.equal(legs.filter(l => l.part === l.parts).length, route.length - 1);
      legs.forEach((l, i) => { if (i) assert.equal(l.from, legs[i - 1].part < legs[i - 1].parts ? legs[i - 1].from : legs[i - 1].to); });
    }
  }
});

test('route colours stay blue to violet', () => {
  const hue = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    return 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  };
  for (const colorMode of ['day', 'week']) {
    const { days } = core.buildItinerary({ origin: 'la', selectedIds: P.map(p => p.id), idealHours: 6.5, limitHours: 9, colorMode });
    for (const c of new Set(days.map(d => d.color))) assert.ok(hue(c) >= 185 && hue(c) <= 275, `${c} hue ${hue(c)}`);
  }
});

test('preferences change the automatic selection', () => {
  const pick = o => core.autoSelect({ origin: 'la', activeStates: ['CA', 'NV', 'UT', 'AZ'], safetyWeight: 75, mixPct: 30, flexPct: 150, ...o });
  const type = (ids, k) => ids.slice(1).filter(id => D.POIS[id].type === k).length;
  assert.equal(type(pick({ mixPct: 0 }), 'city'), 0);
  assert.equal(type(pick({ mixPct: 100 }), 'park'), 0);
  assert.ok(pick({ flexPct: 200 }).length > pick({ flexPct: 100 }).length);
  assert.equal(pick({ flexPct: 300, mixPct: 50 })[0], 'la');
  const avg = ids => ids.reduce((s, id) => s + D.POIS[id].safety, 0) / ids.length;
  assert.ok(avg(pick({ safetyWeight: 100, mixPct: 60 })) > avg(pick({ safetyWeight: 0, mixPct: 60 })));
});

test('slicing a path keeps its ends and joins up', () => {
  const pts = core.roadPath('la', 'lv');
  const a = core.slicePath(pts, 0, 0.5), b = core.slicePath(pts, 0.5, 1);
  assert.deepEqual(a[0], pts[0]);
  assert.deepEqual(a.at(-1), b[0]);
  assert.ok(Math.abs(b.at(-1)[0] - pts.at(-1)[0]) < 1e-9);
});

test('a leg without a preset corridor names its main roads, and is an estimate only without a road map', () => {
  const opts = { origin: 'nyc', selectedIds: ['boston'], idealHours: 6.5, limitHours: 9, colorMode: 'day' };
  const legs = c => c.buildItinerary(opts).days.flatMap(d => d.legs);
  assert.ok(legs(core).every(l => !l.estimated && /I-95|I-84|I-90/.test(l.hwy)));
  const bare = new Function(read('src/core.js') + ';return createCore')()({ ...D, ROAD_LINES: undefined });
  assert.ok(legs(bare).every(l => l.estimated && !l.hwy));
});

const table = f => read(f).trim().split('\n').filter(l => l[0] !== '#').map(l => l.split('|'));
// The same tables build.mjs puts into the page.
const zones = Object.fromEntries(table('data/timezones.txt').flatMap(([z, ids]) => ids.split(',').map(id => [id, z])));
const num = v => v.includes(':') ? +v.slice(0, 2) + v.slice(3) / 60 : v;
const hours = {};
for (const [id, opens, until, kind, months] of table('data/visit_hours.txt')) (hours[id] ||= []).push({ opens: num(opens), until: num(until), kind, ...(months && { months: months.split('-').map(Number) }) });
const timed = new Function(read('src/core.js') + ';return createCore')()({ ...D, ZONES: zones, VISIT_HOURS: hours });
const west = { origin: 'la', selectedIds: ['la', 'lv', 'vof', 'zion', 'bryce', 'hb', 'ac', 'mv', 'gc', 'sedona', 'phx', 'hoover'], idealHours: 6.5, limitHours: 9, departHour: 9 };

test('roads that the road map of the rest of the world lacks are filled in, with a credit', () => {
  const gaps = JSON.parse(read('data/gap_roads.json')), times = JSON.parse(read('data/road_times.json')).gaps;
  assert.equal(times.length, gaps.roads.length);
  assert.match(gaps.source, /OpenStreetMap.*ODbL/);
  assert.equal(gaps.lands.length, gaps.roads.length);
  const better = new Set(JSON.parse(read('data/near_roads.json')).roads.map(r => r.split(' ', 2).sort().join('|'))); // found later, between all neighbours
  gaps.roads.forEach((row, i) => {
    const [a, b, , , land, name, line, ...rest] = row.split(' '), [miles, minutes] = times[i].split(' '), where = `${a} to ${b}`, straight = core.straightMiles(D.POIS[a], D.POIS[b]), leg = core.legInfo(a, b);
    assert.ok(land === '-' && name === '-' && line && !rest.length, where);
    // the drive from Sequoia to Death Valley goes round the south end of the Sierra Nevada, that to El Calafate round the ice, that to Hurricane Ridge round Puget Sound
    assert.ok(+miles >= straight && +miles < straight * (['seq', 'patagonia_cl', 'seattle'].includes(a) ? 3.4 : 2.4), `${where} ${miles} miles, ${straight.toFixed(0)} straight`);
    assert.ok(miles / minutes * 60 > 15 && miles / minutes * 60 < 68, `${where} ${(miles / minutes * 60).toFixed(0)} mph`);
    assert.ok(better.has([a, b].sort().join('|')) || core.roadBetween(a, b).miles === +miles && core.roadBetween(b, a).miles === +miles, `${where} is driven on it, both ways`);
    assert.ok(leg.hours >= (0.9 * straight - 10) / 75, where); // the lower bound of planWithin
    const lands = gaps.lands[i].split(' ').map(x => x.slice(0, 2));
    for (const id of [a, b]) assert.ok(lands.includes(core.countryOf(D.POIS[id])), `${where} through ${lands}`);
  });
  // about what road signs and maps say; the way round used to be up to three times that
  for (const [a, b, miles] of [['krakow', 'zakopane', 66], ['launceston', 'cradlemountain', 90], ['siemreap', 'phnompenh', 195]]) assert.ok(Math.abs(core.legInfo(a, b).miles / miles - 1) < 0.1, `${a} to ${b} ${core.legInfo(a, b).miles}`);
});

test('neighbouring stops outside East Asia are joined by the quickest road, not by a way round a gap in the road map', () => {
  const near = JSON.parse(read('data/near_roads.json')), drawn = new Set();
  assert.match(near.source, /OpenStreetMap.*ODbL/);
  assert.equal(near.lands.length, near.roads.length);
  near.roads.forEach((row, i) => {
    const [a, b, miles, minutes, land, name, line, ...rest] = row.split(' '), where = `${a} to ${b}`, straight = core.straightMiles(D.POIS[a], D.POIS[b]), key = [a, b].sort().join('|');
    assert.ok(land === '-' && name === '-' && line && !rest.length && !drawn.has(key), where);
    drawn.add(key);
    assert.ok(+miles >= straight, `${where} ${miles} miles, ${straight.toFixed(0)} straight`);
    assert.ok(miles / minutes * 60 > 12 && miles / minutes * 60 < 75, `${where} ${(miles / minutes * 60).toFixed(0)} mph`);
    const road = core.roadBetween(a, b), lands = near.lands[i].split(' ').map(x => x.slice(0, 2));
    assert.ok(road.miles === +miles && core.roadBetween(b, a).miles === +miles, `${where} is driven on it, both ways`);
    assert.ok(minutes / 60 >= (0.9 * straight - 10) / 75, where); // the lower bound of planWithin
    for (const id of [a, b]) assert.ok(lands.includes(core.countryOf(D.POIS[id])), `${where} through ${lands}`);
    assert.ok(!lands.some(code => ['RU', 'BY', 'KP', 'IR'].includes(code)), `${where} through ${lands}`);
  });
  // How much of each is motorway is known too, or a toll road would count as free.
  assert.equal(near.fast.length, near.roads.length);
  assert.equal(near.gaps.length, JSON.parse(read('data/gap_roads.json')).roads.length);
  const share = (a, b) => near.fast.charCodeAt(near.roads.findIndex(r => r.startsWith(`${a} ${b} `) || r.startsWith(`${b} ${a} `))) - 48;
  assert.ok(share('florence', 'rome') > 45 && share('bruce', 'killarney') < 25, 'fiftieths of the way');
  // Where the road map had no direct road, or none at all. Miles and hours as Google Maps and Rome2Rio had them in December 2026, roughly.
  for (const [a, b, most] of [['hcmc', 'phnompenh', 6], ['belgrade', 'sofia', 5], ['bariloche', 'pucon', 6], ['bruce', 'killarney', 7.5]]) {
    const leg = core.legInfo(a, b);
    assert.ok(core.roadBetween(a, b) && leg.hours < most, `${a} to ${b} ${leg.hours} h`);
  }
  // Thailand and Cambodia have shut their border, but the road to the Mekong goes through Laos.
  assert.ok(core.roadBetween('bangkok', 'mekong') && !core.roadBetween('bangkok', 'siemreap'));
});

test('a car ferry that carries the road on is named, counted in the hours and left out of the cost', () => {
  const near = JSON.parse(read('data/near_roads.json')), { ferries } = JSON.parse(read('data/road_ferries.json')), names = new Set(ferries.map(x => x.name)), used = new Set();
  for (const x of ferries) {
    assert.ok(x.min >= 15 && x.min <= 110 && x.km > 0 && x.km < 40 && /^https:/.test(x.url), x.name);
    assert.ok(Math.abs(core.straightMiles({ lat: x.a[1], lon: x.a[0] }, { lat: x.b[1], lon: x.b[0] }) * 1.609 - x.km) < 4, `${x.name} is as long as it says`);
  }
  for (const [i, text] of Object.entries(near.boats)) {
    const [a, b] = near.roads[i].split(' ');
    assert.equal(core.roadBetween(a, b).boats, text);
    for (const name of text.split(', ')) { assert.ok(names.has(name), name); used.add(name); }
  }
  assert.ok(used.size > 10);
  const [i] = Object.keys(near.boats), [a, b] = near.roads[i].split(' '), plan = core.buildItinerary({ origin: a, end: b, selectedIds: [a, b], idealHours: 6.5, limitHours: 9, departHour: 9 }), leg = plan.days.flatMap(d => d.legs).find(l => l.boats);
  assert.ok(leg && !leg.sea, 'driven, with a boat on the way');
});

test('a car ferry between two stops of the same land: taken where it saves much, offered where it is about as quick', () => {
  const { ports, lines } = D.FERRIES, ends = x => { const l = lines[x.line]; return [x.from, x.from === l.a ? l.b : l.a].join('>'); };
  const legsOf = (a, b) => { const plan = core.buildItinerary({ origin: a, end: b, selectedIds: [a, b], idealHours: 7, limitHours: 9 }); return { plan, legs: plan.days.flatMap(d => d.legs) }; };
  // Orient Point to New London, from either side, as part of the road; without it the drive goes round by New York City
  for (const [a, b, way] of [['montauk', 'boston', 'orientpoint>newlondon'], ['boston', 'montauk', 'newlondon>orientpoint'], ['capecod', 'riverhead', 'newlondon>orientpoint']]) {
    const { plan, legs: [leg] } = legsOf(a, b), on = core.shipsOn(leg.boats, leg.from), without = core.byFerry(a, b);
    assert.deepEqual(on.map(ends), [way], `${a} ${b}`);
    assert.ok(!leg.sea && without.road > core.legInfo(a, b).hours + 0.5 && ends(without) === way, `${a} ${b}`);
    // on the map only the water is dashed, from quay to quay
    const parts = plan.days[0].legs.flatMap(core.drivePaths), [land, sea, more] = parts, at = ([lat, lon], key) => core.straightMiles({ lat, lon }, ports[key]) < 1.5, [from, to] = way.split('>');
    assert.deepEqual(parts.map(x => x.sea), [false, true, false], `${a} ${b}`);
    assert.ok(at(sea.pts[0], from) && at(sea.pts.at(-1), to) && at(land.pts.at(-1), from) && at(more.pts[0], to), `${a} ${b}`);
    // and its fare is in the costs
    const c = core.tripCosts(plan, { people: 2, litres: 7, tollRoads: true, beds: null, dated: false, clock: core.clock(plan, { origin: a }) });
    assert.ok(c.ferries.length === 1 && c.ferries[0].line === on[0].line && c.ferries[0].cost > 90 && c.ferries[0].cost < 110 && !c.left.sea, `${a} ${b}`);
  }
  // a night on the way cuts the drive in two: the water is dashed on the day that crosses it
  const long = core.buildItinerary({ origin: 'montauk', end: 'baxter', selectedIds: ['montauk', 'baxter'], idealHours: 6, limitHours: 7 }).days.flatMap(d => d.legs);
  assert.ok(long.length > 1);
  assert.deepEqual(long.map(l => core.drivePaths(l).filter(x => x.sea).length), long.map((l, i) => +!i));
  // the others stay beside the road
  for (const [a, b, way] of [['hartford', 'stonybrook', 'bridgeport>portjefferson'], ['stonybrook', 'hartford', 'portjefferson>bridgeport'], ['kumamoto', 'nagasaki', 'nagasu>taira'], ['iseshima', 'hamamatsu', 'toba>irago'], ['milwaukee', 'sleepingbear', 'milwaukee_f>muskegon']]) {
    const { legs } = legsOf(a, b);
    assert.ok(!legs[0].sea && !legs[0].boats && legs.every(l => core.drivePaths(l).every(x => !x.sea)), `${a} ${b} is driven`);
    assert.equal(ends(core.byFerry(a, b)), way);
  }
  assert.equal(core.byFerry('nyc', 'boston'), null);
  // what the table says of each pair: never much slower, the quay on the right side, and by road as long as the page says
  for (const [pair, x] of Object.entries(D.FERRY_WAYS)) {
    const [a, b] = pair.split(' '), l = lines[x.line], far = l.a === x.from ? l.b : l.a, info = core.legInfo(a, b), mi = (id, key) => core.straightMiles(D.POIS[id], ports[key]);
    assert.ok(a < b && !info.sea && l.car && !l.stopped && x.min <= x.road + 20 && x.min > l.min, pair);
    assert.ok((mi(a, x.from) + mi(b, far)) / 65 * 60 + l.min < x.min, `${pair}: time enough to reach ${x.from} and go on from ${far}`);
    const taken = core.roadBetween(a, b)?.boats;
    assert.ok(Math.abs(info.hours * 60 - (taken ? x.min : x.road)) <= 4, `${pair}: ${info.hours} h`);
    if (taken) assert.ok(x.road - x.min >= 20 && x.min < x.road * 0.92 && !l.months, `${pair} is worth the ferry all year`);
  }
  // both across Long Island Sound, on the cards of the stops beside them
  for (const id of ['stonybrook', 'riverhead', 'montauk']) assert.ok(lines.some(l => [l.a, l.b].some(k => ['portjefferson', 'orientpoint'].includes(k) && core.straightMiles(D.POIS[id], ports[k]) < 45)), id);
});

test('a mountain range or a lake is driven round, and no leg of a route is a guess where the road is known', () => {
  const miles = (a, b) => core.legInfo(a, b).miles, near = (a, b, n) => assert.ok(Math.abs(miles(a, b) - n) <= n * 0.03, `${a} to ${b}: ${miles(a, b)} miles`);
  near('franzjosef', 'mtcook', 302); // over Haast Pass, by Wānaka and Lindis Pass; the straight line crosses the Southern Alps
  near('anchorage', 'denali', 240); // National Park Service: 240 miles to the park entrance
  near('alicesprings', 'kingscanyon', 300); // 473 km by the sealed road to the park, a little more to the canyon
  assert.ok(miles('sleepingbear', 'doorcounty') > 300, 'round Lake Michigan');
  assert.ok(miles('hcmc', 'mekong') < 120 && miles('capetown', 'stellenbosch') < 40, 'a gap in the road map is not a way round');
});

test('driving times agree with published ones, in the mountains too', () => {
  const { drives } = JSON.parse(read('data/drive_checks.json')), off = [];
  for (const { from, to, km, low, high, url } of drives) {
    assert.ok(km > 0 && low > 0 && high >= low && /^https:/.test(url), `${from} to ${to}`);
    const { hours, miles } = core.legInfo(from, to), by = hours < low ? hours / low - 1 : hours > high ? hours / high - 1 : 0;
    off.push(by);
    assert.ok(Math.abs(by) < 0.35 && Math.abs(miles * 1.609 / km - 1) < 0.4, `${from} to ${to}: ${hours.toFixed(1)} h, published ${low} to ${high}; ${miles} miles, ${km} km`);
  }
  off.sort((a, b) => a - b);
  assert.ok(Math.abs(off[off.length >> 1]) < 0.05, `half of them are ${off[off.length >> 1]} off or more`);
  assert.ok(off.filter(x => Math.abs(x) <= 0.1).length >= off.length * 0.7, `${off.filter(x => Math.abs(x) <= 0.1).length} of ${off.length} within a tenth`);
  // a mountain road is not driven like a motorway
  const mph = (a, b) => { const leg = core.legInfo(a, b); return leg.miles / leg.hours; };
  assert.ok(mph('leh', 'manali') < 35 && mph('kathmandu', 'pokhara') < 32 && mph('paris', 'nice') > 55);
  // one look at the range says about the same as the drives do
  assert.ok(core.crowMph('la') > 40 && core.crowMph('leh') < 20 && core.crowMph('') === 40);
});

test('the page of a suggested route has the days that the map shows', () => {
  const core = createCore(pageData(read('index.html'))); // all the data, as the app has them
  let still = 0, onTheWay = 0;
  for (const x of core.TOURS) {
    // what src/app.js asks for when the page's link opens the route, before anything is changed
    const opts = { origin: x.origin, end: x.end, idealHours: 6.5, limitHours: 9, originPlay: false, colorMode: 'day', reverse: false, startDate: x.start || '', today: x.day, departHour: 9, voyage: null, tour: x.id, keepCar: !!x.keepCar };
    const days = core.wholeTrip(opts, x.stops, x.stops.length <= 8 ? 1 : 2, x.days).days.length;
    const app = core.planTrip({ ...opts, via: '', days, radius: 300, widest: 3000, only: x.stops, safetyWeight: 75, mixPct: 30, flexPct: 150, way: 0 });
    const night = d => d.stay || (d.legs.at(-1).part < d.legs.at(-1).parts ? `${d.legs.at(-1).to}, on the way` : d.legs.at(-1).to);
    for (const { path } of ROUTE_PAGES) {
      const html = read(`${path}/${slugOf(x.id)}.html`), rows = [...html.slice(html.indexOf('<ol class="days">')).split('</ol>')[0].matchAll(/<li><b>[^<]*<\/b><p>(.*?)<span>/g)].map(m => m[1]);
      const shown = rows.map(r => { const part = r.match(/\((\d+)\/(\d+)\)$/); return [...r.matchAll(/href="#(\w+)"/g)].at(-1)[1] + (part && part[1] < part[2] ? ', on the way' : ''); });
      assert.deepEqual(shown, app.days.map(night), `${path}/${x.id}`);
    }
    still += app.days.filter(d => d.stay).length;
    onTheWay += app.days.filter(d => !d.stay && night(d).endsWith('way')).length;
  }
  assert.ok(still && onTheWay, 'some days have no drive, and some nights are between two stops');
});

test('a place has one name in Traditional Chinese', () => {
  const list = read('data/tw_names.txt'), names = makeNames(list), D = pageData(read('index.html')), said = JSON.stringify(D);
  // every text of the page, and the pages for search engines, already use the names of the list
  assert.equal(JSON.stringify(nameAll(D, names)), said);
  for (const f of ['zh-hant.html', ...readdirSync(new URL('../zh-hant/', import.meta.url)).map(f => `zh-hant/${f}`)]) assert.equal(names(read(f)), read(f), f);
  assert.ok(D.POIS.sydney.name.startsWith('雪梨與藍山') && D.POIS.perth.name.startsWith('伯斯') && D.POIS.harpersferry.name.startsWith('哈珀斯費里'));
  // Simplified Chinese keeps the mainland's
  for (const [id, cn] of Object.entries({ sydney: '悉尼与蓝山', perth: '珀斯与', serengeti: '塞伦盖蒂与', buffalo: '尼亚加拉瀑布', porto: '波尔图与杜罗河谷', rotorua: '罗托鲁瓦与霍比屯', tongariro: '汤加里罗与', florence: '佛罗伦萨与托斯卡纳' })) assert.ok(toSimplified(D.POIS[id].name).startsWith(cn), id);
  assert.equal(toSimplified('波多黎各、尼加拉瓜、陶波多留一天'), '波多黎各、尼加拉瓜、陶波多留一天');
  assert.ok(read('zh-hans/au-coast.html').includes('悉尼与蓝山'));
  // each line is used: the name to use stands somewhere, and it is not itself on the left
  const rows = list.split('\n').filter(l => l && l[0] !== '#').map(l => l.split(' '));
  assert.equal(new Set(rows.map(r => r[0])).size, rows.length);
  for (const [from, to] of rows) assert.ok(names(to) === to && said.includes(to), `${from} ${to}`);
});

test('the other names for the search are written as the list says, each once', () => {
  const rows = read('data/find_words.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split(' = ')), typed = rows.flatMap(r => r[0].split(', '));
  assert.ok(rows.every(r => r.length === 2 && r.every(x => x && x === x.trim())) && typed.length > 90);
  assert.deepEqual(typed.filter((x, i) => typed.indexOf(x) !== i), []);
  const taken = new Set(read('data/tw_names.txt').split('\n').filter(l => l && l[0] !== '#').map(l => l.split(' ')[0]));
  assert.deepEqual(typed.filter(x => taken.has(x)), [], 'already found through data/tw_names.txt');
  for (const [from, to] of rows) assert.ok(!from.split(', ').includes(to) && toChars(from) !== toChars(to), `${from} leads to itself`);
});

test('Simplified Chinese says what the mainland says', () => {
  const says = { 紐西蘭: '新西兰', 東格里羅國家公園: '汤加里罗国家公园', 艾菲爾鐵塔: '埃菲尔铁塔', 南韓駕照: '韩国驾照', 阿聯民航局: '阿联酋民航局', 阿聯酋航空: '阿联酋航空', 不收帳篷: '不收帐篷', 平日尖峰: '平日高峰', 尖峰石陣: '尖峰石阵', 三尖峰: '三尖峰', 克羅埃西亞海岸: '克罗地亚海岸', '寮國：永珍到龍坡邦': '老挝：万象到琅勃拉邦', '高 68 公尺，寬 12 呎 6 吋': '高 68 米，宽 12 英尺 6 英寸', 義大利麵: '意大利面', 新南威爾斯州: '新南威尔士州',
    露營車和機車: '房车和摩托车', 沒有網路也能打開: '没有网络也能打开', 請先在網路上買票: '请先在网上买票', 可以搭機場巴士: '可以搭机场巴士', 計畫: '计划', 著名: '著名', 看著: '看着', 乾隆: '乾隆' };
  for (const [from, to] of Object.entries(says)) assert.equal(toSimplified(from), to);
  // The line for Taiwan's travellers in need, and who the residents' fares to its islands are for; Traditional keeps the words of the pages.
  const sos = JSON.parse(read('data/emergency.json')).consular.find(x => x.for === 'TW'), notes = Object.values(D.HOPS.routes).map(r => r.note).filter(n => n?.includes('中華民國國民'));
  assert.deepEqual([sos.name, toSimplified(sos.name), toSimplified(sos.title), sos.tel], ['臺灣外交部 旅外國人急難救助', '台湾 旅外急难救助', '旅外国人急难救助服务专线', '+886800085095']);
  assert.equal(notes.length, 8);
  for (const n of notes) assert.match(toSimplified(n), /离岛居民票只给设籍当地的台湾居民；其他旅客买全额票或促销票/);
  // Longer words that only look like one of the list.
  for (const [from, to] of Object.entries({ 蒸汽機車: '蒸汽机车', 羅伯斯角: '罗伯斯角', 可照官網路線走: '可照官网路线走', 辦公分區: '办公分区', 一級方程式賽車: '一级方程式赛车', 厄瓜多爾: '厄瓜多尔', 科瓦東加湖: '科瓦东加湖', 志賀高原: '志贺高原', 圓山大飯店: '圆山大饭店', 莫內達宮: '莫内达宫', 哥德堡: '哥德堡' })) assert.equal(toSimplified(from), to);
  // Each entry is in simplified characters and comes out as the list says, and what comes out is not changed again.
  for (const [from, to] of Object.entries(WORDS)) {
    assert.equal(toChars(from), from, from);
    assert.equal(toChars(to), to, to);
    assert.equal(toSimplified(from), to);
  }
  const all = [...P.flatMap(p => [p.name, p.summary, p.reserve, p.cutoff, p.truth?.fact]), ...Object.values(D.CITY_ATTRACTIONS).flat().map(a => a.name), ...Object.values(text.STRINGS).map(s => s[0]), ...core.TOURS.map(x => x.names?.[0])].filter(Boolean);
  assert.ok(all.length > 6000, String(all.length));
  for (const s of all) assert.equal(toSimplified(toSimplified(s)), toSimplified(s));
});

test('the order goes by driving time, not by the straight line, and never flies more for it', () => {
  const hours = route => route.slice(1).reduce((s, b, i) => s + core.legInfo(route[i], b).hours, 0), flights = route => route.slice(1).filter((b, i) => core.legInfo(route[i], b).sea === 'flight').length;
  // The canyon country above Arequipa lies before Lake Titicaca, and Sequoia next to Kings Canyon.
  const peru = core.optimizeRoute(core.tour('pe_south').stops, 'lima', 'cusco'), parks = core.optimizeRoute(core.tour('us_caparks').stops, 'la');
  assert.ok(peru.indexOf('colca') < peru.indexOf('puno'), peru.join(' '));
  assert.equal(Math.abs(parks.indexOf('kings') - parks.indexOf('seq')), 1, parks.join(' '));
  for (const x of core.TOURS) {
    const route = core.optimizeRoute(x.stops, x.origin, x.end || x.origin);
    assert.deepEqual([...new Set(route)].sort(), [...new Set([x.origin, ...x.stops])].sort(), x.id);
    // no neighbouring pair is better the other way round, unless that would mean another flight
    for (let i = 1; i < route.length - 2; i++) {
      const other = [...route.slice(0, i), route[i + 1], route[i], ...route.slice(i + 2)];
      assert.ok(hours(other) > hours(route) - 0.2 || flights(other) > flights(route) || other.some((b, k) => k && core.legInfo(other[k - 1], b).sea) || other.some((b, k) => k && !core.legInfo(other[k - 1], b).sea && !core.roadBetween(other[k - 1], b)), `${x.id}: ${route[i]} and ${route[i + 1]}`);
    }
  }
});

test('a trip can end somewhere else, and visits every stop once', () => {
  for (const [a, b] of [['la', 'sf'], ['seattle', 'denver'], ['london', 'paris'], ['tokyo', 'kyoto']]) {
    const near = core.nearbyIds(a).slice(0, 7), ids = [...new Set([a, ...near, b])];
    const route = core.optimizeRoute(ids, a, b);
    assert.equal(route[0], a);
    assert.equal(route.at(-1), b);
    assert.deepEqual([...route].sort(), [...ids].sort());
    const plan = core.buildItinerary({ origin: a, end: b, selectedIds: ids, idealHours: 6, limitHours: 9 });
    assert.equal(plan.days.at(-1).legs.at(-1).to, b);
  }
  const loop = core.buildItinerary(west), back = core.buildItinerary({ ...west, reverse: true });
  assert.deepEqual(back.route, [...loop.route].reverse());
});

test('planning by days keeps to the days, the radius and the border', () => {
  for (const origin of ['la', 'denver', 'miami', 'sandiego', 'vancouver', 'paris', 'osaka', 'sydney'].filter(id => D.POIS[id])) for (const days of [2, 4, 9]) for (const radius of [150, 400]) {
    const r = core.planTrip({ origin, days, radius, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50 });
    if (r.route.length < 2) continue;
    assert.ok(r.days.length <= days, `${origin} ${days}`);
    for (const id of r.route) {
      assert.ok(core.straightMiles(D.POIS[origin], D.POIS[id]) <= radius + 1, `${origin} ${id}`);
      if (core.continentOf(D.POIS[origin]) === 'NA') assert.equal(core.countryOf(D.POIS[id]), core.countryOf(D.POIS[origin]), `${origin} ${id}`);
    }
  }
  const vegas = core.planTrip({ origin: 'la', via: 'lv', days: 4, radius: 275, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50 });
  assert.ok(vegas.route.includes('lv') && vegas.route[0] === 'la' && vegas.route.at(-1) === 'la');
  assert.ok(core.planTrip({ origin: 'la', end: 'nyc', days: 2, radius: 100, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50 }).minDays > 2);
});

test('the days asked for are filled: first with a wider range, then with days at the stops', () => {
  const ask = { idealHours: 8.5, limitHours: 9, safetyWeight: 75, mixPct: 20 };
  // free days depend on how long the sources say to stay, and on the sights of each city
  const all = addSights({ ...D, CITY_ATTRACTIONS: { ...D.CITY_ATTRACTIONS }, STAYS: JSON.parse(read('data/stays.json')) }, SEE);
  const core = new Function(read('src/core.js') + ';return createCore')()(all);
  const at = d => d.stay || d.legs.at(-1).to;
  for (const [origin, end, days, extra] of [['beijing', 'shanghai', 8], ['beijing', 'shanghai', 8, { originPlay: true }], ['seoul', 'busan', 7], ['paris', '', 9], ['la', 'sf', 12]]) {
    const near = core.planTrip({ ...ask, ...extra, origin, end, days, radius: 150 }), r = core.planTrip({ ...ask, ...extra, origin, end, days, radius: 150, widest: end ? 400 : 1000 });
    assert.ok(r.driving >= near.driving && r.radius >= near.radius);
    assert.equal(r.days.length, days, `${origin} ${end}`);
    assert.equal(r.days.filter(d => !d.stay).length, r.driving - (extra ? 1 : 0));
    const own = r.days.filter((d, i) => d.stay && !(extra && i === 0));
    r.days.forEach((d, i) => { if (own.includes(d)) assert.equal(at(d), at(r.days[i - 1]), 'a free day follows the night spent there'); });
    for (const id of new Set(own.map(at))) assert.ok(own.filter(d => at(d) === id).length <= 2, id);
    if (!extra) assert.ok(own.every(d => at(d) !== origin), 'no day off at home');
    if (r.radius > 150) for (const id of r.route) assert.ok(!core.seaLegType(origin, id) || end && !core.seaLegType(end, id), `${id} is across the water`);
  }
  // free days are time to see what was shut the evening before
  const plan = core.planTrip({ ...ask, origin: 'beijing', end: 'shanghai', days: 8, radius: 150, widest: 400 }), c = core.clock(plan, { today: '2027-05-03', departHour: 9 });
  plan.days.forEach((d, i) => { if (d.stay) assert.equal(c.days[i].morning, null); });
});

test('the traveller gets the days off asked for, or about one a week', () => {
  const base = { idealHours: 6.5, limitHours: 9, safetyWeight: 75, mixPct: 30, departHour: 9, startDate: '', today: '2027-06-01', radius: 300, widest: 1000 };
  const off = plan => plan.days.filter(d => d.stay).length, run = plan => Math.max(...plan.days.map(d => d.stay ? 'o' : 'x').join('').split('o').map(x => x.length));
  for (const origin of ['la', 'denver', 'nyc', 'tokyo', 'paris', 'beijing']) for (const days of [6, 10, 14, 21]) {
    const ask = { ...base, origin, end: '', days }, at = `${origin} ${days}`;
    const none = core.planTrip({ ...ask, restDays: 0 }), auto = core.planTrip({ ...ask, restDays: -1 }), three = core.planTrip({ ...ask, restDays: 3 });
    assert.deepEqual([none, auto, three].map(p => p.days.length), [days, days, days], at);
    assert.deepEqual([none, auto, three].map(off), [0, Math.floor(days / 7), 3], at);
    assert.ok(run(auto) <= 7 && run(three) <= Math.ceil((days - 3) / 4) + 2, `${at}: the days off cut the driving into even runs`);
    // The map lays the same stops out again from the wish alone, and must come to the same days.
    for (const [plan, restDays] of [[auto, -1], [three, 3]]) {
      const again = core.buildItinerary({ ...ask, restDays, free: true, selectedIds: plan.stops, reverse: plan.reverse });
      assert.deepEqual(again.days.map(d => d.stay || ''), plan.days.map(d => d.stay || ''), at);
    }
  }
  // Stops picked by hand all stay, and the trip grows instead.
  const picked = ['seq', 'yose', 'sf', 'redwood', 'craterlake', 'portland', 'olympic', 'glacier', 'yellowstone', 'grandteton', 'slc', 'arches', 'zion', 'gc'];
  const hand = restDays => core.buildItinerary({ ...base, origin: 'la', end: '', selectedIds: picked, restDays }), bare = hand(0), drives = bare.days.length - off(bare);
  assert.equal(off(hand(4)), 4);
  assert.equal(hand(4).days.length, drives + 4);
  assert.equal(off(hand(-1)), Math.max(off(bare), Math.ceil(drives / 6) - 1));
  for (const n of [-1, 4]) assert.deepEqual(new Set(hand(n).route), new Set(['la', ...picked]));
  // With the number of days given, our advice leaves such a trip as it was.
  const set = { ...base, origin: 'la', end: '', selectedIds: picked, days: drives + 1 };
  assert.deepEqual(core.buildItinerary({ ...set, restDays: -1 }), core.buildItinerary(set));
  // More days off than there are stops for them: they share, and none is lost. A ready-made route grows by them.
  assert.equal(off(core.buildItinerary({ ...base, origin: 'la', end: '', selectedIds: ['lv'], restDays: 3 })), 3);
  const x = core.tour('cn_shanxi'), tour = { ...base, origin: 'beijing', end: '' }, n = restDays => core.wholeTrip({ ...tour, restDays }, x.stops).days.length;
  assert.equal(n(-1), n(0));
  assert.ok(n(5) > n(0) && x.stops.every(id => core.planTrip({ ...tour, restDays: 5, days: n(5), only: x.stops }).route.includes(id)));
  // The day in town for those who fly in comes on top.
  assert.equal(off(core.planTrip({ ...base, origin: 'la', end: '', days: 10, originPlay: true, restDays: 2 })), 3);
});

test('the days set for one stop change that stop alone', () => {
  const base = { idealHours: 6.5, limitHours: 7, safetyWeight: 75, mixPct: 30, departHour: 9, startDate: '2027-09-12', today: '2026-12-27', restDays: -1, origin: 'la', end: '' };
  const west = ['seq', 'yose', 'sf', 'redwood', 'craterlake', 'portland', 'olympic', 'glacier', 'yellowstone', 'grandteton', 'slc', 'arches', 'capitolreef', 'bryce', 'zion', 'gc', 'lv'];
  const plan = (stays, more) => live.buildItinerary({ ...base, selectedIds: west, days: 36, ...more, stays }), at = (p, id) => p.days.filter(d => d.stay === id).length;
  const drives = p => p.days.filter(d => d.legs.length).map(d => d.legs.map(l => `${l.from}-${l.to}-${l.part}`).join());
  const plain = plan(), moved = plan({ glacier: 2, slc: 1 });
  assert.deepEqual([plain, moved].map(p => [p.days.length, at(p, 'glacier'), at(p, 'slc')]), [[36, 1, 2], [36, 2, 1]]);
  assert.deepEqual(drives(moved), drives(plain));
  for (const id of west) if (!['glacier', 'slc'].includes(id)) assert.equal(at(moved, id), at(plain, id), id);
  assert.deepEqual(moved.days.map(d => d.color), plain.days.map(d => d.color));
  // One more is a longer trip and none a shorter one; a stop that is not on the way, or the start of a loop, changes nothing.
  assert.deepEqual([[plan({ gc: 1 }), 1], [plan({ yose: 0 }), -2], [plan({ glacier: 11 }), 10], [plan({ paris: 3, la: 4 }), 0]].map(([p, n]) => [p.days.length - 36 - n, (p.added || 0) - n]), Array(4).fill([0, 0]));
  assert.equal(plan({ la: 0 }, { originPlay: true }).days[0].stay, 'la', 'the day at the start is a wish of its own');
  assert.equal(at(plan({ la: 3 }, { originPlay: true }), 'la'), 3);
  // A stop seen on the way takes the night too: its day becomes two, with the whole days between them.
  const coast = stays => live.buildItinerary({ ...base, selectedIds: ['sb', 'bigsur', 'sf', 'yose'], stays }), day = coast().days.find(d => d.legs.length > 1), mid = day.legs[0].to;
  const cut = coast({ [mid]: 1 }), i = cut.days.findIndex(d => d.stay === mid);
  assert.equal(cut.days.length, coast().days.length + 2);
  assert.deepEqual([cut.days[i - 1].legs.at(-1).to, cut.days[i + 1].legs[0].from], [mid, mid]);
  for (const k of ['miles', 'driveHours']) assert.ok(Math.abs(cut.days.reduce((s, d) => s + d[k], 0) - coast().days.reduce((s, d) => s + d[k], 0)) < 1e-9, k);
  // Where the free day was the only time to see a stop, it is seen in the morning before the drive once that day is taken away.
  const tours = live.TOURS.flatMap(x => live.wholeTrip({ ...base, origin: x.origin, end: x.end || '', tour: x.id, startDate: '', restDays: 2 }, x.stops).days.map((d, k, all) => [x, d, all[k - 1], all[k + 1]]));
  const only = tours.filter(([, d, before, next]) => d.owed && before && !before.stay && next?.legs.length).slice(0, 12);
  assert.ok(only.length > 3);
  for (const [x, d] of only) {
    const p = live.buildItinerary({ ...base, origin: x.origin, end: x.end || '', tour: x.id, startDate: '', restDays: 2, selectedIds: x.stops, dayStops: 4, stays: { [d.stay]: 0 } });
    assert.equal(at(p, d.stay), 0, `${x.id} ${d.stay}`);
    const k = p.days.findIndex(y => y.legs.at(-1)?.to === d.stay && y.legs.at(-1).part === y.legs.at(-1).parts), c = live.clock(p, base);
    assert.ok(c.days[k].stays.at(-1) > 0 || c.days[k + 1].morning === d.stay, `${x.id} ${d.stay} is seen all the same`);
  }
  // The planner picks stops for the days asked for and never counts these.
  const ask = { ...base, startDate: '', radius: 300, widest: 1000, days: 10 };
  assert.deepEqual(live.planTrip({ ...ask, stays: { sf: 9 } }), live.planTrip(ask));
});

test('spare days go where there is most to see, not to whichever stop comes first', () => {
  const core = createCore({ ...D, STAYS: JSON.parse(read('data/stays.json')), VISIT_HOURS: hours, ZONES: zones });
  const plan = (ids, days, extra) => core.buildItinerary({ origin: ids[0], end: ids[0], selectedIds: ids, days, idealHours: 6.5, limitHours: 7, departHour: 9, today: '2027-09-07', startDate: '2027-09-07', ...extra });
  const free = r => r.days.filter(d => d.stay).map(d => d.stay);
  const west = ['la', 'seq', 'yose', 'sf', 'redwood', 'craterlake', 'portland', 'olympic', 'glacier', 'yellowstone', 'grandteton', 'slc', 'arches', 'capitolreef', 'bryce', 'zion', 'gc', 'lv'];
  for (const reverse of [false, true]) { // the way round changes nothing about how much there is to see
    const r = plan(west, 21, { reverse });
    assert.equal(r.days.length, 21);
    assert.deepEqual(free(r), ['yellowstone']);
  }
  // a day the plan already gave a stop counts: nobody gets a second one while others with as much room have none
  const china = ['beijing', 'datong', 'pingyao', 'xian', 'jiuzhaigou', 'chengdu', 'leshan', 'chongqing', 'zhangjiajie', 'guilin', 'huangshan', 'hangzhou', 'suzhou', 'nanjing', 'taishan'];
  for (const idealHours of [4, 5]) {
    const got = free(plan(china, 24, { idealHours, startDate: '2027-09-02' }));
    assert.ok(got.length >= 6 && new Set(got).size === got.length, got.join(' '));
  }
});

test('a road driven the other way is named the other way', () => {
  for (const [there, back] of [
    ['SR-60 E ➔ I-15 N (推薦走 60 號接 I-15)', 'I-15 S ➔ SR-60 W'], ['US-101 N (文圖拉海岸)', 'US-101 S (文圖拉海岸)'],
    ['I-10 E (Casa Grande ➔ 土桑)', 'I-10 W (土桑 ➔ Casa Grande)'], ['M1 → A1(M) N', 'A1(M) S → M1'], ['Mex 180D Cuota W', 'Mex 180D Cuota E'],
    ['W Gates Pass / Kinney Rd (土桑 ➔ 仙人掌國家公園)', 'W Gates Pass / Kinney Rd (仙人掌國家公園 ➔ 土桑)']
  ]) assert.equal(core.reverseHwy(there), back);
  for (const c of Object.values(D.HWY_CORRIDORS)) assert.doesNotMatch(core.reverseHwy(c.hwy), /undefined|➔\s*$|^\s*➔/, c.hwy);
  // turned round, its English loses the same remarks and nothing else
  const english = readEnglish(read('data/english.txt'));
  for (const c of Object.values(D.HWY_CORRIDORS)) {
    const en = english.get(c.hwy) || c.hwy, back = core.reverseHwy(c.hwy, en);
    assert.doesNotMatch(back, /undefined|[\u3400-\u9fff]|➔\s*$|^\s*➔/, c.hwy);
    assert.equal(/\(/.test(back), /[(（]/.test(core.reverseHwy(c.hwy)), c.hwy);
  }
  assert.equal(core.reverseHwy('I-5 S (南橘郡/海岸線)', 'I-5 S (South Orange County/coast)'), 'I-5 N (South Orange County/coast)');
  assert.equal(core.reverseHwy('台 21 新中橫 / 國道 3 號南下', 'Highway 21 / National Freeway 3 south'), 'Highway 21 / National Freeway 3 north');
});

test('sunrise, sunset and time zones are right to a few minutes', () => {
  const at = (id, y, m, d, rise) => timed.sunTime(id, Date.UTC(y, m - 1, d), rise);
  for (const [got, want] of [[at('la', 2026, 6, 21, false), 20 + 8 / 60], [at('la', 2026, 12, 21, false), 16 + 48 / 60], [at('london', 2026, 6, 21, true), 4 + 43 / 60], [at('sydney', 2026, 12, 21, false), 20 + 5 / 60]]) {
    assert.ok(Math.abs(got - want) < 0.1, `${got} ${want}`);
  }
  assert.deepEqual(Object.keys(zones).sort(), P.map(p => p.id).sort());
  for (const id of ['ac', 'hb', 'gc', 'phx']) assert.equal(zones[id], 'America/Phoenix'); // the canyon tours run on Arizona time
  for (const id of Object.keys(hours)) assert.ok(D.POIS[id], id);
});

test('the clock finds closed gates and rush hours, and a new order can fix them', () => {
  // A plan made without knowing any opening hours, looked at by one that does.
  const blind = createCore({ ...D, ZONES: zones });
  const opts = { ...west, today: '2026-12-23', departHour: 13 }, plain = blind.buildItinerary(opts), back = blind.buildItinerary({ ...opts, reverse: true });
  const a = timed.clock(plain, opts), b = timed.clock(back, opts);
  assert.ok(a.issues.some(x => x.kind === 'late' && x.id === 'mv'), 'Monument Valley is closed by evening');
  assert.notEqual(a.score, b.score, 'one way round is smoother than the other');
  const better = timed.retime(opts);
  assert.ok(timed.clock(better, opts).score < Math.min(a.score, b.score));
  assert.deepEqual([...better.route].sort(), [...plain.route].sort());
  assert.ok(!timed.clock(timed.buildItinerary(opts), opts).issues.some(x => x.kind === 'late'), 'a plan that knows the hours leaves the shut stop for the morning');
  // 2027-01-03 is a Sunday: no weekday rush, but the drive home from Las Vegas jams
  const vegas = { origin: 'la', selectedIds: ['la', 'lv'], idealHours: 6, limitHours: 9, departHour: 11, startDate: '2027-01-02' };
  const kinds = timed.clock(core.buildItinerary(vegas), vegas).issues.map(x => x.kind);
  assert.deepEqual(kinds, ['jam']);
});

test('days hold the visits as well as the driving, and every stop is seen once', () => {
  const timed = createCore({ ...D, ZONES: zones, VISIT_HOURS: hours, STAYS: JSON.parse(read('data/stays.json')) });
  const check = (opts, name) => {
    const plan = timed.buildItinerary(opts), c = timed.clock(plan, opts), seen = [];
    const room = Math.min(opts.idealHours + 4, 22 - opts.departHour);
    plan.days.forEach((d, i) => {
      const r = c.days[i], where = `${name} day ${i + 1}`;
      if (d.owed) seen.push(d.stay);
      if (r.morning) seen.push(r.morning);
      d.legs.forEach((l, k) => { if (r.stays[k]) seen.push(l.to); });
      // Only a day of one long stretch may run late: it cannot be made shorter.
      if (d.legs.length > 1) {
        const hours = d.legs.reduce((s, l, k) => s + l.hours + (k < d.legs.length - 1 ? timed.planStay(l.to) : 0), 0) + (r.morning ? timed.planStay(r.morning) : 0);
        assert.ok(hours <= room + 0.01, `${where}: ${hours.toFixed(1)} hours`);
        assert.ok(d.driveHours <= Math.max(opts.idealHours, opts.limitHours) + 0.01, where);
      }
    });
    assert.deepEqual([...new Set(seen)].sort(), [...new Set(plan.route.slice(1, -1))].sort(), name);
    assert.equal(seen.length, new Set(seen).size, `${name}: seen once`);
    return plan;
  };
  for (const r of D.REGION_PRESETS) {
    const ids = [...new Set([r.origin, ...timed.presetStops(r)])];
    if (ids.length > 60) continue;
    for (const startDate of ['2027-01-05', '2027-07-06']) {
      const opts = { origin: r.origin, selectedIds: ids, idealHours: 6.5, limitHours: 9, departHour: 9, startDate }, n = check(opts, r.id).days.length;
      if (ids.length < 20) for (const more of [1, 4]) assert.equal(check({ ...opts, days: n + more, rest: false }, `${r.id}+${more}`).days.length <= n + more, true);
    }
  }
  // Four Corners country in winter: the Grand Canyon is reached at dusk, so it is seen the next morning.
  const opts = { origin: 'phx', selectedIds: ['phx', 'sedona', 'gc', 'mv', 'fourcorners'], idealHours: 6.5, limitHours: 9, departHour: 9, startDate: '2027-01-05' };
  const plan = check(opts, 'winter'), c = timed.clock(plan, opts);
  assert.equal(plan.days[1].morning, 'gc');
  assert.equal(c.days[0].tomorrow, 'late');
  assert.ok(c.days.every(d => d.stops.every(at => at < 20)));
});

test('fees and passes name a source for every stop', () => {
  const S = JSON.parse(read('data/passes.json'));
  assert.match(S.checked, /^\d{4}-\d\d-\d\d$/);
  for (const [id, p] of Object.entries(S.stops)) {
    assert.ok(D.POIS[id], id);
    if (p.checked) assert.ok(/^20\d\d-\d\d-\d\d$/.test(p.checked) && p.checked > S.checked, `${id} ${p.checked}`);
    const open = { wulong: 'http://cqwl.gov.cn/', guiyang: 'http://gz.people.com.cn/' }[id]; // these two have no secure address
    assert.ok(p.url.startsWith(open || 'https://'), id);
    if (p.atb) assert.ok(['yes', 'no', 'part', 'free', 'unknown'].includes(p.atb), id);
    if (core.countryOf(D.POIS[id]) !== 'US') assert.ok(!p.atb, `${id} is not in the U.S.`);
    for (const k of p.passes || []) assert.ok(S.passes[k], `${id} ${k}`);
  }
  for (const [k, p] of Object.entries(S.passes)) assert.ok(p.name && p.price && p.covers && /^https:/.test(p.url), k);
  // the eleven parks with a surcharge for visitors from abroad (Sequoia and Kings Canyon count as one)
  assert.deepEqual(Object.keys(S.stops).filter(id => S.stops[id].nonresident).sort(),
    ['acadia', 'bryce', 'everglades', 'gc', 'glacier', 'grandteton', 'kings', 'rmnp', 'seq', 'yellowstone', 'yose', 'zion']);
});

test('road lines: real roads between stops, and estimates only where the road map ends', () => {
  const { roadBetween, legInfo, straightMiles } = core;
  // published driving distances, within 7 %
  for (const [a, b, miles] of [['la', 'lv', 270], ['la', 'phx', 373], ['nyc', 'boston', 215], ['denver', 'slc', 520], ['tokyo', 'kyoto', 283]]) {
    assert.ok(Math.abs(legInfo(a, b).miles / miles - 1) < 0.07, `${a}-${b} is ${legInfo(a, b).miles}, expected ${miles}`);
    assert.equal(legInfo(a, b).miles, legInfo(b, a).miles);
  }
  assert.deepEqual(roadBetween('miami', 'nyc').names, ['I-95']);
  const ids = Object.keys(D.POIS);
  let known = 0, all = 0;
  for (const a of ids.filter((_, i) => i % 4 === 0)) for (const b of ids) {
    if (a === b || core.seaLegType(a, b)) { if (a !== b) assert.equal(roadBetween(a, b), null); continue; }
    all++;
    const road = roadBetween(a, b);
    if (!road) continue;
    known++;
    const pts = road.pts(), at = ([lat, lon]) => ({ lat, lon });
    assert.ok(straightMiles(at(pts[0]), D.POIS[a]) < 0.2 && straightMiles(at(pts.at(-1)), D.POIS[b]) < 0.2, `${a}-${b} ends elsewhere`);
    assert.ok(road.miles >= straightMiles(D.POIS[a], D.POIS[b]) * 0.98, `${a}-${b} is shorter than a straight line`);
    assert.ok(road.names.length <= 4);
  }
  assert.ok(known / all > 0.9, `only ${known} of ${all} pairs follow roads`);
  // every preset corridor still has its own names and line
  for (const [key, c] of Object.entries(D.HWY_CORRIDORS)) {
    const [a, b] = key.split('|');
    assert.equal(core.corridor(a, b).hwy, c.hwy);
    assert.ok(core.roadPath(a, b).length >= 2);
  }
});

test('roads in China, Japan, Korea and Taiwan carry the time they take, and stay in the country of the drive', () => {
  const LANDS = ['CN', 'HK', 'MO', 'JP', 'KR', 'TW'], { roads, timed, corridors } = D.ROAD_LINES, east = JSON.parse(read('data/east_roads.json'));
  assert.equal(D.ROAD_LINES.gaps - timed, east.roads.length);
  assert.match(east.source, /OpenStreetMap.*ODbL/);
  assert.match(east.checked, /^\d{4}-\d\d-\d\d$/);
  // the quickest roads in the tool's table are driven at 100 km/h; both figures are rounded
  const tooQuick = (miles, minutes) => (miles - 0.051) * 1.609344 * 0.6 > +minutes + (minutes < 10 ? 0.051 : 0.51);
  for (const row of east.roads) {
    const [a, b, miles, minutes, land, name, line, ...rest] = row.split(' '), where = row.slice(0, 60);
    assert.ok(a !== b && line && !rest.length && LANDS.includes(land), where);
    assert.match(name, /^(-|CA|[A-Z]{1,2}\d+[A-Z]?\d*|(JP|KR|TW):[A-Z]{0,2}\d+[甲乙丙丁線]*)$/u, where); // CA is the Tokyo Bay Aqua-Line
    assert.ok(!tooQuick(miles, minutes), `${where} ${(miles / minutes * 60).toFixed(0)} mph`);
  }
  for (const v of Object.values(east.corridors)) { const [miles, line, minutes] = v.split(' '); assert.ok(line.length > 8 && !tooQuick(miles, minutes) && miles / minutes * 60 > 12, v.slice(0, 20)); }
  // neighbours are joined by these roads, at a speed a car can do there, without leaving the country
  const own = P.filter(p => LANDS.includes(core.countryOf(p)) && p.type !== 'port');
  let legs = 0, wide = 0;
  for (const a of own) {
    const near = own.filter(b => b !== a && !core.seaLegType(a.id, b.id)).sort((x, y) => core.straightMiles(a, x) - core.straightMiles(a, y)).slice(0, 5);
    for (const b of near) {
      const road = core.roadBetween(a.id, b.id), leg = core.legInfo(a.id, b.id), both = [a, b].map(core.countryOf);
      legs++;
      assert.ok(road, `${a.id}-${b.id} has no road`);
      assert.equal(leg.hours, road.hours);
      assert.ok(leg.miles / leg.hours > 8, `${a.id}-${b.id} ${(leg.miles / leg.hours).toFixed(0)} mph`);
      // before planWithin looks at the roads it takes a leg to last this long at least
      assert.ok(leg.hours >= (0.9 * core.straightMiles(a, b) - 10) / 75, `${a.id}-${b.id} ${leg.hours} h`);
      for (const c of core.landsBetween(a.id, b.id)) assert.ok(both.includes(c) || c === 'MO' && both.includes('HK'), `${a.id}-${b.id} goes through ${c}`);
      if (leg.miles > 3 * core.straightMiles(a, b)) wide++;
    }
  }
  assert.ok(legs > 1500 && wide / legs < 0.04, `${wide} of ${legs} ways are three times the straight line`);
  // published times: Sapporo's tourist office (4 h 20), Xinhua on the Ya'an-Kangding motorway (3.5 h), Rome2rio (2 h 16), Tripool (2 to 2.5 h)
  for (const [a, b, hours] of [['sapporo', 'hakodate', 4.33], ['chengdu', 'kangding', 3.5], ['seoul', 'sokcho', 2.27], ['chiayi', 'alishan', 2.25]]) {
    const h = core.legInfo(a, b).hours;
    assert.ok(Math.abs(h / hours - 1) < 0.25, `${a}-${b} ${h.toFixed(1)} h, published ${hours}`);
  }
  // no long way round for a few minutes: each of these once went 35 to 160 miles further, over roads that many drives share
  for (const [a, b, most] of [['matsumoto', 'tateyama', 105], ['fukuoka', 'izumo', 235], ['iseshima', 'shirahama', 140], ['danba', 'jiuzhaigou', 360], ['beijing', 'xian', 675]]) {
    assert.ok(core.legInfo(a, b).miles < most, `${a}-${b} ${core.legInfo(a, b).miles} mi`);
  }
  // but none through the gorge of Taroko, which opens five times a day only
  for (const [a, b] of [['taroko', 'sunmoonlake'], ['taroko', 'wulingfarm'], ['taroko', 'taichung']]) {
    assert.ok(!core.roadPath(a, b).some(([lat, lon]) => lat > 24.1 && lat < 24.25 && lon > 121.48 && lon < 121.58), `${a}-${b}`);
  }
  // where the car takes a ship instead of a very long way round
  for (const [a, b] of [['dalian', 'yantai'], ['beppu', 'uwajima'], ['kunisaki', 'matsuyama'], ['zhanjiang', 'haikou']]) assert.equal(core.seaLegType(a, b), 'ferry', `${a}-${b}`);
});

test('park roads: dates, names and lines hold together', () => {
  const G = JSON.parse(read('data/parks.json')).parks, R = JSON.parse(read('data/park_roads.json'));
  assert.deepEqual(Object.keys(R.parks).sort(), Object.keys(G).sort());
  const day = s => Date.parse(s), winter = { from: '11-15', to: '05-31' };
  assert.equal(core.roadSpan(winter, day('2027-01-10')).shut, true);
  assert.equal(core.roadSpan(winter, day('2027-07-10')).shut, false);
  assert.equal(core.roadSpan(winter, day('2027-07-10')).from, day('2027-11-15'));
  assert.equal(core.roadSpan({ from: '03-01', to: '06-30', year: 2027 }, day('2028-04-01')).shut, false);
  for (const [id, g] of Object.entries(R.parks)) {
    const box = [...G[id].entrances, ...G[id].viewpoints], near = ([lat, lon]) => box.some(p => Math.abs(p.lat - lat) < 0.7 && Math.abs(p.lon - lon) < 1);
    for (const r of g.roads) {
      assert.match(r.from, /^\d\d-\d\d$/); assert.match(r.to, /^\d\d-\d\d$/);
      assert.ok(!Number.isNaN(day(`2027-${r.from}`)) && !Number.isNaN(day(`2027-${r.to}`)), `${id} ${r.name}`);
      assert.ok(['shut', 'limited'].includes(r.kind) && r.how && /^https:/.test(r.url), `${id} ${r.name}`);
      for (const l of r.line || []) assert.ok(core.decodeLine(l).every(near), `${id} ${r.name} is far from the park`);
      if (r.open) assert.equal(r.kind, 'shut', `${id} ${r.name}`); // it is shown as closed until further notice
      if (r.guess) assert.ok(!r.fixed && !r.open, `${id} ${r.name}`);
      if (r.through) assert.ok(r.line?.length, `${id} ${r.name}`);
    }
    if (g.gate) assert.ok(G[id].entrances.some(e => e.name === g.gate.name), `${id} ${g.gate.name}`);
    if (g.drive) {
      assert.ok(g.drive.stops.length && g.drive.stops.every(n => G[id].viewpoints.some(v => v.name === n)), id);
      assert.ok(g.drive.line?.length && g.drive.line.every(l => core.decodeLine(l).every(near)), `${id} drive`);
    }
  }
  // the year is the one a closure starts in
  const titus = R.parks.dv.roads.find(r => r.name.includes('Titus'));
  assert.deepEqual(['2027-01-15', '2027-07-15', '2027-12-15'].map(d => core.roadSpan(titus, day(d)).shut), [true, false, false]);
  // map() hands over an index as well, which must not change the scale
  assert.deepEqual([R.parks.glacier.drive.line[0]].map(core.decodeLine)[0], core.decodeLine(R.parks.glacier.drive.line[0]));
  const sun = R.parks.glacier.roads.find(r => r.name.endsWith('Going-to-the-Sun Road'));
  assert.ok(sun.line.some(l => core.followsRoad('glacier', 'waterton', core.decodeLine(l))));
  assert.ok(!sun.line.some(l => core.followsRoad('la', 'lv', core.decodeLine(l))));
});

const day = s => Date.parse(s), shutOn = d => D.WINTER.roads.flatMap((r, i) => core.roadSpan(r, day(d)).shut ? [i] : []);
const during = (d, make) => { core.season(d ? shutOn(d) : []); try { return make(); } finally { core.season([]); } };
const roadNames = list => (list || []).map(i => D.WINTER.roads[i].name.match(/[A-Z][^\u2e80-\u9fff\uff00-\uffef]*$/)[0]);

test('mountain roads that are shut in winter have dates, a source and a line, and the drives that follow them are known', () => {
  const W = JSON.parse(read('data/winter_roads.json'));
  assert.match(W.checked, /^\d{4}-\d\d-\d\d$/);
  for (const r of W.roads) {
    assert.ok(/^\d\d-\d\d$/.test(r.from) && /^\d\d-\d\d$/.test(r.to) && !Number.isNaN(day(`2027-${r.from}`)) && !Number.isNaN(day(`2027-${r.to}`)), r.name);
    assert.ok(r.stretch && r.title && /^https:/.test(r.url) && r.line.length, r.name);
    const south = r.name.includes('Agua Negra'); // its winter is the other half of the year
    if (!r.year) assert.deepEqual(['2027-01-20', '2027-07-20'].map(d => core.roadSpan(r, day(d)).shut), [!south, south], r.name);
    // the lines pass the points they were drawn through; only the Duku's fifth, on the pass above its tunnel, lies off the road
    const line = r.line.flatMap(l => core.decodeLine(l)).map(([lat, lon]) => ({ lat, lon }));
    assert.ok(r.via.filter(([lat, lon]) => Math.min(...line.map(p => core.straightMiles({ lat, lon }, p))) > 3).length <= (r.ref === 'G217' ? 1 : 0), r.name);
    assert.match(r.name, /^[\u2e80-\u9fff].*[A-Z][^\u2e80-\u9fff\uff00-\uffef]+$/); // a Chinese name, then one for the other languages
  }
  const on = (a, b) => roadNames(core.roadBetween(a, b).over);
  for (const [a, b, ...names] of [['kusatsu', 'nagano', 'Route 292, Shiga-Kusatsu Highway'], ['nikko', 'oze', 'Route 120, Konsei Pass'], ['bayanbulak', 'kuqa', 'Duku Highway (G217)'], ['yose', 'dv', 'Tioga Road (CA-120)'],
    ['aspen', 'denver', 'Independence Pass (CO-82)'], ['interlaken', 'milan', 'Susten Pass'], ['tokyo', 'kyoto'], ['nikko', 'tokyo'], ['urumqi', 'turpan'], ['narati', 'urumqi'], ['la', 'lv'], ['zurich', 'milan']]) {
    assert.deepEqual(on(a, b), names, `${a} ${b}`);
    assert.deepEqual(on(b, a), names, `${b} ${a}`);
  }
});

test('the ways round are true to their roads, and every drive over a shut road takes one or says there is none', () => {
  assert.match(WAYS.checked, /^\d{4}-\d\d-\d\d$/);
  for (const w of WAYS.ways) {
    const [a, b, miles, minutes, , , line] = w.row.split(' '), usual = D.POIS[b] && core.roadBetween(a, b);
    const pts = core.decodeLine(line).map(([lat, lon]) => ({ lat: lat * 10, lon: lon * 10 })), long = pts.reduce((sum, p, i) => i ? sum + core.straightMiles(pts[i - 1], p) : 0, 0);
    assert.ok(long < miles * 1.03 && long > miles * 0.6, `${a} ${b}: ${long} of ${miles}`);
    assert.ok(miles / minutes * 60 > 15 && miles / minutes * 60 < 75, `${a} ${b}`);
    if (!usual) continue;
    // It is only taken while the usual road is shut, and never runs over a road shut at the same time.
    assert.ok(usual.over.some(i => w.instead.includes(D.WINTER.roads[i].name)), `${a} ${b}`);
    for (const [end, id] of [[pts[0], a], [pts.at(-1), b]]) assert.ok(w.at?.[id] || core.straightMiles(end, D.POIS[id]) < 8, `${a} ${b} ${id}`);
  }
  const pairs = WAYS.ways.map(w => w.row.split(' ', 2)).filter(([, b]) => D.POIS[b]);
  for (const date of ['2027-01-15', '2027-04-25', '2027-05-25', '2027-07-20', '2027-10-28', '2027-11-20']) {
    const shut = shutOn(date), usual = new Map(pairs.map(([a, b]) => [`${a}|${b}`, core.roadBetween(a, b)]));
    during(date, () => {
      for (const [a, b] of pairs) {
        const r = core.roadBetween(a, b), was = usual.get(`${a}|${b}`), key = `${date} ${a} ${b}`;
        if (!was.over.some(i => shut.includes(i))) { assert.equal(r.miles, was.miles, key); continue; }
        if (b === 'manali' && r.blocked) continue; // see below
        assert.ok(r.round && !r.blocked && !r.over.some(i => shut.includes(i)), key);
        assert.ok(Math.abs(r.miles - was.miles - r.round.miles) < 0.01 && r.round.shut.length, key);
        assert.deepEqual([core.roadBetween(b, a).miles, core.roadBetween(b, a).round], [r.miles, r.round], key);
      }
    });
  }
  // No road leads to Leh in winter but the one through Kashmir, which no trip may take, and none at any time through Tibet.
  for (const a of ['manali', 'delhi', 'amritsar']) during('2027-01-15', () => assert.ok(core.roadBetween(a, 'leh').blocked.length, a));
  assert.ok(!core.roadBetween('leh', 'kathmandu').lands.some(([code]) => code === 'CN'));
});

test('a trip with a date avoids the roads that are shut then, and counts the way round', () => {
  const drive = (startDate, more) => core.buildItinerary({ origin: 'reno', end: 'dv', selectedIds: ['reno', 'yose', 'dv'], idealHours: 6, limitHours: 9, startDate, days: 5, ...more });
  const legs = p => p.days.flatMap(d => d.legs), sum = p => p.days.reduce((n, d) => n + d.miles, 0), has = (l, name) => roadNames([...(l.over || []), ...(l.round?.shut || [])]).some(n => n.includes(name));
  const [winter, summer, any] = ['2027-01-15', '2027-07-15', ''].map(d => drive(d));
  for (const p of [winter, summer, any]) assert.deepEqual(p.route, ['reno', 'yose', 'dv']);
  assert.deepEqual([any.shut, summer.shut.filter(i => D.WINTER.roads[i].name.includes('Tioga'))], [[], []]);
  assert.ok(legs(winter).length && legs(winter).every(l => has(l, 'Tioga') && l.round.miles > 50 && l.round.hours > 0.5 && !l.over.length));
  assert.ok(legs(summer).every(l => has(l, 'Tioga') && !l.round));
  assert.equal(sum(summer), sum(any));
  assert.ok(sum(winter) > sum(any) + 150, `${sum(winter)} ${sum(any)}`);
  assert.equal(core.roadBetween('yose', 'dv').round, undefined, 'the season of one trip does not stay for the next');
  // A trip that sets out while a road is still open and meets it on a day it is shut goes round it as well.
  const late = drive('2027-10-10', { origin: 'la', end: 'dv', selectedIds: ['la', 'sf', 'yose', 'dv'], limitHours: 7, days: 9 });
  for (const [k, d] of late.days.entries()) for (const l of d.legs) assert.ok(!l.over?.some(i => core.roadSpan(D.WINTER.roads[i], day('2027-10-10') + k * 864e5).shut), l.to);
  // The planner picks no stop whose own road is shut, unless it is asked for by name; and what it picks, it drives by open roads.
  for (const [origin, date, days] of [['denver', '2027-01-15', 8], ['munich', '2027-01-15', 7], ['yellowstone', '2027-05-01', 9], ['sf', '2027-02-01', 10], ['urumqi', '2027-01-10', 9]]) {
    const plan = core.planTrip({ origin, days, startDate: date, idealHours: 6, limitHours: 9, radius: 900, safetyWeight: 60, mixPct: 50 });
    assert.ok(plan.route.length > 2 && !plan.route.includes('grossglockner'), origin);
    for (const [k, d] of plan.days.entries()) for (const l of d.legs) assert.ok(!l.blocked && !l.over?.some(i => core.roadSpan(D.WINTER.roads[i], day(date) + k * 864e5).shut), `${origin} ${l.from} ${l.to}`);
  }
});

const UNI = JSON.parse(read('data/universities.json'));
const withUnis = addCampuses({ ...D, POIS: { ...D.POIS }, ZONES: {} }, UNI);
const uni = new Function(read('src/core.js') + ';return createCore')()(withUnis);

test('universities: both rankings are complete and every entry is usable', () => {
  const all = Object.entries(UNI.list), ranked = k => all.filter(([, u]) => u[k]);
  assert.equal(ranked('qs').length, 200);
  assert.equal(ranked('us').length, 108); // the last place is shared
  // a place shared by n universities leaves the next n - 1 places empty
  for (const k of ['qs', 'us']) {
    const places = ranked(k).map(([, u]) => u[k]).sort((a, b) => a - b);
    // both copies of the QS table read 97, 97, 98, 98, 100: from there on its numbers run one behind
    places.forEach((n, i) => assert.ok(i && places[i - 1] === n || n === i + 1 || k === 'qs' && n >= 98 && n === i, `${k} ${n}`));
  }
  assert.match(UNI.checked, /^\d{4}-\d\d-\d\d$/);
  for (const [id, u] of all) {
    assert.ok(uni.continentOf(u) && Math.abs(u.lat) < 70 && Math.abs(u.lon) <= 180, id);
    assert.match(u.name, /^[^A-Za-z]*\p{Script=Han}/u, id);
    assert.ok(u.name.endsWith(u.latin) && u.why && u.town && /^https?:/.test(u.url), id);
    assert.ok(u.sources.length && u.sources.every(s => s.title && /^https?:/.test(s.url)), id);
    assert.ok(!u.enter || ['open', 'id', 'book', 'limited'].includes(u.enter), id);
    assert.ok(!('safety' in u), `${id} must not carry a made-up safety score`);
    if (/^[A-Z]{2}$/.test(u.state)) assert.match(u.zone, /^(America|Pacific)\//, id);
    new Intl.DateTimeFormat('en', { timeZone: u.zone });
  }
});

test('universities change nothing for those who did not ask for them', () => {
  const opts = { days: 5, radius: 400, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50 };
  for (const states of [[], ['CA'], ['MA', 'NY'], ['EU-UK']]) assert.deepEqual(uni.poisInStates(states).map(p => p.id), core.poisInStates(states).map(p => p.id));
  for (const origin of ['la', 'nyc', 'london']) {
    const ids = c => JSON.stringify(c.planTrip({ ...opts, origin }));
    assert.equal(ids(uni), ids(core));
  }
});

test('a university is reached by road from the cities around it', () => {
  const id = name => Object.keys(UNI.list).find(k => UNI.list[k].latin === name);
  const mit = id('Massachusetts Institute of Technology'), harvard = id('Harvard University'), stanford = id('Stanford University');
  for (const [a, b, lo, hi] of [['boston', mit, 1, 12], [mit, harvard, 0.5, 12], ['sf', stanford, 25, 55], ['la', stanford, 320, 420], [stanford, mit, 2900, 3500]]) {
    const road = uni.roadBetween(a, b);
    assert.ok(road && road.miles > lo && road.miles < hi, `${a} to ${b}: ${road?.miles}`);
    const line = road.pts(), near = (q, p) => Math.hypot(q[0] - p.lat, q[1] - p.lon) < 0.02;
    assert.ok(near(line[0], withUnis.POIS[a]) && near(line.at(-1), withUnis.POIS[b]), `${a} to ${b} must start and end at its stops`);
  }
  // joining universities leaves the roads between other stops alone
  assert.equal(uni.roadBetween('sf', 'la').miles, core.roadBetween('sf', 'la').miles);
  const leg = uni.seaLegType;
  assert.ok(!leg(id("Queen's University Belfast"), id('Trinity College Dublin')), 'one island');
  assert.ok(leg('london', id('Trinity College Dublin')), 'across the Irish Sea');
  assert.ok(!leg('auckland', id('University of Auckland')), 'same city');
});

const CRUISE = JSON.parse(read('data/cruise.json'));
const CALLS = JSON.parse(read('data/cruise_calls.json'));
const withPorts = addPorts({ ...D, POIS: { ...D.POIS }, ZONES: {} }, CRUISE, JSON.parse(read('data/port_roads.json')), CALLS, JSON.parse(read('data/road_times.json')));
const sea = new Function(read('src/core.js') + ';return createCore')()(withPorts);
const SAY = text.STRINGS, isDay = (s, checked = CRUISE.checked) => /^20\d\d-\d\d-\d\d$/.test(s) && s <= checked, isLink = x => /^https:\/\/\S+$/.test(x.url) && x.title;

test('cruise ports: every cruise names where it goes, when, for how long and who sails it, with a page', () => {
  const ports = Object.entries(CRUISE.ports);
  assert.ok(ports.length >= 45, `only ${ports.length} ports`);
  assert.ok(isDay(CRUISE.checked) && [...ports.map(([, p]) => p), ...Object.values(CRUISE.lines)].every(x => !x.checked || x.checked > CRUISE.checked), 'a date of its own only where it is later');
  for (const [key, port] of ports) {
    const id = `port_${key}`, p = withPorts.POIS[id], near = withPorts.POIS[p.near];
    assert.equal(p.type, 'port', id);
    assert.match(p.name, /^[^A-Za-z]*\p{Script=Han}/u, id);
    assert.ok(p.name.endsWith(port.latin) && isLink({ url: port.url, title: port.latin }), id);
    assert.ok(near && near.type !== 'port' && near.type !== 'campus' && sea.straightMiles(p, near) < 100, `${id} is ${sea.straightMiles(p, near)} miles from ${p.near}`);
    assert.ok(!('safety' in p), `${id} must not carry a made-up safety score`);
    assert.ok(port.terminals.length && port.terminals.every(x => x.name && sea.straightMiles(p, x) < 15), `${id}: terminals`);
    assert.ok(port.season.length && port.season.every(m => m >= 1 && m <= 12), `${id}: season`);
    assert.ok(port.schedule ? isLink(port.schedule) : port.schedule_none, `${id}: schedule`);
    assert.ok(port.parking ? isLink(port.parking) && port.parking.text : port.parking_none, `${id}: parking`);
    assert.ok(port.sources.length && port.sources.every(isLink), `${id}: sources`);
    assert.ok(port.trips.length >= 1 && port.trips.length <= 8, `${id}: trips`);
    for (const x of port.trips) {
      const where = `${id} ${x.name}`;
      assert.ok(SAY[`cr_${x.region}`] && x.name && x.calls.length && isLink(x), where);
      assert.ok(x.nights[0] >= 1 && x.nights[0] <= x.nights[1] && x.months.every(m => m >= 1 && m <= 12), where);
      assert.ok(x.lines.length || x.others?.length, `${where}: who sails it`);
      for (const k of x.lines) assert.ok(CRUISE.lines[k], `${where}: ${k}`);
      if (x.price) assert.ok(x.price.from > 0 && /^[A-Z]{3}$/.test(x.price.cur) && SAY[`cabin_${x.price.cabin}`] && isDay(x.price.seen, port.checked) && isLink(x.price), `${where}: price`);
    }
  }
});

test('cruise lines: emergency numbers to dial, and each safety record with an official source', () => {
  const lines = Object.entries(CRUISE.lines);
  assert.ok(lines.length >= 22, `only ${lines.length} lines`);
  // every line opens from any port card; most also sail from one of the ports
  const sailed = new Set(Object.values(CRUISE.ports).flatMap(p => p.trips.flatMap(x => x.lines)));
  assert.ok(sailed.size >= 16, `only ${sailed.size} lines sail from the ports`);
  for (const [id, l] of lines) {
    assert.match(l.name.slice(0, -l.latin.length), /\p{Script=Han}/u, id);
    assert.ok(l.name.endsWith(l.latin) && l.group && SAY[`tier_${l.tier}`] && /^https:\/\//.test(l.url), id);
    assert.ok(l.regions.length && l.regions.every(r => SAY[`cr_${r}`]), `${id}: regions`);
    assert.ok(Array.isArray(l.emergency), `${id}: emergency`);
    for (const e of l.emergency) assert.ok(SAY[`crFor_${e.for}`] && /^\+?\d{3,16}$/.test(e.tel) && e.show && e.note && isLink(e), `${id}: ${e.show}`);
    for (const x of [...l.incidents, ...l.actions]) assert.ok(x.year >= 1990 && x.what && isLink(x), `${id}: ${x.what}`);
    for (const x of l.incidents) assert.ok(Number.isInteger(x.deaths) && x.ship, `${id}: ${x.what}`);
    for (const x of l.vsp || []) assert.ok(Number.isInteger(x.score) && x.score <= 100 && isDay(x.date), `${id}: ${x.ship}`);
    assert.ok(l.sources.length && l.sources.every(isLink), `${id}: sources`);
    assert.ok(!('score' in l) && !('safety' in l), `${id} must not be given one safety score`);
  }
  assert.ok(isLink(CRUISE.vsp) && isDay(CRUISE.vsp.seen));
  assert.ok(lines.reduce((n, [, l]) => n + (l.vsp || []).length, 0) >= 100, 'sanitation scores');
  assert.equal(CRUISE.cvssa.quarters.length, 4);
  assert.ok(CRUISE.cvssa.quarters.every(q => /^20\d\dQ[1-4]$/.test(q.q) && isLink(q)));
});

test('Antarctica: every place and way there says what it is, by which rules and on whose word', () => {
  const { checked, sites, ways, rules } = JSON.parse(read('data/antarctica.json')), places = Object.entries(sites), day = s => isDay(s, checked);
  assert.ok(day(checked) && places.length >= 40, `${places.length} places`);
  for (const [id, s] of places) {
    assert.ok(/\p{Script=Han}/u.test(s.zh) && !/\p{Script=Han}/u.test(s.en) && SAY[`ice_${s.area}`] && s.what && s.rule, id);
    assert.ok(s.lat >= -90 && s.lat < -51 && Math.abs(s.lon) <= 180, `${id}: ${s.lat}, ${s.lon}`);
    assert.ok(s.sources.length && s.sources.every(isLink), `${id}: sources`);
    assert.ok(!withPorts.POIS[id], `${id} would be taken for a stop`);
  }
  assert.equal(new Set(places.map(([, s]) => s.zh)).size, places.length);
  const reached = new Set();
  for (const [id, w] of Object.entries(ways)) {
    assert.ok(['ship', 'both', 'fly', 'over'].includes(w.kind) && w.name && w.what && w.from.length && w.from.every(x => x.zh && x.en), id);
    const long = w.nights || w.days || w.hours;
    assert.ok(long[0] <= long[1] && (w.months || []).every(m => m >= 1 && m <= 12), `${id}: how long and when`);
    assert.ok(w.firms.length && w.firms.every(f => (f.name || CRUISE.lines[f.line]) && /^https:/.test(f.url)) && w.sources.every(isLink), `${id}: firms`);
    for (const x of w.prices || []) assert.ok(x.what && x.from > 0 && /^[A-Z]{3}$/.test(x.cur) && day(x.seen) && /^https:/.test(x.url), `${id}: ${x.what}`);
    assert.ok(w.lines.length && w.lines.every(l => l.length > 1 && l.every(([lat, lon]) => lat >= -90 && lat <= 0 && Math.abs(lon) <= 360 && Number.isFinite(lat + lon))), `${id}: line`);
    for (const l of w.lines) for (let i = 1; i < l.length; i++) assert.ok(Math.abs(l[i][1] - l[i - 1][1]) < 180, `${id}: the line jumps round the world`);
    for (const k of w.sites) { assert.ok(sites[k], `${id}: ${k}`); reached.add(k); }
    // the voyage that can be put into a trip is one of its port's cruises
    if (w.trip) assert.ok(withPorts.CRUISE.ports[w.trip[0]].trips.some(x => x.name === w.trip[1]), `${id}: ${w.trip}`);
  }
  assert.ok(reached.size >= 40, `no way leads to ${places.map(([id]) => id).filter(id => !reached.has(id))}`);
  assert.deepEqual(rules.map(g => g.key), ['permit', 'season', 'ashore', 'health', 'rescue', 'record', 'numbers']);
  const list = rules.flatMap(g => g.list);
  for (const x of list) assert.ok(x.zh && (isLink(x) || !x.url && /沒有查到/.test(x.zh)) && (!x.tel || [x.tel].flat().every(n => /^\+\d{6,16}$/.test(n.replace(/[ ()-]/g, '')))), x.zh);
  assert.equal(list.filter(x => !x.url).length, 1, 'only for Taiwan is there no rule to point to');
  // The treaty leaves every claim open, and so does this.
  const words = JSON.stringify({ sites, ways, rules }).replaceAll(/"(url|title)":"[^"]*"/g, '');
  assert.doesNotMatch(words, /屬於(英國|阿根廷|智利|挪威|法國|澳洲|紐西蘭)|(英國|阿根廷|智利|澳洲|紐西蘭)的?(領土|屬地)/);
  for (const [i] of [...words.matchAll(/福克蘭/g)].map(m => [m.index])) assert.match(words.slice(i, i + 16), /馬爾維納斯/);
});

test('cruise ports change nothing for those who did not ask for them', () => {
  const opts = { days: 5, radius: 400, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50 };
  for (const states of [[], ['WA'], ['FL', 'GA'], ['EU-UK'], ['EA-JP']]) assert.deepEqual(sea.poisInStates(states).map(p => p.id), core.poisInStates(states).map(p => p.id));
  for (const origin of ['seattle', 'miami', 'london', 'sydney']) {
    const ids = c => JSON.stringify(c.planTrip({ ...opts, origin }));
    assert.equal(ids(sea), ids(core));
  }
});

test('a cruise port is reached by road, and a trip can start or end there', () => {
  // every port is on its nearest stop's side of the water; where the road map misses its road (Shanghai) the leg is estimated from the straight line
  const ports = Object.values(withPorts.POIS).filter(p => p.type === 'port');
  for (const p of ports) assert.ok(!sea.seaLegType(p.id, p.near), `${p.id} to ${p.near} by road`);
  const off = ports.filter(p => !sea.roadBetween(p.id, p.near)).map(p => p.id);
  assert.ok(off.length <= 2, `no road from ${off}`);
  for (const [a, b, lo, hi] of [['seattle', 'port_seattle', 0.3, 12], ['miami', 'port_miami', 0.3, 15], ['port_vancouver', 'seattle', 110, 170], ['houston', 'port_galveston', 45, 70], ['orlando', 'port_tampa', 70, 100], ['auckland', 'port_auckland', 0.3, 8], ['london', 'port_southampton', 60, 100], ['port_barcelona', 'barcelona', 0.3, 10]]) {
    const road = sea.roadBetween(a, b);
    assert.ok(road && road.miles > lo && road.miles < hi, `${a} to ${b}: ${road?.miles}`);
  }
  assert.equal(sea.roadBetween('seattle', 'sf').miles, core.roadBetween('seattle', 'sf').miles);
  const opts = { days: 4, radius: 300, idealHours: 6, limitHours: 9, safetyWeight: 60, mixPct: 50 };
  const from = sea.planTrip({ ...opts, origin: 'port_seattle' });
  assert.equal(from.route[0], 'port_seattle');
  // a loop comes back to the ship's port; no port is a stop on the way
  assert.ok(from.route.length > 2 && from.route.slice(1, -1).every(id => withPorts.POIS[id].type !== 'port') && from.route.at(-1) === 'port_seattle', JSON.stringify(from.route));
  const to = sea.buildItinerary({ ...opts, origin: 'seattle', end: 'port_vancouver', selectedIds: ['seattle', 'olympic', 'port_vancouver'], colorMode: 'day' });
  assert.equal(to.route.at(-1), 'port_vancouver');
  assert.ok(!sea.seaLegType('port_vancouver', 'seattle') && sea.seaLegType('port_sydney', 'auckland'));
});

test('where each cruise calls and ends: a place for every call, with its source', () => {
  assert.deepEqual(Object.keys(CALLS.sources).sort(), ['geonames.org', 'ports.marinelink.com', 'stop:/port:', 'wikidata.org']);
  const ours = src => withPorts.POIS[src.startsWith('stop:') ? src.slice(5) : `port_${src.slice(5)}`];
  for (const [src, [lat, lon]] of Object.entries(CALLS.places)) {
    assert.ok(/^https:\/\/www\.geonames\.org\/\d+$/.test(src) || /^https:\/\/www\.wikidata\.org\/entity\/Q\d+$/.test(src) || /^https:\/\/ports\.marinelink\.com\/ports\/port\/[a-z]+$/.test(src) || /^(stop|port):/.test(src) && ours(src), `${src}: no source`);
    assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180, src);
    if (/^(stop|port):/.test(src)) assert.ok(Math.abs(lat - ours(src).lat) < 1e-3 && Math.abs(lon - ours(src).lon) < 1e-3, src);
  }
  for (const [key, port] of Object.entries(CRUISE.ports)) for (const x of port.trips) {
    const id = `port_${key}`, trip = withPorts.CRUISE.ports[id].trips.find(y => y.name === x.name), where = `${id} ${x.name}`;
    assert.equal(trip.at.length, x.calls.length, where);
    // the next call is never more than half the world away: a name matched to a place of the same name elsewhere would be
    trip.at.reduce((prev, at) => { assert.ok(sea.straightMiles({ lat: prev[0], lon: prev[1] }, { lat: at[0], lon: at[1] }) < 6500, `${where}: ${at}`); return at; }, [withPorts.POIS[id].lat, withPorts.POIS[id].lon]);
    if (x.to) assert.ok(withPorts.POIS[x.to] && x.to !== id && withPorts.POIS[x.to].type !== 'campus' && !x.ends_at, `${where} ends at ${x.to}`);
    if (x.plan_nights) assert.ok(x.plan_nights[0] >= x.nights[0] && x.plan_nights[1] <= Math.max(x.nights[1], x.plan_nights[0]) && x.plan_note, where);
  }
  const oneWay = Object.values(CRUISE.ports).flatMap(p => p.trips).filter(x => /單程|→|至|往/.test(x.name));
  assert.ok(oneWay.every(x => x.to || x.ends_at || x.plan_nights || /來回/.test(x.name)), oneWay.filter(x => !x.to && !x.ends_at && !x.plan_nights && !/來回/.test(x.name)).map(x => x.name).join(', '));
});

test('a cruise in the trip: the drive stops at the port, a day for each night on board, and goes on where the ship comes in', () => {
  const trip = (id, name) => withPorts.CRUISE.ports[id].trips.find(x => x.name === name);
  const voyage = (id, name, nights) => { const x = trip(id, name); return { port: id, to: x.to || '', nights, at: x.at }; };
  const base = { idealHours: 6.5, limitHours: 9, colorMode: 'day', today: '2027-03-01', departHour: 9 };
  const nightsOf = p => p.days.filter(d => d.cruise?.night).length;
  const check = (p, v, where) => {
    const first = p.days.findIndex(d => d.cruise);
    assert.equal(first, p.voyage.firstNight, where);
    assert.equal(nightsOf(p), v.nights, where);
    assert.deepEqual(p.days.slice(first, first + v.nights).map(d => d.cruise.night), Array.from({ length: v.nights }, (_, i) => i + 1), where);
    const legs = p.days.flatMap(d => d.legs);
    // the car does not sail: no leg joins the two ports, and no port is passed on the way
    assert.ok(!legs.some(l => l.from === v.port && l.to === (v.to || v.port)), where);
    assert.ok(legs.every(l => withPorts.POIS[l.from].type !== 'port' || [v.port, v.to].includes(l.from)), where);
    // before the ship: every leg ends by the morning of boarding, at the port
    const before = p.days.slice(0, first + 1).flatMap(d => d.legs);
    if (before.length) assert.equal(before.at(-1).to, v.port, where);
    assert.ok(p.days[first].driveHours <= 2, `${where}: boarding day drives ${p.days[first].driveHours} h`);
    for (const d of p.days.slice(first + 1, first + v.nights)) assert.equal(d.legs.length, 0, where);
    const ashore = p.days[first + v.nights];
    if (ashore.legs.length) assert.ok(ashore.ashore === (v.to || v.port) && ashore.legs[0].from === (v.to || v.port), where);
    else assert.ok(ashore.cruise?.ashore && first + v.nights === p.days.length - 1, where);
    return p;
  };
  // a round trip: the port goes into the loop where it costs least, and the loop goes on from there
  const lb = voyage('port_longbeach', '墨西哥下加州短程', 4);
  const loop = check(sea.buildItinerary({ ...base, origin: 'la', selectedIds: ['sd', 'lv'], voyage: lb }), lb, 'loop');
  assert.deepEqual(loop.route.filter(id => id === 'port_longbeach').length, 2);
  assert.deepEqual([...new Set(loop.route)].sort(), ['la', 'lv', 'port_longbeach', 'sd']);
  assert.ok(loop.days[0].cruise && loop.days[0].legs.length === 1 && loop.days[0].legs[0].from === 'la', 'Long Beach is close: driven to on the morning of boarding');
  // one way: the drive before it ends at the first port and the drive after it starts at the second
  const north = voyage('port_vancouver', '阿拉斯加灣單程（往北）', 7);
  assert.equal(north.to, 'port_seward');
  const away = check(sea.buildItinerary({ ...base, origin: 'seattle', end: 'anchorage', selectedIds: ['olympic', 'denali'], voyage: north }), north, 'one way');
  assert.deepEqual(away.route, ['seattle', 'olympic', 'port_vancouver', 'port_seward', 'denali', 'anchorage']);
  // a drive over a border, or on a road we can only guess, is not left for the morning of boarding
  for (const d of [loop, away].map(p => p.days[p.voyage.firstNight])) for (const l of d.legs) assert.ok(!l.estimated && sea.countryOf(withPorts.POIS[l.from]) === sea.countryOf(withPorts.POIS[l.to]), JSON.stringify(l));
  assert.equal(away.days[away.voyage.firstNight].legs.length, 0, 'Olympic to Vancouver crosses into Canada');
  // the cruise first, or last
  const start = check(sea.buildItinerary({ ...base, origin: 'port_longbeach', selectedIds: ['sd', 'lv'], voyage: lb }), lb, 'first');
  assert.equal(start.days[0].cruise.night, 1);
  assert.equal(start.days[0].legs.length, 0);
  const last = check(sea.buildItinerary({ ...base, origin: 'lv', end: 'port_longbeach', selectedIds: ['sd'], voyage: lb }), lb, 'last');
  assert.ok(last.days.at(-1).cruise.ashore);
  // the days asked for are filled around the cruise, and every stop is still visited once
  const want = sea.planTrip({ ...base, origin: 'la', via: '', days: 12, radius: 300, safetyWeight: 75, mixPct: 30, widest: 0, startDate: '2027-03-10', voyage: lb }); // with the roads that are shut then: without them the same stops take a day less
  check(want, lb, 'planned');
  assert.equal(want.days.length, 12);
  const stops = want.route.filter(id => withPorts.POIS[id].type !== 'port' && id !== 'la');
  assert.equal(new Set(stops).size, stops.length, 'no stop twice');
  assert.equal(sea.retime({ ...base, origin: 'la', selectedIds: want.route, days: 12, startDate: '2027-03-10', voyage: lb }).days.length, 12);
  // the clock walks over the nights on board; the port is no sight to stay at; costs count no ticket for it
  const clock = sea.clock(want, { ...base, origin: 'la', startDate: '2027-03-10' });
  assert.equal(clock.days.length, want.days.length);
  want.days.forEach((d, i) => d.legs.forEach((l, k) => { if (withPorts.POIS[l.to].type === 'port') assert.equal(clock.days[i].stays[k], 0); }));
  const cost = sea.tripCosts(want, { people: 2, usHome: false, litres: 8, diesel: false, own: {}, tollRoads: true, rv: false, dated: true, clock, beds: { rooms: 0, level: 1, own: {} } });
  assert.equal(cost.beds.reduce((s, b) => s + b.nights, 0), want.days.length - 1 - lb.nights, 'the nights on board are paid with the cruise');
  assert.ok(!cost.tickets.some(x => withPorts.POIS[x.id]?.type === 'port'));
  // without a cruise nothing changes
  assert.equal(JSON.stringify(sea.buildItinerary({ ...base, origin: 'la', selectedIds: ['sd', 'lv'], voyage: null })), JSON.stringify(sea.buildItinerary({ ...base, origin: 'la', selectedIds: ['sd', 'lv'] })));
});

test('a cruise is drawn through its calls, and across the date line as two lines', () => {
  const north = withPorts.CRUISE.ports.port_vancouver.trips.find(x => x.to === 'port_seward');
  const [line, ...more] = sea.cruisePaths({ port: 'port_vancouver', to: 'port_seward', at: north.at });
  assert.equal(more.length, 0);
  assert.equal(line.length, north.at.length + 2);
  assert.deepEqual(line.at(-1), [withPorts.POIS.port_seward.lat, withPorts.POIS.port_seward.lon]);
  // Auckland to Fiji and Tonga and back: one line goes the short way over 180°, the other is the same line a world away
  const pacific = sea.cruisePaths({ port: 'port_auckland', to: '', at: [[-17.8, 177.4], [-21.1, -175.2]] });
  assert.equal(pacific.length, 2);
  for (const l of pacific) l.slice(1).forEach(([, lon], i) => assert.ok(Math.abs(lon - l[i][1]) < 180));
  assert.ok(pacific[0].some(([, lon]) => lon > 180) && pacific[1].some(([, lon]) => lon < 0 && lon > -180) || pacific[0].some(([, lon]) => lon < -180));
});

test('city sights: near their city, described, credited and not listed twice', () => {
  const S = addSights({ POIS: D.POIS, CITY_ATTRACTIONS: Object.fromEntries(Object.entries({ ...D.CITY_ATTRACTIONS, ...Object.fromEntries(Object.entries(JSON.parse(read('data/expansion_eu_ea.json')).cities).map(([id, c]) => [id, c.attractions])) }).map(([k, v]) => [k, v || []])) }, SEE).CITY_ATTRACTIONS;
  const cities = Object.values(D.POIS).filter(p => p.type === 'city');
  for (const c of cities) assert.ok(S[c.id]?.length >= 5, `${c.id} has ${S[c.id]?.length || 0} sights`);
  const kinds = ['museum', 'landmark', 'nature', 'view', 'market', 'area', 'beach', 'family', 'show'];
  const plain = a => a.name.match(/^[^A-Za-z]*/)[0].replace(/[\s・·－-]/g, '');
  for (const [id, list] of Object.entries(SEE.cities)) {
    for (const a of list) {
      assert.ok(/\p{Script=Han}/u.test(a.name) && a.why.length >= 12 && kinds.includes(a.kind), `${id} ${a.name}`);
      assert.ok(core.straightMiles(D.POIS[id], a) < 75, `${id} ${a.name} is ${core.straightMiles(D.POIS[id], a).toFixed(0)} miles away`);
      assert.ok(!a.book || ['must', 'advised', 'none'].includes(a.book), `${id} ${a.name}`);
      assert.ok((!a.book && !a.note) || a.sources?.length, `${id} ${a.name}: a rule needs a source`);
      for (const s of a.sources || []) assert.ok(s.title && /^https?:/.test(s.url), `${id} ${a.name}`);
    }
    const names = S[id].map(plain).filter(Boolean);
    assert.equal(new Set(names).size, names.length, `${id} lists a sight twice: ${names.filter((n, i) => names.indexOf(n) !== i)}`);
  }
});

test('a news report or a ticket seller is not called an official page', () => {
  const site = url => markMedia({ POIS: { x: { resUrl: url } } }).POIS.x.media === true;
  for (const u of ['https://gs.ctrip.com/a', 'https://touch.piao.qunar.com/a', 'https://m.thepaper.cn/a', 'https://www.news.cn/a', 'https://news.sina.com.cn/a', 'https://cbgc.scol.com.cn/a', 'https://www.chinanews.com.cn/a', 'https://en.wikivoyage.org/wiki/Kuqa', 'https://rurubu.jp/a', 'https://www.ana.co.jp/a']) assert.ok(site(u), u);
  for (const u of ['https://www.pref.gunma.jp/a', 'https://wlt.sc.gov.cn/a', 'https://www.knps.or.kr/a', 'https://roundtrip.com/a', 'https://www.nps.gov/yell/a', 'https://www.visit-hokkaido.jp/a', 'https://en.jiuzhai.com/a', 'https://goodnews.cn/a']) assert.ok(!site(u), u);
});

test('every stop and every sight has a time to allow, and an estimate never claims a page', () => {
  const T = JSON.parse(read('data/stays.json')), html = read('index.html');
  for (const id of Object.keys(D.POIS)) {
    const s = T.stops[id];
    assert.ok(s?.min > 0 && (!s.max || s.max >= s.min), id);
    assert.equal(s.basis === 'estimate', !s.url, `${id}: a page or an estimate, not both`);
  }
  const all = Object.fromEntries(Object.entries(JSON.parse(read('data/expansion_eu_ea.json')).cities).map(([id, c]) => [id, c.attractions || []]));
  for (const [id, list] of [...Object.entries(D.CITY_ATTRACTIONS), ...Object.entries(SEE.cities)]) all[id] = [...(all[id] || []), ...list];
  const seen = new Set();
  for (const line of read('data/sight_times.txt').split('\n')) {
    if (!line || line[0] === '#') continue;
    const [stop, name, min, max, url, title] = line.split('|'), key = `${stop} ${name}`;
    assert.ok(all[stop].some(a => a.name === name) && !seen.has(key), key);
    seen.add(key);
    // A trip that takes days (the Son Doong expedition, four days) counts 8 hours a day and is shown in days.
    assert.ok(+min > 0 && +min <= 40 && (!max || (+max >= +min && +max <= 40)), `${key} ${min} ${max}`);
    assert.ok(url ? /^https?:/.test(url) && title : max, `${key}: an estimate is a range`);
  }
  // A sight that has shut stays in the file, off the map and without a time.
  assert.equal(seen.size + Object.keys(T.sights).length, Object.values(all).flat().filter(a => !a.gone).length);
  assert.ok(!/daintreemuseum/.test(html), 'that address belongs to a gambling site now');
});

test('corrections to the original cards name their pages and the reason', () => {
  const C = JSON.parse(read('data/card_checks.json')), O = JSON.parse(read('data/sjrt01_full_geo_data.json')).POIS;
  for (const [id, c] of Object.entries(C.stops)) {
    assert.ok(O[id], id);
    assert.ok(c.sources?.length || c.open, `${id}: a page, or why none was found`);
    for (const s of c.sources || []) assert.ok(s.title && /^https?:/.test(s.url), id);
    if (c.fix) assert.ok(c.why && c.sources?.length, `${id}: a correction needs a reason and a page`);
  }
  assert.ok(!/\$8\/人/.test(C.stops.fourcorners.fix.summary) && /每人 US\$10/.test(C.stops.fourcorners.fix.summary));
});

test('the pins that were in the wrong place are moved, with a reason, and the roads and corridors end at the new ones', () => {
  const checks = JSON.parse(read('data/card_checks.json')).stops, raw = JSON.parse(read('data/sjrt01_full_geo_data.json'));
  const moved = Object.keys(checks).filter(id => 'lat' in (checks[id].fix || {})), joined = new Set(D.ROAD_LINES.roads.flatMap(r => r.split(' ', 2)));
  assert.equal(moved.length, 50);
  for (const id of moved) {
    const { fix, why, sources } = checks[id], p = D.POIS[id];
    assert.ok(why.includes('lat, lon: ') && sources.length, `${id}: where it was, where it is and a page`);
    assert.deepEqual([p.lat, p.lon], [fix.lat, fix.lon]);
    assert.ok(core.straightMiles(p, raw.POIS[id]) > 0.5, id);
    for (const [key, c] of Object.entries(D.HWY_CORRIDORS)) {
      const end = key.split('|').indexOf(id);
      if (end >= 0) assert.deepEqual(c.pts.at(end ? -1 : 0), [fix.lat, fix.lon], key);
    }
    // some are the only stop a car can reach there: Kauaʻi, Hawaiʻi Island, Flores, Glacier Bay
    const alone = !P.some(q => q !== p && !core.seaLegType(id, q.id));
    assert.ok(joined.has(id) || Object.keys(D.ROAD_LINES.corridors).some(k => k.split('|').includes(id)) || alone, `${id} is on the road map`);
  }
  // about what the parks and the road signs say
  for (const [a, b, miles] of [['concord', 'boston', 140], ['dv', 'lv', 120], ['miami', 'everglades', 42], ['buffalo', 'niagara_ca', 2], ['seq', 'kings', 30], ['patagonia_cl', 'elcalafate', 170], ['rainier', 'seattle', 105]]) {
    const got = core.legInfo(a, b).miles;
    assert.ok(Math.abs(got - miles) <= Math.max(2, miles * 0.08), `${a} to ${b}: ${got} miles`);
  }
});

test('prices in the texts are read with the right currency', () => {
  const read1 = (text, id) => core.findPrices(text, core.currencyOf(D.POIS[id])).map(x => [x.code, x.low, x.high]);
  assert.deepEqual(read1('門票 600 日圓，大學生 1,000 日圓', 'kyoto'), [['JPY', 600, 600], ['JPY', 1000, 1000]]);
  assert.deepEqual(read1('包車約 US$40–$55/天', 'bali'), [['USD', 40, 55]]);
  assert.deepEqual(read1('15:00 前 NZ$10/hr、之後 $5/hr', 'milfordsound'), [['NZD', 10, 10], ['NZD', 5, 5]]);
  assert.deepEqual(read1('罰 80 至 500 歐元', 'florence'), [['EUR', 80, 500]]);
  assert.deepEqual(read1('最高可罰 30 萬元', 'taipei'), [['TWD', 3e5, 3e5]]);
  // The same word is another currency across a border, and no guess is made where it has no meaning.
  assert.deepEqual([read1('票價 60 元', 'beijing'), read1('票價 60 元', 'macau'), read1('票價 60 元', 'paris')], [[['CNY', 60, 60]], [['MOP', 60, 60]], []]);
  assert.deepEqual(read1('一天 200 克朗', 'copenhagen')[0][0], 'DKK');
  assert.deepEqual(read1('07:00 HST 開搶，2027 年元旦休息，直徑 30 公尺圓頂，407 ETR', 'honolulu'), []);
  // Every currency in the card texts can be told, and simplified text gives the same answer as traditional.
  let n = 0;
  for (const p of P) for (const s of [p.summary, p.reserve, p.cutoff, p.truth.fact]) {
    const local = core.currencyOf(p), found = core.findPrices(s, local);
    for (const simple of [toChars, toSimplified]) assert.deepEqual(core.findPrices(simple(s), local).map(x => [x.code, x.low, x.high]), found.map(x => [x.code, x.low, x.high]), p.id);
    for (const x of found) assert.ok(/^[A-Z]{3}$/.test(x.code) && x.low >= 0 && x.high >= x.low, p.id);
    n += found.length;
  }
  assert.ok(n > 200, String(n));
});

test('a drive names the countries it only passes, and keeps out of closed ones', () => {
  const through = (a, b) => core.landsBetween(a, b).join(' ');
  assert.equal(through('munich', 'venice'), 'DE AT IT');
  assert.equal(through('venice', 'munich'), 'IT AT DE');
  assert.equal(through('salzburg', 'innsbruck'), 'AT DE', 'the short way between two Austrian cities is German');
  assert.equal(through('budapest', 'sofia'), 'HU RS BG');
  assert.equal(through('paris', 'amsterdam'), 'FR BE NL');
  assert.equal(through('prague', 'vienna'), 'CZ AT');
  assert.equal(through('vilnius', 'warsaw'), 'LT PL', 'not by way of Belarus');
  assert.equal(through('split', 'dubrovnik'), 'HR', 'the bridge goes round the Bosnian coast');
  assert.equal(through('jokulsarlon', 'myvatn'), 'IS');
  assert.equal(through('hongkong', 'macau'), 'HK MO');
  assert.equal(through('la', 'lv'), 'US');
  assert.equal(D.ROAD_COUNTRIES.roads.split(',').length, D.ROAD_LINES.roads.length);
  const near = P.filter(p => ['EU', 'EA'].includes(core.continentOf(p)));
  for (const a of near) for (const b of near) {
    if (a.id >= b.id || core.straightMiles(a, b) > 500 || core.seaLegType(a.id, b.id)) continue;
    const shut = [a, b].some(p => core.countryOf(p) === 'UA') ? ['BY', 'RU', 'KP', 'IR'] : ['BY', 'UA', 'RU', 'KP', 'IR'];
    for (const c of core.landsBetween(a.id, b.id)) assert.ok(!shut.includes(c), `${a.id} ${b.id} ${c}`);
  }
  // Without the country data the road map still works.
  const plain = createCore({ ...D, ROAD_COUNTRIES: undefined });
  assert.equal(plain.roadBetween('munich', 'venice').miles, core.roadBetween('munich', 'venice').miles);
});

test('driving rules cover every country a trip can reach', () => {
  const { countries } = DRIVING, needed = new Set(P.map(core.countryAt));
  for (const p of Object.values(JSON.parse(read('data/universities.json')).list)) if (p.state && !p.skip) needed.add(core.countryOf(p));
  const passed = new Set(D.ROAD_COUNTRIES.roads.split(/[, ]/).map(x => x.slice(0, 2)).filter(Boolean));
  for (const c of [...needed, ...['LI', 'RS', 'MK', 'AL', 'XK'].filter(x => passed.has(x))]) assert.ok(countries[c], c);
  const KINDS = ['vignette', 'booths', 'electronic', 'some', 'city', 'none'], LEFT = 'GB IE JP AU NZ HK MO SG MY TH ID IN ZA TZ CY MT KE MU NA BW ZM ZW SZ LS LK NP BN FJ WS TO CK'.split(' ');
  for (const [code, c] of Object.entries(countries)) {
    assert.equal(c.side, LEFT.includes(code) ? 'L' : 'R', code);
    const e = c.emergency;
    assert.ok(e.all || e.police && e.ambulance && e.fire, `${code} emergency`);
    for (const n of Object.values(e)) assert.ok(n === null || /^\d{2,6}$/.test(n), `${code} ${n}`);
    assert.ok(c.alcohol.limit === null || c.alcohol.limit >= 0 && c.alcohol.limit <= 0.08, `${code} alcohol`);
    assert.ok(c.alcohol.novice === null || c.alcohol.novice <= c.alcohol.limit, `${code} novice`);
    const top = c.speed.unit === 'mph' ? 85 : 160;
    for (const k of ['town', 'road', 'motorway']) assert.ok(c.speed[k] === null || c.speed[k] >= 20 && c.speed[k] <= top, `${code} ${k}`);
    assert.ok(c.toll.kinds.length && c.toll.kinds.every(k => KINDS.includes(k)) && (c.toll.kinds.length === 1 || !c.toll.kinds.includes('none')), `${code} toll`);
    assert.ok(c.toll.kinds[0] === 'none' || c.toll.text, `${code} toll text`);
    assert.ok(c.sources.length && [...c.sources, ...c.rules].every(x => /^https?:\/\//.test(x.url)), `${code} sources`);
    assert.ok(c.rules.length <= 3 && c.rules.every(x => x.text.length <= 60), `${code} rules`);
  }
  for (const k of ['sideL', 'sideR', 'passesBy', 'enters', ...KINDS.map(k => `toll_${k}`)]) assert.equal(text.STRINGS[k].length, 8, k);
  const keys = [...read('src/i18n.js').split('const LICENCE_NOTES')[0].matchAll(/^ {2}(\w+): \[/gm)].map(m => m[1]);
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], 'no label is defined twice');
});

// The cost of a trip through the given stops, for two people from abroad in a car unless told otherwise.
function costOf(ids, { date = '', ...opts } = {}) {
  const plan = core.buildItinerary({ selectedIds: ids, origin: ids[0], idealHours: 6.5, limitHours: 9 });
  const clock = core.clock(plan, { origin: ids[0], startDate: date, today: '2026-12-24', departHour: 9 });
  return { plan, ...core.tripCosts(plan, { people: 2, usHome: false, litres: 8, diesel: false, own: {}, tollRoads: true, rv: false, dated: !!date, clock, ...opts }) };
}
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 1e-6), `${a} is not ${b}`);

test('fuel is reckoned by country, for every mile of the trip', () => {
  const c = costOf(['munich', 'venice', 'florence']);
  assert.deepEqual(c.fuel.map(f => f.code).sort(), ['AT', 'DE', 'IT']);
  near(c.fuel.reduce((s, f) => s + f.miles, 0), c.plan.days.reduce((s, d) => s + d.miles, 0));
  for (const f of c.fuel) near(f.cost, f.miles * 1.609344 * 0.08 * D.COSTS.fuel[f.code].petrol);
  const own = costOf(['munich', 'venice', 'florence'], { own: { IT: 1 }, litres: 16 }).fuel.find(f => f.code === 'IT');
  near(own.cost, c.fuel.find(f => f.code === 'IT').miles * 1.609344 * 0.16);
  // a drive split over several days still adds up, and a day only counts the countries it touches
  const far = costOf(['lisbon', 'warsaw']);
  near(far.fuel.reduce((s, f) => s + f.miles, 0), far.plan.days.reduce((s, d) => s + d.miles, 0));
  // pump prices differ within the United States and Canada: each drive uses those at its two ends
  const west = costOf(['calgary', 'vancouver']).fuel.find(f => f.code === 'CA'), r = D.COSTS.fuel.CA.regions;
  near(west.cost / west.litres, (r.AB.petrol + r.BC.petrol) / 2);
  // no price is said, not hidden
  const kept = D.COSTS.fuel.DE;
  delete D.COSTS.fuel.DE;
  assert.deepEqual(costOf(['munich', 'venice', 'florence']).left.fuel, ['DE']);
  assert.deepEqual(costOf(['munich', 'venice', 'florence'], { own: { DE: 2 } }).left.fuel, []);
  D.COSTS.fuel.DE = kept;
});

test('a car from mainland China stays inside China between two places there', () => {
  for (const [a, b] of [['sayram', 'kashgar'], ['jiayuguan', 'hulunbuir'], ['lhasa', 'kashgar']]) assert.deepEqual(core.roadBetween(a, b).lands.map(([code]) => code), ['CN'], `${a}-${b}`);
});

test('vignettes, bridges and tolls by distance', () => {
  const at = [{ days: 1, price: 9.8 }, { days: 10, price: 13 }];
  assert.deepEqual(core.cheapestPasses([3], at), { cost: 9.8, used: [1] });
  assert.deepEqual(core.cheapestPasses([0, 4], at), { cost: 13, used: [10] });
  assert.equal(core.cheapestPasses([0, 14], at).cost, 19.6);
  assert.deepEqual(core.cheapestPasses([0, 1, 2, 20], at).used, [10, 1]);
  const c = costOf(['munich', 'innsbruck', 'venice']), cost = code => c.tolls.filter(x => x.code === code).reduce((s, x) => s + x.cost, 0);
  assert.ok(cost('AT') > 0 && cost('IT') > 0 && !c.tolls.some(x => x.code === 'DE'));
  assert.ok(c.tolls.some(x => x.crossing?.names[1] === 'Brenner motorway'));
  assert.deepEqual(costOf(['munich', 'innsbruck', 'venice'], { tollRoads: false }).tolls, []);
  const both = (a, b, name) => costOf([a, b]).tolls.find(x => x.crossing?.names[1].startsWith(name))?.times;
  assert.equal(both('copenhagen', 'stockholm', 'Øresund'), 2);
  assert.ok(!both('copenhagen', 'hamburg', 'Great Belt') && costOf(['copenhagen', 'hamburg']).left.sea, 'the ferry to Puttgarden is quicker, and its fare is not known');
  assert.equal(both('halifax', 'charlottetown', 'Confederation'), 2);
  // announced for May 2027, price unknown: named only for a trip after that
  assert.ok(!costOf(['paris', 'brussels'], { date: '2027-02-01' }).left.toll.includes('BE'));
  assert.ok(costOf(['paris', 'brussels'], { date: '2027-06-01' }).left.toll.includes('BE'));
  assert.ok(costOf(['la', 'lv']).left.toll.includes('US'));
  assert.ok(costOf(['madrid', 'barcelona']).left.toll.includes('ES'), 'mostly free, so named instead of averaged');
  const kiwi = o => costOf(['auckland', 'rotorua'], { diesel: true, ...o }).tolls;
  near(kiwi({ tollRoads: false }).find(x => x.diesel).cost, kiwi().find(x => x.diesel).km * 0.076);
  assert.ok(!kiwi({ diesel: false }).length);
  // only the part on an expressway is charged: hardly any of the mountain road to Verdon, most of the way from Paris to Nice
  const share = (a, b, code) => { const c = costOf([a, b]); return c.tolls.find(x => x.code === code).km / (c.fuel.find(x => x.code === code).miles * 1.609344); };
  assert.ok(share('nice', 'verdon', 'FR') < 0.25 && share('paris', 'nice', 'FR') > 0.6);
  // in East Asia the road numbers tell the expressways: a toll from Tokyo to Nagoya near the published 7,320 yen (four fifths
  // of the expressways charge one), the freeway tariff from Taipei to Kaohsiung, and in Sichuan only the first part of the way
  const toll = (a, b) => costOf([a, b, a]).tolls.reduce((s, x) => s + x.cost, 0) / 2, is = (v, lo, hi) => assert.ok(v > lo && v < hi, `${v} not in ${lo}-${hi}`);
  is(toll('tokyo', 'nagoya'), 5500, 7500);
  is(toll('seoul', 'busan'), 14000, 20000);
  is(toll('taipei', 'kaohsiung'), 330, 430);
  is(toll('shanghai', 'nanjing'), 110, 160);
  assert.ok(share('chengdu', 'daocheng', 'CN') < 0.4 && share('beijing', 'xian', 'CN') > 0.85);
  assert.ok(share('taichung', 'taroko', 'TW') < 0.75, 'the provincial roads of Taiwan are free');
});

test('tickets: seasons, passes, and one ticket for places that share it', () => {
  const on = iso => Date.parse(iso);
  assert.equal(core.priceOn(12, on('2027-01-01')), 12);
  assert.equal(core.priceOn([[4, 9, 16], [10, 3, 13]], on('2027-12-05')), 13);
  assert.equal(core.priceOn([[4, 9, 16], [10, 3, 13]], null), 16);
  assert.equal(core.priceOn([[6, 9, 40], [11, 3, 10]], on('2027-05-05')), null);
  assert.equal(core.priceOn([[0], ['2027-04-12', 23]], on('2027-04-11')), 0);
  assert.equal(core.priceOn([[0], ['2027-04-12', 23]], on('2027-04-12')), 23);

  const parks = ['lv', 'zion', 'bryce', 'gc'], { resident, nonresident } = D.PASSES.atb, away = costOf(parks), home = costOf(parks, { usHome: true });
  assert.deepEqual([away.tickets.find(x => x.pass).cost, away.tickets.find(x => x.pass).instead], [nonresident, 3 * (35 + 2 * 100)]);
  assert.deepEqual([home.tickets.find(x => x.pass).cost, home.tickets.find(x => x.pass).instead], [resident, 105]);
  assert.ok(!costOf(['lv', 'zion'], { usHome: true }).tickets.some(x => x.pass), 'one park alone is cheaper without a pass');
  // Sequoia and Kings Canyon share one fee; a Canadian day ticket is good for every park of that day
  near(costOf(['la', 'seq', 'kings'], { usHome: true }).sums.USD - costOf(['la', 'seq', 'kings'], { usHome: true }).fuel[0].cost, 35);
  const rockies = costOf(['calgary', 'banff', 'yoho']), days = new Set(rockies.plan.days.flatMap((d, i) => d.legs.some(l => ['banff', 'yoho'].includes(l.to)) || d.stay ? [i] : []));
  assert.equal(rockies.tickets.reduce((s, x) => s + (x.cost || 0), 0), days.size * 24.5);
  // the start is home, and cities without a ticket of their own are named
  const c = costOf(['paris', 'loire', 'rome']);
  assert.deepEqual(c.left.tickets, ['rome']);
  assert.equal(c.tickets.find(x => x.id === 'loire').cost, 62);
  near(c.sums.EUR, [...c.fuel, ...c.tolls, ...c.tickets].reduce((s, x) => s + (x.cost && x.cur === 'EUR' ? x.cost : 0), 0));
});

test('a night: read by stop, region and country, by month, and only with a source', () => {
  const src = '@a | EUR | 0.5 | 2026-01-01 | A | https://a.example | why\nlevels | 0.7 | 1 | 1.5 | why\n';
  const L = lodgingFor(`${src}FR | a | 100 |\nFR-75 | a | 200;11-2:100 |\nnice | a | 300 |\ncamp FR | a | 60 |`, { paris: 'FR-75', nice: 'FR-06', lyon: 'FR-69', rome: 'IT-RM' }, { paris: 'FR', nice: 'FR', lyon: 'FR', rome: 'IT' });
  assert.deepEqual(L.rates[L.stops.paris], ['EUR', [50, 50, 100, 100, 100, 100, 100, 100, 100, 100, 50, 50]]);
  assert.deepEqual([L.rates[L.stops.nice], L.rates[L.stops.lyon], L.stops.rome, L.camps, L.links], [['EUR', 150], ['EUR', 50], undefined, { FR: ['EUR', 30] }, { FR: 'https://a.example' }]);
  assert.equal(L.rates[L.rest.FR][1], 50);
  // an estimate is rounded and named as one, and a country keeps to one currency
  const guess = lodgingFor('@b | USD | ~0.011 | 2026-01-01 | B | https://b.example | why\nlevels | 0.7 | 1 | 1.5 | why\nHR | b | 12345 |', {}, { split: 'HR' });
  assert.deepEqual([guess.rates, L.campLinks], [[['USD', 140, 1]], { FR: 'https://a.example' }]);
  assert.throws(() => lodgingFor(`@b | USD | 1 | 2026-01-01 | B | https://b.example | why\n${src}FR | a | 100 |\nparis | b | 90 |`, { paris: 'FR-75' }, { paris: 'FR' }), /paris is in USD/);
  for (const bad of ['FR | b | 100 |', 'FR | a | x |', 'FR | a | 100;13-2:5 |', 'FR | a | 1 |\nFR | a | 2 |', 'nowhere | a | 1 |']) assert.throws(() => lodgingFor(src + bad, {}, { paris: 'FR' }), /lodging\.txt/, bad);
});

// Rough exchange rates of December 2026, only to see whether a price is plausible.
const PER_USD = { AED: 3.67, AUD: 1.53, BRL: 5.65, CAD: 1.43, CHF: 0.864, CLP: 1010, CNY: 6.69, EUR: 0.935, GBP: 0.782, HKD: 7.84, INR: 92.9, JPY: 162, KRW: 1340, MAD: 10.3, MOP: 8.07, MYR: 4.16, NOK: 9.95, NZD: 1.86, PLN: 4.13, QAR: 3.64, SGD: 1.3, THB: 33.9, TWD: 33, USD: 1, XPF: 112, ZAR: 17.7 };
test('every stop has a price for a night, plausible and sourced', () => {
  const { sources, lines, of } = readLodging(LODGING, REGIONS), inUsd = PER_USD;
  for (const [key, s] of Object.entries(sources)) {
    assert.match(s.url, /^https:/, key);
    assert.match(s.date, /^20(1[6-9]|2\d)-\d\d-\d\d$/, key);
    assert.ok(s.title && s.why && (s.rough || s.factor >= 0.3 && s.factor <= 2), key);
  }
  for (const code of new Set(P.map(core.countryAt))) assert.ok(lines[code], `no line for ${code}`);
  // a place without a published average says so, and nobody is told that a measured price is a guess
  const rough = id => !!core.nightPrice({ id, land: core.countryAt(D.POIS[id]) }, false)[2];
  assert.deepEqual(['zagreb', 'naples', 'cancun', 'rome', 'paris', 'zion', 'beijing', 'tokyo'].map(rough), [true, true, true, false, false, false, false, false]);
  for (const p of P) {
    const [cur, price] = of(p.id, core.countryAt(p)), all = [price].flat().map(n => n / inUsd[cur]);
    assert.ok(all.every(n => n >= 20 && n <= ({ borabora: 1300, monaco: 700 }[p.id] || 560)), `${p.id}: ${Math.min(...all)} to ${Math.max(...all)} US$`);
  }
});

test('nights of a trip: how many, where, and what they cost', () => {
  const beds = { rooms: 0, level: 1, own: {} }, ids = ['lv', 'zion', 'bryce', 'gc', 'mv'], c = costOf(ids, { beds }), L = D.LODGING;
  const nights = core.nightsOf(c.plan), usual = n => { const [, p] = L.rates[L.stops[n.id] ?? L.rest[n.land]]; return Array.isArray(p) ? p.reduce((a, b) => a + b) / 12 : p; };
  assert.equal(nights.length, c.plan.days.length - 1);
  assert.deepEqual(c.beds.map(b => [b.code, b.nights, b.many]), [['US', nights.length, 1]]);
  near(c.beds[0].cost, nights.reduce((s, n) => s + usual(n), 0));
  near(c.sums.USD, costOf(ids).sums.USD + c.beds[0].cost);
  assert.deepEqual(costOf(ids).beds, [], 'left out when not asked for');
  // a room for two, unless they say how many; a class of hotel; and their own price, whatever the class
  const cost = (more, opts) => costOf(ids, { beds: { ...beds, ...more }, ...opts }).beds[0].cost, one = c.beds[0].cost;
  near(cost({}, { people: 3 }), one * 2);
  near(cost({ rooms: 3 }), one * 3);
  near(cost({ level: 0 }), one * L.levels[0]);
  near(cost({ level: 2, own: { US: 90 } }), 90 * nights.length);
  // the season counts once there is a date
  assert.ok(costOf(['slc', 'grandteton'], { beds, date: '2027-07-10' }).beds[0].cost > costOf(['slc', 'grandteton'], { beds, date: '2027-11-10' }).beds[0].cost);
  // a motorhome needs one pitch, whoever is in it, and its price is not that of a room
  const rv = costOf(ids, { beds: { ...beds, own: { US: 90 } }, rv: true, people: 4 });
  near(rv.beds[0].cost, L.camps.US[1] * nights.length);
  near(costOf(ids, { beds: { ...beds, own: { rv_US: 40 } }, rv: true }).beds[0].cost, 40 * nights.length);
  // the nights that are only a rough estimate are marked, until the traveller types a price
  const croatia = more => costOf(['zagreb', 'plitvice', 'split', 'dubrovnik'], { beds: { ...beds, ...more } }).beds[0];
  assert.deepEqual([croatia({}).rough, croatia({ own: { HR: 90 } }).rough, c.beds[0].rough], [true, undefined, undefined]);
  // a drive cut in two is slept on halfway, at the price of the country's ordinary places
  const far = costOf(['lisbon', 'warsaw'], { beds }), cut = core.nightsOf(far.plan).filter(n => !n.id);
  assert.ok(cut.length && cut.every(n => far.plan.days[n.day].legs.at(-1).part < far.plan.days[n.day].legs.at(-1).parts));
  assert.equal(core.nightPrice(cut[0], false)[0], L.rates[L.rest[cut[0].land]][0]);
  // no price is said, not hidden
  const camps = L.camps;
  L.camps = {};
  assert.deepEqual(costOf(ids, { beds, rv: true }).left.beds, ['US']);
  assert.deepEqual(costOf(ids, { beds: { ...beds, own: { rv_US: 40 } }, rv: true }).left.beds, []);
  L.camps = camps;
});

test('the figures behind the cost estimate are complete, plausible and sourced', () => {
  const { fuel, tolls, tickets, areas, checked } = D.COSTS, places = Object.keys(DRIVING.countries);
  assert.match(checked, /^\d{4}-\d\d-\d\d$/);
  for (const code of places) {
    const f = fuel[code];
    assert.ok(f, `fuel ${code}`);
    assert.match(f.cur, /^[A-Z]{3}$/, code);
    if (f.petrol === undefined || f.petrol === null) { assert.ok(f.unsure, `${code}: why is there no price?`); continue; }
    assert.match(f.asOf, /^(2026-(09|1[0-2])|2027-)/, code);
    assert.match(f.url, /^https?:/, code);
    for (const x of [f, ...Object.values(f.regions || {})]) for (const k of ['petrol', 'diesel']) if (x[k]) assert.ok(x[k] / f.petrol > 0.5 && x[k] / f.petrol < 2.2, `${code} ${k} ${x[k]}`);
    // a road is either known to be free, or has a price, or is named as unknown
    if (DRIVING.countries[code].toll.kinds.some(k => ['booths', 'vignette', 'electronic'].includes(k))) assert.ok(tolls[code], `toll ${code}`);
  }
  for (const [code, c] of Object.entries(tolls)) {
    assert.ok(c.unknown || c.planned || c.passes?.length || c.perKm > 0 && c.share >= 0 && c.share <= 1, code);
    if (c.perKm) assert.ok(c.url && c.basis && /^[A-Z]{3}$/.test(c.cur) && (!c.rv || c.rv >= 1 && c.rv <= 4), code);
  }
  for (const p of P.filter(p => ['US', 'CA'].includes(core.countryOf(p)))) assert.ok(fuel[core.countryOf(p)].regions[areas[p.state]]?.petrol, `${p.id} ${p.state}`);
  for (const [id, x] of Object.entries(tickets)) {
    assert.ok(D.POIS[id] && D.PASSES.stops[id] && (!x.with || tickets[x.with]), id);
    assert.ok(core.priceOn(x.p ?? 0, null) + core.priceOn(x.c ?? 0, null) > 0 || x.p === 0, id);
    if (x.url) assert.match(x.url, /^https:/);
  }
});

test('no road is shorter than the straight line between its ends, so the planner may skip far legs', () => {
  // Before driving a leg out, planWithin counts it as at least 0.9 of the straight line less 10 miles. That holds while
  // every road is no shorter than its straight line but for rounding, the stops sit on its nodes and traced corridors are longer.
  const decode = text => {
    const pts = [];
    let i = 0, lat = 0, lon = 0;
    const next = () => { let r = 0, s = 0, b; do { b = text.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < text.length) { lat += next(); lon += next(); pts.push({ lat: lat / 1e4, lon: lon / 1e4 }); }
    return pts;
  };
  const onRoads = new Set();
  for (const row of D.ROAD_LINES.roads) {
    const [a, b, miles] = row.split(' ', 3), pts = decode(row.slice(row.lastIndexOf(' ') + 1));
    assert.ok(+miles >= core.straightMiles(pts[0], pts.at(-1)) - 0.06, row.slice(0, 40));
    for (const [id, q] of [[a, pts[0]], [b, pts.at(-1)]]) if (D.POIS[id]) { onRoads.add(id); assert.ok(core.straightMiles(D.POIS[id], q) < 0.05, id); }
  }
  assert.ok(onRoads.size > 700, `${onRoads.size} stops on the road map`);
  for (const [k, v] of Object.entries(D.ROAD_LINES.corridors)) {
    const [a, b] = k.split('|');
    assert.ok(+v.split(' ')[0] >= core.straightMiles(D.POIS[a], D.POIS[b]), k);
  }
  // a two-month loop still fills every day
  const r = core.planTrip({ origin: 'chicago', days: 60, radius: 2500, widest: 0, idealHours: 6.5, limitHours: 9, safetyWeight: 60, mixPct: 50 });
  assert.equal(r.days.length, 60);
  assert.ok(r.days.reduce((s, d) => s + d.miles, 0) > 7000);
});

// as on the page: with how long the stops take, their opening hours and their clocks
const live = createCore({ ...D, STAYS: JSON.parse(read('data/stays.json')), VISIT_HOURS: hours, ZONES: zones });
const WISH = { originPlay: false, idealHours: 6.5, limitHours: 9, departHour: 9, today: '2026-12-26', safetyWeight: 75, mixPct: 30, radius: 300, widest: 1000 };
test('a year round North America: every stop in the order of the seasons, by road and car ferry, in 365 days', () => {
  const x = live.tour('na_year'), opts = { ...WISH, origin: x.origin, end: '', tour: x.id, keepCar: true, restDays: -1, startDate: x.start, only: x.stops };
  assert.equal(x.start.slice(5), '12-01');
  const plan = live.planTrip({ ...opts, days: x.days }), day = {};
  assert.equal(plan.days.length, 365);
  assert.deepEqual(plan.route, [...x.stops, x.origin], 'in the order given, not the shortest');
  plan.days.forEach((d, i) => { const at = new Date(Date.parse(x.start) + i * 864e5).toISOString().slice(5, 10); for (const l of d.legs) day[l.to] ??= at; });
  const between = (id, from, to) => assert.ok(day[id] >= from && day[id] <= to, `${id} on ${day[id]}`);
  between('keywest', '01-05', '03-10'); // the dry months
  between('stjohns', '05-10', '09-30');
  between('dawsoncity', '05-25', '09-01'); // the road on to Alaska is open from late May to mid-September
  between('denali', '06-01', '09-05');
  between('juneau', '06-01', '09-15');
  between('glacier', '07-10', '10-05');
  between('yellowstone', '06-01', '10-25'); // its roads close on November 1
  between('yose', '10-01', '11-30');
  const roads = pageData(read('index.html')).WINTER.roads; // Badwater Road is washed out all through 2027 and left out from the start
  assert.deepEqual(plan.shut.filter(i => !roads[i].year), [], 'no road on the way is shut that day');
  const legs = plan.days.flatMap(d => d.legs), sea = legs.filter(l => l.sea);
  assert.ok(sea.every(l => l.sea === 'ferry'), 'nobody flies');
  for (const pair of ['capebreton stjohns', 'grosmorne halifax', 'haines juneau', 'juneau skagway', 'vancouver victoria_bc']) assert.ok(sea.some(l => `${l.from} ${l.to}` === pair), pair);
  // all the states on the mainland, the ten provinces and the Yukon; of Mexico Tijuana alone
  const areas = new Set(x.stops.map(id => D.POIS[id].area || D.POIS[id].state)), has = code => [...areas].filter(a => a.startsWith(code)).length;
  assert.equal(has('CA-'), 11);
  assert.deepEqual(x.stops.filter(id => live.countryOf(D.POIS[id]) === 'MX'), ['tijuana']);
  assert.ok(plan.days.reduce((n, d) => n + d.miles, 0) > 20000, 'long enough for the year to be offered');
  // from another start it is the same circle, and half the days take part of it
  const from = live.planTrip({ ...opts, origin: 'chicago', days: 365 }).route, turn = x.stops.indexOf('chicago');
  assert.deepEqual(from, [...x.stops.slice(turn), ...x.stops.slice(0, turn + 1)]);
  const half = live.planTrip({ ...opts, days: 180 });
  assert.ok(half.days.length <= 180 && half.route.length > 60);
  assert.deepEqual(half.route.slice(0, -1), x.stops.filter(id => half.route.includes(id)));
});

test('Alaska and the Yukon by car: up from the foot of the highway, and to Juneau by ship', () => {
  for (const [a, b, how] of [['seattle', 'anchorage', 'flight'], ['vancouver', 'whitehorse', 'flight'], ['princegeorge', 'watsonlake', null], ['dawsoncreek', 'liardhotsprings', null], ['seattle', 'princegeorge', null],
    ['whitehorse', 'anchorage', null], ['whitehorse', 'skagway', null], ['haines', 'juneau', 'ferry'], ['skagway', 'juneau', 'ferry'], ['haines', 'skagway', 'ferry'], ['seattle', 'juneau', 'flight']]) assert.equal(core.seaLegType(a, b), how, `${a} ${b}`);
  // a week in Alaska does not cross into Canada unasked, and nothing plans the red city on the border
  const week = live.planTrip({ ...WISH, origin: 'anchorage', end: '', radius: 800, days: 12 });
  assert.ok(week.route.length > 3 && week.route.every(id => live.countryOf(D.POIS[id]) === 'US'), week.route.join());
  assert.ok(week.days.flatMap(d => d.legs).every(l => live.milesByLand(l).every(([code]) => code === 'US')));
  assert.ok(!live.planTrip({ ...WISH, origin: 'elpaso', end: '', radius: 600, days: 20 }).route.includes('ciudadjuarez'));
  assert.ok(!live.TOURS.some(x => x.stops.includes('ciudadjuarez')));
});

test('a park worth up to three days gets one of the days to spare', () => {
  const stops = 'seq yose sf redwood craterlake portland olympic glacier yellowstone grandteton slc arches capitolreef bryce zion gc lv'.split(' ');
  for (const days of [32, 36]) {
    const plan = live.buildItinerary({ ...WISH, limitHours: 7, origin: 'la', end: '', selectedIds: stops, days, restDays: -1, startDate: '2027-09-07' });
    assert.equal(plan.days.length, days);
    assert.ok(plan.days.some(d => d.stay === 'glacier'), `Glacier in ${days} days`);
  }
});
const waysOf = (more, chosen) => {
  const opts = { ...WISH, ...more }, first = live.planTrip(opts);
  const tried = [[0, first], ...live.waysFor(opts).map(way => [way, live.planTrip({ ...opts, way, avoid: first.stops })])];
  return { opts, first, tried, list: live.otherWays(opts, tried, chosen) };
};
test('one start and number of days gives several routes that really differ', () => {
  const least = { beijing: 6, shanghai: 4, taipei: 3, tokyo: 5, seoul: 4, la: 4, nyc: 3, paris: 5, rome: 4, bangkok: 4, sydney: 3 };
  for (const [origin, n] of Object.entries(least)) {
    const { opts, first, list } = waysOf({ origin, days: 5 });
    assert.ok(list.length >= n, `${origin}: ${list.length} routes`);
    assert.equal(list[0][1], first, 'the trip it finds without a side stays the first');
    for (const [way, plan] of list) {
      assert.equal(plan.days.length, 5, `${origin} ${way}`);
      assert.ok(plan.stops.length >= 2 && plan.route[0] === origin && plan.route.at(-1) === origin);
      assert.ok(plan.days.every(d => d.driveHours <= 9.01), `${origin} ${way}: no day over nine hours`);
      // every stop on the side asked for, unless it is next to the start
      if (way) for (const id of plan.stops) {
        const off = Math.abs((live.bearing(D.POIS[origin], D.POIS[id]) - way + 540) % 360 - 180);
        assert.ok(off <= 50 || live.straightMiles(D.POIS[origin], D.POIS[id]) < 40, `${origin} ${way}: ${id}`);
      }
    }
    for (const [i, [, a]] of list.entries()) for (const [, b] of list.slice(i + 1)) {
      const [x, y] = [a, b].map(p => new Set(p.stops)), same = [...x].filter(id => y.has(id)).length;
      assert.ok(same < Math.min(x.size, y.size), `${origin}: two routes with the same stops`);
    }
    // the same wishes give the same route again, so one that was chosen stays when it is planned anew
    const [way, plan] = list.at(-1);
    assert.deepEqual(live.planTrip({ ...opts, way }).stops, plan.stops);
  }
  // Seoul has North Korea to the north: no way there, and none by plane to China either
  for (const [, plan] of waysOf({ origin: 'seoul', days: 3 }).list) assert.ok(plan.stops.every(id => live.countryOf(D.POIS[id]) === 'KR'), plan.stops.join());
});
test('a one-way trip offers the two sides of its line, and a chosen side is always listed', () => {
  const { list } = waysOf({ origin: 'la', end: 'sf', days: 4, radius: 150, widest: 400 });
  assert.ok(list.length >= 2);
  for (const [, plan] of list) assert.ok(plan.route[0] === 'la' && plan.route.at(-1) === 'sf');
  const { tried } = waysOf({ origin: 'beijing', days: 5 });
  for (const [way] of tried) assert.ok(live.otherWays({ ...WISH, origin: 'beijing', days: 5 }, tried, way).some(([w]) => w === way), `${way}`);
  // a ready-made route or a cruise is one trip, so there is nothing to choose
  assert.deepEqual(live.waysFor({ origin: 'la', only: ['lv'] }), []);
  assert.deepEqual(live.waysFor({ origin: 'la', voyage: { port: 'port_los_angeles' } }), []);
});

test('the days off of a trip with a cruise are spent ashore', () => {
  const ask = { origin: 'atlanta', end: '', days: 25, radius: 300, widest: 1000, idealHours: 6.5, limitHours: 9, safetyWeight: 75, mixPct: 30, today: '2027-06-01', voyage: { port: 'port_miami', to: '', nights: 7, at: [] } };
  for (const [restDays, want] of [[-1, 2], [0, 0], [4, 4]]) {
    const p = sea.planTrip({ ...ask, restDays });
    assert.deepEqual([p.days.length, p.days.filter(d => d.stay).length, p.days.filter(d => d.cruise && !d.cruise.ashore).length], [25, want, 7], restDays);
  }
});
test('which way a route goes is read from its stops', () => {
  assert.equal(Math.round(live.heading({ stops: ['shanghai'] }, 'beijing') / 45) % 8, 3);
  assert.equal(Math.round(live.heading({ stops: ['lv'] }, 'la') / 45) % 8, 1);
  assert.equal(Math.round(live.heading({ stops: ['sedona'] }, 'la', 'denver') / 45) % 8, 4, 'south of the line to Denver');
});
test('a high limit is not used up: no day goes over nine hours where the days allow it', () => {
  for (const origin of ['beijing', 'la', 'paris']) for (const limitHours of [9, 12.5, 14]) {
    const plan = live.planTrip({ ...WISH, origin, days: 5, limitHours, departHour: 6.5, radius: 700, widest: 0 });
    assert.ok(Math.max(...plan.days.map(d => d.driveHours)) <= 9.01, `${origin} ${limitHours}`);
    // what the page works out from the stops afterwards is the same trip
    const again = live.buildItinerary({ ...WISH, origin, end: origin, selectedIds: plan.stops, days: 5, limitHours, departHour: 6.5, reverse: plan.reverse });
    assert.deepEqual(again.days.map(d => d.driveHours), plan.days.map(d => d.driveHours));
  }
  // where there is no other way the limit counts: this must-visit place takes more than nine hours on some day
  const via = P.find(p => live.countryOf(p) === 'US' && !p.minor && (h => h > 9.1 && h < 9.7)(live.legInfo('la', p.id).hours)).id;
  const far = { ...WISH, origin: 'la', via, days: 2, radius: 1000, widest: 0 };
  assert.ok(live.planTrip(far).minDays > 2, via);
  const long = live.planTrip({ ...far, limitHours: 14 });
  assert.ok(long.minDays <= 2 && long.route.includes(via) && long.days.every(d => d.driveHours > 9), via);
});

test('Simplified Chinese lists Hong Kong, Macau and Taiwan under China, and no other language does', () => {
  for (const code of ['HK', 'MO', 'TW']) for (const { lang } of PAGES) assert.equal(core.listedUnder(code, lang), lang === 'zh-CN' ? 'CN' : code, `${code} ${lang}`);
  for (const code of ['CN', 'JP', 'KR', 'US']) assert.equal(core.listedUnder(code, 'zh-CN'), code);
  const under = (path, id) => { const html = read(`${path}.html`); return [...html.slice(0, html.indexOf(`/${path}/${id}"`)).matchAll(/<h4>([^<]+)<\/h4>/g)].pop()[1]; };
  for (const id of ['ea-tw', 'tw-loop']) {
    assert.deepEqual(['zh-hans', 'zh-hant', 'en'].map(path => under(path, id)), ['中国', '台灣', 'Taiwan'], id);
    const page = path => read(`${path}/${id}.html`).match(/<nav class="crumbs">[\s\S]*?<\/nav>/)[0].split(' / ').pop();
    assert.deepEqual(['zh-hans', 'zh-hant', 'en'].map(page), ['中国</nav>', '台灣</nav>', 'Taiwan</nav>'], id);
    assert.ok(read(`zh-hans/${id}.html`).includes(`更多路线：中国</h2>\n<ul><li><a href="/zh-hans/${id === 'ea-tw' ? 'tw-loop' : 'ea-tw'}">`), 'the other route round the island first');
  }
  assert.ok(!/<h4>(台湾|香港|澳门)/.test(read('zh-hans.html')));
  // only the lists: the rules of the road and the numbers to call stay those of each place
  for (const code of ['HK', 'MO', 'TW']) assert.ok(DRIVING.countries[code] && JSON.parse(read('data/emergency.json')).countries[code], code);
  assert.deepEqual(['taipei', 'hongkong', 'macau'].map(id => core.countryAt(D.POIS[id])), ['TW', 'HK', 'MO']);
});

test('each language has a page of its own for search engines, and they all point to one another', () => {
  const links = html => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(m => m.slice(1)), one = (html, re) => { const all = [...html.matchAll(re)]; assert.equal(all.length, 1, String(re)); return all[0][1]; };
  const app = read('index.html'), all = [...PAGES.map(p => [p.tag, `${SITE}/${p.path}`]), ['x-default', `${SITE}/`]], n = Object.keys(D.TOURS.trips).length, titles = new Set(), descs = new Set();
  assert.equal(PAGES.length, text.LANG_COL && Object.keys(text.LANG_COL).length);
  assert.deepEqual(PAGES.map(p => p.lang).sort(), Object.keys(text.LANG_COL).sort());
  const open = read('.assetsignore').split('\n').filter(l => l[0] === '!').map(l => l.slice(1));
  for (const { path, tag, lang } of [{ path: '', tag: 'en', lang: 'en' }, ...PAGES]) {
    const html = path ? read(`${path}.html`) : app.slice(0, app.indexOf('<div id="app">')); // of the app, what comes before it
    assert.ok(html.includes(`<html lang="${tag}"`), path);
    assert.deepEqual(links(html), all, path); // Google leaves out those that are not returned
    assert.equal(one(html, /<link rel="canonical" href="([^"]+)">/g), `${SITE}/${path}`);
    const title = one(html, /<title>([^<]+)<\/title>/g), desc = one(html, /<meta name="description" content="([^"]+)">/g);
    assert.match(title, /^RoadTrip Butler/);
    assert.ok(title.length <= (/^(zh|ja|ko)/.test(lang) ? 45 : 75), title);
    assert.ok(desc.includes(n) && !/undefined|null|NaN|\{|\|/.test(title + desc), desc);
    titles.add(title); if (path) descs.add(desc);
    for (const [, src] of html.matchAll(new RegExp(`(?:content|href)="${SITE}/([\\w./-]+\\.(?:jpg|png))"`, 'g'))) assert.ok(existsSync(new URL('../' + src, import.meta.url)), src);
    // the picture of a shared link: of the size the page says, and at an address that is new whenever the picture is
    const [, name, mark] = html.match(new RegExp(`<meta property="og:image" content="${SITE}/share/([\\w-]+)\\.jpg\\?v=(\\w{8})">`)), jpg = readFileSync(new URL(`../share/${name}.jpg`, import.meta.url));
    assert.equal(name, path || 'en');
    assert.equal(mark, createHash('sha256').update(jpg).digest('hex').slice(0, 8), `share/${name}.jpg has changed: build again`);
    const frame = jpg.indexOf(Buffer.from([0xff, 0xc0]));
    assert.deepEqual([jpg.readUInt16BE(frame + 7), jpg.readUInt16BE(frame + 5)], [1200, 630]);
    assert.ok(jpg.length < 3e5, name);
    if (!path) continue;
    assert.ok(open.includes(`${path}.html`), `${path}.html is not published`);
    assert.ok(Buffer.byteLength(html) < 2e5, 'opens at once, and far below the 2 MB that Googlebot reads');
    const body = html.slice(html.indexOf('<body>'));
    assert.ok(!/undefined|NaN|\{\w+\}|SJRT/.test(body), path);
    assert.deepEqual([...body.matchAll(/#go\?lang=([\w-]+)&amp;tour=(\w+)/g)].map(m => (assert.equal(m[1], lang), m[2])).sort(), Object.keys(D.TOURS.trips).sort(), 'every route once');
    assert.equal((body.match(/<h1/g) || []).length, 1);
    if (lang === 'zh-CN') assert.ok(![...CHARS.from].some(c => !'乾著'.includes(c) && body.replace(/繁體中文|日本語/g, '').includes(c)), 'only Simplified characters');
  }
  assert.equal(titles.size, PAGES.length + 1);
  assert.equal(descs.size, PAGES.length);
  assert.ok(Buffer.byteLength(app.slice(0, app.indexOf('<div id="app">'))) < 1e6, 'the app says what it is within the part Googlebot reads');
  assert.equal(JSON.parse(one(app, /<script type="application\/ld\+json">(\{[^<]*"@type":"WebSite"[^<]*\})<\/script>/g)).name, 'RoadTrip Butler');
  assert.deepEqual([...read('sitemap.xml').matchAll(/<loc>([^<]+)</g)].map(m => m[1]), [`${SITE}/`, ...PAGES.map(p => `${SITE}/${p.path}`), ...ROUTE_PAGES.flatMap(p => core.TOURS.map(x => `${SITE}/${p.path}/${slugOf(x.id)}`))]);
  assert.ok(read('robots.txt').includes(`Sitemap: ${SITE}/sitemap.xml`) && !read('robots.txt').includes('Disallow'));
  assert.deepEqual(Object.keys(TEXTS).sort(), Object.keys(text.LANG_COL).sort());
  assert.deepEqual(open.filter(f => !/^(share|en|zh-hans|zh-hant)\//.test(f)).sort(), ['index.html', 'version.txt', 'sw.js', 'manifest.webmanifest', 'icon-512.png', 'icon-mask-512.png', 'sitemap.xml', 'robots.txt', 'favicon.png', 'favicon.ico', 'parts/', 'parts/*/', 'parts/*/*.json', 'photos/', 'photos/*.webp', 'anime/', 'anime/*.webp', '.well-known/', '.well-known/assetlinks.json', ...PAGES.map(p => `${p.path}.html`)].sort(), 'nothing else is published');
});

test('the same logo stands on every page, and is there for browsers and search engines', () => {
  const home = read('index.html').slice(0, 400000), pin = LOGO_CSS.match(/M15[^']+/)[0];
  assert.ok(ICON_CSS.includes(pin) && home.includes(LOGO_CSS), 'app');
  for (const f of ['en.html', 'ar.html', 'zh-hans.html']) assert.ok(read(f).includes(LOGO_CSS), f);
  for (const f of ['en/jp-hokkaido.html', 'zh-hant/tw-loop.html']) assert.ok(read(f).includes(ICON_CSS) && /<a class="home"/.test(read(f)), f);
  // Google takes the logo from the home page alone; a square of 112 pixels at least
  const facts = [...home.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.deepEqual(facts.map(x => [x['@type'], x.name]), [['WebSite', 'RoadTrip Butler'], ['Organization', 'RoadTrip Butler']]);
  const file = facts[1].logo.replace('https://roadtripbutler.com/', ''), png = readFileSync(new URL(`../${file}`, import.meta.url));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [512, 512]);
  // the small one: three sizes, each a picture where the list says it is
  const ico = readFileSync(new URL('../favicon.ico', import.meta.url));
  assert.deepEqual([0, 1, 2].map(i => ico[6 + 16 * i]), [16, 32, 48]);
  for (const i of [0, 1, 2]) assert.equal(ico.subarray(ico.readUInt32LE(18 + 16 * i)).subarray(1, 4).toString(), 'PNG');
  assert.match(home, /<link rel="icon"[^>]*favicon\.png">\n<link rel="icon"[^>]*favicon\.ico">/);
});

test('each page of a suggested route is shared with a picture of that route', () => {
  const data = pageData(read('index.html')), core = new Function(`${read('src/core.js')};return createCore`)()(data), pictures = routePictures({ core, data, read, toSimplified }), marks = JSON.parse(read('data/route_pictures.json')), ignore = read('.assetsignore').split('\n');
  assert.deepEqual(Object.keys(marks), Object.keys(pictures), 'every route in every language, and none that is gone');
  assert.deepEqual(Object.keys(pictures).filter(k => marks[k] !== markOf(pictures[k])), [], 'the route or its words have changed: node tools/route_pictures.mjs, then build again');
  const seen = new Set();
  for (const { path, lang } of ROUTE_PAGES) {
    assert.ok(ignore.includes(`!share/${path}/`) && ignore.includes(`!share/${path}/*.jpg`), 'published');
    assert.deepEqual(readdirSync(new URL(`../share/${path}/`, import.meta.url)).sort(), core.TOURS.map(x => `${slugOf(x.id)}.jpg`).sort());
    for (const x of core.TOURS) {
      const key = `${path}/${slugOf(x.id)}`, html = read(`${key}.html`), p = pictures[key], jpg = readFileSync(new URL(`../share/${key}.jpg`, import.meta.url)), mark = createHash('sha256').update(jpg).digest('hex').slice(0, 8);
      assert.ok(html.includes(`<meta property="og:image" content="${SITE}/share/${key}.jpg?v=${mark}">`), `${key}: build again`);
      const frame = jpg.indexOf(Buffer.from([0xff, 0xc0]));
      assert.deepEqual([jpg.readUInt16BE(frame + 7), jpg.readUInt16BE(frame + 5)], [1200, 630]);
      assert.ok(jpg.length < 3e5, key); // some chats leave out what is larger
      seen.add(mark);
      // It says what the page says.
      const title = html.match(/<title>([^<]+)</)[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'");
      assert.ok(title.includes(p.name) && title.includes(p.sum.split(' ')[0]) && (/\d ?(km|mi|公里|英里)/.test(p.sum) ? html.replace(/\s/g, '').includes(p.sum.split(' · ')[1].replace(/\s/g, '')) : ['gr_islands', 'es_canaries', 'es_balearic'].includes(x.id)), `${key}: ${p.name}, ${p.sum}`); // from island to island by ferry alone there is no distance to give
      assert.ok(p.stops.length >= Math.min(3, x.stops.length - 1) && p.stops.every(s => s.sights.length), `${key} has something to say of each`);
      if (x.end && x.end !== x.origin) assert.ok(p.map.pins.length > 1 && p.stops.at(-1).days.includes(`${x.days || core.plainTour(x).days.length}`), `${key} shows where it ends`);
      if (lang === 'zh-CN') { const said = JSON.stringify([p.name, p.sum, p.stops, p.chips, p.free, p.credit]); assert.equal(toSimplified(said), said); }
      // A route in China stands on no map, and a line over the water or through the air is a dashed one.
      assert.equal(p.map.plain, x.stops.some(id => core.countryOf(data.POIS[id]) === 'CN'), key);
      const lons = p.map.lines.flatMap(l => l.pts.map(q => q[1]));
      assert.ok(Math.max(...lons) - Math.min(...lons) < 180, key);
    }
  }
  assert.equal(seen.size, Object.keys(pictures).length, 'no two are the same');
  // The sights written down for stops without a list are named in the text of their page, and none is written down in vain.
  const wanted = new Set(Object.values(pictures).flatMap(p => p.stops.map(s => s.id)));
  for (const [id, zh, en] of read('data/route_sights.txt').trim().split('\n').map(l => l.split('\t'))) {
    const x = core.TOURS.find(y => y.stops.includes(id)), text = path => read(`${path}/${slugOf(x.id)}.html`).split(`id="${id}"`)[1].split('</section>')[0].replace(/&amp;/g, '&').replace(/&#39;/g, "'").toLowerCase();
    assert.ok(wanted.has(id) && !text('en').includes('<li><b>'), id);
    for (const [path, names] of [['zh-hant', zh.split('、')], ['zh-hans', toSimplified(zh).split('、')], ['en', en.split(' · ')]]) for (const n of names) assert.ok(text(path).includes(n.toLowerCase()), `${id}: ${n}`);
  }
  const of = id => pictures[`zh-hant/${id}`];
  assert.deepEqual([of('hawaii').sum, pictures['zh-hans/hawaii'].sum, pictures['en/oc-pacific'].sum, of('is-ring').sum], ['5 天 · 開車 28 英里 · 搭機 4 段', '5 天 · 开车 28 英里 · 乘机 4 段', '11 days · 185 km by car · 9 flights · 1 ferry', '5 天 · 1,477 公里'], 'what is flown or sailed is not driven');
  assert.ok(of('hawaii').map.lines.filter(l => !l.sea).length === 1 && of('is-ring').map.lines.every(l => !l.sea) && of('hr-coast').map.lines.some(l => l.sea));
  // A rule is only told when it holds all the way: Utah and Scotland have limits of their own.
  assert.ok(of('is-ring').chips.includes('酒測上限 0.02%') && !of('us-ut5').chips.join().includes('酒測') && !of('gb-highlands').chips.join().includes('酒測') && of('eu-west').chips.includes('經過 4 國') && !of('oc-pacific').chips.join().includes('國'));
  assert.ok(of('jp-hokkaido').chips.includes('報警 110') && of('is-ring').chips.includes('緊急電話 112'));
});

test('each suggested route has a page of its own in English and Chinese that can stand alone', () => {
  const titles = new Set(), descs = new Set(), stripped = s => s.replace(/<(style|script|svg)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const traditional = [...CHARS.from].filter(c => !'乾著'.includes(c));
  assert.deepEqual(ROUTE_PAGES.map(p => p.path).sort(), ['en', 'zh-hans', 'zh-hant']); // the languages the texts exist in
  const ignore = read('.assetsignore').split('\n');
  for (const page of ROUTE_PAGES) {
    const { path, lang } = page, list = read(`${path}.html`);
    assert.ok(ignore.includes(`!${path}/`) && ignore.includes(`!${path}/*.html`), `${path}/ is published`);
    assert.deepEqual(readdirSync(new URL(`../${path}/`, import.meta.url)).sort(), core.TOURS.map(x => `${slugOf(x.id)}.html`).sort(), 'no page is left over from a route that is gone');
    for (const x of core.TOURS) {
      const slug = slugOf(x.id), url = `/${path}/${slug}`, html = read(`${path}/${slug}.html`), body = html.slice(html.indexOf('<body>')), words = stripped(body);
      const title = html.match(/<title>([^<]+)</)[1], desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
      assert.ok(list.includes(`<a href="${url}">`), `${url} is linked from the list`);
      assert.ok(html.includes(`<link rel="canonical" href="${SITE}${url}">`));
      assert.deepEqual([...html.matchAll(/hreflang="([^"]+)" href="https:\/\/roadtripbutler\.com([^"]+)"/g)].map(m => m.slice(1)), [...ROUTE_PAGES.map(p => [p.tag, `/${p.path}/${slug}`]), ['x-default', `/en/${slug}`]], url);
      titles.add(title); descs.add(desc);
      assert.ok(!/undefined|NaN|\[object|\{\w+\}|SJRT/.test(words + title + desc), url);
      assert.ok(Buffer.byteLength(html) < (x.days > 90 ? 7e5 : 3e5) && words.length > 900, `${url} has something to say`);
      assert.ok(body.includes(`href="/#go?lang=${lang}&amp;tour=${x.id}"`), 'and opens its route on the map');
      const ids = [...body.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
      assert.deepEqual([...ids].sort(), [...new Set(x.stops)].sort(), `${url}: every stop once`);
      for (const [, id] of body.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), `${url}#${id}`);
      for (const [, to] of body.matchAll(/href="\/([\w-]+\/[\w-]+)"/g)) assert.ok(existsSync(new URL(`../${to}.html`, import.meta.url)), to);
      assert.equal((body.match(/<h1/g) || []).length, 1);
      // Chinese in English pages is only what stands on a sign or in an app, in quotation marks, or a stop's own name.
      if (lang === 'en') assert.ok(!/[\u3400-\u9fff]/.test(stripped(body.replace(/<h3>.*?<\/h3>|<nav class="langs">.*?<\/nav>/g, '')).replace(/"[^"]*"/g, '')), `${url}: ${stripped(body.replace(/<h3>.*?<\/h3>|<nav class="langs">.*?<\/nav>/g, '')).replace(/"[^"]*"/g, '').match(/.{0,30}[\u3400-\u9fff]+.{0,20}/)?.[0]}`);
      if (lang === 'zh-CN') assert.ok(!traditional.some(c => body.replace(/<nav class="langs">.*?<\/nav>/g, '').includes(c)), `${url}: only Simplified characters`);
      if (lang === 'zh-CN') { const said = title + desc + stripped(body.replace(/<nav class="langs">.*?<\/nav>/g, '')); assert.equal(toSimplified(said), said, `${url}: the words of the mainland`); }
      const crumbs = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]).itemListElement;
      assert.deepEqual(crumbs.map(c => c.position), [1, 2, 3]);
      assert.equal(crumbs[2].item, SITE + url);
    }
  }
  assert.equal(titles.size, ROUTE_PAGES.length * core.TOURS.length);
  assert.equal(descs.size, titles.size);
  // Flights are not counted as driving, and a route across the date line is drawn as one.
  const pacific = read('en/oc-pacific.html');
  assert.match(pacific, /about 3 hr, flights: 9, ferries: 1/);
  assert.ok([...pacific.matchAll(/<circle cx="([\d.]+)"/g)].map(m => +m[1]).sort((a, b) => a - b).every((v, i, all) => !i || v - all[i - 1] < 200));
});

test('the page brings the places, and the rest stands in files that are named after what is in them', () => {
  const page = read('index.html'), files = filesIn(page), part = p => pageData(page, [p]), [places, routes, cards] = ['places', 'routes', 'cards'].map(part);
  assert.deepEqual([...page.matchAll(/<script type="application\/json" id="data-([\w-]+)">/g)].map(m => m[1]), ['files', 'places']);
  assert.ok(page.indexOf('id="data-places"') < page.indexOf('function startApp()'));
  assert.ok(Buffer.byteLength(page) < 2.4e6, 'what a first visit waits for stays small');
  // Every file there is is named by the page, holds what its folder says, and stays far below the 25 MiB that Cloudflare takes.
  const all = Object.values(files).flatMap(Object.keys);
  assert.deepEqual(readdirSync(new URL('../parts/', import.meta.url)).sort(), all.map(f => f.split('/')[0]).sort());
  for (const f of all) {
    const body = readFileSync(new URL(`../parts/${f}`, import.meta.url));
    assert.equal(createHash('sha256').update(body).digest('hex').slice(0, 10), f.split('/')[0], f);
    assert.ok(body.length < 2.3e6, `${f} is short enough to read in one go`);
  }
  // `_headers` lets browsers keep them for good, and the photos, whose address says which picture it is.
  assert.deepEqual([...read('_headers').matchAll(/^(\/\S+)\n  Cache-Control: (.*)$/gm)].map(m => m.slice(1)), ['/parts/*', '/photos/*', '/anime/*'].map(p => [p, 'public, max-age=31536000, immutable']));
  assert.deepEqual(Object.keys(places.POIS).sort(), Object.keys(cards.POIS).sort());
  assert.ok(Object.keys(D.POIS).every(id => id in places.POIS));
  assert.ok(routes.ROAD_LINES.roads.length > 900 && !places.ROAD_LINES, 'no figures without the roads');
  // A list too long for one file is cut, and is whole again once the pieces have come, in their order.
  const pieces = Object.keys(files.roads).map(f => JSON.parse(read(`parts/${f}`)).ROAD_LINES || {}), rest = pieces.flatMap(x => x['roads+'] || []);
  assert.ok(rest.length && !('roads+' in routes.ROAD_LINES));
  assert.deepEqual(routes.ROAD_LINES.roads, [...pieces.find(x => x.roads).roads, ...rest]);
  assert.equal(routes.ROAD_LINES.roads.length, routes.ROAD_COUNTRIES.roads.split(',').length);
  for (const id of ['la', 'zion']) assert.ok(places.POIS[id].name && !places.POIS[id].summary && cards.POIS[id].summary && cards.POIS[id].truth.fact, id);
  assert.deepEqual(Object.keys(places.CITY_MICRO).sort(), Object.keys(cards.CITY_MICRO).sort());
  assert.ok(places.CITY_MICRO.la.center && !places.CITY_MICRO.la.zones && cards.CITY_MICRO.la.zones.length, 'the zones come with the cards');
  // Whatever comes last leaves an empty place for the app to begin with, or it would stop at the start.
  for (const key of [...Object.keys(routes), ...Object.keys(cards)]) assert.ok(key in places || ['ROAD_LINES', 'ROAD_COUNTRIES', 'PORT_ROADS', 'SIGHT_COUNTS', 'WINTER', 'LODGING'].includes(key), key);
  assert.equal(page.match(/<meta name="version" content="(\w+)">/)[1], read('version.txt').trim());
  assert.ok(page.slice(0, 5000).includes('<meta name="version"') && page.trimEnd().endsWith('</html>'), 'as sw.js looks for it');
  const { icons } = JSON.parse(read('manifest.webmanifest'));
  for (const { src } of icons) assert.ok(existsSync(new URL(`..${src}`, import.meta.url)), src);
});

test('a report from a card is kept, and what is not one is turned away', async () => {
  const { makeD1 } = await import('./d1.mjs'), { default: worker, ABOUT } = await import('../src/worker.js');
  const { db, DB } = makeD1(), SITE = 'https://roadtripbutler.com';
  const send = async (body, { env = { DB }, path = '/api/report', method = 'POST', ...headers } = {}) => (await worker.fetch(new Request(SITE + path, { method, headers: { origin: SITE, 'content-type': 'application/json', ...headers }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }),
    env)).status;
  const good = { card: '四角紀念碑 Four Corners Monument', about: 'price', message: "每輛車 $10\n不是每人 '); DROP TABLE reports; --\u0007", source: '上週去過', lang: 'zh-TW', version: 'abc', key: 'fcm/' };
  assert.equal(await send(good), 201); // the table is made by the first one
  const [first] = db.prepare('SELECT * FROM reports').all();
  assert.match(first.time_utc, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.deepEqual([first.card, first.about, first.message, first.source, first.lang, first.version, first.key, first.site], [good.card, 'price', "每輛車 $10\n不是每人 '); DROP TABLE reports; --", '上週去過', 'zh-TW', 'abc', 'fcm/', 'roadtripbutler.com']);
  const kept = () => db.prepare('SELECT COUNT(*) n FROM reports').get().n;
  for (const [status, body, how] of [[400, '{'], [400, 'null'], [400, { ...good, message: ' ' }], [400, { ...good, card: '' }], [400, { ...good, about: 'spam' }], [400, { ...good, message: { a: 1 } }], [413, { ...good, message: 'x'.repeat(9000) }],
    [403, good, { origin: 'https://other.example' }], [403, good, { origin: 'null' }], [403, good, { 'content-type': 'text/plain' }], [404, good, { path: '/api/other' }], [404, good, { path: '/nothing', method: 'GET' }], [405, good, { method: 'GET' }],
    [429, good, { env: { DB, LIMIT: { limit: async () => ({ success: false }) } } }], [503, good, { env: {} }], [201, { ...good, website: 'x' }]]) assert.equal(await send(body, how), status, JSON.stringify([body, how]).slice(0, 200));
  assert.equal(kept(), 1, 'nothing of that was kept');
  assert.equal(await send({ ...good, message: 'x'.repeat(3000), source: undefined, lang: 5 }, { env: { DB, LIMIT: { limit: async () => ({ success: true }) } } }), 201);
  assert.deepEqual({ ...db.prepare('SELECT length(message) m, source, lang FROM reports WHERE id = 2').get() }, { m: 1000, source: '', lang: '' });
  // 300 in 24 hours, and then no more until the oldest of them is a day old
  while (kept() < 300) db.prepare("INSERT INTO reports (time_utc, card) SELECT time_utc, 'x' FROM reports WHERE id = 1").run();
  assert.equal(await send(good), 429);
  db.prepare("UPDATE reports SET time_utc = '2020-01-01 00:00' WHERE id = 1").run();
  assert.equal(await send(good), 201);
  assert.equal(await send(good), 429);
  // the page offers what the other end takes, and each has a name
  const offered = JSON.parse(read('src/app.js').match(/const REPORT_ABOUT = (\[.*?\]);/)[1].replaceAll("'", '"'));
  assert.deepEqual(offered, ABOUT);
  assert.ok(ABOUT.every(k => text.STRINGS[`report_${k}`]));
});

test('a trip is kept under a short address, and nothing else is', async () => {
  const { makeD1 } = await import('./d1.mjs'), { default: worker } = await import('../src/worker.js'), { PARTS, cleanTrip, tellTrip } = await import('../src/trips.js'), { default: PLACES } = await import('../src/places.js');
  const { db, DB } = makeD1(), SITE = 'https://roadtripbutler.com';
  const ask = (path, { body, env = { DB }, method = body === undefined ? 'GET' : 'POST', ...headers } = {}) => worker.fetch(new Request(SITE + path, { method, headers: { ...(method === 'POST' && { origin: SITE, 'content-type': 'application/json' }), ...headers }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), env, { waitUntil() {} });
  const send = async (body, how) => { const r = await ask('/api/trip', { body, ...how }); return [r.status, r.headers.get('content-type') && (await r.json()).id]; };
  assert.equal((await ask('/t/Ab3dE6gH')).status, 404, 'before there is a table');
  const good = { trip: 'o=la&s=la.lv.zion.arches&tripDays=9&startDate=2027-04-01&stays=zion-2', way: 'la.lv.zion.arches.la', lang: 'zh-TW', days: 9, dist: '1650mi', tour: '' };
  const [status, id] = await send(good);
  assert.equal(status, 201);
  assert.match(id, /^[2-9A-HJ-NP-Za-km-z]{8}$/);
  assert.deepEqual(await send(good), [200, id], 'the same trip has the same address');
  assert.deepEqual(await send({ ...good, trip: good.trip.split('&').reverse().join('&') }), [200, id], 'in whatever order it comes');
  const [, other] = await send({ ...good, lang: 'en' });
  assert.notEqual(other, id);
  assert.deepEqual(Object.keys(db.prepare('SELECT * FROM trips').get()), ['n', 'id', 'made_utc', 'trip', 'way', 'lang', 'days', 'dist', 'tour']);
  // what is no trip, or has words of its own
  const kept = () => db.prepare('SELECT COUNT(*) n FROM trips').get().n, t = x => ({ ...good, trip: `${good.trip}&${x}` });
  for (const [status, body, how] of [[400, '{'], [400, 'null'], [400, []], [400, t('name=Ann')], [400, t('x=%3Cscript%3E')], [400, t('o=lv')], [400, t('e=nowhere')], [400, t('via=constructor')], [400, t('tour=toString')], [400, t('radius=1e9')], [400, t('timed=maybe')],
    [400, t('cruise=miami~7~Call me')], [400, t('e=la~call me now')], [400, { ...good, trip: 's=lv' }], [400, { ...good, trip: 5 }], [400, { ...good, way: 'la.lv.<b>' }], [400, { ...good, way: '' }], [400, { ...good, lang: 'xx' }], [400, { ...good, lang: 'toString' }], [400, { ...good, days: 0 }],
    [400, { ...good, days: '9' }], [400, { ...good, dist: 'far' }], [400, { ...good, tour: 'Hello' }], [413, { ...good, trip: 'x'.repeat(13000) }], [403, good, { origin: 'https://other.example' }], [403, good, { 'content-type': 'text/plain' }], [405, undefined, {}],
    [429, { ...good, days: 8 }, { env: { DB, LIMIT: { limit: async () => ({ success: false }) } } }], [503, good, { env: {} }]]) assert.equal((await send(body, how))[0], status, JSON.stringify([body, how]).slice(0, 200));
  assert.equal(kept(), 2, 'nothing of that was kept');
  // the page: what a chat shows, and on to the map
  const read = async (path, how) => { const r = await ask(path, how); return [r.status, await r.text(), r]; }, page = (await read(`/t/${id}`))[1];
  assert.ok(page.includes('<meta property="og:title" content="洛杉磯 → 拱門國家公園 → 洛杉磯 | 9 天">') && page.includes('content="1,650 英里 · 拉斯維加斯、錫安國家公園、拱門國家公園"'), page);
  assert.ok(page.includes(`content="${SITE}/t/${id}.png"`) && page.includes('content="noindex"') && !page.includes('2027-04-01"'), 'the date is in the link only');
  const to = JSON.parse(page.match(/location\.replace\((".*?")\)/)[1]);
  assert.equal(to, `/#trip?${good.trip}&t=${id}`);
  const pdf = (await read(`/t/${id}?pdf`))[1];
  assert.ok(pdf.includes('9 天 (PDF)"') && pdf.includes(`&view=pdf&t=${id}`) && !(await read(`/t/${id}?view=x`))[1].includes('view='));
  // its picture is a whole PNG of the size the page names
  const png = Buffer.from(await (await ask(`/t/${id}.png`)).arrayBuffer()), { inflateSync } = await import('node:zlib'), data = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8);
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], ['width', 'height'].map(k => +page.match(new RegExp(`og:image:${k}" content="(\\d+)"`))[1]));
  assert.equal(inflateSync(data).length, (png.readUInt32BE(16) + 1) * png.readUInt32BE(20));
  // a suggested route has its own picture; a stay in one place has no way to draw
  const tour = core.tour('is_ring'), [, ring] = await send({ trip: `o=${tour.origin}&s=${tour.stops.join('.')}&tour=is_ring`, way: [...tour.stops, tour.origin].join('.'), lang: 'en', days: 8, dist: '900mi', tour: 'is_ring' }), [, one] = await send({ trip: 'o=tokyo&s=tokyo', way: 'tokyo', lang: 'ja', days: 2, dist: '0km', tour: '' });
  assert.ok((await read(`/t/${ring}`))[1].includes(`${SITE}/share/en/is-ring.jpg`));
  assert.ok((await read(`/t/${one}`))[1].includes(`${SITE}/share/ja.jpg`));
  // links that lead nowhere say so in the visitor's language; a stop that has left the map since does no harm
  for (const [path, how, status, says] of [['/t/', {}, 404, 'RoadTrip'], ['/t/22222222', { 'accept-language': 'zh-CN,zh' }, 404, '找不到这个行程'], ['/t/22222222', { 'accept-language': 'xx, fr-CA;q=.8' }, 404, 'introuvable'], [`/t/${id}/x`, {}, 404, 'not found'], [`/t/${id}`, { env: {} }, 503, 'try again'], ['/t/22222222.png', {}, 404, '']]) { const [s, body] = await read(path, how); assert.equal(s, status, path); assert.ok(body.includes(says), path + body); }
  db.prepare("INSERT INTO trips (id, trip, way, lang, days, dist, tour) VALUES ('33333333', 'o=gone&s=gone.lv.zion&tour=gone', 'gone.lv!zion.gone', 'en', 3, '100mi', 'gone')").run();
  assert.equal((await read('/t/33333333'))[0], 200);
  assert.equal((await ask('/t/33333333.png')).status, 200);
  // 3,000 in 24 hours, and then no more; what is there already still has its address
  db.exec("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3000) INSERT INTO trips (id, made_utc) SELECT 'n' || x, '2099-01-01 00:00' FROM c");
  assert.deepEqual(await send({ ...good, days: 7 }), [429, null]);
  assert.deepEqual(await send(good), [200, id]);
  db.prepare("UPDATE trips SET made_utc = '2020-01-01 00:00' WHERE id = 'n1'").run();
  assert.equal((await send({ ...good, days: 7 }))[0], 201);
  // both ends speak of the same: every part of a link of the app, every place, route and cruise
  const js = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), keys = [...js.match(/const FRESH = \{(.*?)\};/)[1].matchAll(/(\w+):/g)].map(m => m[1]), prefs = JSON.parse(js.match(/const PLAN_PREFS = (\[.*?\]);/)[1].replaceAll("'", '"'));
  assert.deepEqual(Object.keys(PARTS).sort(), ['o', 's', 'e', 'cruise', ...keys.filter(k => k !== 'voyage'), 'radius', 'detour', 'rangeSet', ...prefs].sort());
  const here = P.map(p => p.id), there = Object.keys(PLACES.at);
  assert.deepEqual([here.filter(id => !PLACES.at[id]), there.filter(id => !D.POIS[id] && !/^(u|port)_/.test(id))], [[], []]);
  for (const [name, x] of Object.entries(CRUISE.ports)) for (const trip of x.trips.filter(y => !y.ends_at)) { const port = `port_${name.replace(/^port_/, '')}`, q = new URLSearchParams({ o: port, s: port }); q.set('cruise', `${port}~7~${trip.name}`); assert.ok(cleanTrip(String(q)), trip.name); }
  for (const lang of PLACES.langs) for (const x of core.TOURS) assert.ok(tellTrip({ trip: `o=${x.origin}&s=${x.stops.join('.')}`, way: x.stops.join('.'), lang, days: 9, dist: '99km', tour: x.id }).title.length > 6, x.id);
});

test('a route a visitor offers waits until the owner has read it', async () => {
  const { makeD1 } = await import('./d1.mjs'), { default: worker } = await import('../src/worker.js'), { CONTACT } = await import('../src/routes.js');
  const { db, DB } = makeD1(), SITE = 'https://roadtripbutler.com', KEY = 'a long enough key 密碼', env = { DB, REVIEW_KEY: KEY };
  const post = async (path, body, { env: e = env, ...headers } = {}) => { const r = await worker.fetch(new Request(SITE + path, { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), e, { waitUntil() {} }); return [r.status, r.headers.get('content-type') && await r.json()]; };
  const seen = async () => { const r = await worker.fetch(new Request(`${SITE}/api/routes`), env, { waitUntil() {} }); return [r.status, await r.json()]; };
  assert.deepEqual(await seen(), [200, []], 'before there is a table');
  const good = { trip: 'o=la&s=la.lv.zion&tripDays=5', lang: 'zh-TW', days: 5, dist: '900mi', month: 4, title: '  錫安\n慢慢走 ', note: '第二天走 Narrows。\n記得帶水鞋 <b>', nick: '小明' };
  assert.deepEqual(await post('/api/routes', good), [201, null]);
  assert.deepEqual(await post('/api/routes', { ...good, title: 'again' }), [200, null], 'the same trip waits once');
  assert.deepEqual(await seen(), [200, []], 'nobody sees it yet');
  // nothing with an address in it, no date, no place governments warn of, and not whatever anybody makes up
  for (const [status, body, how] of [[400, { ...good, title: '' }], [400, { ...good, note: ' ' }], [400, { ...good, trip: `${good.trip}&startDate=2027-04-01` }], [400, { ...good, trip: 'o=lviv&s=lviv.uzhhorod' }], [400, { ...good, trip: 'o=elpaso&s=elpaso&e=ciudadjuarez' }], [400, { ...good, trip: 'o=x&s=y' }],
    [400, { ...good, month: 13 }], [400, { ...good, month: 'May' }], [400, { ...good, days: 0 }], [400, { ...good, lang: 'xx' }], [400, { ...good, note: 'see https://spam.example' }], [400, { ...good, nick: 'me@mail.example' }], [400, { ...good, note: 'call 0912-345-678 9' }], [400, { ...good, dist: ['5mi'] }], [400, 'null'], [400, '5'], [400, '['],
    [413, { ...good, note: 'x'.repeat(13000) }], [403, good, { origin: 'https://other.example' }], [429, { ...good, trip: 'o=la&s=la.lv' }, { env: { ...env, LIMIT: { limit: async () => ({ success: false }) } } }], [503, good, { env: {} }], [201, { ...good, trip: 'o=la&s=la.lv', website: 'x' }]]) assert.equal((await post('/api/routes', body, how))[0], status, JSON.stringify([body, how]).slice(0, 200));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM routes').get().n, 1);
  for (const fine of ['2027-07-10 出發，5,000 km', 'US-163 到 I-15，$35/車', '10 天 3,200 公里', 'No. 9 road, 1,200 m', 'Kings Canyon...top!']) assert.ok(!CONTACT.test(fine), fine);
  for (const bad of ['www.x.y', 'Example.COM', 'a@b.co', '(555) 010-9999 12', '+86 138 0013 8000']) assert.ok(CONTACT.test(bad), bad);
  // the owner's side: the key is traded for a pass, which is good for half a day and until there is another key
  const signIn = (key, how) => post('/api/review', { key }, how);
  for (const [status, key, how] of [[401, 'wrong'], [401, ''], [401, { a: 1 }], [401, null], [501, KEY, { env: { DB } }], [501, 'short', { env: { DB, REVIEW_KEY: 'short' } }], [403, KEY, { origin: 'https://other.example' }]]) assert.equal((await signIn(key, how))[0], status, JSON.stringify(key));
  const slow = { env: { ...env, LIMIT: { limit: async () => ({ success: false }) } } };
  assert.deepEqual([(await signIn('wrong', slow))[0], (await signIn(KEY, slow))[0]], [429, 429], 'after a few tries in a minute even the right key is turned away, or guessing would not be slowed at all');
  const [, { pass }] = await signIn(KEY), until = +pass.split('.')[0];
  assert.ok(!pass.includes(KEY) && Math.abs(until - Date.now() - 432e5) < 6e4, pass);
  const review = (x, how) => post('/api/review', { pass, ...x }, how);
  for (const [status, x, how] of [[401, { pass: undefined }], [401, { pass: 'x' }], [401, { pass: `${until + 1}.${pass.split('.')[1]}` }], [401, { pass: `${until}.${'0'.repeat(64)}` }], [401, {}, { env: { DB, REVIEW_KEY: 'another key, just as long' } }], [501, {}, { env: { DB } }], [200, {}, slow], [403, {}, { origin: 'https://other.example' }],
    [400, { do: 'other' }], [400, { do: 'toString' }], [400, { do: undefined }], [400, { do: 'show', n: '1' }], [400, { do: 'show', n: 1, title: '', note: 'x' }], [404, { do: 'show', n: 9, title: 'x', note: 'x' }]]) assert.equal((await review({ do: 'list', ...x }, how))[0], status, JSON.stringify([x, how]));
  const now = Date.now;
  try { Date.now = () => until + 1; assert.equal((await review({ do: 'list' }))[0], 401, 'it ends'); } finally { Date.now = now; }
  const [, [one]] = await review({ do: 'list' });
  assert.deepEqual([one.n, one.said, one.note, one.nick, one.month, one.shown_utc, one.trip], [1, '錫安 慢慢走', good.note, '小明', 4, null, good.trip]);
  assert.match(one.title, /^洛杉磯 → 錫安國家公園 → 洛杉磯 \| 5 天$/);
  assert.match(one.about, /900 英里 · 拉斯維加斯、錫安國家公園/);
  assert.equal((await review({ do: 'show', n: 1, title: '錫安慢走', note: one.note, nick: '' }))[0], 200);
  assert.deepEqual(await seen(), [200, [{ n: 1, trip: good.trip, lang: 'zh-TW', days: 5, dist: '900mi', month: 4, title: '錫安慢走', note: good.note, nick: '' }]]);
  assert.equal((await review({ do: 'hide', n: 1 }))[0], 200);
  assert.deepEqual((await seen())[1], []);
  assert.equal((await review({ do: 'drop', n: 1 }))[0], 200);
  assert.deepEqual(await review({ do: 'list' }), [200, []], 'nothing is left of it');
  // no more than 300 wait at a time
  db.exec("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 300) INSERT INTO routes (trip) SELECT 'n' || x FROM c");
  assert.equal((await post('/api/routes', good))[0], 429);
  db.prepare("UPDATE routes SET shown_utc = '2020-01-01 00:00' WHERE trip = 'n1'").run();
  assert.equal((await post('/api/routes', good))[0], 201);
  // the page: its own script and nothing else may run, and what visitors wrote never becomes a part of it
  const page = await worker.fetch(new Request(`${SITE}/review`), env), html = await page.text(), policy = page.headers.get('content-security-policy'), nonce = policy.match(/script-src 'nonce-([\w-]+)'/)[1];
  assert.ok(html.includes(`<script nonce="${nonce}">`) && !html.includes('NONCE') && !/innerHTML|insertAdjacentHTML|document\.write/.test(html) && /default-src 'none'/.test(policy));
  assert.notEqual((await (await worker.fetch(new Request(`${SITE}/review`), env)).text()).match(/nonce="([\w-]+)"/)[1], nonce);
  // the page of the app turns the same things away before it sends them
  assert.ok(readFileSync(new URL('../src/app.js', import.meta.url), 'utf8').includes(`const CONTACT = ${CONTACT};`));
});

test('outside Asia every stop names a campsite, and the few without one are known', () => {
  const { cities } = JSON.parse(read('data/rv_cities.json')), stops = P.filter(p => /^(EU|OC|MEA|SA)-/.test(p.state) && !['campus', 'port', 'cruise'].includes(p.type)).map(p => p.id);
  const camps = id => cities[id]?.camps || [], rad = d => d * Math.PI / 180;
  const km = (a, b) => 12742 * Math.asin(Math.sqrt(Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2));
  assert.deepEqual(stops.filter(id => !camps(id).length).sort(), ['accra', 'alexandria', 'amman', 'apia', 'asuncion', 'aswan', 'atacama', 'baku', 'borabora', 'cairo', 'cartagena', 'chernivtsi', 'coyhaique', 'deadsea_jo', 'doha', 'elqui', 'galapagos', 'huaraz', 'humahuaca', 'hurghada', 'iguazu', 'luxor', 'lviv', 'maceio', 'mauritius', 'mendoza', 'nadi', 'nukualofa', 'petra', 'portvila', 'rarotonga', 'recife', 'rhodes', 'suva', 'tanna', 'ternopil', 'tunis', 'uzhhorod', 'yaremche', 'zanzibar']);
  assert.deepEqual(stops.filter(id => camps(id).length && !camps(id).some(c => c.rv)).sort(), ['arusha', 'eswatini', 'etosha', 'jerusalem', 'kigali', 'livingstone', 'maasaimara', 'madeira', 'mitzperamon', 'moorea', 'mykonos', 'nairobi', 'noumea', 'okavango', 'rapanui', 'reunion', 'santiago', 'santorini', 'serengeti', 'sossusvlei', 'tarangire', 'valletta', 'valparaiso']); // tents only, or the campsite does not say
  for (const id of stops) for (const c of camps(id)) {
    assert.ok(c.lat ? km(c, D.POIS[id]) < 65 : c.find || c.url, `${id}: ${c.name}`);
    assert.ok(!/[\u3400-\u9fff]/.test(c.name) || !c.find, `${id}: ${c.name}`);
  }
  // North America keeps the campsites of its parks in two more files.
  const { parks } = JSON.parse(read('data/parks.json')), us = JSON.parse(read('data/campgrounds_us.json')).parks, own = id => [...camps(id), ...(parks[id]?.camps || []), ...(us[id] || [])];
  const north = P.filter(p => core.continentOf(p) === 'NA' && !['campus', 'port', 'cruise'].includes(p.type)).map(p => p.id);
  assert.deepEqual(north.filter(id => !own(id).length).sort(), ['santodomingo']);
  assert.deepEqual(north.filter(id => !own(id).some(c => c.rv)).sort(), ['bacalar', 'biscayne', 'canaveral', 'congaree', 'cumberlandgap', 'cumberlandisland', 'drytortugas', 'guanajuato', 'haleakala', 'hawaiivolcanoes', 'honolulu', 'isleroyale', 'kauai', 'kenaifjords', 'leonmx', 'monterrey', 'puebla', 'puertoescondido', 'puertoplata', 'puntacana', 'queretaro', 'sanjosecr', 'santodomingo', 'tamarindo', 'virginislands']); // tents only, or an island without a road
  // Narok County lets nobody drive their own car through the reserve. Both places that speak of cars there have to say so.
  assert.match(D.POIS.maasaimara.cutoff, /禁止私人車輛獵遊/);
  assert.match(JSON.parse(read('data/city_limits.json')).stops.maasaimara.text, /禁止私人車輛獵遊/);
  // Nor may a visitor cross from the Serengeti straight into the Maasai Mara: the post on the Sand River is shut, the way round is by Isebania or Namanga.
  for (const [id, least] of [['serengeti', 250], ['tarangire', 330], ['arusha', 280]]) {
    assert.ok(core.legInfo(id, 'maasaimara').miles > least, id);
    assert.ok(core.roadPath(id, 'maasaimara').every(([lat, lon]) => Math.hypot(lat + 1.63, lon - 35.15) > 0.15), id);
  }
  // Agua Negra, the pass from Elqui to San Juan, is under snow: the way to Mendoza goes by Los Libertadores.
  assert.ok(core.roadPath('elqui', 'mendoza').every(([lat, lon]) => Math.hypot(lat + 30.19, lon + 69.82) > 0.3));
  // Buenos Aires has let cars into its center around the clock since 2020. Old articles still tell of the limit, so it must not come back as a rule with hours.
  const limits = JSON.parse(read('data/city_limits.json')).stops;
  assert.ok(limits.buenosaires.quiet && !limits.buenosaires.hours && /暫停/.test(limits.buenosaires.text));
  // News of a closed road goes out of date: it has to end by itself.
  for (const id of ['nazca', 'banos', 'colonia']) assert.match(limits[id].ends, /^2027-03-/, id);
  // Two old addresses of campsites now belong to a casino and to an advertiser. The ticket site of the Peruvian parks and the site of a Greek campsite carry hidden links to casinos (January 2027). The last two sites tell city rules that contradict each other.
  const sold = /camping-absalon\.dk|portonbiondirovinj\.com|hoianmemoriesland\.com|hamamatsu-navi\.jp|froggyland\.net|bomjesus\.org|vascoplanet\.com|campingzaragoza\.com|bozemanmt\.com|visitaareasnaturales\.sernanp|newtriton\.gr|gironde-tourisme\.com|elkhorncampground\.com|stillwaterscampground\.com|ajochamber\.com|piemontesdeli\.com|cityrulelookup\.com|parksy\.com/;
  for (const f of ['rv_cities', 'parking', 'city_limits', 'drive_tips', 'city_sights', 'asia_sights', 'world_stops', 'more_stops', 'asia_stops', 'extra_stops', 'card_checks', 'stays', 'universities', 'night_stops'])
    assert.ok(!sold.test(read(`data/${f}.json`)), f);
  assert.ok(!sold.test(read('index.html')));
});

test('what is known of a stop stands on its shelf, and nothing of it is missing or told twice', () => {
  const page = read('index.html'), files = filesIn(page), places = pageData(page, ['places']), code = Object.fromEntries(Object.entries(places.SHELVES).flatMap(([name, list]) => list.map(c => [c, name])));
  const shelfOf = p => code[p.area || p.state], on = {}, whole = pageData(page);
  assert.deepEqual(Object.keys(files).filter(x => !x.endsWith('-en')).sort(), ['common', 'roads', 'routes', ...Object.keys(places.SHELVES)].sort());
  for (const p of Object.values(places.POIS)) (on[shelfOf(p)] ||= []).push(p.id);
  assert.ok(!('undefined' in on) && Object.keys(on).length === Object.keys(places.SHELVES).length, 'every stop has one, and none is empty');
  for (const [name, ids] of Object.entries(on)) {
    const shelf = pageData(page, [name]), mine = new Set(ids);
    for (const key of ['POIS', 'CITY_MICRO', 'CITY_ATTRACTIONS', 'GUIDES']) for (const id of Object.keys(shelf[key] || {})) assert.ok(mine.has(id), `${name}: ${key} of ${id}`);
    assert.ok(ids.every(id => shelf.POIS[id]), name);
  }
  // The number of places inside a stop is known before they are.
  const inside = id => (whole.CITY_MICRO[id]?.zones?.length || 0) + (whole.CITY_MICRO[id]?.viral?.length || 0) + (whole.CITY_ATTRACTIONS[id]?.length || 0);
  for (const id of Object.keys(places.POIS)) assert.equal(places.INSIDE[id] || 0, inside(id), id);
  // Whoever reads English has a file beside each shelf with all of its texts, or finds them in the one for all.
  const common = pageData(page, ['common-en']).ENGLISH;
  for (const [id, name] of [['zion', 'us-west'], ['paris', 'france'], ['kyoto', 'japan-middle'], ['cusco', 'south-america']]) {
    assert.equal(shelfOf(places.POIS[id]), name);
    const english = { ...common, ...pageData(page, [`${name}-en`]).ENGLISH };
    for (const [, zh] of cardTexts(whole).find(g => g[0] === id)[1]) if (/[\u3400-\u9fff]/.test(zh) && whole.ENGLISH[text.textKey(zh)]) assert.ok(english[text.textKey(zh)], `${id}: ${zh}`);
  }
});

test('every photo is sharp, free to use and says where it comes from', () => {
  const { photos, more, none, elsewhere, checked, terms, sites } = JSON.parse(read('data/photos.json')), page = pageData(read('index.html')), english = readEnglish(read('data/english.txt'));
  assert.match(checked, /^20\d\d-\d\d-\d\d$/);
  assert.ok(Object.keys(photos).length >= 1048);
  // By the site it stands on: the credit, the address of the page and of the original, and what may allow its use.
  // Of the U.S. agencies only what they or their staff took. Visitors, friends' groups and contest entries keep their rights.
  const FROM = {
    'www.nps.gov': [/^NPS( \/ [A-Z][\p{L}. ]+)?$/u, /^\/(\w+\/)+[\w-]+\.htm$/, /^https:\/\/www\.nps\.gov\/[\w/.-]+$/, ['pd']],
    'www.usgs.gov': [/^USGS( \/ [A-Z][\p{L}. ]+)?$/u, /^\/media\/images\/[\w-]+$/, /^https:\/\/d9-wret\.s3\.us-west-2\.amazonaws\.com\/assets\/palladium\/production\/s3fs-public\/[\w/.-]+$/, ['pd']],
    'www.fws.gov': [/^USFWS \/ [A-Z][\p{L}. ]+$/u, /^\/media\/[\w-]+$/, /^https:\/\/www\.fws\.gov\/sites\/default\/files\/[\w/.-]+$/, ['pd']],
    'www.env.go.jp': [/^日本環境省$/, /^\/nature\/nationalparks\/list\/[\w-]+\/([a-z]+\/)?$/, /^https:\/\/www\.env\.go\.jp\/nature\/nationalparks\/list\/[\w/-]+_pc\.jpg$/, ['pdl1']],
    'www.doc.govt.nz': [/^(DOC( \/ [A-Z][\p{L}. ]+)?|[A-Z]\p{L}+( [A-Z]\p{L}+){1,2})$/u, /^\/parks-and-recreation\/places-to-go\/[\w/-]+\/$/, /^https:\/\/www\.doc\.govt\.nz\/(contentassets|globalassets)\/[\w/.-]+$/, ['by2', 'by4']],
    'www.argentina.gob.ar': [/^Parques Nacionales Argentina$/, /^\/parquesnacionales\/[\w/-]+$/, /^https:\/\/www\.argentina\.gob\.ar\/sites\/default\/files\/[\w.-]+$/, ['by4']],
    // Each has a licence of its own there.
    'commons.wikimedia.org': [/^[^<>\n]{2,70}$/, /^\/wiki\/File:[^ ]+\.jpe?g$/i, /^https:\/\/(upload\.wikimedia\.org\/wikipedia\/commons\/[0-9a-f]\/[0-9a-f]{2}\/[^/ ]+|thumb\.wikimedia\.org\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/[^/ ]+\/(3840|1920|1280)px-[^/ ]+)$/, ['by2', 'by25', 'by3', 'by4', 'sa2', 'sa25', 'sa3', 'sa4', 'pd', 'cc0']],
  };
  assert.deepEqual(Object.keys(sites).sort(), Object.keys(FROM).sort());
  assert.deepEqual(page.PHOTO_SITES, Object.fromEntries(Object.entries(sites).map(([host, x]) => [host, x.name])));
  assert.deepEqual(Object.keys(terms).sort(), ['by2', 'by25', 'by3', 'by4', 'cc0', 'own', 'pd', 'pdl1', 'sa2', 'sa25', 'sa3', 'sa4']);
  // What is cut from a share-alike picture stays under that licence, and the page has to say so.
  for (const [k, x] of Object.entries(terms)) { assert.equal(Boolean(x.alike), /\/by-sa\//.test(x.url), k); assert.equal(page.PHOTO_TERMS[k].alike, x.alike, k); }
  for (const [k, x] of Object.entries(terms)) assert.ok(k === 'pd' || k === 'own' ? !x.url : /^https:\/\/(creativecommons\.org\/(licenses\/by(-sa)?\/\d\.\d|publicdomain\/zero\/1\.0)\/|www\.digital\.go\.jp\/resources\/open_data\/)/.test(x.url) && page.PHOTO_TERMS[k].url === x.url, k);
  for (const [id, why] of Object.entries(none)) assert.ok(page.POIS[id] && !photos[id] && why, id);
  // Places whose rules keep our photos off: the card links official pages that show them.
  assert.deepEqual(page.OFFICIAL_PHOTOS, elsewhere);
  for (const [id, why] of Object.entries(none)) assert.equal(Boolean(elsewhere[id]), /permit|charges/.test(why), id);
  for (const [id, list] of Object.entries(elsewhere)) assert.ok(page.POIS[id] && list.length && list.every(x => x.title && /^https:\/\/(navajonationparks\.org|www\.nps\.gov|www\.visitutah\.com|(uluru|kakadu)\.gov\.au|www\.inah\.gob\.mx)\/./.test(x.url)), id);
  // The one on the card and the further ones, which only the journal shows.
  const all = [...Object.entries(photos).map(([id, p]) => [id, p, page.PHOTOS[id]]), ...Object.entries(more).flatMap(([id, list]) => list.map((p, i) => [`${id}-${i + 2}`, p, page.MORE_PHOTOS[id][i]]))];
  for (const [id, p, shown] of all) {
    // Our own has no page and no address: the original stays with us.
    if (p.terms === 'own') assert.ok(p.by === 'RoadTrip Butler' && !p.page && !p.image && !p.author && !p.title, id);
    else {
      const { host, pathname } = new URL(p.page), [by, path, image, allowed] = FROM[host];
      assert.match(p.by, by, id);
      assert.doesNotMatch(p.by, /\bvisitors?\b|friends|courtesy|contest|artist|\bphoto\b|©/i, id);
      assert.match(pathname, path, id);
      assert.match(p.image, image, id);
      assert.match(p.image, /\.jpe?g$/i, id);
      assert.ok(allowed.includes(p.terms), id);
      // On Commons, too, only the work of a U.S. agency's staff counts as public domain.
      if (host === 'commons.wikimedia.org' && p.terms === 'pd') assert.match(p.by, /, USDA Forest Service$/, id);
      // Whoever is not of the department has a licence of their own.
      if (host === 'www.doc.govt.nz' && p.by.startsWith('DOC')) assert.equal(p.terms, 'by4', id);
      // Licences before 4.0 ask for the title where there is one, and there each picture has one.
      assert.equal(Boolean(p.title), host === 'commons.wikimedia.org', id);
      if (p.author) assert.match(p.author, /^https:\/\/www\.flickr\.com\/photos\/\w+\/$/, id);
    }
    // A department has an English name; a person's stays as they write it.
    if (!p.title && /[\u3400-\u9fff]/.test(p.by)) assert.ok(english.get(p.by), id);
    assert.ok(p.caption.length <= 40 && english.get(p.caption), id);
    assert.deepEqual(shown, { ...(p.sight && { sight: p.sight }), ...(p.cover && { cover: 1 }), by: p.by, ...(p.author && { author: p.author }), ...(p.title && { title: p.title }), caption: p.caption, ...(p.page && { page: p.page }), size: p.size, terms: p.terms, v: shown.v }, id);
    const mark = createHash('sha256').update(Buffer.concat((photos[id] ? [id, `${id}-l`] : [id]).map(x => readFileSync(new URL(`../photos/${x}.webp`, import.meta.url))))).digest('hex').slice(0, 8);
    assert.equal(shown.v, mark, `${id}: another picture has another address, so that none is shown from memory`);
    for (const [end, size, most] of photos[id] ? [['', [1280, 533], 34e4], ['-l', p.size, 13e5]] : [['', p.size, 3e5]]) {
      const file = readFileSync(new URL(`../photos/${id}${end}.webp`, import.meta.url));
      assert.equal(file.toString('latin1', 8, 16), 'WEBPVP8 ', `${id}: a plain picture, with nothing about the camera or the place in it`);
      assert.deepEqual([file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff], size, `${id}${end}`);
      assert.ok(file.length < most, `${id}${end}: ${file.length}`);
    }
    assert.ok(Math.max(...p.size) >= (photos[id] ? 1600 : 1200) && Math.min(...p.size) >= 500, `${id}: too small to be enlarged`);
  }
  assert.equal(new Set(all.map(([, p]) => p.image)).size, all.length, 'no picture twice');
  for (const [id, list] of Object.entries(more)) {
    assert.ok(photos[id] && list.length >= 1 && list.length <= 3, id);
    assert.ok(list.filter(p => p.cover).length <= 1 && list.every(p => !p.cover || p.size[0] > p.size[1] * 1.25), `${id}: one wide picture for the cover`);
    const sights = [...(page.CITY_ATTRACTIONS[id] || []).map(a => a.id), ...(page.GUIDES[id]?.viewpoints || []).map(v => v.name)];
    for (const p of list) assert.ok(!p.sight || sights.includes(p.sight), `${id}: ${p.sight}`);
  }
  assert.deepEqual(readdirSync(new URL('../photos/', import.meta.url)).sort(), all.flatMap(([id]) => [`${id}.webp`, ...(photos[id] ? [`${id}-l.webp`] : [])]).sort());
  const ignore = read('.assetsignore').split('\n');
  assert.ok(ignore.includes('!photos/') && ignore.includes('!photos/*.webp'), 'published');
  // Fetched when a card opens, never with the page.
  assert.ok(!/photos\/[a-z_]+(-[l\d])?\.webp/.test(read('index.html')));
});

test('real places of anime: who says so, no pictures of a studio that has not given them, and both pictures of one size', () => {
  const file = JSON.parse(read('data/anime.json')), page = pageData(read('index.html')), core = createCore(page), said = readEnglish(read('data/english.txt')), terms = JSON.parse(read('data/photos.json')).terms;
  assert.match(file.checked, /^20\d\d-\d\d-\d\d$/);
  const used = new Set(file.places.flatMap(a => a.works)), seen = new Set();
  assert.deepEqual(Object.keys(file.works).sort(), [...used].sort(), 'no work without a place, and none unknown');
  for (const [id, w] of Object.entries(file.works)) {
    for (const k of ['zh', 'en', 'ja', 'ko']) assert.ok(w[k], `${id}: ${k}`);
    assert.ok(w.year > 1960 && w.year < 2028, id);
    assert.ok(!w.url || /^https?:\/\//.test(w.url), id);
    // Grave of the Fireflies is theirs too, but its rights are not (https://www.ghibli.jp/copyright/): no line, and no still
    assert.equal(Boolean(w.by), id !== 'hotaru' && /^https:\/\/www\.ghibli\.jp\/works\//.test(w.url || ''), `${id}: a line of rights goes with the works Studio Ghibli holds the rights of, and with no other`);
    if (w.by) assert.match(w.by, /^© \d{4} .*(Ghibli|Nibariki|新潮社|Shinchosha)/, id);
  }
  assert.ok(file.places.length >= 60);
  for (const a of file.places) {
    const shown = page.ANIME.places.find(x => x.id === a.id), p = a.photo, pictures = [];
    assert.ok(!seen.has(a.id) && page.POIS[a.stop], a.id);
    seen.add(a.id);
    assert.ok(core.straightMiles(page.POIS[a.stop], a) < 120, `${a.id}: far from its stop`);
    assert.ok(['setting', 'model'].includes(a.tie) && (a.area === undefined || a.area === true), a.id);
    assert.ok(a.ja && /[A-Za-z]/.test(a.name) && a.text.length <= 90 && said.has(a.text), a.id);
    assert.ok(a.sources.length && a.sources.every(s => s.title && /^https?:\/\//.test(s.url)), a.id);
    if (a.still) {
      assert.ok(file.works[a.works[0]].by, `${a.id}: stills only of Studio Ghibli, which offers them itself`);
      pictures.push([`${a.id}-a`, [640, 346], 9e4]);
    }
    if (p) {
      pictures.push([a.id, [640, 346], 9e4]);
      if (!p.of) {
        assert.ok(p.by && p.title && terms[p.terms] && p.caption.length <= 40 && said.has(p.caption), a.id);
        assert.match(p.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, a.id);
        assert.match(p.image, /^https:\/\/(thumb|upload)\.wikimedia\.org\/.*\/(3840|1920|1280)px-/, a.id);
        assert.ok(Math.max(...p.size) >= 1280, `${a.id}: too small to be enlarged`);
        pictures.push([`${a.id}-l`, p.size, 6e5]);
      }
      assert.ok(shown.photo.by && shown.photo.page && shown.photo.caption && terms[shown.photo.terms], a.id);
      assert.ok(existsSync(new URL(`../${shown.photo.large.split('?')[0]}`, import.meta.url)), `${a.id}: ${shown.photo.large}`);
    }
    for (const [name, size, most] of pictures) {
      const body = readFileSync(new URL(`../anime/${name}.webp`, import.meta.url));
      assert.equal(body.toString('latin1', 8, 16), 'WEBPVP8 ', `${name}: a plain picture`);
      assert.deepEqual([body.readUInt16LE(26) & 0x3fff, body.readUInt16LE(28) & 0x3fff], size, name);
      assert.ok(body.length < most, `${name}: ${body.length}`);
    }
  }
  assert.deepEqual(readdirSync(new URL('../anime/', import.meta.url)).sort(), file.places.flatMap(a => [a.still && `${a.id}-a.webp`, a.photo && `${a.id}.webp`, a.photo && !a.photo.of && `${a.id}-l.webp`]).filter(Boolean).sort());
  assert.ok(!file.places.some(a => a.photo && a.id === 'sayama' && /クロスケ|Kurosuke/.test(JSON.stringify(a.photo))), 'the grounds of Kurosuke’s House: not for a commercial site');
  assert.equal(pageData(read('index.html'), ['places']).ANIME.places.length, 0, 'they arrive with the cards, not with the map');
});

test('a sight, a quarter or a photo spot can be the start, a stop or the end of a trip', () => {
  const data = pageData(read('index.html')), c = createCore(data), all = Object.keys(data.POIS);
  const zone = data.CITY_MICRO.tokyo.zones.find(z => z.name.startsWith('淺草')), asakusa = c.insideId('tokyo', 'zone', zone), museum = 'tokyo~att_tyo_tnm', gate = c.insideId('tokyo', 'view', data.CITY_MICRO.tokyo.viral[0]);
  // every one of them has an id of its own that can stand in a link and leads back to it
  for (const at of new Set([...Object.keys(data.CITY_MICRO), ...Object.keys(data.CITY_ATTRACTIONS)])) {
    const ids = c.placesIn(at);
    assert.equal(new Set(ids).size, ids.length, at);
    for (const id of ids) assert.match(id, /^\w+~\w+$/);
  }
  const p = c.stop(asakusa), m = c.stop(museum), v = c.stop(gate);
  assert.deepEqual([p.kind, p.of, p.safety, p.stop, p.state], ['zone', zone, zone.score, 'tokyo', data.POIS.tokyo.state]);
  assert.ok(p.lat > Math.min(...zone.coords.map(x => x[0])) && p.lat < Math.max(...zone.coords.map(x => x[0])), 'in the middle of its box');
  assert.deepEqual([m.kind, m.of.id, v.kind, c.homeOf(museum), c.homeOf('tokyo')], ['sight', 'att_tyo_tnm', 'view', 'tokyo', 'tokyo']);
  assert.equal(c.stop('tokyo'), data.POIS.tokyo);
  for (const no of ['tokyo~nothing', 'nowhere~att_tyo_tnm', '~x', 'tokyo~', `${museum}~x`, '__proto__', '', null, undefined, 5]) assert.equal(c.stop(no), undefined, String(no));
  assert.deepEqual(Object.keys(data.POIS), all, 'and nothing that goes through all stops meets them');

  // within the city: a short drive that is a guess; to the next stop: the road, joined or left where it is closest
  const town = c.legInfo(asakusa, museum), out = c.legInfo(asakusa, 'nikko'), whole = c.legInfo('tokyo', 'nikko');
  assert.ok(town.town && town.sea === null && town.miles >= 0.2 && town.miles < 5 && town.hours > 0 && town.hours < 0.5, JSON.stringify(town));
  assert.ok(!out.town && Math.abs(out.miles - whole.miles) < 15 && Math.abs(out.hours - whole.hours) < 0.7, `${out.miles} ${whole.miles}`);
  for (const [from, to] of [['split', 'hvar'], ['tokyo', 'sapporo'], ['naples', 'palermo']]) {
    const at = c.placesIn(to)[0];
    assert.ok(c.stop(at), to);
    assert.deepEqual([c.legInfo(from, at).sea, c.seaLegType(from, at)], [c.legInfo(from, to).sea, c.seaLegType(from, to)], `${from} ${to}: the sea stays the sea`);
  }
  const line = c.roadPath(asakusa, 'nikko');
  assert.deepEqual([line[0], line.at(-1)], [[p.lat, p.lon], c.roadPath('tokyo', 'nikko').at(-1)], 'drawn from door to door');
  const short = c.roadPath(asakusa, museum);
  assert.deepEqual([short[0], short.at(-1)], [[p.lat, p.lon], [m.lat, m.lon]]);

  // a trip with them
  const hours = { idealHours: 6.5, limitHours: 9 }, plan = c.buildItinerary({ ...hours, origin: asakusa, selectedIds: [asakusa, museum, 'nikko'] }), legs = plan.days.flatMap(d => d.legs);
  assert.deepEqual([...new Set(plan.route)].sort(), [asakusa, museum, 'nikko'].sort());
  assert.deepEqual(legs.map(l => !!l.town), legs.map(l => c.homeOf(l.from) === c.homeOf(l.to)));
  assert.ok(legs.some(l => l.town) && legs.every(l => !l.town || !l.hwy && !l.over.length));
  const auto = c.planTrip({ ...hours, origin: asakusa, days: 7, radius: 300, safetyWeight: 60, mixPct: 50 }).route;
  assert.ok(auto.length > 4 && auto[0] === asakusa && !auto.includes('tokyo'), `the city of the start is not chosen beside it: ${auto}`);
  const money = { people: 2, usHome: true, litres: 7, diesel: false, own: {}, tollRoads: true, rv: false, dated: false }, costs = c.tripCosts(plan, { ...money, clock: c.clock(plan, { origin: asakusa }) });
  assert.equal(c.nightPrice(museum, false)?.join(), c.nightPrice('tokyo', false)?.join());
  assert.ok(costs.tickets.length && !JSON.stringify(costs.tickets).includes(asakusa), 'nobody is asked for a ticket to a quarter');

  // a park is paid for once at its gate, whatever is seen in it
  const parks = Object.keys(data.CITY_ATTRACTIONS).filter(id => data.POIS[id].type === 'park' && data.CITY_ATTRACTIONS[id].length), cities = Object.values(data.POIS).filter(x => x.type === 'city'), cost = (at, ids) => { const q = c.buildItinerary({ ...hours, origin: at, selectedIds: ids }); return c.tripCosts(q, { ...money, clock: c.clock(q, { origin: at }) }).tickets; };
  const from = id => cities.reduce((a, b) => c.straightMiles(a, data.POIS[id]) <= c.straightMiles(b, data.POIS[id]) ? a : b).id, paid = parks.slice(0, 150).filter(id => cost(from(id), [id]).length).slice(0, 12);
  assert.ok(paid.length > 3, `${paid.length} of ${parks.length}`);
  for (const id of paid) { const spot = c.placesIn(id)[0]; c.stop(spot); assert.deepEqual(cost(from(id), [spot]), cost(from(id), [id]), spot); }

  // before the sights are here a place waits at its stop; then it is put where it is, or given up
  const early = createCore({ ...data, POIS: { ...data.POIS }, CITY_ATTRACTIONS: {}, CITY_MICRO: {} });
  assert.equal(early.stop(museum), undefined);
  const wait = early.stop(museum, true);
  assert.deepEqual([wait.waits, wait.lat, wait.name], [true, data.POIS.tokyo.lat, data.POIS.tokyo.name]);
});

test('the public toilets of a city come from one source, lie in the city and never carry a code', () => {
  const { from: lists, hours, cities } = JSON.parse(read('data/toilets.json')), page = pageData(read('index.html')), core = createCore(page);
  for (const [k, l] of Object.entries(lists)) {
    assert.match(l.day, /^20\d\d-\d\d-\d\d$/, k);
    for (const { title, url } of [l, ...k === 'osm' || k === 'nyc' ? [] : [l.terms]]) assert.ok(title && url.startsWith('https://'), `${k}: who made the list and under what terms`);
  }
  assert.deepEqual(Object.keys(lists).sort(), [...new Set(Object.values(cities).map(c => c.from))].sort());
  assert.equal(new Set(hours).size, hours.length);
  assert.ok(Object.keys(cities).length >= 100 && cities.nyc.list.length > 900);
  for (const [id, { from, at, list }] of Object.entries(cities)) {
    assert.ok(page.POIS[id], id);
    assert.ok(lists[from] && (from === 'osm' || from === id), `${id}: a list of its own, or OpenStreetMap, never both`);
    assert.ok(list.length > 0, id);
    for (const [north, east, bits, when = 0, name = '', cost = '', ...more] of list) {
      const to = `${id} ${name}`, spot = { lat: at[0] + north / 1e5, lon: at[1] + east / 1e5 };
      assert.ok(core.straightMiles(page.POIS[id], spot) < 40, to);
      assert.ok(Number.isInteger(bits) && bits >= 0 && bits < 512 && (bits >> 2 & 3) < 3, to);
      assert.ok(when >= 0 && when <= hours.length && typeof name === 'string' && name.length <= (from === 'osm' ? 44 : 90) && !more.length, to);
      assert.match(cost, /^$|^[A-Z]{3} \d+(\.\d+)?$/, to);
      assert.doesNotMatch(name, /\b(pass)?code\b|密[碼码]|暗証|비밀번호|clave|contraseña|senha|كلمة/i, to);
      assert.ok(!cost || (bits >> 2 & 3) === 2, `${to}: a price, but not marked as paid`);
    }
  }
  assert.deepEqual(Object.keys(page.TOILETS.cities).sort(), Object.keys(cities).sort());
  assert.deepEqual(pageData(read('index.html'), ['places']).TOILETS.cities, {}, 'they arrive with the cards, not with the map');
});

test('where a car may stay the night: every rule and place names its page, and the car is told apart from the people in it', () => {
  const file = JSON.parse(read('data/night_stops.json')), page = pageData(read('index.html')), core = createCore(page), said = readEnglish(read('data/english.txt'));
  assert.match(file.checked, /^20\d\d-\d\d-\d\d$/);
  const known = s => { if (/[\u3400-\u9fff]/.test(s)) assert.ok(said.has(s), `no English: ${s}`); };
  const lands = new Set(Object.values(page.POIS).map(p => core.countryAt(p))), own = new Set(Object.values(page.NIGHTS.at));
  assert.ok(Object.keys(file.rules).length >= 100);
  for (const [code, topics] of Object.entries(file.rules)) {
    assert.ok(code.includes('-') ? own.has(code) : lands.has(code), `${code}: no stop there`);
    for (const [topic, x] of [...Object.entries(topics)]) {
      const to = `${code} ${topic}`;
      assert.ok(['rest', 'street', 'land'].includes(topic) && ['yes', 'limited', 'no', 'unclear'].includes(x.can), to);
      assert.ok(x.text.length <= 90 && x.title && /^https?:\/\//.test(x.url), to);
      assert.ok(!x.hours || x.hours > 0 && x.hours <= 72, to);
      known(x.text);
    }
  }
  // what a city says itself: about sleeping in the car, and about a car left on the street
  assert.ok(Object.keys(file.cities).length >= 170);
  for (const [id, topics] of Object.entries(file.cities)) {
    assert.ok((page.CITY_MICRO[id] || page.GUIDES[id] || page.SEA.stops[id] || page.CLIMATE[id].sea) && Object.keys(topics).length, id);
    for (const [topic, x] of Object.entries(topics)) {
      const to = `${id} ${topic}`;
      assert.ok(['sleep', 'park'].includes(topic) && ['yes', 'limited', 'no', 'unclear'].includes(x.can), to);
      assert.ok(x.part === undefined || x.part === true && topic === 'sleep' && x.can === 'limited', `${to}: a rule for parks or beaches only`);
      assert.ok(x.text.length <= 90 && x.title && /^https?:\/\//.test(x.url), to);
      known(x.text);
    }
  }
  const seen = new Set(), once = (lat, lon, to) => { const k = `${lat.toFixed(3)} ${lon.toFixed(3)}`; assert.ok(!seen.has(k), `${to}: twice`); seen.add(k); };
  const placed = (a, to) => {
    assert.ok(page.POIS[a.stop] && core.countryAt(page.POIS[a.stop]) === a.region.split('-')[0], `${to}: beside a stop of its own country`);
    assert.ok(core.straightMiles(page.POIS[a.stop], a) < 260, `${to}: far from every stop`);
    assert.ok(a.name.length <= 80 && (/[A-Za-z]$|[A-Za-z][^\u3400-\u9fff]*$/.test(a.name) || said.has(a.name)), `${to}: a name for those who read no Chinese`);
  };
  assert.ok(file.places.length >= 250);
  for (const a of file.places) {
    const to = `${a.region} ${a.name}`;
    placed(a, to); once(a.lat, a.lon, to);
    assert.ok(['rest', 'service', 'truckstop', 'lot', 'camp', 'land', 'store'].includes(a.kind) && ['yes', 'no', 'unstated'].includes(a.sleep), to);
    assert.ok(a.note && a.title && /^https?:\/\//.test(a.url), to);
    for (const s of [a.note, a.price, a.open]) if (s) known(s);
    for (const id of a.also || []) assert.ok(core.seaLegType(id, a.stop) && core.straightMiles(page.POIS[id], a) <= 50, `${to}: for ${id}, across the water and near enough`);
  }
  assert.ok(file.places.filter(a => a.stop === 'okinawa' && a.also?.includes('zamami')).length >= 2, 'who leaves the car in Naha and crosses to Zamami sees where');
  // the long lists: one maker, one rule, and nothing told that the list does not say
  assert.ok(file.lists.length >= 14 && file.lists.reduce((n, l) => n + l.rows.length, 0) > 400);
  for (const l of file.lists) {
    assert.ok(l.title && /^https:\/\//.test(l.url) && ['yes', 'unstated'].includes(l.sleep) && l.kind === 'rest', l.title);
    assert.ok(!l.credit || l.licence.startsWith('https://') && l.notice, l.title);
    known(l.note);
    for (const [lat, lon, name, region, stop, bits = 0, ...more] of l.rows) {
      placed({ lat, lon, name, region, stop }, name);
      assert.ok(!more.length && [0, 1].includes(bits) && file.rules[region].rest.can !== 'no', name);
    }
  }
  // Places known to be shut at the end of 2026, and firms whose own pages say nothing on cars, stay out.
  assert.doesNotMatch(JSON.stringify([file.places, file.lists]), /Tejon Pass|Huetter Rest Area, I-90 WB|Walmart|Cracker Barrel/);
  // The rule of a state goes before that of its country, topic by topic.
  assert.equal(page.NIGHTS.at.honolulu, 'US-HI');
  assert.notEqual(file.rules['US-HI'].street.text, file.rules.US.street.text);
  assert.equal(pageData(read('index.html'), ['places']).NIGHTS.places.length, 0, 'they arrive with the cards, not with the map');
});

test('which big cities still lack a rule or a place for a car at night is known, and a price is never taken for leave to sleep', () => {
  const night = JSON.parse(read('data/night_stops.json')), park = JSON.parse(read('data/parking.json')).stops, page = pageData(read('index.html')), big = Object.keys(page.CITY_MICRO), rad = Math.PI / 180;
  const km = (a, [lat, lon]) => 6371 * Math.hypot((lon - a.lon) * rad * Math.cos((a.lat + lat) / 2 * rad), (lat - a.lat) * rad);
  const spots = [...night.places.map(p => [p.lat, p.lon]), ...night.lists.flatMap(l => l.rows.map(r => r.slice(0, 2)))];
  assert.deepEqual(big.filter(id => !spots.some(s => km(page.POIS[id], s) < 40)).sort(), ['accra', 'alexandria', 'bangalore', 'cairo', 'charlottesville', 'colombo', 'dongshan', 'dongtou', 'khaolak', 'muine', 'mykonos', 'mysore', 'nhatrang', 'phuquoc', 'puducherry', 'qingdao', 'quynhon', 'shanwei', 'tamarindo', 'tangier']);
  assert.deepEqual(big.filter(id => !night.cities[id]).sort(), ['accra', 'ahmedabad', 'alexandria', 'ankara', 'astana', 'bangalore', 'bremen', 'bukhara', 'buzios', 'cairo', 'cancun', 'chattanooga', 'chennai', 'chiangmai', 'haiphong', 'huahin', 'hurghada', 'hyderabad', 'johannesburg', 'kalamata', 'kamloops', 'khaolak', 'kigali', 'knoxville', 'kuantan', 'lafayettela', 'maceio', 'muine', 'mumbai', 'mykonos', 'mysore', 'nairobi', 'phuquoc', 'playadelcarmen', 'portoseguro', 'puducherry', 'puertoplata', 'pune', 'puntacana', 'quynhon', 'rabat', 'recife', 'samarkand', 'springfieldil', 'springfieldmo', 'surabaya', 'tropea', 'tunis', 'ulaanbaatar', 'varkala', 'vlore', 'xingcheng', 'zakynthos']);
  // A tariff of a parking lot shows that a car may stand there for a night, not that someone may sleep in it.
  const lots = night.places.filter(p => p.kind === 'lot' && /機場停車場|機場長時停車區|火車站|捷運站/.test(p.name));
  assert.ok(lots.length >= 20);
  assert.deepEqual(lots.filter(p => p.sleep === 'yes').map(p => p.name), []);
  // Prices that were out of date on the cards of these four and must not come back.
  assert.match(park.medellin.text, /6,900/); assert.match(park.colombo.text, /2027 年起/); assert.match(park.nairobi.text, /首小時 100/); assert.match(park.buenosaires.text, /1,000 披索/);
});

test('places that were waited for are put where they are', () => {
  const page = pageData(read('index.html')), data = { ...page, CITY_ATTRACTIONS: {} }, c = createCore(data), id = 'tokyo~att_tyo_tnm';
  c.stop(id, true), c.stop('tokyo~gone', true);
  assert.ok(c.legInfo(id, 'nikko').miles > 50);
  Object.assign(data.CITY_ATTRACTIONS, page.CITY_ATTRACTIONS);
  assert.deepEqual(c.settle(), { waited: 2, lost: ['tokyo~gone'] });
  assert.equal(data.POIS[id].of.id, 'att_tyo_tnm');
  assert.ok(!data.POIS[id].waits && !Object.hasOwn(data.POIS, 'tokyo~gone'));
  assert.deepEqual(c.settle(), { waited: 0, lost: [] });
  // as long as what is known of its city has not come, a place goes on waiting
  c.stop('paris~gone', true), c.stop('kyoto~gone', true);
  assert.deepEqual(c.settle(x => x.startsWith('kyoto')), { waited: 1, lost: ['kyoto~gone'] });
  assert.ok(data.POIS['paris~gone'].waits);
});

test('the QR code and the PDF of a shared trip are made to their standards', async () => {
  const { qrCode, pdfOf } = new Function(`${read('src/share.js')};return { qrCode, pdfOf }`)();
  // Read back with ZXing when they were drawn, at all 15 sizes; these stand for a small one, one with a trip, and the largest.
  const { createHash } = await import('node:crypto'), print = s => { const q = qrCode(s); return [q.length, createHash('sha256').update(q.map(r => r.map(Number).join('')).join('')).digest('hex').slice(0, 16)]; };
  assert.deepEqual(print('https://roadtripbutler.com/'), [25, 'd1549025702a635c']);
  assert.deepEqual(print('https://roadtripbutler.com/#trip?o=la&s=zion.bryce.arches.mv.lv&planned=true&startDate=2027-04-10'), [37, 'a4fe2fe10eeb3d74']);
  assert.deepEqual(print('x'.repeat(520)), [77, '63725e263142d758']);
  assert.equal(qrCode('x'.repeat(521)), null, 'too long for a phone to read off a picture');
  const page = { jpg: new Uint8Array([255, 216, 255, 217]), w: 2, h: 2, wide: 1240, links: [{ x: 0, y: 0, w: 100, h: 20, url: 'https://roadtripbutler.com/#trip?o=a(b)' }] };
  const bytes = Buffer.from(await pdfOf([page, page], '東京 → é').arrayBuffer()), file = bytes.toString('latin1');
  assert.ok(file.startsWith('%PDF-1.4\n') && file.endsWith('%%EOF\n'));
  // the table at the end tells where each object begins
  const start = +file.match(/startxref\n(\d+)/)[1], rows = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => +m[1]);
  assert.ok(file.startsWith('xref\n0 10\n', start));
  assert.equal(rows.length, 9);
  rows.forEach((at, i) => assert.ok(file.startsWith(`${i + 1} 0 obj\n`, at), `object ${i + 1}`));
  assert.match(file, /\/Title <FEFF6771 ?4eac/i);
  assert.ok(file.includes('/URI (https://roadtripbutler.com/#trip?o=a\\(b\\))'));
});

test('the Android app and the site name each other, and the app wears the mark of the site', () => {
  const res = 'android/app/src/main/res', [one, ...more] = JSON.parse(read('.well-known/assetlinks.json')), { target } = one;
  assert.deepEqual([more.length, one.relation, target.namespace], [0, ['delegate_permission/common.handle_all_urls'], 'android_app']);
  assert.equal(target.package_name, /applicationId = "(.+?)"/.exec(read('android/app/build.gradle.kts'))[1]);
  assert.ok(target.sha256_cert_fingerprints.length && target.sha256_cert_fingerprints.every(x => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x)));
  assert.match(read('.assetsignore'), /^!\.well-known\/\n!\.well-known\/assetlinks\.json$/m);
  const words = read(`${res}/values/strings.xml`), word = name => new RegExp(`name="${name}"[^>]*>(.*?)</string>`).exec(words)[1].replaceAll('\\"', '"');
  assert.deepEqual([word('site'), `https://${word('host')}`, JSON.parse(word('asset_statements'))[0].target.site], [`${SITE}/`, SITE, SITE]);
  const logo = read('tools/logo.mjs'), line = name => new RegExp(`const ${name} = '(.+?)'`).exec(logo)[1];
  for (const f of ['mark', 'splash']) for (const part of ['PIN', 'TIE']) assert.ok(read(`${res}/drawable/${f}.xml`).includes(line(part)), `${f}: ${part}`);
  // The launcher of the library switches this screen on, and the app ends at once if the manifest does not name it.
  assert.ok(read('android/app/src/main/AndroidManifest.xml').includes('android:name="com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity"'));
  // The key that signs the app is the owner's alone.
  assert.deepEqual(readdirSync(new URL('../android', import.meta.url), { recursive: true }).filter(f => /\.(jks|keystore|p12|pfx|pem)$/.test(f)), []);
});
