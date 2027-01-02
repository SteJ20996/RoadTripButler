// UI and map engines. Runs inside startApp(), with EXTRA_NAMES and T2S from the build, core.js and i18n.js before it, and DATA from load.js,
// which is still filling up: see "what has come" below, and arrived() at the end, which takes in what comes later.
const core = createCore(DATA);
const { POIS, CITY_MICRO, CITY_ATTRACTIONS } = DATA;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MICRO_ZOOM = 10;
const GROUPS = ['NA', 'EU', 'EA', 'OC', 'SEA', 'MEA', 'SA', 'ALL'];
const isPhone = () => matchMedia('(max-width: 860px)').matches;

for (const [id, names] of Object.entries(EXTRA_NAMES)) POIS[id].i18n = { ...names, ...POIS[id].i18n };

// ===================================================================== state
// storage names are never shown; changing them would lose saved trips
const STORE = 'sjrt01_state', KEY_STORE = 'sjrt01_gmaps_key';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } }
};
const DEFAULTS = {
  lang: '', labelMode: 'sys', base: 'roadmap',
  langAsk: false, // true while the browser has not said what it speaks and nobody has been to the language menu
  origin: '', selected: [], // nobody has a start until they choose one
  restDays: -1, // days without driving: -1 for our advice, or the traveller's own number
  shortLink: true, // links to a trip by an address the site keeps
  originPlay: false, keepCar: false, // keepCar: bring the car across by ferry where one could also fly
  idealHours: 6.5, limitHours: 9, colorMode: 'day',
  safetyWeight: 75, mixPct: 30, flexPct: 150,
  travel: 'car', rvType: 'motor', rvFt: 25, camps: false,
  wc: false, // whether public toilets are shown
  nights: false, // whether the places are shown where a car may stay the night
  anime: true, // whether the real places of anime are shown
  group: 'NA', states: [], recent: [],
  end: '', // empty for a loop
  tripDays: 0, radius: 300, detour: 150, rangeSet: false, // rangeSet: the traveller chose the range, so it is not widened
  reverse: false, timed: false, startDate: '', departHour: 9,
  uniQs: false, uniUs: false, // whether the universities of each ranking are shown
  cruise: true, // whether cruise ports are shown
  voyage: null, // the cruise in this trip: { port, trip: its name, nights }
  stays: {}, // the whole days the traveller set for a stop, { id: n }; never changed in place, as FRESH shares it
  currency: '', // the money prices are also shown in; empty for the original price only
  planned: false, via: '', // whether the planner picked the stops, and the place it had to include
  tour: '', // the ready-made trip it picked them from
  way: 0, // which side it had to look on, see waysFor in core.js; 0 for the first trip it finds
  look: '', hue: '', // 'light' or 'dark', empty for what the device says; 'lake' or 'stone', empty for the blue of road signs
  distUnit: '', useUnit: '', // 'km' or 'mi', and 'kml', 'l100' or 'mpg'; empty for what is usual at the start and in the language
  costs: {}, // what the cost estimate reckons with, see cleanCosts
  trips: [], // earlier routes, newest first
  hello: false, // whether the card that says what the site is has been seen
  moreTip: false, // whether the hint at the advanced preferences has been shown
  started: false // true once the first questions have been answered or put aside
};
// Settings that belong to one particular set of stops; a new set starts without them.
const FRESH = { tripDays: 0, reverse: false, timed: false, planned: false, via: '', tour: '', way: 0, voyage: null, stays: {} };
// The part of the world the clock is set to, only to decide what the map and the lists open on.
function homeGroup() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  if (/^(Europe|Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Asia\/(Tbilisi|Yerevan|Baku))/.test(zone)) return 'EU';
  if (/^Asia\/(Shanghai|Chongqing|Urumqi|Hong_Kong|Macau|Taipei|Tokyo|Seoul|Pyongyang|Ulaanbaatar|Hovd|Almaty|Qyzylorda|Qostanay|Aqtobe|Aqtau|Atyrau|Oral|Tashkent|Samarkand|Bishkek|Dushanbe|Ashgabat)/.test(zone)) return 'EA';
  if (/^(Australia|Pacific\/(Auckland|Chatham))/.test(zone)) return 'OC';
  if (/^(Africa|Asia\/(Dubai|Riyadh|Qatar|Istanbul|Jerusalem|Amman|Beirut|Kuwait|Baghdad|Tehran))/.test(zone)) return 'MEA';
  if (/^(Asia|Indian)/.test(zone)) return 'SEA';
  if (/^America\/(Argentina|Sao_Paulo|Santiago|Lima|Bogota|La_Paz|Montevideo|Asuncion|Caracas|Guayaquil|Bahia|Fortaleza|Recife|Manaus|Punta_Arenas)/.test(zone)) return 'SA';
  return 'NA';
}
// A sight, a quarter or a photo spot is a place of a trip like any stop, by an id of its own (src/core.js). What a card says about roads, weather,
// parking and prices is that of its stop, homeOf(). Until what is known of that stop has come, its name and position are not: see settlePlaces().
const placeAt = id => core.stop(id, !shelfCame(id)), homeOf = id => core.homeOf(id);
// Which part of the data what is known of a stop comes with, see src/load.js.
const SHELF = Object.fromEntries(Object.entries(DATA.SHELVES).flatMap(([name, codes]) => codes.map(code => [code, name])));
const shelfOf = id => { const p = POIS[homeOf(id)]; return SHELF[p.area || p.state]; };
const shelfCame = id => { const at = typeof id === 'string' ? id.split('~')[0] : ''; return !Object.hasOwn(POIS, at) || HERE.has(shelfOf(at)); };
// The cruise of a trip, when it is one we know and can plan; one that ends where there is no road map cannot be.
function voyageTrip(v) {
  const x = v && typeof v === 'object' && DATA.CRUISE.ports[v.port]?.trips.find(y => y.name === v.trip);
  return x && !x.ends_at ? x : null;
}
function nightsFor(x) { return x.plan_nights || x.nights; } // a cruise sold one way only is planned as the round trip
function cleanVoyage(v) {
  const x = voyageTrip(v);
  if (!x) return null;
  const [lo, hi] = nightsFor(x);
  return { port: v.port, trip: v.trip, nights: Math.min(hi, Math.max(lo, Math.round(+v.nights) || lo)) };
}
// Whole days at the stops as they were stored or came with a link, which anyone may have written: a month at one stop, a year in all.
const STAY_MOST = 30;
function cleanStays(v) {
  let left = 365;
  return Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([id, n]) => placeAt(id) && Number.isInteger(n) && n >= 0 && n <= STAY_MOST && (left -= n) >= 0));
}
// What the planner needs to know of it: where the ship leaves and comes in, for how many nights, and where it calls.
function voyageOf(v = state.voyage) {
  const x = voyageTrip(v);
  return x ? { port: v.port, to: x.to || '', nights: v.nights, at: x.at, way: Object.values(DATA.ICE.ways).find(w => w.trip?.[0] === v.port && w.trip[1] === v.trip)?.lines[0] } : null;
}
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const isDay = s => /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s));
// A trip may have begun already as long as it is still under way, so its first day lies back by fewer days than it has.
const firstDay = days => new Date(Date.parse(today()) - Math.max(0, days - 1) * 864e5).toISOString().slice(0, 10);
// Another trip does not begin on the day the last one did.
const dropPast = o => { if (o.startDate < today()) o.startDate = ''; };
// The language settled by intro.js: the one asked for, used last time, or the browser's.
const startLang = document.documentElement.dataset.lang;
// What prices can be converted to. The first ones are the likeliest here; the rest follow by code.
const CURRENCIES = ['TWD', 'CNY', 'HKD', 'MOP', 'USD', 'JPY', 'KRW', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'SGD', 'MYR',
  'AED', 'ARS', 'BRL', 'CHF', 'CLP', 'COP', 'CZK', 'DKK', 'EGP', 'HUF', 'IDR', 'ILS', 'INR', 'ISK', 'JOD', 'KZT', 'MAD', 'MXN', 'NOK', 'PEN', 'PHP', 'PLN', 'QAR', 'RON', 'RUB', 'SAR', 'SEK', 'THB', 'TRY', 'UAH', 'VND', 'ZAR'];
const state = { ...DEFAULTS, engine: 'leaflet', tab: 'trip', type: 'all', preset: '', query: '', card: null, zoom: 5 };
try {
  const saved = JSON.parse(store.get(STORE) || '{}');
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k] && Array.isArray(saved[k]) === Array.isArray(DEFAULTS[k])) state[k] = saved[k];
  if (!store.get(STORE)) Object.assign(state, { group: homeGroup() });
  else if (saved.started === undefined) state.started = true; // visitors from before the questions existed
  // Until now everyone began with an example from Los Angeles. Whoever never changed it did not choose it.
  const example = ['la', 'lv', 'vof', 'zion', 'bryce', 'hb', 'ac', 'mv', 'gc', 'sedona', 'phx', 'hoover'];
  if (saved.lang && saved.rangeSet === undefined && state.origin === 'la' && !state.end && !state.planned && String(state.selected) === String(example)) {
    Object.assign(state, { origin: '', selected: [], states: [], group: homeGroup() });
  }
} catch { /* unreadable state: start fresh */ }
if (!placeAt(state.origin)) state.origin = '';
if (state.currency && !CURRENCIES.includes(state.currency)) state.currency = '';
state.costs = cleanCosts(state.costs);
if (!['light', 'dark'].includes(state.look)) state.look = '';
if (!['lake', 'stone'].includes(state.hue)) state.hue = '';
if (!['km', 'mi'].includes(state.distUnit)) state.distUnit = '';
if (!['kml', 'l100', 'mpg'].includes(state.useUnit)) state.useUnit = '';
state.lang = startLang;
if (document.documentElement.dataset.unsaid) state.langAsk = true;
state.selected = state.selected.filter(placeAt);
if (!placeAt(state.end) || state.end === state.origin) state.end = '';
if (!placeAt(state.via)) state.via = '';
if (!core.tour(state.tour)) state.tour = '';
if (!isDay(state.startDate)) state.startDate = '';
state.trips = state.trips.filter(r => placeAt(r?.origin) && Array.isArray(r.selected))
  .map(r => ({ ...r, selected: r.selected.filter(placeAt), end: placeAt(r.end) ? r.end : '', via: placeAt(r.via) ? r.via : '', voyage: cleanVoyage(r.voyage), stays: cleanStays(r.stays) }));
state.voyage = cleanVoyage(state.voyage);
state.stays = cleanStays(state.stays);
const save = () => store.set(STORE, JSON.stringify(Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, state[k]]))));

let stocking = false, everything = false; // whether the rest of the world is being fetched, and whether that was asked for
let kept = null; // the parts of the data that are stored on the device with this page, see keepPage
let plan = null;
let order = new Map(); // station id -> position in the route

// ===================================================================== language
const { toChars, toSimplified } = makeSimplified(T2S, CN_WORDS);
// For the searches: 纽西兰 finds what is shown as 新西兰.
const bothSimplified = s => `${toSimplified(s)}\n${toChars(s)}`;
// The texts of the data are in Traditional Chinese. Other languages get the English one where there is one, see data/english.txt.
const inChinese = () => state.lang.startsWith('zh');
let chineseLeft = false; // set when a reader of another language gets Chinese, so that a text can say so
// Whether the reader can read what is not said of one stop alone: Chinese, or the English that comes for those who read it.
const readable = () => inChinese() || HERE.has('common-en');
const content = s => {
  if (inChinese()) return state.lang === 'zh-CN' ? toSimplified(s) : apart(s);
  const english = s && DATA.ENGLISH[textKey(s)];
  if (!english && /[\u3400-\u9fff]/.test(s) && !/[\u3040-\u30ff]/.test(s)) chineseLeft = true;
  return apart(english || s);
};

// ===================================================================== what has come
// Over a mobile network, or for those who save data, only what is looked at is fetched.
const thrifty = () => sparing() || navigator.connection?.type === 'cellular';
// The parts of the data that the cards of these stops are made of, and those of all stops.
const cards = (...ids) => ['routes', 'common', ...new Set(ids.map(shelfOf))], ROADS_TOO = ['roads', 'routes'], EVERY = [...ROADS_TOO, 'common', ...Object.keys(DATA.SHELVES)];
// Whoever does not read Chinese needs the English of a part as well.
const english = part => inChinese() || !(`${part}-en` in FILES) ? '' : `${part}-en`;
const inFull = parts => [...new Set(parts.flatMap(x => [x, english(x)]).filter(Boolean))];
const here = parts => inFull(parts).every(x => HERE.has(x));
const want = (parts, quiet) => Promise.all(inFull(parts).filter(x => !HERE.has(x) && !LOST.has(x)).map(x => load(x, { beside: english(x), quiet })));
// Why some of them will not come: the text that says so, or nothing.
function lostText(parts) {
  const why = inFull(parts).map(x => LOST.get(x)).filter(Boolean);
  return !why.length ? '' : why.includes('gone') ? 'loadingOld' : navigator.onLine === false ? 'notKept' : 'loadingCut';
}
const noEmoji = s => s.replace(/^[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D\s★]+/u, '');

// Arabic runs from right to left. Figures stay as on the road signs and in the map apps: 120, not ١٢٠.
const rtl = () => state.lang === 'ar';
const locale = () => rtl() ? 'ar-u-nu-latn' : state.lang;
// Names in Latin letters and texts in Chinese are kept apart inside Arabic ones, or a bracket or figure beside them would jump to their other end.
const apart = v => rtl() && /^[^\u2066-\u2068]*[A-Za-z\u2e80-\uffef]/.test(v) ? `${/^[+−-]/.test(v) ? '\u2066' : '\u2068'}${v}\u2069` : v;
const digits = s => rtl() ? `\u2066${s}\u2069` : s; // a telephone number or a position, whose groups of figures would change places
const arrow = () => rtl() ? '←' : '→';

function t(key, vars) {
  let s = STRINGS[key][LANG_COL[state.lang]];
  if (state.lang === 'zh-CN') s = toSimplified(s);
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => apart(vars[k])) : s;
}

const CJK = '\\u2e80-\\u9fff\\uff00-\\uffef';
const NAME_SPLIT = new RegExp(`^(.*[${CJK}])\\s*([^${CJK}]+)$`);
const LOCAL_NAMES = { cdmx: 'Ciudad de México', montreal: 'Montréal', quebec_city: 'Québec', teotihuacan: 'Teotihuacán' };
for (const p of Object.values(POIS)) {
  const m = p.name.replace(' (一號公路)', '').match(NAME_SPLIT);
  p.zh = m ? m[1] : p.name;
  p.latinName = p.latin || (m ? m[2] : p.name);
  p.localName = p.local || LOCAL_NAMES[p.id] || p.latinName;
}
// Universities stay out of sight until asked for in the preferences, and cruise ports until turned off there, except those on the trip.
const isCampus = p => p.type === 'campus', isPort = p => p.type === 'port';
const CAMPUSES = Object.values(POIS).filter(isCampus), PORTS = Object.values(POIS).filter(isPort);
const STOPS = Object.values(POIS).filter(p => !isCampus(p) && !isPort(p));
const showsCampuses = () => state.uniQs || state.uniUs;
let lookedFor = ''; // a university or a cruise port found by name shows on the map while its kind does not
const isShown = p => p.id === lookedFor || (isCampus(p) ? state.uniQs && p.qs || state.uniUs && p.us || order.has(p.id) : !isPort(p) || state.cruise || order.has(p.id));
const shownCampuses = () => CAMPUSES.filter(isShown);
const byRank = (a, b) => (a.qs || 1000 + a.us) - (b.qs || 1000 + b.us);
const I18N_FIELD = { ko: 'ko', ja: 'ja', 'fr-FR': 'fr', 'es-MX': 'es', 'pt-BR': 'pt', ar: 'ar' };
// A place inside a stop goes by its own name with that of its stop, 淺草寺（東京）, and on the map by its own alone.
const innerName = p => !p.of ? nameOf(POIS[p.stop]) : p.kind === 'sight' ? shortSight(p.of) : content(noEmoji(p.of.name));
const latinOwn = p => p.of?.name.match(NAME_SPLIT)?.[2] || innerName(p);
function nameOf(p) {
  if (p.stop) {
    const own = innerName(p), home = nameOf(POIS[p.stop]);
    return own.includes(home) ? own : /^(zh|ja)/.test(state.lang) ? `${own}（${home}）` : `${own} (${home})`;
  }
  if (state.lang === 'zh-TW') return p.zh;
  if (state.lang === 'zh-CN') return p.cn || toSimplified(p.zh);
  return p.i18n?.[I18N_FIELD[state.lang]] || p.latinName;
}
function mapName(p) {
  if (p.stop) return ['local', 'latin'].includes(state.labelMode) ? latinOwn(p) : innerName(p);
  return state.labelMode === 'local' ? p.localName : state.labelMode === 'latin' ? p.latinName : nameOf(p);
}
// The lists go by US state and by country, and by region within the largest countries.
const areaOf = p => p.area || p.state;
const areasOf = codes => [...new Set(Object.values(POIS).filter(p => codes.includes(p.state) || codes.includes(p.area)).map(areaOf))];
state.states = areasOf(state.states); // a saved country becomes its regions
const firstIn = new Map(); // a stop of each state, country and region
for (const p of Object.values(POIS)) for (const code of [p.state, p.area]) if (code && !firstIn.has(code)) firstIn.set(code, p);
function stateName(code) {
  const country = core.countryOf(firstIn.get(code));
  if (code === 'EA-HK') return `${nameOf(POIS.hongkong)}${rtl() ? '،' : ','} ${nameOf(POIS.macau)}`;
  if (STATES[code]) return STATES[code].names[LANG_IDS.indexOf(state.lang)];
  return countryName(country);
}
// Its name among the others of its country: "North" alone says nothing between the provinces of China.
function areaName(code) {
  const iso = code.includes('-') && core.countryOf({ state: code });
  return STATES[code] && listLand(iso) !== iso ? `${countryName(iso)}${stateName(code)}` : stateName(code);
}
// How dates, numbers and names are written, made once for each language and kind: making one takes a phone longer than using it a hundred times.
const writers = new Map();
function intl(kind, options) {
  const key = `${kind} ${locale()} ${JSON.stringify(options)}`;
  if (!writers.has(key)) writers.set(key, new Intl[kind](locale(), options));
  return writers.get(key);
}
const chinaRank = iso => core.CHINA.indexOf(iso); // in the lists of China: its provinces, then Hong Kong and Macau, then Taiwan
const listLand = iso => core.listedUnder(iso, state.lang), landAt = id => listLand(core.countryOf(POIS[id]));
function countryName(iso) {
  try { return intl('DisplayNames', { type: 'region' }).of(iso); } catch { return iso; }
}
function placeLine(p) {
  const c = core.countryOf(p), s = stateName(areaOf(p));
  if (!STATES[areaOf(p)]) return s;
  return /^(zh|ja|ko)/.test(state.lang) ? `${countryName(c)} ${s}` : `${s}${listSep()}${countryName(c)}`;
}
const shortName = r => presetName(r).replace(/\s*[（(]\d+ 站[)）]/, '').replace(/ (\d+) 站[)）]/, ')');
const presetName = r => state.lang.startsWith('zh') ? content(noEmoji(r.label)) : PRESET_NAMES[r.id][LANG_COL[state.lang] - 1].replace('{n}', r.states.length);

const unitFmt = (n, unit, digits) => intl('NumberFormat', { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: digits }).format(n);
const hoursText = h => unitFmt(h, 'hour', 1), minutesText = m => unitFmt(m, 'minute', 0);
// Time kept for a stop: under two hours in minutes, otherwise to the half hour.
const visitText = h => h < 2 ? minutesText(Math.round(h * 4) * 15) : hoursText(Math.round(h * 2) / 2);
// Distances follow the road signs where the trip starts.
const usesMiles = (id = state.origin) => state.distUnit ? state.distUnit === 'mi' : id ? ['US', 'GB'].includes(core.countryOf(POIS[id])) : /^en-(US|GB)$/i.test(navigator.language);
// Arrival times are estimates, so they are shown to the nearest five minutes.
const timeText = h => intl('DateTimeFormat', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(Math.round(h * 12) * 3e5);
const dateText = ms => intl('DateTimeFormat', { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' }).format(ms);
const distText = (mi, id) => usesMiles(id) ? unitFmt(mi, 'mile', 0) : unitFmt(mi * 1.609344, 'kilometer', 0);

const dots = (...parts) => parts.filter(Boolean).map(esc).join('<i class="sep"></i>');
// What stands at the end of a row: the safety score, or for a university its place in the rankings.
const mark = p => isCampus(p) ? `<span class="rank">${esc(p.qs ? `QS ${p.qs}` : `${t('uniUsShort')} ${p.us}`)}</span>` : isPort(p) ? `<span class="rank">${esc(t('typePort'))}</span>` : p.safety ? score(p.safety) : '';
function score(n, tier = core.scoreTier(n)) { return `<span class="score t-${tier}">${n}</span>`; }

// Whoever's browser does not say what it speaks is given English and may not read it: the names of the nine languages take turns on the buttons
// that change it, three seconds each, from the one in use. Only the names; the page stays as it is. Once they get to the menu it is over for good.
let tongue = 0, tongueTimer;
const sayTongue = n => { tongue = n % LANGS.length; for (const el of document.querySelectorAll('.names')) [...el.children].forEach((x, i) => x.classList.toggle('on', i === tongue)); };
const ownTongue = () => sayTongue(LANGS.findIndex(([id]) => id === state.lang));
function turnTongues() {
  for (const el of document.querySelectorAll('.names')) el.innerHTML = LANGS.map(([v, n]) => `<span lang="${{ 'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans' }[v] || v}">${n}</span>`).join('');
  document.documentElement.classList.add('turns');
  ownTongue();
  tongueTimer = setInterval(() => { if (!document.hidden) sayTongue(tongue + 1); }, 3000);
}
function stopTongues() {
  if (!state.langAsk) return;
  state.langAsk = false;
  save();
  clearInterval(tongueTimer);
  ownTongue();
}

function applyLanguage() {
  document.documentElement.lang = { 'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans' }[state.lang] || state.lang;
  document.documentElement.dir = rtl() ? 'rtl' : 'ltr';
  document.title = `RoadTrip Butler ${t('appName')}`;
  document.querySelector('meta[name=description]').content = t('helloLead');
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  const n = STOPS.length;
  document.querySelectorAll('[data-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.aria, { n })));
  document.querySelectorAll('[data-ph]').forEach(el => { el.placeholder = t(el.dataset.ph, { n }); });
  renderLive();

  $('currency').innerHTML = currencyList = currencyOptions();
  $('currency').value = state.currency;
  $('currencyNote').innerHTML = rateNote();

  spots = texts = null;
  wordsOf = new WeakMap();
  $('langSelect').value = state.lang;
  ownTongue();
  $('helloBtn').title = t('helloOpen');
  renderHello();
  renderNews();
  renderKept();
}

// ===================================================================== toast
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3600);
}

// ===================================================================== trip changes
// Without a date a suggested route is laid out for its best season, as on its own page, and any other trip for today.
const seasonDay = id => core.tour(id)?.day || today();
const tripOpts = change => ({
  origin: state.origin, end: state.end, selectedIds: state.selected, idealHours: state.idealHours, limitHours: state.limitHours,
  originPlay: state.originPlay, restDays: state.restDays, stays: state.stays, free: state.planned && !state.tour, colorMode: state.colorMode, days: state.tripDays, reverse: state.reverse,
  startDate: state.startDate, today: seasonDay(state.tour), departHour: state.departHour, keepCar: state.keepCar, voyage: voyageOf(), tour: state.tour, ...change
});
// Reordering tries many variants, so very long trips keep the shortest route.
const canRetime = () => state.selected.length <= 30;
function solve(opts, timed) {
  if (!opts.origin) return { route: [], days: [], driving: 0, shut: [], clock: { days: [], issues: [], score: 0 } };
  const p = timed && canRetime() ? core.retime(opts) : core.buildItinerary(opts);
  return Object.assign(p, { clock: core.clock(p, opts) });
}
// A trip keeps its date to its last day, or it would lose every date and closed road on its second morning. One that is over
// gives it up when it is opened, once the roads are here and tell how long it is.
let opened = true;
function replan() {
  if (state.voyage && state.origin && !voyageFits(state.origin)) state.voyage = null; // the start moved to another part of the world
  plan = solve(tripOpts(), state.timed);
  if (opened && here(ROADS_TOO)) {
    opened = false;
    if (state.startDate && state.startDate < today() && !(plan.clock.days.at(-1)?.day >= Date.parse(today()))) {
      state.startDate = '';
      plan = solve(tripOpts(), state.timed);
    }
  }
  core.keepCar(state.keepCar);
  core.season(plan.shut); // from here on every drive is shown by the roads this trip takes
  order = new Map();
  plan.route.forEach((id, i) => { if (!order.has(id)) order.set(id, i); });
  save();
}
function tripChanged({ fit = false } = {}) {
  if (tap) renderTap();
  replan();
  redraw();
  if (fit) fitRoute();
  loadTripWeather();
}
function redraw() {
  renderSummary();
  renderTrip();
  renderPlaces();
  renderPrefs();
  renderCard();
  renderRecent();
  drawMap();
  seeTo();
}
// What the trip is made of, and the page just now: with it the open card and what the map shows from near by. An RV may sleep at a campground beyond the border.
let nearFor = null, nearKnown = [], inSight = [];
function nightShelves() {
  if (nearFor === plan) return nearKnown;
  nearFor = plan;
  const by = {};
  for (const p of STOPS) (by[shelfOf(p.id)] ||= []).push(p);
  const on = [...new Set(plan.route.map(id => homeOf(id)))], mine = new Set(on.map(shelfOf));
  return nearKnown = Object.keys(by).filter(name => !mine.has(name) && by[name].some(p => on.some(id => Math.abs(p.lat - POIS[id].lat) < 2 && core.straightMiles(p, POIS[id]) < 120)));
}
const ofTrip = () => [...cards(...plan.route), ...(isRv() ? nightShelves() : [])];
const inUse = () => ['roads', ...ofTrip(), ...(state.card?.id && !state.card.ice ? [shelfOf(state.card.id)] : []), ...(tap?.near || []), ...inSight];
// What a part of the page waits for is asked for by the same call, and it says why it is still empty.
function waiting(parts) {
  if (here(parts)) return '';
  want(parts);
  return `<p class="empty" data-waits="${parts.join(' ')}">${esc(t(lostText(parts) || 'loading'))}</p>`;
}
// Asks for all that is in use. What did not come is asked for again only when the visitor does something, or when there is a signal again.
function seeTo(again) {
  if (!plan) return; // the map is drawn for the first time
  const parts = inFull(inUse());
  if (again) for (const x of parts) if (LOST.get(x) === 'cut') LOST.delete(x);
  want(parts);
  renderNews();
}
// What is still on its way, did not come, or needs a signal.
function renderNews() {
  document.documentElement.toggleAttribute('data-full', here(EVERY)); // for the tests
  if (!plan) return; // the page is only being set up
  const parts = inUse(), lost = lostText(parts), text = lost || (!here(parts) ? 'loadingMore' : navigator.onLine !== false ? '' : inFull(EVERY).every(x => HERE.has(x) || kept?.has(x)) ? 'offline' : 'offlinePart');
  $('news').hidden = !text;
  // Written only when it says something else: a button that is made anew while it is being pressed does nothing.
  const news = text && `${esc(t(text))}${lost ? ` <button type="button" class="link">${esc(t('reload'))}</button>` : ''}`;
  if (news !== renderNews.shown) $('news').innerHTML = renderNews.shown = news;
}
// The route stays the same; only what is shown about nights and campgrounds changes.
function travelChanged() {
  save();
  renderTrip();
  renderPrefs();
  renderCard();
  engine().drawMicro();
  engine().tidy();
}
function toggleStop(id) {
  if (!placeAt(id)) return;
  if (!state.origin) return setOrigin(id); // the first place on an empty map is where the trip starts
  if (id === state.origin) return toast(t('toastOriginLocked'));
  if (id === state.end) return toast(t('toastEndLocked'));
  if (isPort(POIS[id])) return toast(t('crPortOnly'));
  const had = state.selected.includes(id);
  state.selected = had ? state.selected.filter(x => x !== id) : [...state.selected, id];
  Object.assign(state, { preset: '', planned: false });
  tripChanged();
  toast(t(had ? 'toastRemoved' : 'toastAdded', { name: nameOf(POIS[id]) }));
}
function rememberStart(next) {
  state.recent = [state.origin, ...state.recent].filter((x, i, a) => x && x !== next && a.indexOf(x) === i).slice(0, 4);
}
function setEnd(id) {
  if (id && !placeAt(id)) return;
  Object.assign(state, { end: id, reverse: false, planned: false });
  tripChanged({ fit: true });
  toast(id ? t('toastEnd', { name: nameOf(POIS[id]) }) : t('toastLoop'));
}
function showDate() {
  showTab('prefs');
  if (isPhone()) { closeCard(); openSheet(true); }
  $('startDate').scrollIntoView({ block: 'center' });
  $('startDate').focus();
}
function swapEnds() {
  [state.origin, state.end] = [state.end, state.origin];
  if (!state.selected.includes(state.origin)) state.selected = [state.origin, ...state.selected];
  tripChanged();
  toast(t('toastOrigin', { name: nameOf(POIS[state.origin]) }));
}
function setOrigin(id) {
  if (!placeAt(id)) return;
  const old = state.origin;
  rememberStart(id);
  dropPast(state);
  Object.assign(state, { origin: id, planned: false });
  if (state.end === id) state.end = '';
  if (old !== id && homeOf(old) === homeOf(id)) state.selected = state.selected.filter(x => x !== old); // another place in the same city takes over from it
  if (!state.selected.includes(id)) state.selected = [id, ...state.selected];
  tripChanged();
  toast(t('toastOrigin', { name: nameOf(POIS[id]) }));
}
function statesOfGroup(g) {
  return g === 'ALL' ? [] : [...new Set((state.type === 'campus' ? shownCampuses() : STOPS).filter(p => core.continentOf(p) === g).map(areaOf))];
}
const scopeStates = () => state.states.length ? state.states : statesOfGroup(state.group);
function autoSelect() {
  if (!state.origin) return;
  if (state.group === 'AN') state.group = core.continentOf(POIS[state.origin]);
  const scope = scopeStates();
  if (scope.length && !scope.includes(areaOf(POIS[state.origin]))) {
    const pool = core.poisInStates(scope);
    state.origin = (pool.find(p => p.type === 'city') || pool[0]).id;
  }
  Object.assign(state, FRESH, { preset: '' });
  if (state.end && scope.length && !scope.includes(areaOf(POIS[state.end]))) state.end = '';
  state.selected = core.autoSelect({
    origin: state.origin, activeStates: scope,
    safetyWeight: state.safetyWeight, mixPct: state.mixPct, flexPct: state.flexPct
  });
}

// ===================================================================== panel: summary and itinerary
// The stops of the trip. The ports a cruise leaves from and comes in to are part of the cruise, unless the trip starts or ends there.
const tripStops = () => [...order.keys()].filter(id => !isPort(POIS[id]) || id === state.origin || id === state.end);
function renderSummary() {
  const sum = k => plan.days.reduce((s, d) => s + d[k], 0);
  const ids = tripStops();
  const miles = sum('miles'), sea = sum('seaHours');
  $('originName').textContent = state.origin ? nameOf(POIS[state.origin]) : t('planPick');
  $('originPlace').textContent = state.origin ? stateName(POIS[state.origin].state) : '';
  $('endName').textContent = state.end ? nameOf(POIS[state.end]) : t('endLoop');
  $('endPlace').textContent = state.end ? stateName(POIS[state.end].state) : '';
  $('figDays').textContent = plan.days.length;
  $('figStops').textContent = ids.length;
  $('figHours').textContent = intl('NumberFormat', { maximumFractionDigits: 0 }).format(sum('driveHours'));
  const scored = ids.filter(id => POIS[id].safety); // universities have no score
  $('figSafety').textContent = scored.length ? Math.round(scored.reduce((s, id) => s + POIS[id].safety, 0) / scored.length) : '–';
  const both = [unitFmt(miles, 'mile', 0), unitFmt(miles * 1.609344, 'kilometer', 0)];
  if (!usesMiles()) both.reverse();
  renderScale(); // in the same unit
  $('figDistance').innerHTML = dots(both.join(' / '), sea && t('seaHours', { h: sea.toFixed(1) }), plan.voyage && t('crAboard', { n: plan.voyage.nights }), offDays(plan, state) && t('restNow', { days: daysText(offDays(plan, state)) }));
}

function pinHtml(id, tag = 'i') {
  const start = id === state.origin, end = id === state.end;
  return `<${tag} class="pin ${POIS[id].type}${start ? ' start' : end ? ' end' : order.get(id) > 98 ? ' long' : ''}">${start ? '★' : end ? FLAG : order.get(id) + 1}</${tag}>`;
}
const WINGS = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.2c.8 0 1.2 1 1.2 2.2v2.3l5.6 3.4v1.7l-5.6-1.7v3l1.6 1.2v1.3L8 13.8l-2.8.8v-1.3l1.6-1.2v-3l-5.6 1.7V9.1l5.6-3.4V3.4C6.8 2.2 7.2 1.2 8 1.2z" fill="currentColor"/></svg>';
const FLAG = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 15V2m0 0h9l-2.2 3.2L13 8.5H4" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
function wxText(id) {
  const w = state.startDate && weatherOn(homeOf(id), parkDay(id));
  return w ? `${w.forecast ? esc(t(skyKey(w.sky))) + ' ' : ''}${degrees(w.hi, id)} / ${degrees(w.lo, id)}` : '';
}
function stopRow(id, time = '', notes = []) {
  const p = POIS[id], w = wxText(id);
  return `<li class="stop">${pinHtml(id)}<button type="button" data-open="${id}"><span class="what"><span class="nm">${esc(nameOf(p))}</span>${w && `<i class="wx">${w}</i>`}${time ? `<small>${esc(time)}</small>` : ''}</span>${mark(p)}</button></li>` +
    notes.map(n => `<li class="tip${n.info ? '' : ' bad'}">${n.id ? `<button type="button" class="link" data-open="${n.id}">${esc(n.text)}</button>` : esc(n.text)}</li>`).join('');
}
function issueText(x) {
  if (x.kind === 'jam') return t('issueJamI15');
  if (x.kind === 'late') return t(x.visit.endsWith('c') ? 'issueLateC' : 'issueLateE', { t: timeText(x.at), c: timeText(x.until) }) + (x.visit[0] === 'm' ? t('mainSight') : '');
  if (x.kind === 'early') return t('issueEarly', { t: timeText(x.at), o: timeText(x.opens) }) + (x.visit[0] === 'm' ? t('mainSight') : '');
  return t({ rushIn: 'issueRushIn', rushOut: 'issueRushOut', night: 'issueNight' }[x.kind], { t: timeText(x.at) });
}
const issueCount = n => n ? n === 1 ? t('dirIssue') : t('dirIssues', { n }) : t('dirClear');
// Trip-wide tools: plan by days, which way round, and whether another order fits the clock better.
let waysOpen = false;
const waysBox = Object.assign(document.createElement('div'), { id: 'tripWays' }); // kept while the tools around it are written anew
const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M6 12H5v8.5h14V12h-1"/></svg>';
function renderTools() {
  const loop = !state.end, n = plan.clock.issues.length;
  const tool = (key, name, note = '', more = '', sub = '', icon = '') => `<button type="button" class="wide" data-tool="${key}"${note && ` title="${esc(t(note))}"`}${more}>${icon}<span>${esc(name)}</span>${sub && `<small>${esc(t(sub))}</small>`}</button>`;
  let html = tool('plan', t('planOpen')) + (plan.route.length > 1 ? tool('journal', t('journal'), 'journalNote') + tool('share', t('shareTrip'), 'shareNote', '', 'shareKinds', SHARE_ICON) + tool('export', t('xpButton'), 'xpButtonNote', '', 'xpKinds') : '');
  const ways = state.planned && state.tripDays && !state.tour && !state.voyage && plan.route.length > 1;
  if (ways) html += tool('ways', t('waysOpen', { days: daysText(state.tripDays) }), 'waysOpenNote', ` aria-controls="tripWays" aria-expanded="${waysOpen}"`);
  if (loop && plan.route.length > 3 && !plan.voyage && !core.tour(state.tour)?.inOrder) { // a route that follows the seasons has one way round
    const other = state.timed ? solve(tripOpts({ reverse: !state.reverse }), true) : solve(tripOpts({ route: [...plan.route].reverse() }));
    const [ahead, back] = state.reverse ? [other, plan] : [plan, other];
    html += `<div class="segmented dir" role="group" aria-label="${esc(t('dirTitle'))}">${[ahead, back].map((p, i) =>
      `<button type="button" data-dir="${i}" aria-pressed="${p === plan}"><b>${esc(t('dirFirst', { name: nameOf(POIS[p.route[1]]) }))}</b><small>${esc(issueCount(p.clock.issues.length))}</small></button>`).join('')}</div>`;
  } else if (!loop && !plan.voyage) {
    html += tool('swap', t('swapEnds'));
  }
  if (state.timed && canRetime()) {
    html += `<p>${esc(t('retimeOn'))} <button type="button" class="link" data-tool="timed">${esc(t('retimeOff'))}</button></p>`;
  } else if (n && canRetime()) {
    const better = solve(tripOpts(), true);
    if (better.clock.score < plan.clock.score) {
      html += `<p>${esc(t('retimeOffer', { n: better.clock.issues.length, h: hoursText(Math.max(0, better.extraHours)) }))} <button type="button" class="link" data-tool="timed">${esc(t('retimeDo'))}</button></p>`;
    }
  }
  if (ownStays().length) html += `<p>${esc(t('staysOn', { n: ownStays().length }))} <button type="button" class="link" data-tool="stays">${esc(t('staysOff'))}</button></p>`;
  const date = `<p><button type="button" class="link" data-tool="clock">${esc(t('clockSet'))}</button></p>`;
  if (state.origin && !state.startDate) html += date; // without a date a road shut for the season may be on the way
  $('tripTools').innerHTML = html;
  // What the times stand on comes after the days, or a phone shows none of them without scrolling.
  $('tripNotes').innerHTML = !state.origin ? '' : `<p class="note">${esc(t('clockNote', { t: timeText(state.departHour) }))}</p>${state.startDate ? date : ''}` +
    (onOsm() ? `<p class="note">${esc(t('roadData'))} ${OSM}</p>` : '');
  if (!ways || !waysOpen) { waysBox.job = 0; return; }
  $('tripTools').querySelector('[data-tool=ways]').after(waysBox);
  showWays(waysBox, wishesNow(), null, true);
}
function nightRow() { return `<li class="stop night">${esc(t('overnight'))}</li>`; }
// Taiwan's branch roads carry 甲, 乙 or 丙, on English signs A, B or C.
const branchOf = n => state.lang.startsWith('zh') || state.lang === 'ja' ? n : n.replace(/[甲乙丙丁戊己]/g, x => 'ABCDEF'['甲乙丙丁戊己'.indexOf(x)]);
// A road driven the other way has its name turned round, so its English is turned the same way.
let turned;
const roadName = s => {
  if (inChinese() || !HERE.has('common-en') || DATA.ENGLISH[textKey(s)]) return content(s);
  turned ||= new Map(Object.values(DATA.HWY_CORRIDORS).map(c => [core.reverseHwy(c.hwy), c.hwy]));
  const way = turned.get(s), english = way && DATA.ENGLISH[textKey(way)];
  return english ? apart(core.reverseHwy(way, english)) : content(s);
};
// The same arrow as everywhere else; a road's name is read from the left in Arabic too.
const roadText = s => roadName(s).replaceAll('➔', '→').replace(/\b(JP|KR|TW):([EF]?)([\d甲乙丙丁戊己-]+)/g, (_, land, fast, n) => t(`road${land}${fast}`, { n: branchOf(n) }));
const legRoad = l => l.town ? t('townDrive') : l.sea ? t(l.sea === 'ferry' ? 'ferryLeg' : 'flightLeg') : l.hwy ? roadText(l.hwy) : t(l.estimated ? 'estimatedRoad' : 'mainRoads');
// Inside a city the way is short enough for tenths of a mile and for minutes.
const legDist = l => !l.town || l.miles >= 10 ? distText(l.miles) : usesMiles() ? unitFmt(l.miles, 'mile', 1) : unitFmt(l.miles * 1.609344, 'kilometer', 1);
const legTime = l => l.town && l.hours < 1 ? minutesText(Math.max(5, Math.round(l.hours * 12) * 5)) : hoursText(l.hours);
const legPart = l => l.parts > 1 ? t('partOf', { part: l.part, parts: l.parts }) : '';
const legBoat = l => l.boats ? t('legBoat', { name: l.boats }) : ''; // a road that goes on by a short car ferry; its hours count the wait and the crossing
// A crossing whose ferries we know, piece by piece: the drive to the quay, the ship, and the drive on.
const wayDrive = (x, l, sails) => x.miles < 5 || !x.to.port && !sails ? '' : t(x.to.port ? 'ferryDrive' : 'ferryAfter', { name: x.to.port && portName(x.to.port), d: distText(x.miles, l.from), h: hoursText(x.hours) });
function wayRow(l, day) {
  const sails = l.way.filter(x => !x.road), end = l.way.at(-1).to, drive = x => { const text = wayDrive(x, l, sails.length); return text && `<span>${esc(text)}</span>`; };
  const ship = x => {
    const f = FERRIES.lines[x.line], shut = seasonOf(f, day);
    return `<button type="button" class="link" data-hop="ferry:${x.line}:${x.from.port}" data-to="${l.to}">${esc(ferryName(x.line, x.from.port))}</button><small>${dots(sailText(f.min), shipFirms(f), ferryFare(f))}</small>${shut ? `<small${shut.bad ? ' class="bad"' : ''}>${esc(shut.text)}</small>` : ''}${vanAsk(f) ? `<small class="bad">${esc(vanAsk(f))}</small>` : ''}`;
  };
  return `<li class="leg${sails.length ? ' sea' : ''} way"><b>${esc(sails.length ? shipKind(FERRIES.lines[sails[0].line]) : t('ferryTo', { name: end.port ? portName(end.port) : nameOf(POIS[l.to]) }))}</b><span>${dots(distText(l.miles), hoursText(l.hours), legPart(l))}</span>${l.way.map(x => x.road ? drive(x) || '' : ship(x)).join('')}${
    sails.length ? `<small>${esc(t(sails.every(x => FERRIES.lines[x.line].car) ? 'hopAsk' : 'hopFoot'))}</small>` : ''}${l.part === 1 ? besideFerry(l) : ''}</li>`;
}
// Car ferries on a drive, for those with a card (on), and the hours without them (dry); or beside a drive one that is about as quick (or).
function roadShips(l) {
  if (l.sea || l.part !== 1) return { on: [] };
  const way = core.byFerry(l.from, l.to);
  return { on: core.shipsOn(l.boats, l.from), dry: l.boats && way?.road, or: !l.boats && !l.round && way };
}
function shipsRow(l, day) {
  const ship = x => {
    const f = FERRIES.lines[x.line], shut = seasonOf(f, day), van = vanAsk(f);
    return `<small><button type="button" class="link" data-hop="ferry:${x.line}:${x.from}" data-to="${l.to}">${esc(ferryName(x.line, x.from))}</button> ${dots(sailText(f.min), ferryFare(f))}</small>${
      shut ? `<small${shut.bad ? ' class="bad"' : ''}>${esc(shut.text)}</small>` : ''}${van ? `<small class="bad">${esc(van)}</small>` : ''}`;
  };
  const { on, dry, or } = roadShips(l);
  return `${on.map(ship).join('')}${dry ? `<small>${esc(t('ferryDry', { h: hoursText(dry) }))}</small>` : ''}${or ? `<small>${esc(t('ferryBeside', { h: hoursText(or.hours) }))}</small>${ship(or)}` : ''}`;
}
function legRow(l, day = null) {
  if (l.way) return wayRow(l, day);
  const road = legRoad(l), part = legPart(l);
  return `<li class="leg${l.sea ? ' sea' : ''}">${l.estimated || !l.sea && !l.hwy ? esc(road) : `<b>${esc(road)}</b>`}<span>${dots(legDist(l), legTime(l), part)}</span>${l.boats && l.part === 1 ? `<span class="boats">${esc(legBoat(l))}</span>` : ''}${l.sea ? l.part === 1 ? hopRow(l) : '' : shipsRow(l, day)}</li>`;
}
// Beside a ferry only a non-stop flight is worth a word.
const hopLink = (l, at, text) => `<button type="button" class="link" data-hop="${at}" data-to="${l.to}">${esc(text)}</button>`;
function besideFerry(l) {
  const legs = crossing(l.from, l.to);
  return legs.length === 1 ? hopLink(l, `${legs[0].from}-${legs[0].to}`, t('hopOr', { name: flightName(legs[0]) })) : '';
}
// Under a crossing: the flight we know, and what happens to the car.
function hopRow(l) {
  const legs = crossing(l.from, l.to), flights = legs.map(f => hopLink(l, `${f.from}-${f.to}`, `${flightName(f)} · ${firmsText(f.key)}`)).join('');
  const byShip = !state.keepCar && core.deckHours(l.from, l.to), instead = byShip ? `<button type="button" class="link" data-keepcar>${esc(t('ferryInstead', { h: hoursText(byShip) }))}</button>` : '';
  if (l.sea === 'flight') return `${flights}<small>${legs.length > 1 ? `${esc(t('hopChange', { name: airportName(legs[0].to) }))} ` : ''}${esc(t('hopCar'))}</small>${instead}`;
  return `${besideFerry(l)}<small>${esc(t('hopAsk'))}</small>`;
}
// Every known RV campground near a stop, whichever station lists it, so the distance is honest.
const NIGHT_MILES = 50;
const campsAround = id => {
  const found = new Map();
  for (const x of new Set([...Object.keys(GUIDES), ...Object.keys(US_CAMPS.parks)])) {
    if (x !== homeOf(id) && core.seaLegType(id, x)) continue; // near on the map, but across the water
    for (const c of campsOf(x)) {
      if (c.ferry) continue;
      const d = placed(c) ? core.straightMiles(POIS[id], c) : x === homeOf(id) ? (c.km || 0) / 1.609344 : Infinity;
      if (c.rv && d <= NIGHT_MILES) found.set(placed(c) ? `${c.lat},${c.lon}` : c.name, { c, d });
    }
  }
  return [...found.values()];
};
// Where to sleep after a day's last stop: campgrounds for an RV, green zones for everyone else.
// A campground shut for good, on that night or in that month of every year is no place to sleep. Without a start date only the first can be told.
const inMonths = (m, [a, b]) => a <= b ? a <= m && m <= b : a <= m || m <= b;
const campOpen = (c, day) => !c.shut && !(day && (c.closed?.some(([a, b]) => a <= day && day <= b) || c.off && inMonths(+day.slice(5, 7), c.off)));
function nightPicks(d, i) {
  const last = d.legs.at(-1), at = d.stay || last && last.part === last.parts && last.to;
  if (!at) return null;
  const id = homeOf(at);
  if (!isRv()) return { id, remote: remoteNight(id), zones: (CITY_MICRO[id]?.zones || []).filter(z => z.tier === 'safe').sort((a, b) => b.score - a.score).slice(0, 2) };
  const all = campsAround(at), day = state.startDate && new Date(plan.clock.days[i].day).toISOString().slice(0, 10), fits = all.filter(x => campFit(x.c) < 2), open = fits.filter(x => campOpen(x.c, day));
  return { id, any: all.length > 0, shut: fits.length > open.length, camps: open.sort((a, b) => campFit(a.c) - campFit(b.c) || a.d - b.d).slice(0, 3) };
}
// A park may have no room at all, so its nights say so and name the closest city stop, if one is within an hour or so.
function remoteNight(id) {
  if (POIS[id].type !== 'park') return '';
  const near = STOPS.filter(p => p.type === 'city').map(p => ({ p, d: core.straightMiles(POIS[id], p) })).filter(x => x.d <= 60).sort((a, b) => a.d - b.d).find(x => !core.seaLegType(id, x.p.id));
  return t('nightPark') + (near ? ` ${t('nightNear', { name: nameOf(near.p), d: distText(near.d) })}` : '');
}
const campLine = ({ c, d }) => [d > 5 && t('distAway', { d: distText(d) }), campLimitFt(c) ? t('fitYes', { n: lengthText(state.rvType === 'trailer' && c.trailerMaxFt || c.rvMaxFt, c.rvMaxM) }) : t('fitUnknown')];
// What a room costs there on that night: the traveller's own figure for the country, or the estimate for the class of hotel they chose.
function roomNear(id, i) {
  const land = core.countryAt(POIS[id]), price = core.nightPrice({ id, land }, false, state.startDate ? plan.clock.days[i].day : null);
  return price ? t('nightCost', { n: costText(state.costs.beds[land] || price[1] * DATA.LODGING.levels[state.costs.level], price[0]) }) : '';
}
function nightHtml(d, i) {
  const n = nightPicks(d, i), within = { d: distText(NIGHT_MILES) };
  if (!n) return '';
  if (!isRv()) {
    const inCar = nightsLine(n.id), room = roomNear(n.id, i), where = n.remote ? `<span>${esc(n.remote)}</span>` : n.zones.length ? `<button type="button" class="link" data-open="${n.id}">${dots(...n.zones.map(z => content(z.name)))}</button>` : '';
    return where || room || inCar ? `<div class="sleep">${where || room ? `<b>${esc(t('nightArea'))}</b>` : ''}${where}${room ? `<small data-room="${n.id}" data-night="${i}">${esc(room)}</small>` : ''}${inCar}</div>` : '';
  }
  const own = campsOf(n.id).length;
  const body = !n.any ? own ? `<button type="button" class="link" data-open="${n.id}">${esc(t('noCampAsk', { n: own }))}</button>` : `<span>${esc(t('noCampData', within))}</span>`
    : (n.camps.length ? `<ul>${n.camps.map(x => `<li>${placed(x.c) ? goTo(x.c, guideName(x.c.name)) : `<button type="button" class="link" data-open="${n.id}">${esc(guideName(x.c.name))}</button>`}<small>${dots(...campLine(x))}</small></li>`).join('')}</ul>` : `<span>${esc(t(n.shut ? 'noCampOpen' : 'noCampFit', within))}</span>`) +
      (own > 3 ? `<button type="button" class="link" data-open="${n.id}">${esc(t('seeAll', { n: own }))}</button>` : '');
  return `<div class="sleep"><b>${esc(t('nightCamp'))}</b>${body}${nightsLine(n.id)}</div>`;
}
// A driving day with everything there is to say about it: when to leave, and for each leg the arrival, the visit and the notes.
function dayFacts(d, i) {
  const rec = plan.clock.days[i], bad = plan.clock.issues.filter(x => x.dayIndex === i).map(x => ({ ...x, text: issueText(x) }));
  const from = d.legs[0].from, last = d.legs.at(-1), leaving = x => x.kind === 'rushOut' && x.id === from;
  // Roads that are shut on this date. Told only when there is a date to judge by.
  const shutAt = at => {
    const id = homeOf(at), names = state.startDate ? parkRoads(id, rec.day).filter(r => r.shut && r.kind === 'shut' && !r.extra).map(r => guideName(r.name)) : [];
    return names.length ? [{ text: t('tipShut', { list: listText(names) }) }] : [];
  };
  return {
    rec, from, onWay: d.legs[0].part > 1,
    notes: [...(rec.morning ? [{ info: true, text: t('seeFirst', { h: visitText(core.planStay(rec.morning)) }) }] : []), ...bad.filter(leaving)],
    legs: d.legs.map((l, k) => ({
      l, borders: tripLands().borders.get(l) || [], shut: winterNotes(l, rec.day),
      at: rec.stops[k], stay: rec.stays[k] ? t('stayHere', { h: visitText(rec.stays[k]) }) : '',
      notes: l.part < l.parts ? [] : [...bad.filter(x => x.id === l.to && !leaving(x)), ...(l.at?.[l.to] ? [{ text: t('legAt', { place: guideName(l.at[l.to]) }) }] : []), ...(l.town ? [] : [...shutAt(l.to), // what goes for a whole city is told on the way in
        ...limitNote(homeOf(l.to), rec.stops[k], rec.day),
        ...(TRANSIT.cities[homeOf(l.to)] ? [{ info: true, lot: true, id: homeOf(l.to), text: t('lotTip', { name: content(TRANSIT.cities[homeOf(l.to)].park[0].name) }) }] : [])]),
        ...(l === last && rec.tomorrow ? [{ info: true, text: t(rec.tomorrow === 'shut' ? 'nextMorning' : 'nextMorningLate') }] : [])]
    }))
  };
}
// Days in a row spent at one stop are one block, here and in the plan window: how many days the block at day i has, 0 inside one.
function runAt(days, i) {
  const id = days[i].stay;
  if (!id) return 1;
  if (days[i - 1]?.stay === id) return 0;
  let n = 1;
  while (days[i + n]?.stay === id) n++;
  return n;
}
const runName = (i, n) => n > 1 ? t('crSpan', { a: i + 1, b: i + n }) : t('dayN', { n: i + 1 });
const runDates = (i, n) => dateText(plan.clock.days[i].day) + (n > 1 ? ` – ${dateText(plan.clock.days[i + n - 1].day)}` : '');
const daysAt = (id, n) => n > 1 ? t('stayDays', { name: nameOf(POIS[id]), days: daysText(n) }) : t('originPlayDay', { name: nameOf(POIS[id]) });

// The whole days at a stop are set where they stand: a button on either side of none, and at a stop without any a line that adds the first.
const wholeDays = (id, i, n) => `<li class="leg none whole"><span>${esc(daysAt(id, n))}</span><div class="step" role="group" aria-label="${esc(nameOf(POIS[id]))}">${[-1, 1].map(by =>
  `<button type="button" data-step="${by}" data-stay="${id}" aria-label="${esc(t(by < 0 ? 'dayLess' : 'dayMore'))}" aria-disabled="${by < 0 ? !i && n < 2 : n >= STAY_MOST || stayRoom() < 1}"></button>`).join('')}</div></li>`;
const oneMoreDay = id => id === plan.route[0] || isPort(POIS[id]) || plan.days.some(d => d.stay === id) ? '' : `<li class="tip"><button type="button" class="link" data-stay="${id}">${esc(t('stayMore'))}</button></li>`;

// A trip of more than a month has a bar that stays in sight and jumps to a month, or to every thirtieth day while it has no date.
const JUMP_FROM = 30;
function tripParts() {
  const days = plan.clock.days, all = plan.days.length;
  if (all <= JUMP_FROM) return [];
  const from = days.map((_, i) => i).filter(i => !i || (state.startDate ? new Date(days[i].day).getUTCDate() === 1 : i % JUMP_FROM === 0));
  const month = intl('DateTimeFormat', { month: 'long', timeZone: 'UTC' });
  return from.map((i, k) => { const n = (from[k + 1] ?? all) - i; return { i, n, name: (state.startDate ? `${month.format(days[i].day)} · ` : '') + runName(i, n) }; });
}
const partOptions = parts => parts.map(x => `<option value="${x.i}">${esc(x.name)}</option>`).join('');
function jumpHtml() {
  const parts = tripParts();
  return parts.length ? `<nav id="dayJump" aria-label="${esc(t('dayJump'))}"><div><button type="button" data-jump="-1" aria-label="${esc(t('dayJumpBack'))}"></button><select aria-label="${esc(t('dayJump'))}">${
    partOptions(parts)}</select><button type="button" data-jump="1" aria-label="${esc(t('dayJumpOn'))}"></button></div></nav>` : '';
}
const jumpBlock = i => [...$('dayList').querySelectorAll('.day')].findLast(el => +el.dataset.first <= i);
let jumpedTo = -1; // where the last jump left the list: near its end a month may not reach the top, and is the one in view all the same
function showJump(i) {
  const [back, on] = $('dayJump').querySelectorAll('button'), pick = $('dayJump').querySelector('select');
  pick.value = i;
  back.ariaDisabled = !pick.selectedIndex;
  on.ariaDisabled = pick.selectedIndex === pick.length - 1;
}
function followJump(anew) {
  const box = document.querySelector('.panes'), bar = $('dayJump');
  if (!bar?.offsetHeight || !anew && box.scrollTop === jumpedTo) return;
  jumpedTo = -1;
  const line = box.getBoundingClientRect().top + bar.offsetHeight + 40;
  showJump([...bar.querySelectorAll('option')].map(o => +o.value).findLast(i => !i || jumpBlock(i).getBoundingClientRect().top <= line));
}
// Puts the block of day i a little under the top of the list, or `gap` pixels from it. The browser only guesses how tall the days are
// that it has not drawn yet, so the place is looked up again once they are.
let bringing = 0, aim = null; // the day it is bringing up and where to, until the list has come to rest
const underBar = () => document.querySelector('.panes').getBoundingClientRect().top + ($('dayJump')?.offsetHeight || 0);
function bringUp(i, gap = 0, then) {
  const box = document.querySelector('.panes'), el = jumpBlock(i), run = ++bringing;
  let tries = 5;
  aim = [i, gap];
  (function go() {
    if (run !== bringing) return;
    if (!el?.isConnected) { aim = null; return; }
    box.scrollTop += Math.round(el.getBoundingClientRect().top - underBar() - gap);
    jumpedTo = box.scrollTop;
    if (--tries) requestAnimationFrame(go); else { aim = null; then?.(); }
  })();
}
function jumpTo(i) { bringUp(i); showJump(i); }
// The block at the top of the list and how far it is from there, to be put back when the list is drawn anew.
function placeNow() {
  if (state.tab !== 'trip' || !$('dayList').querySelector('.day') || !document.querySelector('.panes').scrollTop) return null;
  if (aim) return aim; // drawn twice in a row, what can be measured now is a place on the way
  const top = underBar(), el = [...$('dayList').querySelectorAll('.day')].find(el => el.getBoundingClientRect().bottom > top);
  return el && el.getBoundingClientRect().top <= top && [+el.dataset.first, el.getBoundingClientRect().top - top];
}
// On the road the list opens at today, and stays there while the page is still filling, until someone takes hold of it.
let toToday = true;
function todayAt() {
  const now = Date.parse(today());
  return state.startDate && plan ? plan.clock.days.findIndex(d => d.day === now) : -1;
}
const nowMark = (i, run) => { const at = todayAt(); return at >= i && at < i + run ? `<i class="now">${esc(t('today'))}</i>` : ''; };
function seeToday() {
  const i = todayAt();
  if (toToday && i > 0 && state.tab === 'trip') { bringUp(i); followJump(true); }
}
function renderTrip() {
  const place = placeNow(), now = todayAt();
  renderTools();
  if (!state.origin || plan.route.length < 2 && !state.originPlay) {
    $('dayList').innerHTML = `<p class="empty">${esc(t(state.origin ? 'emptyTrip' : 'emptyStart'))}</p>`;
    return;
  }
  const facts = landsHtml() + costsHtml();
  $('dayList').innerHTML = (facts && `<div class="facts">${facts}</div>`) + jumpHtml() + plan.days.map((d, i) => {
    const run = runAt(plan.days, i);
    if (!run) return '';
    if (d.cruise) return d.cruise.night === 1 ? voyageHtml(d, i) : d.cruise.ashore ? ashoreHtml(d, i) : '';
    let rows;
    if (d.stay) {
      rows = stopRow(d.stay) + wholeDays(d.stay, i, run);
    } else if (!d.legs.length) {
      return '';
    } else {
      const f = dayFacts(d, i), first = d.ashore ? [{ info: true, text: t('crAshoreGo') }, ...f.notes] : f.notes;
      rows = (f.onWay ? nightRow() : stopRow(f.from, t('leaveAt', { t: timeText(f.rec.start) }), first)) +
        f.legs.map(({ l, borders, shut, at, stay, notes }) => legRow(l, state.startDate ? plan.clock.days[i].day : null) + bordersHtml(borders) + shutHtml(shut) +
          (l.part < l.parts ? nightRow() : stopRow(l.to, timeText(at) + (stay && ` · ${stay}`), notes) + oneMoreDay(l.to))).join('');
    }
    const totals = d.stay ? '' : `<span>${dots(distText(d.miles), hoursText(d.driveHours + d.seaHours))}</span>`;
    return `<section class="day" data-first="${i}" data-run="${run}" style="--c:${d.color}">
      <button type="button" class="day-head" data-day="${i}" title="${esc(t('showDay', { n: i + 1 }))}"><b>${esc(runName(i, run))}</b>${nowMark(i, run)}${state.startDate ? `<span>${esc(runDates(i, run))}</span>` : ''}${totals}${d.overIdeal ? `<em>${esc(t('overIdeal'))}</em>` : ''}</button>
      <ol class="strip" style="--c:${d.color}">${rows}</ol>${i < plan.days.length - 1 ? nightHtml(d, i) : ''}${navHtml(d)}
    </section>`;
  }).join('') + campusesNear() + portsNear() + passDeal();
  jumpedTo = -1;
  followJump();
  if (toToday && now > 0) seeToday();
  else if (place) bringUp(...place, () => followJump(true));
  for (const el of $('dayList').querySelectorAll('[data-land]')) addPrices(el, landMoney(el.dataset.land));
  for (const s of $('dayList').querySelectorAll('[data-currency]')) s.value = state.currency;
  const deal = $('dayList').querySelector('.deal');
  if (deal && addPrices(deal, 'USD') && state.currency) deal.insertAdjacentHTML('beforeend', `<p class="hint">${rateNote()}</p>`);
}

const bordersHtml = list => list.map(x => `<li class="tip"><button type="button" class="link" data-rules="${x.code}">${esc(x.text)}</button></li>`).join('');
// The nights on board as one block: the short drive to the ship if there is one, the cruise, and where it comes in.
function voyageHtml(d, i) {
  const v = plan.voyage, x = voyageTrip(state.voyage), port = CRUISE.ports[v.port], last = i + v.nights - 1, back = v.to || v.port;
  const f = d.legs.length ? dayFacts(d, i) : null, [lo, hi] = nightsFor(x);
  const rows = (f ? stopRow(f.from, t('leaveAt', { t: timeText(f.rec.start) }), f.notes) + f.legs.map(({ l, borders, shut }) => legRow(l) + bordersHtml(borders) + shutHtml(shut)).join('') : '') +
    stopRow(v.port, f ? timeText(f.legs.at(-1).at) : '', [{ info: true, text: t(f ? 'crBoardSame' : 'crBoardEve') }]) +
    `<li class="leg sea"><b>${esc(t('crCruiseOf', { name: cruiseName(x) }))}</b><span>${dots(t('crAboard', { n: v.nights }), regionName(x.region))}</span><span>${esc(t('crMayCall') + colon() + x.calls.map(guideName).join(` ${arrow()} `))}</span></li>` +
    stopRow(back, '', [{ info: true, text: t('crAshoreAt', { n: last + 2, name: nameOf(POIS[back]) }) }]);
  const nights = lo < hi ? `<p><label>${esc(t('crOnBoard'))} <select data-voyage-nights>${Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map(n => `<option value="${n}"${n === v.nights ? ' selected' : ''}>${esc(t('crNights', { n }))}</option>`).join('')}</select></label></p>` : '';
  const lines = [...(x.lines || []).map(k => `<button type="button" class="link" data-cruise-line="${k}">${esc(lineName(k))}</button>`), ...(x.others || []).map(y => esc(content(y)))];
  const car = v.to ? `<p>${esc(t('crNoCar', { name: nameOf(POIS[v.to]) }))}</p>`
    : `<p><b>${esc(t('crParkWhile'))}</b> ${port.parking ? `${esc(content(port.parking.text))} ${outLink(port.parking.url, pageName(port.parking))}` : esc(content(port.parking_none))}</p>`;
  const dates = state.startDate ? dateText(plan.clock.days[i].day) + (last > i ? ` – ${dateText(plan.clock.days[last].day)}` : '') : '';
  return `<section class="day" data-first="${i}" data-run="${last - i + 1}" style="--c:${d.color}">
      <button type="button" class="day-head" data-ship title="${esc(t('showDay', { n: i + 1 }))}"><b>${esc(last > i ? t('crSpan', { a: i + 1, b: last + 1 }) : t('dayN', { n: i + 1 }))}</b>${nowMark(i, last - i + 1)}${dates ? `<span>${esc(dates)}</span>` : ''}<span>${esc(t('crAboard', { n: v.nights }))}</span></button>
      <ol class="strip" style="--c:${d.color}">${rows}</ol>
      <div class="cruise-box">${nights}<p>${esc(t('crLines') + colon())}${lines.join(listSep())}</p>${readable() ? `${car}${x.to_note ? `<p>${esc(content(x.to_note))}</p>` : ''}${x.plan_note ? `<p>${esc(content(x.plan_note))}</p>` : ''}` : waiting(['common'])}
        ${x.price ? fareHtml(x.price) : ''}<p>${outLink(x.url, pageName(x))}</p><p class="hint">${esc(t('crSketch'))} ${outLink('https://www.geonames.org/', 'GeoNames')} · ${outLink('https://www.wikidata.org/', 'Wikidata')}</p><button type="button" class="link" data-voyage="remove">${esc(t('crRemove'))}</button></div>${navHtml(d)}
    </section>`;
}
// The morning the ship comes in, when nothing is left to drive.
function ashoreHtml(d, i) {
  return `<section class="day" data-first="${i}" data-run="1" style="--c:${d.color}">
      <button type="button" class="day-head" data-day="${i}" title="${esc(t('showDay', { n: i + 1 }))}"><b>${esc(t('dayN', { n: i + 1 }))}</b>${nowMark(i, 1)}${state.startDate ? `<span>${esc(dateText(plan.clock.days[i].day))}</span>` : ''}</button>
      <ol class="strip" style="--c:${d.color}">${stopRow(d.cruise.to, '', [{ info: true, text: t('crAshoreEnd') }])}</ol>
    </section>`;
}
// A day in a few names: where it drives, the day at a stop, or the night on board.
function dayParts(d, run) {
  if (d.stay) return [daysAt(d.stay, run)];
  if (d.cruise?.ashore) return [nameOf(POIS[d.cruise.to]), t('crAshoreEnd')];
  const drive = d.legs.length ? [d.legs[0].part > 1 ? t('overnight') : nameOf(POIS[d.legs[0].from]), ...d.legs.map(l => l.part < l.parts ? t('overnight') : nameOf(POIS[l.to]))] : [];
  return d.cruise ? [...drive, t('crAboardNight', { n: d.cruise.night })] : drive;
}

// Universities close to any stop of this trip, best ranked first.
const NEAR_CAMPUS = 30;
const campusesBy = (ids, miles) => shownCampuses().filter(p => !ids.includes(p.id)).map(p => ({ p, d: Math.min(...ids.map(id => core.straightMiles(POIS[id], p))) }))
  .filter(x => x.d <= miles).sort((a, b) => byRank(a.p, b.p));
const campusRows = list => `<ul class="links">${list.map(({ p, d }) => `<li><button type="button" data-open="${p.id}">${esc(nameOf(p))}</button><small>${dots(rankText(p), distText(Math.max(1, d)))}</small></li>`).join('')}</ul>`;
function campusesNear() {
  if (!showsCampuses()) return '';
  const list = campusesBy(plan.route, NEAR_CAMPUS), title = t('uniOnTrip', { n: list.length, d: distText(NEAR_CAMPUS) });
  return list.length ? `<details class="unis"><summary>${esc(title)}</summary>${campusRows(list)}</details>` : `<p class="hint">${esc(title)}</p>`;
}
const rankText = p => [p.qs && `QS ${p.qs}`, p.us && `${t('uniUsShort')} ${p.us}`].filter(Boolean).join(' / ');
// Cruise ports near the stops of this trip, the nearest first.
const NEAR_PORT = 80; // London to Southampton is 70 miles as the crow flies
// a port is near the stops within NEAR_PORT, and always near the stop it counts as its nearest (Warnemünde: Hamburg)
const portsBy = (ids, miles) => !state.cruise ? [] : PORTS.filter(p => !ids.includes(p.id)).map(p => ({ p, d: Math.min(...ids.map(id => core.straightMiles(POIS[id], p))) }))
  .filter(x => x.d <= miles || ids.some(id => homeOf(id) === x.p.near)).sort((a, b) => a.d - b.d);
const portRows = list => `<ul class="links">${list.map(({ p, d }) => `<li><button type="button" data-open="${p.id}">${esc(nameOf(p))}</button><small>${dots(portRegions(p), distText(Math.max(1, d)))}</small></li>`).join('')}</ul>`;
function portsNear() {
  const list = plan.route.length ? portsBy(plan.route, NEAR_PORT) : [];
  return list.length ? `<details class="unis"><summary>${esc(t('crOnTrip', { n: list.length, d: distText(NEAR_PORT) }))}</summary>${portRows(list)}</details>` : '';
}

// ===================================================================== panel: places
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Names are compared without their spaces and hyphens: Senso-ji is also typed sensoji, and 台北 101 as 台北101. Several names stand on a line each.
const BREAKS = /[ \t\u00a0\u3000\-‐-―'’‘.,·・()（）]+/, EVERY_BREAK = new RegExp(BREAKS.source, 'g'), fold = s => plain(s).replace(EVERY_BREAK, '');
// What is typed may be the mainland's name in Traditional characters, a spelling the texts do not use (data/tw_names.txt), or a sight known by another name (data/find_words.txt).
// The words hold the names in Simplified characters too, so those are compared.
const waysToSay = norm => {
  let words, pairs, last = null, ways = [];
  return q => {
    if (words !== DATA.FIND.words) { words = DATA.FIND.words; last = null; pairs = [...SPELLINGS, ...words].map(l => l.map(s => norm(toChars(s)))); } // the words come a little after the page
    if (last !== q) { const c = toChars(q); last = q; ways = [q, c, ...pairs.filter(([other]) => c.includes(other)).map(([other, used]) => c.replace(other, used))]; }
    return ways;
  };
};
const ways = waysToSay(fold), has = (words, q) => ways(q).some(a => words.includes(a));
const once = make => { let made; return () => made ||= make(); }; // made at the first search, not while the page opens
const haystack = once(() => new Map(Object.values(POIS).map(p => [p.id,
  fold([p.name, p.cn || '', p.town || '', bothSimplified(`${p.zh} ${p.town || ''}`), p.latinName, p.localName, ...Object.values(p.i18n || {})].join('\n'))])));

// Places whose own name matches come before those that only share a state or country.
const landWriters = once(() => LANG_IDS.map(l => { try { return new Intl.DisplayNames([l], { type: 'region' }); } catch { return null; } })), landNames = new Map();
const inAll = iso => { if (!landNames.has(iso)) landNames.set(iso, landWriters().map(w => { try { return w.of(iso); } catch { return iso; } })); return landNames.get(iso); };
const areaWords = once(() => new Map([...new Set(Object.values(POIS).map(areaOf))].map(code =>
  [code, fold([...(STATES[code]?.names || []), ...inAll(core.countryOf(firstIn.get(code)))].join('\n'))])));
const chinaWords = once(() => fold(inAll('CN').join('\n'))); // also finds what is only listed under China
const inArea = (p, q) => { const iso = core.countryOf(p); return has(areaWords().get(areaOf(p)), q) || listLand(iso) !== iso && has(chinaWords(), q); };
function findPlaces(q, hidden = false) {
  const all = Object.values(POIS), shown = all.filter(isShown), named = (hidden ? all : shown).filter(p => has(haystack().get(p.id), q));
  const near = shown.filter(p => inArea(p, q) && !has(haystack().get(p.id), q)), other = p => { const iso = core.countryOf(p); return listLand(iso) !== iso ? chinaRank(iso) : 0; };
  return [...named, ...near.sort((a, b) => other(a) - other(b))]; // what is listed under China follows its provinces, as in the other lists
}
function listedPlaces() {
  const q = fold(state.query.trim());
  const states = scopeStates();
  const pool = q ? findPlaces(q) : state.type === 'campus' ? shownCampuses().filter(p => !states.length || states.includes(areaOf(p))).sort(byRank) : core.poisInStates(states);
  return pool.filter(p => state.type === 'all' || (state.type === 'micro' ? CITY_MICRO[p.id] : p.type === state.type));
}
const presetGroup = r => r.id === 'all_global' ? 'ALL' : core.continentOf(POIS[r.origin]);

// "North Island" or "Central" says little among all the countries of a continent.
const chipName = code => firstIn.get(code).area === code ? placeLine(firstIn.get(code)) : stateName(code);
let placesDue = true; // the list is long, and is drawn only while someone looks at it
function renderPlaces() {
  placesDue = state.tab !== 'places';
  if (placesDue) return;
  $('browse').hidden = !!state.query.trim();
  const ice = onIce(), tabs = [...GROUPS.slice(0, -1), 'AN', 'ALL'];
  $('regionTabs').innerHTML = tabs.map(g => `<button type="button" data-group="${g}" aria-pressed="${g === state.group}">${esc(t('reg' + g))}</button>`).join('');
  for (const el of document.querySelectorAll('#browse > :not(#regionTabs), #typeFilter')) el.classList.toggle('no-ice', ice);
  if (ice) {
    $('useThese').hidden = true;
    $('placeList').innerHTML = iceList();
    return;
  }
  $('presetList').innerHTML = core.REGION_PRESETS.filter(r => presetGroup(r) === state.group).map(r =>
    `<button type="button" data-preset="${r.id}" aria-pressed="${r.id === state.preset}">${esc(shortName(r))}<small>${core.presetStops(r).length}</small></button>`).join('');
  const counts = {};
  const inGroup = statesOfGroup(state.group);
  (state.type === 'campus' ? shownCampuses().filter(p => !inGroup.length || inGroup.includes(areaOf(p))) : core.poisInStates(inGroup)).forEach(p => { counts[areaOf(p)] = (counts[areaOf(p)] || 0) + 1; });
  let codes = Object.keys(counts);
  if (state.lang === 'zh-CN') { // what is listed under China follows its provinces
    const china = s => chinaRank(core.countryOf({ state: s })), at = codes.findIndex(s => china(s) >= 0), others = codes.filter(s => china(s) < 0);
    codes = [...others.slice(0, at), ...codes.filter(s => china(s) >= 0).sort((a, b) => china(a) - china(b)), ...others.slice(at)];
  }
  $('stateList').innerHTML = codes.map(s =>
    `<button type="button" data-state="${s}" aria-pressed="${state.states.includes(s)}">${esc(chipName(s))}<small>${counts[s]}</small></button>`).join('');
  $('clearFilter').hidden = !state.states.length;
  $('typeFilter').innerHTML = [['all', 'typeAll'], ['city', 'typeCity'], ['park', 'typePark'], ['micro', 'typeMicro'], ...(showsCampuses() ? [['campus', 'typeCampus']] : [])].map(([v, k]) =>
    `<button type="button" data-type="${v}" aria-pressed="${v === state.type}">${esc(t(k))}</button>`).join('');

  const list = listedPlaces(), usable = list.filter(p => !isPort(p));
  $('useThese').hidden = !usable.length;
  $('useThese').textContent = t('useThese', { n: usable.length });
  $('placeList').innerHTML = list.map(p => {
    const on = order.has(p.id), name = nameOf(p);
    return `<li><button type="button" class="open" data-open="${p.id}"><b>${esc(name)}</b><small>${esc(placeLine(p))}</small>${mark(p)}</button>
      ${isPort(p) ? '' : `<button type="button" class="pick" data-pick="${p.id}" aria-pressed="${on}" aria-label="${esc(t(on ? 'removeStopNamed' : 'addStopNamed', { name }))}"></button>`}</li>`;
  }).join('') + iceHits(fold(state.query.trim())) + sightHits(fold(state.query.trim())) || `<li class="empty">${esc(t('noResults', { q: state.query.trim() }))}</li>`;
}

// ===================================================================== search: everything in one box
// Sights, and the viewpoints, entrances and campgrounds of the guides, gathered at the first search and again when more of the data has come.
let spots = null;
// Always in the order of the stops, whichever part of the world came first.
const RANK = new Map(Object.keys(POIS).map((id, i) => [id, i])), byStop = x => Object.entries(x).sort(([a], [b]) => RANK.get(a) - RANK.get(b));
const spotIndex = () => spots ||= [
  ...byStop(CITY_ATTRACTIONS).flatMap(([id, list]) => list.map(a => ({ kind: 'sight', id, a }))),
  ...byStop(CITY_MICRO).filter(([, m]) => m.zones).flatMap(([id, m]) => [...m.zones.map(a => ({ kind: 'zone', id, a })), ...(m.viral || []).map(a => ({ kind: 'view', id, a })), ...(m.foods || []).map(a => ({ kind: 'food', id, a }))]),
  ...byStop(GUIDES).flatMap(([id, g]) => [...(g.viewpoints || []).map(a => ({ kind: 'scenic', id, a })), ...(g.entrances || []).map(a => ({ kind: 'gate', id, a }))]),
  ...parkIds.flatMap(id => campsOf(id).map(a => ({ kind: 'camp', id, a }))),
  ...nightList().map(a => ({ kind: 'night', id: a.stop, a })),
  ...DATA.ANIME.places.map(a => ({ kind: 'anime', id: a.stop, a }))
];
let wordsOf = new WeakMap(); // kept while more spots come in, and until the language changes
const spotWords = x => { if (!wordsOf.has(x.a)) wordsOf.set(x.a, fold([x.a.name, bothSimplified(x.a.name), spotName(x), ...Object.values(x.a.i18n || {}), ...(x.kind === 'anime' ? animeWords(x.a) : [])].join('\n'))); return wordsOf.get(x.a); };
const spotsNamed = q => spotIndex().filter(x => has(spotWords(x), q));
// Long lists are read a slice at a time, so that a phone answers its owner between two of them.
async function inSlices(list, fn) {
  let from = performance.now();
  for (const x of list) {
    fn(x);
    if (performance.now() - from < 12) continue;
    await new Promise(ok => setTimeout(ok));
    from = performance.now();
  }
}
const spotName = ({ kind, a }) => kind === 'sight' ? sightName(a) : ['zone', 'view', 'food'].includes(kind) ? content(noEmoji(a.name)) : kind === 'anime' ? animeName(a) : guideName(a.name);
// The sights, quarters and photo spots with this name, as places of a trip; the very name comes before those that only hold it.
const INSIDE = ['sight', 'zone', 'view'], isInside = x => INSIDE.includes(x.kind);
const insidePlace = ({ kind, id, a }) => placeAt(core.insideId(id, kind, a));
const spotNames = x => [x.a.name, ...Object.values(x.a.i18n || {})].map(noEmoji);
const insideNamed = (q, most) => q.length < 2 ? [] : ranked(spotsNamed(q).filter(isInside), spotNames, q).slice(0, most).map(insidePlace);
const isPark = id => POIS[id].type === 'park';
const kindLine = p => t({ zone: 'zoneIn', view: 'viewIn' }[p.kind] || (isPark(p.stop) ? 'parkSightOf' : 'attractionIn'), { city: nameOf(POIS[p.stop]) });
function sightHits(q) {
  return insideNamed(q, 12).map(p => {
    const on = order.has(p.id), name = nameOf(p);
    return `<li><button type="button" class="open" data-see="${p.id}"><b>${esc(innerName(p))}</b><small>${esc(kindLine(p))}</small>${mark(p)}</button>
      <button type="button" class="pick" data-pick="${p.id}" aria-pressed="${on}" aria-label="${esc(t(on ? 'removeStopNamed' : 'addStopNamed', { name }))}"></button></li>`;
  }).join('');
}
function openInside(id) {
  const p = placeAt(id);
  if (isPhone()) openSheet(false);
  openCard(id);
  engine().setView(besideCard(p, p.kind === 'zone' ? 13 : 14), true);
}

// How near a name comes to what was typed: the very name, its beginning, the beginning of a word in it, or somewhere inside.
function nameRank(names, q) {
  const all = names.filter(Boolean).flatMap(n => [n, ...(n.match(NAME_SPLIT)?.slice(1) || [])]).flatMap(n => [n, toChars(n), toSimplified(n)]).map(n => plain(n).split(BREAKS));
  return Math.min(...ways(q).map(a => Math.min(...all.map(n => { const whole = n.join(''); return whole === a ? 0 : whole.startsWith(a) ? 1 : n.some((_, i) => i && n.slice(i).join('').startsWith(a)) ? 2 : 3; }))));
}
const stopNames = p => [p.name, nameOf(p), p.localName, p.latinName, ...Object.values(p.i18n || {})];
const ranked = (list, names, q) => list.map(x => [nameRank(names(x), q), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

// Continents, countries, and the states and provinces of the large ones. Each shows all its stops on the map.
const regionIndex = once(() => {
  const all = STOPS.map(p => ({ p, iso: core.countryOf(p), area: areaOf(p) })), areas = {}, lands = {}, groups = {};
  for (const x of all) { (areas[x.area] ||= []).push(x); (lands[x.iso] ||= []).push(x); (groups[core.continentOf(x.p)] ||= []).push(x); }
  const many = iso => new Set(lands[iso].map(x => x.area)).size > 1;
  return [
    ...Object.keys(groups).filter(g => OPEN_ON[g]).map(g => ({ group: g, list: groups[g], names: [...STRINGS['reg' + g]] })),
    ...Object.keys(lands).filter(many).map(iso => ({ iso, list: lands[iso], names: inAll(iso) })),
    ...Object.keys(areas).map(area => { const { iso } = areas[area][0]; return { area, iso, list: areas[area], names: [...(STATES[area]?.names || []), ...(many(iso) ? [] : inAll(iso))] }; })
  ].map(x => ({ ...x, words: fold(x.names.flatMap(n => [n, bothSimplified(n)]).join('\n')) }));
});
const underOther = iso => iso && listLand(iso) !== iso; // Taiwan in the lists of the mainland
const regionTitle = r => r.group ? t('reg' + r.group) : r.area ? areaName(r.area) : countryName(r.iso);
// A country's stops as the reader's lists count them.
const regionStops = r => r.iso && !r.area ? STOPS.filter(p => listLand(core.countryOf(p)) === r.iso || core.countryOf(p) === r.iso) : r.list.map(x => x.p);
function seeRegion(r) {
  const [lat, lon, zoom] = OPEN_ON[r.group] || [];
  if (state.card) closeCard();
  if (isPhone()) openSheet(false);
  if (r.group) engine().setView({ lat, lon, zoom: isPhone() ? zoom - 1 : zoom }); else engine().fit(regionStops(r).map(p => [p.lat, p.lon]));
}

// What is only spoken of on the cards: the Tiananmen gate has no pin of its own, and Beijing's card tells about it.
const CARD_TEXTS = p => [p.summary, p.hours, p.cutoff, p.reserve, p.truth?.fact, CITY_ATTRACTIONS[p.id], CITY_MICRO[p.id], GUIDES[p.id], ROADS.parks[p.id]?.drive?.note];
const wordsIn = o => typeof o === 'string' ? [o] : !o || typeof o !== 'object' ? [] : Object.entries(o).flatMap(([k, v]) => /^(i18n|id|kind|url|sources|checked|find)$/.test(k) ? [] : wordsIn(v));
// Whole texts keep their spaces, or the end of one word and the beginning of the next would make a third.
const HAN = /[\u3400-\u9fff]/, GAP = new RegExp(`([${CJK}])\\s+|\\s+(?=[${CJK}])`, 'g'), snug = s => plain(s).replace(GAP, '$1');
const waysInText = waysToSay(snug), speaksOf = (text, q) => waysInText(q).some(a => text.includes(a));
let texts = null;
const textIndex = () => texts ||= STOPS.map(p => ({ p }));
function readCard(x) {
  x.lines ||= CARD_TEXTS(x.p).flatMap(wordsIn).filter(s => HAN.test(s)).flatMap(s => { const own = content(s); return inChinese() || !HAN.test(own) ? own : s.match(/[^。]+。?/g).map(content).filter(l => !HAN.test(l)); });
  return x.words ??= snug(toChars(x.lines.join('\n')));
}
function lineWith(lines, q) {
  const line = lines.find(l => speaksOf(snug(toChars(l)), q)) || '', at = Math.max(0, ...waysInText(q).map(a => plain(toChars(line)).indexOf(a)));
  const wide = inChinese() ? 26 : 60, from = at + q.length <= wide ? 0 : at - (wide >> 1);
  return `${from ? '…' : ''}${line.slice(from, from + wide)}${from + wide < line.length ? '…' : ''}`;
}

// A pin without a card of its own says what it knows in a small window, which opens once the map is there.
let lookedAt = null;
const looking = () => lookedAt && performance.now() < lookedAt.until ? lookedAt : null; // a flight that was broken off opens nothing later
function askedPin(items) {
  const { lat, lon } = engine().view(), at = looking();
  if (!at || !isMicro() || Math.abs(lat - at.lat) > .01 || Math.abs((lon - at.lon + 540) % 360 - 180) > .01) return null;
  lookedAt = null;
  return items.find(it => it?.popup && it.lat === at.lat && it.lon === at.lon && it.title.endsWith(at.name));
}
function openSpot(x) {
  const { kind, id, a } = x;
  if (isInside(x)) return openInside(insidePlace(x).id);
  if (!placed(a)) { // nobody gives its position: the card of its stop tells the rest
    openSections.add('camps');
    openStopCard(POIS[id]);
    return $('card').querySelector('[data-section=camps]')?.scrollIntoView();
  }
  if (kind === 'camp' && !state.camps) { state.camps = true; save(); engine().drawMicro(); }
  if (kind === 'night' && !state.nights) { state.nights = true; save(); engine().drawMicro(); }
  if (kind === 'anime' && !state.anime) { state.anime = true; save(); engine().drawMicro(); }
  if (state.card) closeCard();
  lookedAt = { lat: a.lat, lon: a.lon, name: spotName(x), until: performance.now() + 6000 };
  goToPoint(a.lat, a.lon, kind === 'food' ? 15 : 14);
}
function openStopCard(p) {
  const seen = isShown(p);
  if (!seen || lookedFor) { lookedFor = seen && p.id !== lookedFor ? '' : p.id; drawMap(); }
  if (isPhone()) openSheet(false);
  openCard(p.id);
  engine().setView(besideCard(p, CITY_MICRO[p.id] || isCampus(p) ? 11 : Math.max(9, p.zoom || 0)), true);
}
function openTourPlan(x) {
  if (state.card) closeCard();
  openPlan({ origin: x.origin, end: '', loop: true, tour: '' });
  chooseTour(x.id);
}

const found = { hits: [], all: new Set() }; // what the rows on the screen lead to, and the groups shown in full
const tourLength = (x, after) => `${after ? '<i class="sep"></i>' : ''}${esc(t('tourAbout', { days: daysText(tourTrip(x).days.length) }))}`;
const WC_WORDS = /[公]?[廁厕][所間间]?|洗手[間间]|[衛卫]生[間间]|化[妝妆]室|(public )?(toilets?|restrooms?|washrooms?|bathrooms?)|\bwc\b|공중화장실|화장실|公衆トイレ|トイレ|お?手洗い?|toilettes?( publiques?)?|baños?( p[úu]blicos?)?|sanitarios?|banheiros?( p[úu]blicos?)?|مراحيض( عامة)?|دورات? مياه|حمامات?/i;
const NIGHT_WORDS = /(可以?)?(在?[車车]上)?[過过]夜的?(停[車车])?(地[方點点]|[點点處处場场])?|(在?[車车][上裡里内內]|露天)[睡住][覺觉]?|睡(在)?[車车][上裡里内內]?|[車车]中泊|休息[區区站]|道の駅|(overnight|night) (car )?(parking|stops?|stays?)|sleep(ing)? in (the |my |a )?(car|van)|car camping|rest (areas?|stops?)|차박|휴게소|차에서 (자기|잠)|車で寝る|aires? de (repos|service)|dormir dans (la|sa|ma) voiture|[áa]reas? de (descanso|descanso)|dormir en el (coche|auto|carro)|dormir no carro|pernoite|النوم في السيارة|المبيت في السيارة|استراحات?/i;
const ANIME_WORDS = /(日本?|日系)?(動漫|动漫|動畫片?|动画片?|日漫)的?(場景|场景|聖地|圣地|取景地|景點|景点)?|[聖圣]地[巡廵][禮礼]|アニメの?(聖地|舞台)?(巡礼)?|聖地巡礼|anime( (places?|locations?|spots?|pilgrimage))?|애니(메이션)?( ?(성지|배경지))?|성지순례|(lieux|lugares) d['e] ?anime|أنمي|الأنمي/i;
const FIND_MOST = { anime: 6, night: 5, wc: 5, tour: 3, region: 3, stop: 5, sight: 6, gate: 3, camp: 3, ice: 4, text: 5 };
let findTimer = 0;
function renderFind() {
  const typed = $('findBox').value.trim(), q = fold(typed), said = snug(typed), rows = [], body = $('findBody'), held = document.activeElement?.dataset.hit;
  let reading = false;
  clearTimeout(findTimer);
  $('findClear').setAttribute('aria-label', t(typed ? 'findClear' : 'close'));
  found.hits = [];
  if (found.q !== q) body.scrollTop = 0;
  found.q = q;
  if (!q) { body.innerHTML = cityList(); return; }
  // names: how the best of the group is called. What bears the very name comes first: Stonehenge before the routes that pass it.
  const group = (key, title, list, row, names) => {
    if (!list.length) return;
    const most = found.all.has(key) ? 60 : FIND_MOST[key], some = list.length > most + 1 ? list.slice(0, most) : list, rest = list.length - some.length;
    rows.push({ near: names ? Math.min(2, ...list.slice(0, 20).map(x => nameRank(names(x), q))) : 3, html: () => `<section data-group="${key}"><h3>${esc(title)}</h3><ul>${some.map(x => {
      const { icon, name, sub, go } = row(x);
      return `<li><button type="button" data-hit="${found.hits.push({ go }) - 1}"><i class="${icon}" aria-hidden="true"></i><b>${esc(name)}</b><small>${sub}</small></button></li>`;
    }).join('')}</ul>${rest && !found.all.has(key) ? `<button type="button" class="more" data-more="${key}">${esc(t('findMore', { n: rest }))}</button>` : ''}</section>` });
  };
  const stopRow = (p, sub = dots(placeLine(p), isCampus(p) ? t('typeCampus') : isPort(p) && t('typePort'))) =>
    ({ icon: `dot ${p.type}`, name: nameOf(p), sub, go: () => openStopCard(p) });
  const short = !new RegExp(`[${CJK}\\uac00-\\ud7af]`).test(typed) && q.length < 2; // one Latin letter is in nearly every name
  if (!short) {
    if (here(ROADS_TOO)) group('tour', t('tour'), tourHits(q), ({ x, via }) => ({ icon: 'hit-route', name: tourName(x), sub: `${dots(via && t('findVia', { name: nameOf(POIS[via]) }))}${tourTrips.has(tourKey(x)) ? tourLength(x, via) : `<span data-days="${x.id}"${via ? ' data-after' : ''}>&nbsp;</span>`}`, go: () => openTourPlan(x) }), ({ x }) => [tourName(x), ...(x.names || [])]);
    const regions = ranked(regionIndex().filter(r => has(r.words, q)), r => r.names, q);
    group('region', t('findAreas'), regions, r => ({ icon: 'hit-area', name: regionTitle(r), sub: dots(r.area && STATES[r.area] && regionTitle(r) !== countryName(listLand(r.iso)) ? countryName(listLand(r.iso)) : underOther(r.iso) && countryName(listLand(r.iso)), t('placesN', { n: regionStops(r).length })), go: () => seeRegion(r) }), r => r.names);
    const stops = findPlaces(q, true), named = stops.filter(p => has(haystack().get(p.id), q));
    group('stop', t('findStops'), [...ranked(named, stopNames, q), ...stops.slice(named.length)], p => stopRow(p), stopNames);
    const twice = new Set(), all = spotsNamed(q).filter(x => { const key = `${['camp', 'gate', 'anime'].includes(x.kind) ? x.kind : ''} ${x.kind === 'zone' ? x.id : `${x.a.lat},${x.a.lon}`} ${spotName(x)}`, first = !twice.has(key); twice.add(key); return first; });
    const spotRow = icon => x => ({ icon: `spot ${icon || x.kind}`, name: spotName(x), sub: dots(nameOf(POIS[x.id])), go: () => openSpot(x) }), names = spotNames;
    // of two names as near to what was typed, the one inside the stop that bears it comes first: the arches of Arches before those of other parks
    const own = new Set(named.filter(p => nameRank(stopNames(p), q) < 2).map(p => p.id)), isOwn = x => own.has(x.id);
    const sights = ranked(all.filter(x => !['gate', 'camp', 'night', 'anime'].includes(x.kind)).sort((a, b) => isOwn(b) - isOwn(a)), names, q);
    group('sight', t('legSights'), sights, spotRow());
    group('gate', t('entrances'), ranked(all.filter(x => x.kind === 'gate'), names, q), spotRow());
    group('camp', t('camps'), ranked(all.filter(x => x.kind === 'camp'), names, q), spotRow());
    // The name of a work, or of the place; 「東京 動漫」, "anime": those of the stop that answers to the rest of the words, or those closest to the middle of the map.
    const animeRow = a => ({ icon: 'spot anime', name: animeName(a), sub: dots(a.works.map(workName).join(listSep()), nameOf(POIS[a.stop])), go: () => openAnime(a) }), animeNames = a => [a.name, a.ja, ...a.works.flatMap(w => Object.values(ANIME.works[w]).filter(s => typeof s === 'string'))];
    const byWork = ranked(all.filter(x => x.kind === 'anime').map(x => x.a), animeNames, q);
    if (!byWork.length && ANIME_WORDS.test(typed)) {
      const rest = fold(typed.replace(ANIME_WORDS, ' ').trim()), of = rest && ranked(Object.values(POIS).filter(p => has(haystack().get(p.id), rest)), stopNames, rest)[0], at = of || engine().view();
      const near = ANIME.places.map(a => [of && a.stop === of.id ? 0 : core.straightMiles(at, a), a]).filter(x => !of || x[0] <= NIGHT_FAR).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      if (!rest || of) group('anime', of ? `${t('an')} (${nameOf(of)})` : t('an'), near, animeRow, () => [typed]);
    } else group('anime', t('an'), byWork, animeRow, animeNames);
    // 「鹽湖城 過夜停車」, "rest area": the places close to the stop that answers to the rest of the words, or to the middle of the map; else those of that name.
    const nightRow = d => a => ({ icon: `spot moon${a.sleep === 'yes' ? '' : ' maybe'}`, name: guideName(a.name), sub: dots(nameOf(POIS[a.stop]), d && distText(core.straightMiles(d, a)), t(NIGHT_SLEEP[a.sleep])), go: () => openNight(a) });
    if (NIGHT_WORDS.test(typed)) {
      const rest = fold(typed.replace(NIGHT_WORDS, ' ').trim()), of = rest && ranked(Object.values(POIS).filter(p => has(haystack().get(p.id), rest)), stopNames, rest)[0], at = of || engine().view();
      if (!rest || of) group('night', of ? `${t('ns')} (${nameOf(of)})` : t('ns'), [...of ? [of] : [], ...nightList().map(a => [core.straightMiles(at, a), a]).filter(x => x[0] <= NIGHT_FAR).sort((a, b) => a[0] - b[0]).slice(0, 30).map(x => x[1])], x => x === of ? { ...stopRow(of), go: () => openNights(of.id) } : nightRow(at)(x), () => [typed]);
    } else group('night', t('ns'), ranked(all.filter(x => x.kind === 'night'), names, q).map(x => x.a), nightRow(), a => spotNames({ a }));
    // 「紐約 廁所」, "restroom": the cities with toilets that answer to the rest of the words, or those closest to the middle of the map
    if (WC_WORDS.test(typed)) {
      const rest = fold(typed.replace(WC_WORDS, ' ').trim()), at = engine().view(), ids = Object.keys(DATA.TOILETS.cities).map(id => POIS[id]);
      const list = rest ? ranked(ids.filter(p => has(haystack().get(p.id), rest)), stopNames, rest) : ids.map(p => [core.straightMiles(at, p), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      group('wc', t('wc'), list.slice(0, 5), p => ({ icon: 'spot wc', name: nameOf(p), sub: esc(`${t('wc')} ${intl('NumberFormat').format(wcOf(p.id).length)}`), go: () => showWc(p.id) }), () => [typed]);
    }
    const ice = iceFound(q);
    group('ice', t('regAN'), ice, key => ({ icon: 'dot ice', name: key === 'guide' ? t('iceGuide') : iceName(ICE.sites[key.slice(5)]), sub: key === 'guide' ? '' : esc(iceArea(ICE.sites[key.slice(5)])), go: () => showIce(key) }));
    if (q.length > 1 && here(EVERY) && !regions.length && named.length + sights.length + ice.length < 3) {
      const known = new Set([...named.map(p => p.id), ...sights.map(x => x.id)]);
      if (textIndex().read) group('text', t('findTexts', { q: typed }), texts.filter(x => !known.has(x.p.id) && speaksOf(readCard(x), said)), x => stopRow(x.p, esc(lineWith(x.lines, said))));
      else reading = true;
    }
  }
  body.innerHTML = rows.sort((a, b) => a.near - b.near).map(x => x.html()).join('') + (waiting(EVERY) || (rows.length ? '' : `<p class="empty" role="status">${esc(reading ? t('loading') : t('noResults', { q: typed }))}</p>`));
  if (held) body.querySelector(`[data-hit="${held}"]`)?.focus();
  findTimer = setTimeout(() => findRest(reading), 250);
}
// What takes a phone a moment waits until the typing rests: how long the routes take, and the texts of all the cards.
async function findRest(reading) {
  await inSlices($('findBody').querySelectorAll('[data-days]'), el => { el.outerHTML = tourLength(core.tour(el.dataset.days), 'after' in el.dataset); });
  const list = textIndex();
  if (!reading || list.read) return;
  await inSlices(list, readCard);
  list.read = true;
  if (list === texts && $('findDialog').open) renderFind();
}
// Before anything is typed: the cities with safety zones, as the menu here used to list them.
function cityList() {
  const by = {};
  for (const id of Object.keys(CITY_MICRO)) (by[core.continentOf(POIS[id])] ||= []).push(id);
  return `<h3>${esc(t('findCities'))}<small>${Object.keys(CITY_MICRO).length}</small></h3>` + GROUPS.filter(g => by[g]).map(g =>
    `<h4>${esc(t('reg' + g))}</h4><div class="chips small">${by[g].map(id => `<button type="button" data-city="${id}">${esc(nameOf(POIS[id]))}</button>`).join('')}</div>`).join('');
}
function openFind() {
  openPlan({}, false); // the days of a route are counted as the planner will count them
  $('findDialog').showModal();
  fitFind();
  renderFind();
  $('findBox').focus();
  $('findBox').select();
  inSlices([haystack, areaWords, regionIndex, spotIndex], make => make()).then(() => inSlices(spotIndex(), spotWords)); // ready by the time something is typed
}
// The box opens where its button is.
function fitFind() {
  const at = $('findBtn').getBoundingClientRect(), box = $('findDialog').style, view = window.visualViewport;
  box.setProperty('--x', `${Math.round(rtl() ? innerWidth - at.right : at.left)}px`);
  box.setProperty('--y', `${Math.round(at.top)}px`);
  box.setProperty('--room', `${Math.round((view ? view.offsetTop + view.height : innerHeight) - at.top - 10)}px`);
}

function applyPreset(id) {
  const r = core.REGION_PRESETS.find(x => x.id === id);
  keepRoute();
  dropPast(state);
  state.preset = id;
  state.states = areasOf(r.states);
  state.group = presetGroup(r);
  Object.assign(state, FRESH, { origin: r.origin, end: '' });
  state.selected = core.presetStops(r);
  tripChanged({ fit: true });
}
function useListed() {
  const list = listedPlaces().filter(p => !isPort(p) && (p.id === state.origin || p.id !== homeOf(state.origin)));
  if (!list.length) return;
  keepRoute();
  dropPast(state);
  if (!state.origin || !list.some(p => p.state === POIS[state.origin].state)) state.origin = (list.find(p => p.type === 'city') || list[0]).id;
  state.selected = [...new Set([state.origin, ...list.map(p => p.id)])];
  Object.assign(state, FRESH, { preset: '' });
  if (!state.selected.includes(state.end)) state.end = '';
  tripChanged({ fit: true });
}

// ===================================================================== place picker: start, end and must-visit
// Region, then state or country, then place; a search skips all three.
const FAR_MILES = 600;
const picker = { kind: 'start', group: 'NA', area: '', q: '', far: '', land: '', news: '', into: '' };
const draft = { origin: '', end: '', via: '', tour: '', loop: true, days: 4, radius: 300, detour: 150, result: null, tipped: false };
const PICKS = {
  start: { title: 'originTitle', now: 'currentStart', keep: 'farKeep', value: () => state.origin, choose: id => chooseOrigin(id) },
  end: { title: 'endTitle', now: 'currentEnd', keep: 'farKeepEnd', none: 'endLoop', value: () => state.end, choose: id => chooseEnd(id) },
  planOrigin: { title: 'originTitle', now: 'currentStart', value: () => draft.origin, choose: id => setDraft({ origin: id }) },
  planEnd: { title: 'endTitle', now: 'currentEnd', value: () => draft.end, choose: id => setDraft({ end: id, loop: false }) },
  planVia: { title: 'viaTitle', now: 'currentVia', none: 'planAny', value: () => draft.via, choose: id => setDraft({ via: id }) },
  planTour: { title: 'tour', value: () => draft.tour, choose: chooseTour },
  air: { title: 'air', value: () => '', choose: key => chooseRide(key) },
  hops: { title: 'hops', value: () => '', choose: key => chooseFlight(key) },
  ferries: { title: 'ferries', value: () => '', choose: key => chooseFerry(+key) }
};
const byName = (a, b) => a.localeCompare(b, state.lang);
const pickerStart = () => picker.kind.startsWith('plan') ? draft.origin : state.origin;

function openPicker(kind, far = '') {
  endTap();
  Object.assign(picker, { kind, area: '', q: '', far, land: '', news: '', into: '' });
  const near = POIS[PICKS[kind].value() || pickerStart()];
  picker.group = kind === 'planTour' ? 'TOP' : near ? core.continentOf(near) : state.group === 'ALL' ? homeGroup() : state.group;
  $('originSearch').value = '';
  renderOrigin();
  $('originDialog').showModal();
  $(far || matchMedia('(pointer: coarse)').matches ? 'originTitle' : 'originSearch').focus();
  if (here(EVERY)) inSlices([haystack, spotIndex], make => make()).then(() => inSlices(spotIndex(), spotWords)); // ready by the time something is typed
}
function showOrigin(change) {
  Object.assign(picker, change);
  renderOrigin();
  $('originBody').scrollTop = 0;
  $('originTitle').focus();
}
const nearestStop = id => Math.min(...[state.origin, ...state.selected].filter(x => x && x !== id).map(x => core.straightMiles(POIS[id], POIS[x])));
// Changing one end alone would leave a trip on another continent, so ask first.
function askIfFar(kind, id) {
  if (!state.origin || nearestStop(id) <= FAR_MILES) return false;
  picker.kind = kind;
  $('originDialog').open ? showOrigin({ far: id }) : openPicker(kind, id);
  return true;
}
function chooseOrigin(id) {
  if (!placeAt(id)) return;
  if (id !== state.origin && state.selected.some(x => x !== id && x !== state.origin) && askIfFar('start', id)) return;
  $('originDialog').close();
  if (id !== state.origin) setOrigin(id);
}
function chooseEnd(id) {
  if (!state.origin) { $('originDialog').close(); return openPlan({ end: id, loop: !id }); } // an end alone is no trip yet
  if (id === state.origin || id && !placeAt(id)) id = '';
  if (id && id !== state.end && askIfFar('end', id)) return;
  $('originDialog').close();
  if (id !== state.end) setEnd(id);
}
function tripNear(id) {
  const pool = core.nearbyIds(id);
  return { states: [...new Set([id, ...pool].map(x => areaOf(POIS[x])))], selected: pool.length <= 8 ? [id, ...pool] // few enough to visit them all
    : core.autoSelect({ origin: id, pool, safetyWeight: state.safetyWeight, mixPct: state.mixPct, flexPct: state.flexPct }) };
}
function startNear(id) {
  keepRoute();
  dropPast(state);
  Object.assign(state, tripNear(id), FRESH, { group: core.continentOf(POIS[id]), preset: '', end: '' });
  setOrigin(id);
  fitRoute();
}
// Beside a stop with places inside it stands a button that leads to them.
function originRows(list, line, into = true) {
  const now = PICKS[picker.kind].value();
  const more = p => {
    const n = into && !p.stop ? DATA.INSIDE[p.id] : 0;
    return n ? `<button type="button" class="into" data-into="${p.id}" aria-label="${esc(t('insideNamed', { name: nameOf(p) }))}">${esc(t('insideN', { n }))}</button>` : '';
  };
  return `<ul>${list.map(p => `<li><button type="button" data-origin="${p.id}"${p.id === now ? ' aria-current="true"' : ''}><b>${esc(p.stop ? innerName(p) : nameOf(p))}</b><small>${esc([p.id === now && t(PICKS[picker.kind].now), line(p)].filter(Boolean).join(' / '))}</small>${mark(p)}</button>${more(p)}</li>`).join('')}</ul>`;
}
// The places inside one stop: its quarters, photo spots and sights, or the stop as a whole.
function insideRows(id) {
  const all = core.placesIn(id).map(placeAt), now = PICKS[picker.kind].value(), part = (kind, title) => { const list = all.filter(p => p.kind === kind); return list.length ? `<h3>${esc(t(title))}</h3>${originRows(list, p => p.kind === 'sight' ? stayText(DATA.STAYS.sights[p.of.id]) : p.kind === 'zone' ? content(p.of.note) : '')}` : ''; };
  return `<button type="button" class="wide none" data-origin="${id}"${id === now ? ' aria-current="true"' : ''}>${esc(t('insideAll', { name: nameOf(POIS[id]) }))}</button>${part('zone', 'zonesTitle')}${part('view', 'photoSpots')}${part('sight', 'attractions')}`;
}
// ===================================================================== ready-made trips: near the start, the best, then by continent, country and state
const tourTrips = new Map();
// The trip as it comes out at the hours a day the traveller drives, from where it begins by itself.
const tourKey = ({ id }, p = draft.prefs) => [id, p.idealHours, p.limitHours, p.restDays, p.departHour, p.startDate, p.originPlay, p.keepCar].join();
function tourTrip(x) {
  const key = tourKey(x);
  if (!tourTrips.has(key)) tourTrips.set(key, easyTour(x, x.origin, x.end));
  return tourTrips.get(key);
}
const wholeTour = (x, origin, end, perDay, prefs = draft.prefs, days = 0) => core.wholeTrip({ ...tripOpts(), ...prefs, ...(x.keepCar && { keepCar: true }), today: x.day, origin, end, reverse: false, voyage: null, tour: x.id }, x.stops, perDay, days);
// The days suggested leave time to look around: a new place a day on a short route, two on a long one.
// One that follows the seasons says itself how long it takes.
const easyTour = (x, origin, end, prefs) => wholeTour(x, origin, end, x.stops.length <= 8 ? 1 : 2, prefs, x.days);
// The months a route suits, or for one that follows the seasons the month to set off in.
const tourWhen = x => t(x.start ? 'tourSetOff' : 'tourSeason', { m: monthsText(x.months) });
const tourName = x => !x.names ? shortName(x.preset) : state.lang.startsWith('zh') ? content(x.names[0]) : x.names[LANG_COL[state.lang]];
const tourMiles = trip => trip.days.reduce((s, d) => s + d.miles, 0);
const tourDays = trip => Math.min(trip.days.length, mostDays(tourMiles(trip)));
const tourLands = x => [...new Set(x.stops.map(landAt))];
const tourAreas = (x, land) => [...new Set(x.stops.filter(id => landAt(id) === land).map(id => areaOf(POIS[id])))];
const tourAway = (x, id, stops = x.stops) => Math.min(...stops.map(s => core.straightMiles(POIS[id], POIS[s])));
// What is near is what the car gets to: Seoul is not near Beijing.
const tourNear = (x, id) => tourAway(x, id, x.stops.filter(s => core.seaLegType(id, s) !== 'flight'));
function tourRow(x) {
  const trip = tourTrip(x), legs = trip.days.flatMap(d => d.legs), by = kind => legs.filter(l => l.sea === kind).length;
  const facts = [x.months && tourWhen(x), t('placesN', { n: x.stops.length }), distText(tourMiles(trip), x.origin), t('tourDrive', { h: hoursText(Math.round(trip.days.reduce((s, d) => s + d.driveHours, 0))) }),
    by('flight') && t('tourFlights', { n: by('flight') }), by('ferry') && t('tourFerries', { n: by('ferry') })];
  return `<li><button type="button" data-tour="${x.id}"${x.id === draft.tour ? ' aria-current="true"' : ''}><b>${esc(tourName(x))}</b><span class="rank">${esc(t('tourAbout', { days: daysText(trip.days.length) }))}</span>
    <small>${esc(x.see.map(id => nameOf(POIS[id])).join(listSep()))}</small><small>${dots(...facts)}</small></button></li>`;
}
// Why these months, where that comes from, and whether the dates chosen fall in them.
function tourNote(x) {
  if (!x.months) return '';
  const { sources, note } = DATA.TOURS.trips[x.id]; // these come with the roads
  const months = new Set(), from = draft.prefs.startDate;
  if (from) for (let i = 0; i < (x.start ? 1 : draft.days); i++) months.add(new Date(Date.parse(from) + i * 864e5).getUTCMonth() + 1);
  const off = [...months].filter(m => !x.months.includes(m));
  return `<div class="tour-note"><p><b>${esc(tourWhen(x))}</b> ${esc(x.why.map(w => t(`why_${w}`)).join(' '))}${x.driver ? ` ${esc(t('tourDriver'))}` : ''}</p>
    ${off.length ? `<p class="off">${esc(t('tourOff', { m: monthsText(off) }))}</p>` : ''}
    ${note ? `<p>${esc(state.lang.startsWith('zh') ? content(note[0]) : note[1])} ${outLink(note[3], pageName({ url: note[3], title: note[2] }))}</p>` : ''}
    ${sources ? `<p class="hint">${esc(t('tourFrom'))} ${sources.map(([title, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(pageName({ url, title }))}</a>`).join(listSep())}</p>` : ''}</div>`;
}
// ---- routes that visitors offered and the owner of the site has read (src/routes.js); they are asked for when the list is opened
let offered = [], offeredAt = 0;
async function loadOffered() {
  if (!/^https?:$/.test(location.protocol) || Date.now() - offeredAt < 3e5) return;
  offeredAt = Date.now();
  const had = offered.length;
  try {
    const r = await fetch('/api/routes', { signal: AbortSignal.timeout(8000) });
    if (r.ok) offered = (await r.json()).map(x => ({ ...x, r: readShared(`#trip?${x.trip}`) })).filter(x => x.r?.selected.length);
  } catch { offeredAt = 0; } // without them the list is as it was
  if (offered.length !== had && $('originDialog').open && picker.kind === 'planTour') renderOrigin();
}
const offerStops = r => [...new Set([r.origin, ...r.selected, r.end].filter(Boolean))];
// What the visitor wrote stays in the visitor's own language.
function offerRow(x) {
  const own = `dir="auto" lang="${esc(x.lang)}"`, names = routeNames(x.r).filter((name, i, all) => name !== all[i - 1]);
  const facts = [x.month && t('tourSetOff', { m: monthsText([x.month]) }), t('placesN', { n: offerStops(x.r).length }), distText(parseInt(x.dist) / (x.dist.endsWith('km') ? 1.609344 : 1), x.r.origin), x.r.travel === 'rv' && t('travelRv')];
  return `<li data-n="${x.n}"><button type="button" data-offered="${x.n}"><b ${own}>${esc(x.title)}</b><span class="rank">${esc(daysText(x.days))}</span>
    <small>${esc(names.join(` ${arrow()} `))}</small><small>${dots(...facts)}</small></button>
    <p ${own}>${esc(x.note)}</p><p class="by"><span>${x.nick ? t('ofBy', { name: `<bdi>${esc(x.nick)}</bdi>` }) : ''}</span><button type="button" class="link" data-wrong="${x.n}">${esc(t('report'))}</button></p></li>`;
}
const offerRows = list => `<ul class="tours offered">${list.map(offerRow).join('')}</ul>`;
const offerHits = q => offered.filter(x => has(fold([x.title, bothSimplified(x.title), x.note].join('\n')), q) || offerStops(x.r).some(id => has(haystack().get(homeOf(id)) || '', q)));
function openOffered(n) {
  const x = offered.find(o => o.n === n);
  if (!x) return;
  state.started = true;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  openRoute(x.r);
  toast(t('ofOpened', { route: routeTitle(thisRoute()) }));
}
const offeredTours = core.TOURS.filter(x => !x.held);
// The routes with this name, then those through a stop of this name, the nearest name first, then those in this state or country; the ones that keep most to it first.
function tourHits(q) {
  const named = [], through = [], near = [], ranks = new Map(), rank = id => { if (!ranks.has(id)) ranks.set(id, nameRank(stopNames(POIS[id]), q)); return ranks.get(id); };
  for (const x of offeredTours) {
    const at = x.stops.filter(id => has(haystack().get(id), q));
    if (has(fold([tourName(x), bothSimplified(tourName(x)), x.names?.join('\n') || x.preset.label].join('\n')), q)) named.push({ x, share: 1 });
    else if (at.length) { const best = Math.min(...at.map(rank)), by = at.filter(id => rank(id) === best); through.push({ x, via: x.see.find(id => by.includes(id)) || by[0], rank: best, share: at.length / x.stops.length }); }
    else { const n = x.stops.filter(id => inArea(POIS[id], q)).length; if (n) near.push({ x, share: n / x.stops.length }); }
  }
  return [named, through, near].flatMap(l => l.sort((a, b) => (a.rank - b.rank || 0) || b.share - a.share));
}
function renderTours(q) {
  loadOffered();
  if (picker.group === 'OFFERED' && !offered.length) picker.group = 'TOP';
  const { group, land, area } = picker, rows = list => `<ul class="tours">${list.map(tourRow).join('')}</ul>`, part = (title, list) => list.length ? `<h3>${esc(title)}</h3>${rows(list)}` : '';
  if (q) {
    const found = tourHits(q).map(h => h.x), own = offerHits(q);
    $('originBody').innerHTML = found.length || own.length ? (found.length ? rows(found) : '') + (own.length ? `<h3>${esc(t('ofList'))}</h3>${offerRows(own)}` : '') : `<p class="empty">${esc(t('noResults', { q: picker.q.trim() }))}</p>`;
    return;
  }
  $('originRegions').innerHTML = ['TOP', ...GROUPS.filter(g => g !== 'ALL'), 'AN', ...offered.length ? ['OFFERED'] : []].map(g => `<button type="button" data-region="${g}" aria-pressed="${g === group}">${esc(t({ TOP: 'tourTab', OFFERED: 'ofList' }[g] || 'reg' + g))}</button>`).join('');
  if (group === 'OFFERED') {
    $('originBody').innerHTML = `<p class="hint">${esc(t('ofIntro', { share: t('shareTrip'), tab: t('ofTab') }))}</p>${GROUPS.map(g => [g, offered.filter(x => core.continentOf(POIS[homeOf(x.r.origin)]) === g)]).filter(([, list]) => list.length).map(([g, list], i, all) => (all.length > 1 ? `<h3>${esc(t('reg' + g))}</h3>` : '') + offerRows(list)).join('')}`;
    return;
  }
  if (group === 'AN') {
    $('originBody').innerHTML = `<p class="hint">${esc(t('iceIntro'))}</p><ul class="tours">${Object.keys(ICE.ways).map(iceWayRow).join('')}</ul>`;
    return;
  }
  if (group === 'TOP') {
    const from = draft.origin, near = !from ? [] : offeredTours.map(x => [tourNear(x, from), x]).filter(([mi]) => mi <= FAR_MILES)
      .sort((a, b) => a[0] - b[0] || a[1].stops.length - b[1].stops.length).slice(0, 4).map(([, x]) => x);
    $('originBody').innerHTML = (draft.tour ? `<button type="button" class="wide none" data-tour="">${esc(t('tourNone'))}</button>` : '') +
      part(from ? t('tourNear', { name: nameOf(POIS[from]) }) : '', near) + part(t('tourTop'), offeredTours.filter(x => x.top && !near.includes(x)).sort((a, b) => a.top - b.top));
    return;
  }
  const here = offeredTours.filter(x => core.continentOf(POIS[x.origin]) === group), inLand = land ? here.filter(x => tourLands(x).includes(land)) : here;
  // Only countries and states with a route are offered, each with how many run through it.
  const choice = (id, label, all, now, keys, name) => {
    const n = {};
    for (const k of keys) n[k] = (n[k] || 0) + 1;
    const list = Object.keys(n).map(k => [name(k), k]).sort((a, b) => byName(a[0], b[0]));
    return list.length < 2 ? '' : `<select id="${id}" aria-label="${esc(t(label))}"><option value="">${esc(t(all))}</option>${list.map(([text, k]) => `<option value="${k}"${k === now ? ' selected' : ''}>${esc(`${text} (${n[k]})`)}</option>`).join('')}</select>`;
  };
  const by = here.length < 2 ? '' : choice('tourLand', 'tourLand', 'tourLands', land, here.flatMap(tourLands), countryName) +
    (land && inLand.length > 1 ? choice('tourArea', 'tourArea', 'tourAreas', area, inLand.flatMap(x => tourAreas(x, land)), areaName) : '');
  // The routes that keep most to the state or country asked for come first, those only passing through last.
  const share = x => x.stops.filter(id => area ? areaOf(POIS[id]) === area : landAt(id) === land).length / x.stops.length;
  const list = area ? inLand.filter(x => tourAreas(x, land).includes(area)) : inLand, sections = {};
  for (const x of land ? [...list].sort((a, b) => share(b) - share(a)) : list) (sections[tourLands(x).length > 1 ? '' : tourLands(x)[0]] ||= []).push(x);
  const start = x => chinaRank(core.countryOf(POIS[x.origin]));
  sections.CN?.sort((a, b) => start(a) - start(b));
  const mixedFirst = land ? 1 : -1;
  $('originBody').innerHTML = (by ? `<div class="tour-by">${by}</div>` : '') + Object.entries(sections).map(([code, xs]) => [code, xs, code ? countryName(code) : t('tourMixed')])
    .sort((a, b) => (!a[0] - !b[0]) * mixedFirst || b[1].length - a[1].length || byName(a[2], b[2])).map(([, xs, title]) => part(title, xs)).join('');
}
// A route that follows the seasons brings the day to set off and keeps the car on the ferries. Both go again with the route, unless they
// were changed since.
function lend(x) {
  const p = draft.prefs, { startDate, keepCar } = draft.lent || {};
  dropPast(p);
  if (startDate && p.startDate === startDate) p.startDate = '';
  if (keepCar) p.keepCar = false;
  draft.lent = {};
  if (x?.start && !p.startDate) {
    const now = today(), day = now.slice(0, 4) + x.start.slice(4);
    p.startDate = draft.lent.startDate = day >= now ? day : +now.slice(0, 4) + 1 + x.start.slice(4);
  }
  if (x?.keepCar && !p.keepCar) p.keepCar = draft.lent.keepCar = true;
}
// A route brings its own start, end and days. A loop may begin at any of its stops, so a start on it stays.
function chooseTour(id) {
  const x = core.tour(id);
  lend(x);
  if (!x) return setDraft({ tour: '' });
  // a start or an end inside a city of the route stays too
  const home = homeOf(draft.origin), own = id => [draft.origin, draft.end].find(y => y && homeOf(y) === id) || id;
  const [origin, end] = !x.end ? [x.stops.includes(home) ? draft.origin : x.origin, ''] : home === x.end ? [draft.origin, own(x.origin)] : [own(x.origin), own(x.end)];
  setDraft({ tour: id, origin, end, loop: !end, via: '', days: tourDays(easyTour(x, origin, end)) });
}

function renderOrigin() {
  const { kind, group, area, far, into } = picker, pick = PICKS[kind], q = fold(picker.q.trim()), now = pick.value();
  $('originSearch').hidden = !!far;
  const tours = kind === 'planTour', air = kind === 'air', hops = kind === 'hops', ferries = kind === 'ferries', search = t(ferries ? 'ferrySearch' : tours ? 'tourSearch' : air ? 'airSearch' : hops ? 'hopSearch' : 'originSearch');
  $('originSearch').placeholder = search;
  $('originSearch').setAttribute('aria-label', search);
  $('originRegions').hidden = !!(far || q || (area || into) && !tours);
  $('originBack').hidden = !far && (!area && !into || !!q) || tours;
  $('originTitle').textContent = tours ? t(pick.title) : far ? t('farTitle', { name: nameOf(POIS[far]) }) : into && !q ? nameOf(POIS[into]) : area && !q ? areaName(area) : t(pick.title);
  const wait = air ? waiting(EVERY) : tours || hops || ferries ? waiting([...ROADS_TOO, 'common']) : into && !q ? waiting(cards(into)) : '';
  if (wait) { $('originBody').innerHTML = wait; return; }
  if (tours) return renderTours(q);
  if (air) return renderAir(q);
  if (hops) return renderHops(q);
  if (ferries) return renderFerries(q);
  if (far) {
    const stops = kind === 'start' ? tripNear(far).selected : [];
    const near = kind === 'end' ? `<button type="button" class="wide primary" data-far="near">${esc(t('farAlong'))}</button>`
      : stops.length < 3 ? '' : `<button type="button" class="wide primary" data-far="near">${esc(t('farNearby', { n: stops.length }))}</button>
      <p class="hint">${dots(...stops.map(id => nameOf(POIS[id])))}</p>`;
    $('originBody').innerHTML = `<p>${esc(t('farText', { d: distText(nearestStop(far)) }))}</p>${near}
      <button type="button" class="wide" data-far="keep">${esc(t(pick.keep))}</button>`;
    return;
  }
  if (q) {
    const found = findPlaces(q), named = found.filter(p => has(haystack().get(p.id), q)), inner = insideNamed(q, 20);
    const stops = found.length ? originRows(found, placeLine) : '', places = inner.length ? `<h3>${esc(t('insideStops'))}</h3>${originRows(inner, kindLine)}` : '';
    // a city that bears the name goes first, but not one that only lies in a state called so
    $('originBody').innerHTML = (named.length ? stops + places : places + (places && stops ? `<h3>${esc(t('findStops'))}</h3>` : '') + stops) + ((stops && thrifty() ? '' : waiting(EVERY)) || (stops || places ? '' : `<p class="empty">${esc(t('noResults', { q: picker.q.trim() }))}</p>`));
    return;
  }
  if (into) { $('originBody').innerHTML = insideRows(into); return; }
  const inGroup = {};
  core.poisInStates(statesOfGroup(group)).forEach(p => (inGroup[areaOf(p)] ||= []).push(p));
  if (area) {
    const latin = p => nameOf(p) === p.latinName ? '' : p.latinName;
    $('originBody').innerHTML = [['city', 'typeCity'], ['park', 'typePark'], ['port', 'typePort']].map(([type, label]) => {
      const list = (type === 'port' ? PORTS.filter(p => isShown(p) && areaOf(p) === area) : inGroup[area].filter(p => p.type === type)).sort((a, b) => byName(nameOf(a), nameOf(b)));
      return list.length ? `<h3>${esc(t(label))}</h3>${originRows(list, latin)}` : '';
    }).join('');
    return;
  }
  $('originRegions').innerHTML = GROUPS.filter(g => g !== 'ALL').map(g => `<button type="button" data-region="${g}" aria-pressed="${g === group}">${esc(t('reg' + g))}</button>`).join('');
  const sections = {};
  Object.keys(inGroup).forEach(s => {
    const iso = listLand(core.countryOf(inGroup[s][0]));
    (sections[iso !== 'CN' && group !== 'NA' && !inGroup[s][0].area ? ['KZ', 'KG', 'UZ', 'MN'].includes(iso) ? t('areaC') : '' : iso === 'US' ? t('area' + STATES[s].area) : countryName(iso)] ||= []).push(s);
  });
  const rank = title => ['areaW', 'areaM', 'areaS', 'areaN'].findIndex(k => t(k) === title) + 1 || (title ? 9 : 0);
  // Regions keep the order of the file, which goes across the country; the country with the most places comes first.
  const regions = Object.keys(STATES), inOrder = s => inGroup[s][0].area ? regions.indexOf(s) : 0;
  const size = title => sections[title].reduce((n, s) => n + inGroup[s].length, 0);
  const iso = s => core.countryOf(inGroup[s][0]);
  const tile = s => {
    const list = inGroup[s], only = list.length === 1 && list[0], current = now && s === areaOf(POIS[now]);
    return `<button type="button" ${only && !DATA.INSIDE[only.id] ? `data-origin="${only.id}"` : `data-area="${s}"`}${current ? ' aria-current="true"' : ''}><b>${esc(areaName(s))}</b><small>${esc(only ? nameOf(only) : t('placesN', { n: list.length }))}</small></button>`;
  };
  const isStart = pick.title === 'originTitle';
  const again = kind === 'planOrigin' && !now && state.origin, trip = plan.route.length > 1; // what is on the map can be taken up from here
  const quick = isStart ? state.recent.filter(id => placeAt(id) && (trip || !again || id !== state.origin)) : !pickerStart() ? [] : core.nearbyIds(pickerStart()).filter(id => POIS[id].type === 'city').slice(0, 8);
  $('originBody').innerHTML = `<div class="from-map">${isStart && canLocate ? `<button type="button" class="wide" data-from="me">${LOCATE_ICON}${esc(t('meStart'))}</button>` : ''}<button type="button" class="wide" data-from="map"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.5c4-5 6.5-8.3 6.5-11.7a6.5 6.5 0 1 0-13 0c0 3.4 2.5 6.7 6.5 11.7z"/><circle cx="12" cy="9.7" r="2.3"/></svg>${esc(t('mapPick'))}</button></div>
    <p id="meNews" class="hint" role="status">${esc(picker.news)}</p>` + (again ? `<button type="button" class="wide" data-again>${esc(t(trip ? 'planAgain' : 'currentStart'))}<small>${esc([nameOf(POIS[state.origin]), trip && daysText(plan.days.length)].filter(Boolean).join(' / '))}</small></button>` : '') + (kind === 'planOrigin' && !now ? `<button type="button" class="wide" data-ideas>${esc(t('tourIdea'))}</button>` : '') + (pick.none ? `<button type="button" class="wide none" data-origin=""${now ? '' : ' aria-current="true"'}>${esc(t(pick.none))}</button>` : '') +
    (quick.length ? `<h3>${esc(t(isStart ? 'recentStarts' : 'nearStart'))}</h3><div class="chips small">${quick.map(id => `<button type="button" data-origin="${id}">${esc(nameOf(POIS[id]))}</button>`).join('')}</div>` : '') +
    Object.keys(sections).sort((a, b) => rank(a) - rank(b) || size(b) - size(a)).map(title =>
      `${title ? `<h3>${esc(title)}</h3>` : ''}<div class="tiles">${sections[title].sort((a, b) => chinaRank(iso(a)) - chinaRank(iso(b)) || inOrder(a) - inOrder(b) || byName(stateName(a), stateName(b))).map(tile).join('')}</div>`).join('');
}

// ===================================================================== a place chosen on the map
// The planner knows roads between stops only, so a point on the map, or where the visitor is, leads to the stops nearest to it.
let tap = null; // { kind: as in PICKS, plan: whether the planner waits for the answer, at: the point, mine: it is where the visitor is }
function nearestPlaces(at) {
  const start = PICKS[tap.kind].title === 'originTitle' ? '' : pickerStart();
  return STOPS.filter(p => p.id !== start).map(p => [core.straightMiles(at, p), p]).sort((a, b) => a[0] - b[0]).slice(0, 3);
}
// Up to three places inside a city that lie close to the point.
const TAP_NEAR = 4;
function insideNear(at) {
  const id = PICKS[tap.kind].title === 'originTitle' ? '' : pickerStart(), close = Object.keys(DATA.INSIDE).filter(c => core.straightMiles(at, POIS[c]) < 75);
  tap.near = cards(...close);
  if (!here(tap.near)) { want(tap.near); return []; }
  return close.flatMap(c => core.placesIn(c)).filter(x => x !== id).map(x => [core.straightMiles(at, placeAt(x)), POIS[x]]).filter(([d]) => d <= TAP_NEAR).sort((a, b) => a[0] - b[0]).slice(0, 3);
}
function openTap(at = null) {
  const plan = $('planDialog').open;
  $('originDialog').close();
  if (plan) $('planDialog').close();
  if (state.card) closeCard();
  if (isPhone()) { openSheet(false); openLayers(false); }
  me.follow = false; // or the map would run away from the finger
  renderLive();
  tap = { kind: picker.kind, plan, at, mine: !!at };
  renderTap();
  const beside = lon => at.lon + (lon - at.lon + 540) % 360 - 180; // the short way round, also across the date line
  if (at) engine().setView(frame([at, ...nearestPlaces(at).map(([, p]) => p)].map(p => [p.lat, beside(p.lon)]), 11), true);
  $('pickPlace').focus({ preventScroll: true });
}
function endTap() {
  if (!tap) return;
  tap = null;
  if (me.watch === null) me.at = null;
  renderTap();
}
function leaveTap(chosen) {
  const { kind, plan } = tap;
  endTap();
  if (plan) $('planDialog').showModal();
  if (chosen) { picker.kind = kind; PICKS[kind].choose(chosen); }
}
function renderTap() {
  const el = $('pickPlace');
  el.hidden = !tap;
  backCloses('tap', !!tap, () => leaveTap());
  $('stage').classList.toggle('tapping', !!tap);
  engine().drawSpots();
  if (!tap) return;
  const { kind, at, mine } = tap, near = at ? nearestPlaces(at) : [], inner = at ? insideNear(at) : [], away = new Map([...near, ...inner].map(([d, p]) => [p.id, d]));
  picker.kind = kind;
  // A finger that lands on the dot of a stop means that stop: no distance then.
  const finger = 12 * EARTH_ROUND / 1609.344 * Math.cos((at?.lat || 0) * Math.PI / 180) / (256 * 2 ** state.zoom);
  const line = p => [p.stop ? kindLine(p) : placeLine(p), (mine || p !== near[0][1] || away.get(p.id) > finger) && t('pickAway', { d: distText(away.get(p.id), p.id) })].filter(Boolean).join(' / ');
  el.innerHTML = `<header><div><h2 id="pickPlaceTitle">${esc(t(PICKS[kind].title))}</h2></div><button type="button" class="x" data-tap="close" aria-label="${esc(t('close'))}">×</button></header>
    <div class="body"><p role="status">${esc(t(!at ? 'pickTap' : mine ? 'pickMine' : 'pickNear'))}</p>${at ? originRows(near.map(([, p]) => p), line, false) : ''}${inner.length ? `<h3>${esc(t('insideNear'))}</h3>${originRows(inner.map(([, p]) => p), line)}` : ''}
      ${at ? `<p class="hint">${[mine && at.metres > 1500 && t('meRough', { d: distText(at.metres / 1609.344) }), PICKS[kind].title === 'originTitle' && t('pickNote')].filter(Boolean).map(esc).join(' ')}</p>` : ''}</div>`;
}
// Before anything on the map hears of it: while a place is being chosen, no card and no small window opens.
function tapped(e) {
  if (!tap || e.target.closest('a, button')) return;
  e.stopPropagation();
  e.preventDefault();
  if (dragged) return;
  const box = e.currentTarget.getBoundingClientRect(), at = engine().at(e.clientX - box.left, e.clientY - box.top);
  if (!at) return;
  Object.assign(tap, { at, mine: false });
  renderTap();
  const sheet = $('pickPlace').getBoundingClientRect(); // which has grown, and must not hide the point
  if (e.clientY > sheet.top - 12 && e.clientY < sheet.bottom + 12 && e.clientX > sheet.left && e.clientX < sheet.right) engine().setView(frame([[at.lat, at.lon]], state.zoom), true);
}
let pressed = null, dragged = false; // the click itself does not tell: a phone moves it onto the nearest dot

// ===================================================================== where the visitor is
// Asked for only when a button is pressed. It stays in this variable: it is not saved, not put into links and not sent to us.
const me = { at: null, old: false, watch: null, follow: false, centre: null, moving: false };
const canLocate = !!navigator.geolocation && isSecureContext;
const LOCATE_ICON = $('locateBtn').innerHTML;
const readFix = ({ coords: c }) => ({ lat: c.latitude, lon: c.longitude, metres: c.accuracy });
const whyNot = e => t(e.code === 1 ? 'meDenied' : 'meMissing');
function pickerNews(text) {
  picker.news = text;
  if ($('meNews')) $('meNews').textContent = text;
}
function startFromMe() {
  const job = picker.job = {}, mine = () => picker.job === job && $('originDialog').open;
  pickerNews(t('meAsk'));
  navigator.geolocation.getCurrentPosition(p => {
    if (!mine()) return;
    me.at = readFix(p);
    me.old = false;
    openTap(me.at);
  }, e => { if (mine()) pickerNews(whyNot(e)); }, { timeout: 2e4, maximumAge: 3e5 });
}
// The dot that moves along. The map goes with it until someone moves the map; one more press brings it back, and another ends it.
function toggleLive() {
  if (me.watch !== null && me.follow) return stopLive();
  me.follow = true;
  if (me.watch !== null) { if (me.at) centreOnMe(); return renderLive(); }
  toast(t('meAsk'));
  me.at = me.centre = null;
  me.watch = navigator.geolocation.watchPosition(p => {
    me.at = readFix(p);
    me.old = false;
    if (!me.centre) $('toast').classList.remove('show'); // it said that the place was being looked for
    if (me.follow && !engine().held?.()) centreOnMe(); // not while fingers zoom the map
    engine().drawSpots();
    renderLive();
  }, e => {
    if (e.code !== 1 && me.at) { me.old = true; return engine().drawSpots(); } // no signal for now: the last place stays, in grey
    stopLive();
    toast(whyNot(e));
  }, { enableHighAccuracy: true, timeout: 2e4, maximumAge: 1e4 });
  renderLive();
}
function stopLive() {
  navigator.geolocation.clearWatch(me.watch);
  Object.assign(me, { at: null, old: false, watch: null, follow: false, centre: null });
  engine().drawSpots();
  renderLive();
}
function centreOnMe() {
  const { lat, lon, metres } = me.at, zoom = me.centre ? state.zoom : Math.max(state.zoom, metres > 5000 ? 9 : 13);
  const hidden = isPhone() || !state.card && !tap ? 0 : cardOver(); // the middle of what is left beside an open card
  me.moving = true;
  engine().setView({ lat, lon: lon - hidden / 2 * 360 / (256 * 2 ** zoom), zoom }, false);
  me.centre = engine().view();
  me.moving = false;
}
function mapMoved() {
  renderScale();
  if (!me.follow || !me.centre || me.moving) return;
  const now = engine().view(), px = 256 * 2 ** now.zoom / 360;
  if (Math.max(Math.abs(now.lat - me.centre.lat), Math.abs(now.lon - me.centre.lon)) * px < 30) return;
  me.follow = false;
  renderLive();
}
function renderLive() {
  const b = $('locateBtn');
  b.hidden = !canLocate;
  b.setAttribute('aria-pressed', me.watch !== null);
  b.classList.toggle('follow', me.follow);
  b.toggleAttribute('aria-busy', me.watch !== null && !me.at);
  b.title = t('meLive');
}
function spotItems() {
  const items = !tap?.at ? [] : nearestPlaces(tap.at).map(([, p]) => ({ lat: p.lat, lon: p.lon, z: 3900, html: `<div class="item dot here near"></div>${label('poi', mapName(p), 1)}` }));
  if (tap?.at && !tap.mine) items.push({ ...tap.at, z: 4000, html: '<div class="tapped"></div>' });
  if (me.at) items.push({ ...me.at, z: 4100, html: `<div class="me${me.old ? ' old' : ''}"></div>` });
  return { items, ring: me.at?.metres > 20 ? me.at : null };
}
const RING = { color: '#1a73e8', line: 1, fill: 0.12 };

// ===================================================================== plan by days and distance
const dayUnit = n => intl('NumberFormat', { style: 'unit', unit: 'day', unitDisplay: 'long' }).formatToParts(n).filter(x => x.type !== 'integer').map(x => x.value).join('').trim();
const daysText = n => intl('NumberFormat', { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(n);
const WIDEST_LOOP = 1000, WIDEST_LINE = 400; // miles: as far as the planner looks by itself
const MOST_LOOP = 3000, MOST_LINE = 2000; // miles: as far as the range slider goes
const roundUp = mi => Math.ceil(mi / 25) * 25;
// Days a trip may last: a month for any trip, and more once its drive is long enough to fill them (total miles -> most days). A whole
// year is for a drive round a continent, at some 55 miles a day.
const DAY_TIERS = [[20000, 365], [12000, 180], [7000, 90], [5000, 60], [3000, 45], [0, 30]];
const MOST_DAYS = DAY_TIERS[0][1], BASE_DAYS = DAY_TIERS[DAY_TIERS.length - 1][1];
const mostDays = mi => DAY_TIERS.find(([least]) => mi >= least)[1];
function capText(total, id = state.origin) {
  const cap = mostDays(total), up = DAY_TIERS.findLast(([, most]) => most > cap), d = mi => distText(mi, id);
  return up ? t('planCapNext', { d: d(total), days: daysText(cap), next: d(up[0]), more: daysText(up[1]) }) : t('planCapTop', { d: d(total), days: daysText(cap) });
}
const rangeText = (loop, mi, id) => loop ? t('planDrive', { d: distText(mi, id), h: hoursText(mi / core.crowMph(id)) }) : t('planLine', { d: distText(mi, id) });
// A year typed digit by digit is in the past until its last digit. Emptying the box then, or giving it its first day anew, would undo the typing.
function showDay(el, day, first) {
  if (el.min !== first) el.min = first;
  if (day || document.activeElement !== el) el.value = day;
}
const planFirst = () => draft.again ? firstDay(draft.days) : today(), tripFirst = () => firstDay(plan.days.length);
// The numbers beside the sliders, which follow a finger at once even while the plan waits.
function prefLabels(prefs) {
  const mix = t('mixValue', { p: 100 - prefs.mixPct, c: prefs.mixPct });
  showDay($('planDate'), prefs.startDate, planFirst());
  $('planDateNote').hidden = !!prefs.startDate;
  for (const el of $('planMore').querySelectorAll('[data-pref]')) el[el.type === 'checkbox' ? 'checked' : 'value'] = prefs[el.dataset.pref];
  for (const [id, text] of [['planIdealOut', hoursText(prefs.idealHours)], ['planLimitOut', hoursText(prefs.limitHours)], ['planMixOut', mix], ['planSafetyOut', `${prefs.safetyWeight}%`], ['planDepartOut', timeText(prefs.departHour)]]) $(id).textContent = text;
  return mix;
}
// ===================================================================== a number of days
// A box to type in, with a button on either side for one day less or more. A slider from 1 to 365 has less than a pixel for each day.
const DAY_PICKS = [3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 180, 365]; // and the lengths people ask for, one press each
const fitCount = box => { box.style.width = `${Math.max(1, box.value.length) + .1}ch`; }; // so that the number stands in the middle, with its unit beside it
function showCount(id, n, most) {
  const box = $(id), [less, more] = box.closest('.step').querySelectorAll('button');
  if (document.activeElement !== box || (box.value && +box.value !== n)) box.value = n; // an emptied box waits for its first digit
  box.max = most;
  fitCount(box);
  less.ariaDisabled = n <= +box.min;
  more.ariaDisabled = n >= most;
  box.nextElementSibling.textContent = dayUnit(n);
}
function showDays(n) {
  showCount('planDaysBox', n, MOST_DAYS);
  if (!$('planDaysPick').firstChild) $('planDaysPick').innerHTML = DAY_PICKS.map(d => `<button type="button" data-pick="${d}">${d}</button>`).join('');
  for (const b of $('planDaysPick').children) { b.ariaPressed = +b.dataset.pick === n; b.ariaLabel = daysText(+b.dataset.pick); }
}
// One press is one day. Pressed quickly, each press counts for more: 1, 2, 5, 10 and then 30 days, the longer ones in round numbers. A pause
// or the other button begins at one day again.
const QUICK = 300, STRIDES = [[15, 30], [10, 10], [7, 5], [4, 2], [1, 1]]; // milliseconds between presses; from which press on -> days
function strider() {
  let presses = 0, last = 0, way = '';
  return (key, at) => {
    presses = key === way && at - last < QUICK ? presses + 1 : 1;
    [way, last] = [key, at];
    return STRIDES.find(([from]) => presses >= from)[1];
  };
}
const stride = (n, by, d) => by > 0 ? Math.ceil((n + d) / d) * d : Math.floor((n - d) / d) * d;
// `set` shows the number at once and plans after the time given, so that several presses in a row plan once.
function onCount(id, now, set, settle) {
  const box = $(id), ask = (n, wait) => { n = Math.min(+box.max, Math.max(+box.min, Math.round(n))); if (n !== now() || +box.value !== n) set(n, wait); };
  const quick = strider();
  box.closest('.step').addEventListener('click', e => {
    const by = +e.target.closest('[data-step]')?.dataset.step;
    if (by) ask(stride(now(), by, quick(by, e.timeStamp)), QUICK + 50); // no plan in the middle of quick presses
  });
  box.addEventListener('focus', () => box.select());
  box.addEventListener('input', () => { fitCount(box); if (box.value) ask(+box.value, 700); });
  box.addEventListener('change', () => { if (!box.value) { box.value = now(); fitCount(box); } settle(); });
  box.addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (isPhone()) box.blur(); else { settle(); box.select(); } });
}

// ===================================================================== days without driving
// The day at the start for those who fly in is a wish of its own and not counted here.
const offDays = (p, prefs) => p.days.filter(d => d.stay).length - (prefs.originPlay ? 1 : 0);
// At least one day is left to drive. Where the stops are fixed the trip grows by the days off, up to the days its miles are good for.
const restMost = (prefs, days, trip) => days ? Math.max(0, days - (prefs.originPlay ? 2 : 1)) : Math.max(14, trip ? mostDays(tourMiles(trip)) - trip.days.filter(d => !d.stay).length : 0);
// The control stands on the plan screen and among the preferences. `days` is 0 where the stops are fixed rather than the days.
function restLabels(pre, prefs, trip, days, freely) {
  const own = prefs.restDays >= 0, off = trip ? offDays(trip, prefs) : 0;
  press(`#${pre}Who button`, 'rest', own ? 'own' : '-1');
  $(`${pre}Out`).textContent = own || !trip ? '' : daysText(off);
  $(`${pre}Box`).closest('.step').hidden = !own;
  if (own) showCount(`${pre}Box`, prefs.restDays, Math.max(restMost(prefs, days, trip), prefs.restDays));
  $(`${pre}Note`).textContent = own && trip && off !== prefs.restDays ? t('restReal', { days: daysText(off) }) : t(own ? days ? 'restOwnPlan' : 'restOwnHand' : freely ? 'restAutoNote' : 'restAutoLeft');
}
// What a press on the two buttons means: our advice, or a number that begins with the days off the trip has now.
const restPick = (who, prefs, trip) => who === '-1' ? -1 : prefs.restDays >= 0 ? prefs.restDays : trip ? offDays(trip, prefs) : 0;
// Days off are added to a ready-made route, not taken from its stops. One that is already cut short keeps its days.
const tourGrown = (x, trip, origin, end, prefs) => x && trip && x.stops.every(id => trip.route.includes(id)) ? tourDays(easyTour(x, origin, end, prefs)) : 0;
function restChanged() {
  if (ownStays().length) toast(t('toastStaysGone')); // a new number is shared out over all stops, or a press might change nothing
  state.stays = {};
  if (state.planned) state.tripDays = tourGrown(core.tour(state.tour), plan, state.origin, state.end, {}) || state.tripDays;
  hoursChanged();
}

// ===================================================================== whole days at one stop
// A press changes that stop alone: the others keep their days, and the trip gets longer or shorter. It may last as long as its miles are good for.
const ownStays = () => Object.keys(state.stays).filter(id => plan.route.includes(id) && (id !== plan.route[0] || state.originPlay));
const stayRoom = () => mostDays(tourMiles(plan)) - plan.days.length;
const stayStride = strider();
let stayAsked = null; // { id, n, timer }: the number shown while more quick presses may come
function stepStay(b, at) {
  const { stay: id, step } = b.dataset, by = +step || 1, had = plan.days.filter(d => d.stay === id).length, now = stayAsked?.id === id ? stayAsked.n : had;
  if (stayAsked && stayAsked.id !== id) setStay();
  const most = Math.max(had, Math.min(STAY_MOST, had + stayRoom())), n = Math.min(most, Math.max(id === plan.route[0] ? 1 : 0, stride(now, by, stayStride(id + by, at))));
  if (n === now) { if (by > 0 && n < STAY_MOST) toast(capText(tourMiles(plan))); return; }
  clearTimeout(stayAsked?.timer);
  stayAsked = { id, n, timer: setTimeout(setStay, step ? QUICK + 50 : 0) };
  if (step) b.closest('.whole').firstChild.textContent = n ? daysAt(id, n) : daysText(0);
}
function setStay() {
  const { id, n, timer } = stayAsked, first = !plan.days.some(d => d.stay === id);
  clearTimeout(timer);
  stayAsked = null;
  state.stays = { ...state.stays, [id]: n };
  tripChanged();
  const at = plan.days.findIndex(d => d.stay === id);
  if (first && at > 0) bringUp(at, 90, () => followJump(true)); // a new block, in sight with the end of the day before
  $('dayList').querySelector(at < 0 ? `[data-stay="${id}"]` : `[data-stay="${id}"][data-step="1"]`)?.focus({ preventScroll: true });
  toast(t('toastStay', { name: nameOf(POIS[id]), days: daysText(n), all: daysText(plan.days.length) }));
}

// ===================================================================== other routes for the same start and days
// The routes tried for one set of wishes, kept because planning a long trip eight times over takes a moment. A few at a
// time, so the page stays quick to the touch meanwhile.
const waysKnown = new Map(), WAYS_KEPT = 12;
const wishKey = ({ way, avoid, selectedIds, reverse, ...wishes }) => JSON.stringify(wishes);
function findWays(opts, first, box, done) {
  const key = wishKey(opts), known = waysKnown.get(key), job = box.job = (box.job || 0) + 1;
  if (known) return done(known);
  const left = core.waysFor(opts), tried = [];
  const step = () => {
    if (box.job !== job) return;
    if (!tried.length) tried.push([0, first || core.planTrip({ ...opts, way: 0 })]);
    else {
      const way = left.shift(), found = core.planTrip({ ...opts, way, avoid: tried[0][1].stops });
      if (found.route.length > 1 && opts.days <= mostDays(tourMiles(found))) tried.push([way, found]);
    }
    if (left.length) return void setTimeout(step);
    waysKnown.set(key, tried);
    if (waysKnown.size > WAYS_KEPT) waysKnown.delete(waysKnown.keys().next().value);
    done(tried);
  };
  setTimeout(step);
}
const wayName = (plan, opts) => t(`way${Math.round(core.heading(plan, opts.origin, opts.end) / 45) % 8}`);
// A small picture of the route, the start as the larger dot, so the routes can be told apart at a glance.
function wayShape(plan, opts) {
  const home = POIS[opts.origin], k = Math.cos(home.lat * Math.PI / 180);
  const at = id => [(((POIS[id].lon - home.lon + 540) % 360 + 360) % 360 - 180) * k, home.lat - POIS[id].lat];
  const all = plan.route.map(at), lo = [0, 1].map(i => Math.min(...all.map(p => p[i]))), hi = [0, 1].map(i => Math.max(...all.map(p => p[i])));
  const size = 48, pad = 5, by = (size - 2 * pad) / Math.max(hi[0] - lo[0], hi[1] - lo[1], 0.1);
  const put = id => at(id).map((v, i) => (size / 2 + (v - (lo[i] + hi[i]) / 2) * by).toFixed(1));
  const pts = plan.route.map(put), [x, y] = pts[0];
  return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><path d="M${pts.map(p => p.join(' ')).join('L')}"/>${pts.slice(1).map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="1.9"/>`).join('')}<circle class="home" cx="${x}" cy="${y}" r="3.6"/></svg>`;
}
// The three places that tell a route from the others, in the order it reaches them.
function wayPlaces(plan, list, opts) {
  const home = POIS[opts.origin], stops = [...new Set(plan.route)].filter(id => id !== opts.origin && id !== opts.end && !isPort(POIS[id]));
  const others = id => list.filter(([, p]) => p !== plan && p.route.includes(id)).length;
  const best = [...stops].sort((a, b) => others(a) - others(b) || (POIS[a].minor ? 1 : 0) - (POIS[b].minor ? 1 : 0) || core.straightMiles(home, POIS[b]) - core.straightMiles(home, POIS[a])).slice(0, 3);
  return stops.filter(id => best.includes(id)).map(id => nameOf(POIS[id])).join(listSep());
}
// Fills `box` with the routes to choose from, the one for `opts.way` marked. `first` is the trip without a side, if it is known already.
function showWays(box, opts, first, bare) {
  if (!core.waysFor(opts).length) { box.job = (box.job || 0) + 1; box.innerHTML = ''; return; }
  if (!waysKnown.has(wishKey(opts))) {
    if (box.firstElementChild?.matches('ul')) box.setAttribute('aria-busy', 'true'); // the last ones stay, faded, so nothing jumps
    else box.innerHTML = `<p class="hint" role="status">${esc(t('waysLooking'))}</p>`;
  }
  findWays(opts, first, box, tried => {
    const list = core.otherWays(opts, tried, opts.way), title = t('waysTitle', { days: daysText(opts.days), n: list.length });
    box.removeAttribute('aria-busy');
    if (list.length < 2) { box.innerHTML = bare ? `<p class="hint">${esc(t('waysNone'))}</p>` : ''; return; }
    box.innerHTML = `<ul class="ways" aria-label="${esc(title)}">${bare ? '' : `<li class="ways-title"><h3>${esc(title)}</h3></li>`}${list.map(([way, p]) => {
      const sum = key => p.days.reduce((s, d) => s + d[key], 0);
      return `<li><button type="button" data-way="${way}" aria-pressed="${way === (opts.way || 0)}">${wayShape(p, opts)}<b>${esc(wayName(p, opts))}</b><span>${esc(wayPlaces(p, list, opts))}</span>
        <small>${[distText(sum('miles'), opts.origin), t('tourDrive', { h: hoursText(Math.round(sum('driveHours'))) }), t('waysLongest', { h: hoursText(Math.max(...p.days.map(d => d.driveHours))) })].map(x => `<i>${esc(x)}</i>`).join('')}</small></button></li>`;
    }).join('')}</ul>`;
  });
}

const PLAN_PREFS = ['idealHours', 'limitHours', 'restDays', 'mixPct', 'safetyWeight', 'travel', 'startDate', 'departHour', 'originPlay', 'keepCar'];
// The first visit starts here with three questions; everything else waits behind the advanced button.
function openPlan(change = {}, show = true) {
  endTap();
  Object.assign(draft, { origin: state.origin, end: state.end, loop: !state.end, via: '', tour: state.planned && !('origin' in change || 'end' in change) ? state.tour : '', days: Math.min(MOST_DAYS, state.tripDays || (plan.route.length > 1 ? plan.days.length : 5)), radius: state.radius, detour: state.detour, rangeSet: state.rangeSet, way: state.planned && !('origin' in change || 'end' in change) ? state.way : 0, more: false,
    prefs: Object.fromEntries(PLAN_PREFS.map(k => [k, state[k]])), tipped: false, again: false, asked: 0 }, change);
  if (!draft.again) dropPast(draft.prefs);
  if (!show) return;
  renderPlan();
  $('planDialog').showModal();
  $('planTitle').focus();
}
// A new trip begins with the question where it starts, not with the answer of the last one. The trip on the map stays until the new one is taken.
function newPlan(change = {}) {
  openPlan({ origin: '', end: '', loop: true, ...change });
  openPicker('planOrigin');
}
function setDraft(change) {
  $('originDialog').close();
  for (const id of [change.origin, change.end, change.via]) placeAt(id);
  if ('origin' in change && change.origin !== draft.origin) dropPast(draft.prefs);
  Object.assign(draft, { way: 0 }, change);
  if (draft.end === draft.origin) draft.end = '';
  if (draft.via === draft.origin || draft.via === draft.end) draft.via = '';
  const x = core.tour(draft.tour);
  if (x && [draft.origin, draft.end].some(id => id && tourAway(x, id) > FAR_MILES)) draft.tour = ''; // a start in another part of the world is another trip
  if (draft.via && draft.origin) draft.radius = Math.max(draft.radius, roundUp(core.straightMiles(POIS[draft.origin], POIS[draft.via])));
  renderPlan();
  if ($('planDialog').open) $('planDialog').querySelector(`[data-field=${{ tour: 'planTour', origin: 'planOrigin', end: 'planEnd', via: 'planVia' }[Object.keys(change)[0]]}]`)?.focus();
}
function renderTour() {
  const tour = core.tour(draft.tour);
  $('planTour').innerHTML = `<button type="button" class="field" data-field="planTour"><span>${esc(t('tour'))}</span><b>${esc(tour ? tourName(tour) : t('tourPick'))}</b></button>${tour ? tourNote(tour) : ''}`;
}
function renderPlan() {
  const { origin, end, via, loop, days, prefs, first } = draft, tour = core.tour(draft.tour), miles = usesMiles(origin), d = mi => distText(mi, origin);
  press('#planShape button', 'shape', loop ? 'loop' : 'oneway');
  const row = (field, label, id, none) => `<button type="button" class="field${id || none !== 'planPick' ? '' : ' unset'}" data-field="${field}"><span>${esc(t(label))}</span><b>${esc(id ? nameOf(POIS[id]) : t(none))}</b></button>`;
  renderTour();
  $('planPlaces').innerHTML = row('planOrigin', 'originLabel', origin, 'planPick') + row('planEnd', 'endLabel', loop ? '' : end, loop ? 'endLoop' : 'planPick');
  $('planMust').innerHTML = row('planVia', 'planVia', via, 'planAny');
  $('planTitle').textContent = t(first ? 'planWelcome' : draft.again ? 'planAgain' : 'planOpen');
  $('planHello').hidden = $('planLook').hidden = $('planTongue').hidden = !first;
  $('planLang').value = state.lang;

  const start = loop ? draft.radius : draft.detour, ready = origin && (loop || end);
  // Fewer days than the days off asked for leave room for fewer; the number asked for is back with the days.
  const restDays = draft.restDays = tour ? prefs.restDays : Math.min(prefs.restDays, restMost(prefs, days));
  const wishes = { ...tripOpts(), ...prefs, restDays, today: seasonDay(draft.tour), origin, end: loop ? '' : end, via, days, radius: start, widest: draft.rangeSet ? 0 : loop ? WIDEST_LOOP : WIDEST_LINE,
    only: tour?.stops, voyage: !tour && voyageFits(origin) ? voyageOf() : null, way: draft.way, tour: draft.tour };
  const r = draft.result = !ready || !here(ROADS_TOO) ? null : core.planTrip(wishes);
  if (draft.way && r && (r.route.length < 2 || tour || wishes.voyage)) { draft.way = 0; return renderPlan(); } // nothing on that side any more
  // More than a month only once the drive is long enough. A change that shortens it brings the days down with it.
  const total = r ? r.days.reduce((s, x) => s + x.miles, 0) : 0, fitted = !!r && r.route.length > 1 && r.minDays <= days;
  const cap = fitted ? mostDays(total) : MOST_DAYS;
  if (days > cap) { Object.assign(draft, { asked: draft.asked || days, days: cap }); return renderPlan(); }
  showDays(days);
  const cut = days === cap && draft.asked > days, wider = !tour && r?.radius < (loop ? MOST_LOOP : MOST_LINE);
  $('planDaysCut').hidden = !cut;
  $('planDaysCut').textContent = cut ? [t('planCapCut', { asked: daysText(draft.asked), days: daysText(days) }), wider && t('planCapWider', { more: t('planMore') })].filter(Boolean).join(/^(zh|ja)/.test(state.lang) ? '' : ' ') : '';
  $('planSummary').ariaBusy = false;
  $('planDaysCap').textContent = !fitted ? t('planCapRule', { base: daysText(BASE_DAYS), list: DAY_TIERS.slice(0, -1).reverse().map(([mi, most]) => t('planCapTier', { d: d(mi), days: daysText(most) })).join(listSep()) }) : capText(total, origin);
  // The slider moves in round numbers of the unit the traveller reads.
  const range = $('planRadiusSlider'), unit = miles ? 1 : 1.609344, step = miles ? 25 : 50, value = r ? r.radius : start;
  const least = loop ? via && origin ? roundUp(core.straightMiles(POIS[origin], POIS[via])) : 50 : 25, most = loop ? Math.max(MOST_LOOP, least + 500) : MOST_LINE;
  const snap = mi => Math.round(mi * unit / step) * step;
  Object.assign(range, { step, min: snap(least), max: snap(most) });
  range.value = snap(value);
  range.parentNode.hidden = !!tour; // its stops are the route's
  $('planRadiusLabel').textContent = t(loop ? 'planRadius' : 'planDetour');
  $('planRadiusOut').textContent = rangeText(loop, value, origin);

  const mix = prefLabels(prefs), use = !!r && r.route.length > 1 && r.minDays <= days;
  restLabels('planRest', { ...prefs, restDays }, use ? r : null, tour ? 0 : days, !tour);
  // Once, when a first route shows: the hours at the wheel, hotels or an RV, and cities or parks are behind this button.
  const tip = !!r && r.route.length > 1 && !state.moreTip && !draft.more;
  $('planMoreTip').hidden = !tip;
  if (tip) { $('planMoreTip').textContent = t('planMoreTip', { more: t('planMore') }); draft.tipped = true; }
  $('planMoreBtn').setAttribute('aria-expanded', draft.more);
  $('planMore').hidden = !draft.more;
  $('planMoreNow').textContent = t('planMoreNow', { h: hoursText(prefs.idealHours), mix, r: tour ? t('tourOnly') : t(loop ? 'planWithin' : 'planOffLine', { d: d(value) }) }) + (use && offDays(r, prefs) ? ` · ${t('restNow', { days: daysText(offDays(r, prefs)) })}` : '');
  press('#planTravel button', 'travel', prefs.travel);

  const say = html => { $('planSummary').innerHTML = html; };
  const same = use && state.origin === origin && String(r.route) === String(plan.route) && r.days.length === plan.days.length;
  $('planApply').disabled = !use;
  $('planReplaces').hidden = !use || first || plan.route.length < 2;
  $('planReplaces').textContent = t(same ? 'planSame' : 'planReplaces');
  $('planPreview').innerHTML = '';
  $('planLimitNote').hidden = prefs.limitHours <= Math.max(9, prefs.idealHours);
  if (use) showWays($('planWays'), wishes, draft.way ? null : r); else { $('planWays').job = 0; $('planWays').innerHTML = ''; }
  if (!r) return say(ready ? waiting(ROADS_TOO) : esc(t(origin ? 'planPickEnd' : 'planPickStart')));
  if (r.minDays > days) {
    return say(`${esc(t('planLong', { days: daysText(r.minDays) }))} ${r.minDays <= MOST_DAYS ? `<button type="button" class="link" data-days="${r.minDays}">${esc(t('planUseDays', { days: daysText(r.minDays) }))}</button>` : ''}`);
  }
  if (!use) return say(esc(t('planNone')));
  const sum = k => r.days.reduce((s, x) => s + x[k], 0), ids = new Set(r.route.filter(id => !isPort(POIS[id]) || id === origin || id === end));
  say(`<b>${esc(t('planSum', { days: daysText(r.days.length), n: ids.size, h: hoursText(sum('driveHours')), d: d(sum('miles')) }))}</b>`);
  const far = loop && [...ids].map(id => [core.straightMiles(POIS[origin], POIS[id]), id]).sort((a, b) => b[0] - a[0])[0];
  // Days too few for the whole of a ready-made route say how many it takes; the planner has kept the stops that fit best.
  const been = new Set(r.route.flatMap(id => [id, homeOf(id)])), left = tour ? tour.stops.filter(id => !been.has(id)).length : 0, whole = left ? tourDays(wholeTour(tour, origin, loop ? '' : end)) : 0;
  const short = r.days.length < days && !tour, note = left ? t('tourShort', { days: daysText(days), n: tour.stops.length - left, all: tour.stops.length, more: daysText(whole) })
    : tour ? (r.days.length < days ? t('tourFull', { days: daysText(r.days.length) }) : '') : short ? t(draft.rangeSet ? 'planShort' : 'planShortAll', { days: daysText(r.days.length) })
    : r.radius > start ? t('planWidened', { days: daysText(days), d: d(r.radius) }) : '';
  $('planPreview').innerHTML = `${note ? `<p>${esc(note)}${short && draft.rangeSet ? ` <button type="button" class="link" data-auto>${esc(t('planAuto'))}</button>` : ''}${whole > days ? ` <button type="button" class="link" data-days="${whole}">${esc(t('planUseDays', { days: daysText(whole) }))}</button>` : ''}</p>` : ''}
    ${far ? `<p class="hint">${esc(t('planFar', { name: nameOf(POIS[far[1]]), d: d(far[0]) }))}</p>` : ''}
    ${r.voyage ? `<p>${esc(t('crInPlan', { name: cruiseName(voyageTrip(state.voyage)), n: r.voyage.nights }))}</p>` : ''}
    <ol>${r.days.map((x, i) => {
      const run = runAt(r.days, i);
      return run ? `<li data-run="${run}"><b>${esc(runName(i, run))}</b><span>${dayParts(x, run).map(esc).join(` <i>${arrow()}</i> `)}</span></li>` : '';
    }).join('')}</ol>${core.continentOf(POIS[origin]) === 'NA' ? `<p class="hint">${esc(t('planBorder'))}</p>` : ''}`;
}
function applyPlan() {
  if (planTimer) planNow(); // a slider let go of this instant
  if ($('planApply').disabled) return;
  const { origin, end, via, loop, days, radius, detour, rangeSet, result } = draft, before = `${plan.route} ${plan.days.length}`;
  keepRoute();
  if (origin !== state.origin) rememberStart(origin);
  Object.assign(state, FRESH, draft.prefs, { restDays: draft.restDays, origin, end: loop ? '' : end, via, tripDays: days, radius, detour, rangeSet, preset: '', planned: true, way: draft.way, tour: draft.tour, voyage: !draft.tour && voyageFits(origin) ? state.voyage : null });
  takePlan(result);
  $('planDialog').close();
  renderPrefs();
  tripChanged({ fit: true });
  showTab('trip');
  if (isPhone()) openSheet(true); // the new days are what was asked for
  toast(t(before === `${plan.route} ${plan.days.length}` ? 'toastPlanSame' : 'toastPlanned', { days: daysText(plan.days.length) }));
}

function takePlan(r) {
  Object.assign(state, { selected: [state.origin, ...r.stops], reverse: !!r.reverse, group: core.continentOf(POIS[state.origin]), states: [...new Set(r.route.map(id => areaOf(POIS[id])))] });
}
// Stops the planner picked are picked again when a preference changes, for the same number of days.
const wishesNow = () => ({ ...tripOpts({ stays: null }), safetyWeight: state.safetyWeight, mixPct: state.mixPct, via: state.via, radius: state.end ? state.detour : state.radius,
  widest: state.rangeSet ? 0 : state.end ? WIDEST_LINE : WIDEST_LOOP, only: core.tour(state.tour)?.stops, way: state.way });
function repick() {
  const r = core.planTrip(wishesNow());
  if (r.route.length > 1) takePlan(r); // nothing close enough: keep the stops and let the days grow
}
// Another route in place of the planned one, straight onto the map. None of them is lost, so the earlier routes need not keep each.
function chooseWay(way) {
  Object.assign(state, { way, stays: {} }); // the days shown beside it are the ones it gets
  repick();
  tripChanged({ fit: true });
  toast(t('waysChanged', { way: wayName({ stops: tripStops().filter(id => id !== state.origin && id !== state.end) }, state) }));
  waysBox.querySelector(`[data-way="${way}"]`)?.focus();
}
// Longer or shorter days must show on the map. Stops chosen by hand stay, so there the number of days follows the hours.
function hoursChanged() {
  if (state.planned) repick(); else state.tripDays = 0;
  tripChanged();
}
function hoursSettled() {
  fitRoute();
  const sum = k => plan.days.reduce((s, d) => s + d[k], 0);
  toast(t('toastHours', { h: hoursText(state.idealHours), days: daysText(plan.days.length), n: tripStops().length, d: distText(sum('miles')) }));
}

// ===================================================================== recent routes and starting over
// A route is kept when another takes its place. Adding or removing one stop is still the same route.
const KEPT_ROUTES = 20;
const ROUTE_KEYS = ['origin', 'end', 'selected', ...Object.keys(FRESH), 'radius', 'detour', 'rangeSet', ...PLAN_PREFS];
const routeKey = r => [r.origin, r.end, r.tripDays, r.voyage ? `${r.voyage.port}/${r.voyage.trip}/${r.voyage.nights}` : '', ...[...r.selected].sort()].join(' ');
const recentRoutes = () => state.trips.filter(r => routeKey(r) !== routeKey(state)).slice(0, KEPT_ROUTES);
function keepRoute() {
  if (plan.route.length < 2) return;
  const now = { ...Object.fromEntries(ROUTE_KEYS.map(k => [k, state[k]])), days: plan.days.length, stops: tripStops().length, at: Date.now() };
  // one more than is shown, because the route on the map may be among them
  state.trips = [now, ...state.trips.filter(r => routeKey(r) !== routeKey(now))].slice(0, KEPT_ROUTES + 1);
}
function routeNames(r) {
  const away = id => core.straightMiles(POIS[r.origin], POIS[id]);
  const turn = POIS[r.via] ? r.via : r.end ? '' : [...r.selected].sort((a, b) => away(b) - away(a))[0]; // a loop is known by its farthest stop
  return [r.origin, turn, r.end || r.origin].filter(Boolean).map(id => nameOf(POIS[id]));
}
function routeTitle(r) {
  return t('recentRow', { route: routeNames(r).join(` ${arrow()} `), days: daysText(r.days), n: r.stops }) + (r.voyage ? ` · ${t('crMapLabel', { n: r.voyage.nights })}` : '');
}
function renderRecent() {
  const list = recentRoutes(), titles = list.map(routeTitle);
  const when = at => new Intl.DateTimeFormat(locale(), { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
  const twice = s => titles.indexOf(s) !== titles.lastIndexOf(s);
  $('recentSelect').innerHTML = `<option value="">${esc(t('recentRoutes'))}</option>` +
    (titles.map((s, i) => `<option value="${i}">${esc(twice(s) ? `${s} ${when(list[i].at)}` : s)}</option>`).join('') || `<option disabled>${esc(t('recentNone'))}</option>`);
}
function reopenRoute(i) {
  const r = recentRoutes()[i];
  openRoute(r);
  toast(t('toastReopened', { route: routeTitle(r) }));
}
function openRoute(r) {
  keepRoute();
  if (r.origin !== state.origin) rememberStart(r.origin);
  for (const k of ROUTE_KEYS) if (typeof r[k] === typeof DEFAULTS[k]) state[k] = r[k];
  Object.assign(state, { voyage: cleanVoyage(r.voyage), stays: cleanStays(r.stays) }); // routes kept before there were such things have none
  opened = toToday = true;
  Object.assign(state, { preset: '', group: core.continentOf(POIS[r.origin]), states: [...new Set([r.origin, ...r.selected, r.end].filter(Boolean).map(id => areaOf(POIS[id])))] });
  if (state.card) closeCard();
  showTab('trip');
  tripChanged({ fit: true });
}
// Back to a clean map: no stops, filters or map settings. The start, the preferences and the language stay.
function resetMap() {
  const had = plan.route.length > 1, at = POIS[state.origin];
  keepRoute();
  dropPast(state);
  Object.assign(state, FRESH, { selected: at ? [state.origin] : [], end: '', preset: '', group: at ? core.continentOf(at) : state.group, states: [], type: 'all', query: '',
    labelMode: DEFAULTS.labelMode, base: DEFAULTS.base, camps: isRv() });
  $('placeSearch').value = $('findBox').value = '';
  if (state.card) closeCard();
  showTab('trip');
  engine().setBase();
  tripChanged();
  if (at) engine().setView({ lat: at.lat, lon: at.lon, zoom: 6 }); else fitRoute();
  toast(t(had ? 'toastResetKept' : 'toastReset'));
}

// ===================================================================== panel: preferences
function renderPrefs() {
  const set = (id, value, out, text) => { $(id).value = value; $(out).textContent = text; };
  set('idealSlider', state.idealHours, 'idealOut', hoursText(state.idealHours));
  set('limitSlider', state.limitHours, 'limitOut', hoursText(state.limitHours));
  $('hoursEffect').textContent = t(state.planned ? 'hoursPlanned' : 'hoursByHand', { days: daysText(state.tripDays ? state.tripDays + (plan.added || 0) : plan.days.length) });
  restLabels('rest', state, plan.route.length > 1 ? plan : null, state.planned && !state.tour ? state.tripDays : 0, state.planned ? !state.tour : !state.tripDays);
  set('safetySlider', state.safetyWeight, 'safetyOut', `${state.safetyWeight}%`);
  set('mixSlider', state.mixPct, 'mixOut', t('mixValue', { p: 100 - state.mixPct, c: state.mixPct }));
  set('flexSlider', state.flexPct, 'flexOut', `${state.flexPct}%`);
  $(state.originPlay ? 'startTourist' : 'startLocal').checked = true;
  $(isRv() ? 'travelRv' : 'travelCar').checked = true;
  showDay($('startDate'), state.startDate, tripFirst());
  set('departSlider', state.departHour, 'departOut', timeText(state.departHour));
  $('rvSetup').hidden = !isRv();
  $('rvLenLabel').textContent = t(state.rvType === 'trailer' ? 'trailerLength' : 'rvLength');
  set('rvLenSlider', state.rvFt, 'rvLenOut', lengthText(state.rvFt));
  press('#rvType button', 'rv', state.rvType);
  press('#colorMode button', 'color', state.colorMode);
  $('uniQs').checked = state.uniQs;
  $('uniUs').checked = state.uniUs;
  $('cruise').checked = state.cruise;
  $('currency').value = state.currency;
  press('#look button', 'look', state.look);
  press('#hue button', 'hue', state.hue);
  press('#distUnit button', 'dist', usesMiles() ? 'mi' : 'km');
  press('#useUnit button', 'use', useUnit());
}
function press(selector, field, value) {
  document.querySelectorAll(selector).forEach(b => b.setAttribute('aria-pressed', b.dataset[field] === value));
}
function showTab(name) {
  state.tab = name;
  document.querySelectorAll('[data-tab]').forEach(b => {
    const on = b.dataset.tab === name;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    $('pane-' + b.dataset.tab).hidden = !on;
  });
  if (placesDue && name === 'places') renderPlaces();
  bringing++, aim = null;
  document.querySelector('.panes').scrollTop = 0;
  seeToday();
}

// ===================================================================== place card
function socialTags(p) {
  const latin = p.latinName.normalize('NFD').replace(/\bNP\b|\(.*?\)/g, '').replace(/[^A-Za-z0-9]/g, '');
  const zh = toSimplified(p.zh);
  const country = core.countryOf(p);
  let region = p.state;
  if (country !== 'US') {
    try { region = new Intl.DisplayNames(['en'], { type: 'region' }).of(country).replace(/[^A-Za-z]/g, ''); } catch { region = country; }
  }
  const isNationalPark = /國家公園|\bNP\b/.test(p.name);
  return [p.truth.tag || `${zh}实拍`, `${zh}避雷攻略`, `${latin}RoadTrip`,
    latin + (isNationalPark && !/NationalPark$/.test(latin) ? 'NationalPark' : 'Travel'), `${region}RoadTrip`];
}
function socialHtml(tags) {
  const enc = encodeURIComponent, zh = tags[0], en = tags.find(x => /^[A-Za-z0-9_]+$/.test(x)) || tags[0];
  const links = [
    ['xhs', `https://www.xiaohongshu.com/search_result?keyword=${enc(zh)}`, zh],
    ['douyin', `https://www.douyin.com/search/${enc(zh)}`, zh],
    [null, `https://x.com/search?q=${enc('#' + en)}&f=live`, en, 'X'],
    [null, `https://www.instagram.com/explore/tags/${enc(en.toLowerCase())}/`, en, 'Instagram']
  ];
  const rest = tags.filter(x => x !== zh && x !== en);
  const href = x => /^[A-Za-z0-9_]+$/.test(x) ? `https://www.instagram.com/explore/tags/${enc(x.toLowerCase())}/` : `https://www.xiaohongshu.com/search_result?keyword=${enc(x)}`;
  return `<h3>${esc(t('socialTitle'))}</h3>
    <div class="social">${links.map(([k, url, tag, label]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(k ? t(k) : label)}<small>#${esc(tag)}</small></a>`).join('')}</div>
    <div class="tags">${rest.map(x => `<a href="${esc(href(x))}" target="_blank" rel="noopener">#${esc(x)}</a>`).join('')}</div>`;
}
// Many sources are named in Chinese. Who does not read it gets the site's address instead, except Japanese titles in Japanese.
// Some sites open a page only to members; the link says so.
const gate = url => /(^|\.)ioverlander\.com$/.test(new URL(url).hostname) ? ` (${t('needLogin')})` : '';
const pageName = ({ url, title }) => (inChinese() || !/[\u3400-\u9fff]/.test(title) || state.lang === 'ja' && /[\u3040-\u30ff]/.test(title) ? content(title) : new URL(url).host.replace(/^www\./, '')) + gate(url);
// Entries added after the original catalogue carry their sources and the day they were checked.
function sourceHtml(x, dated = 'checkedOn') {
  if (!x.sources?.length) return '';
  const day = intl('DateTimeFormat', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(x.checked));
  const links = x.sources.map(s => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(pageName(s))}</a>` : esc(content(s.title))).join('<i class="sep"></i>');
  return `<small class="src">${esc(t('sources'))}: ${links} (${esc(t(dated, { d: day }))})</small>`;
}
const zoneTip = z => `${esc(t(z.advice ? 'advice' : 'hotels'))}: ${esc(content(z.advice || z.hotels))}`;
function factsHtml(x) {
  return `<h3>${esc(t('hours'))}</h3><p>${esc(content(x.hours))}</p>
    <div class="cut"><h3>${esc(t('cutoff'))}</h3><p>${esc(content(x.cutoff))}</p></div>
    <h3>${esc(t('booking'))}</h3><p>${esc(content(x.reserve))}</p>
    <p><a href="${esc(x.resUrl)}" target="_blank" rel="noopener">${esc(t(x.media ? 'mediaSite' : 'officialSite'))}</a></p>`;
}
// What a foreign licence is worth differs from country to country. East Asia's notes stand in every language in i18n.js, the others with the driving rules.
function licenceOf(code) {
  const n = LICENCE_NOTES[code], own = RULES[code]?.licence;
  return n ? { text: content(n.text[LANG_COL[state.lang]]), link: outLink(n.url, content(n.site)) } : own && { text: content(own.text), link: outLink(own.url, t('details')) + (own.unread ? `<br>${unreadNote(own)}` : '') };
}
// The United States and Canada leave it to their states and provinces: the rule of each one among these stops, by name.
function licenceIn(code, stops) {
  const rules = RULES[code]?.licence?.states || {};
  return [...new Set(stops.map(p => p.state))].filter(s => rules[s]).map(s => ({ name: stateName(s), text: content(rules[s].text), link: outLink(rules[s].url, t('details')) + (rules[s].unread ? `<br>${unreadNote(rules[s])}` : '') }));
}
const licenceList = (code, stops) => licenceIn(code, stops).map(x => `<p><b>${esc(x.name)}</b> ${esc(x.text)} ${x.link}</p>`).join('');
function licenceHtml(p) {
  const code = core.countryAt(p), n = licenceOf(code);
  return n ? `<h3>${esc(t('licence'))}</h3><p>${esc(n.text)}</p><p>${n.link}</p>${licenceList(code, [p])}` : '';
}
// ===================================================================== emergency numbers
// The country's numbers, then whatever the stop's state, province or city adds, and the lines travellers' own countries keep open.
const SOS = DATA.SOS;
const telLink = (tel, show) => `<a href="tel:${esc(tel)}">${esc(show || tel)}</a>`;
// Whose consular line comes first is a guess from the language; all are listed.
const HOME = { 'zh-TW': ['TW', 'HK', 'MO'], 'zh-CN': ['CN', 'HK', 'MO', 'SG', 'MY', 'TW'], en: ['US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'SG'], ko: ['KR'], ja: ['JP'], 'fr-FR': ['FR', 'BE', 'CH', 'CA'], 'es-MX': ['MX', 'ES', 'AR', 'CO'], 'pt-BR': ['PT'], ar: ['AE'] };
// The stop's city and its state or province, each named: US states and Canadian provinces in the app's language, others in Chinese or Latin letters.
function sosFor(p) {
  const code = core.countryAt(p), key = SOS.at[p.id], r = SOS.regions[key], st = key?.startsWith('US-') ? key.slice(3) : key;
  const regionName = r && (STATES[st] ? STATES[st].names[LANG_IDS.indexOf(state.lang)] : state.lang.startsWith('zh') ? content(r.name.zh) : r.name.latin);
  return { code, here: SOS.countries[code], local: [SOS.cities[p.id] && { ...SOS.cities[p.id], label: nameOf(p) }, r && { ...r, label: regionName }].filter(Boolean) };
}
const homeLines = () => { const first = HOME[state.lang] || []; return [...SOS.consular].sort((a, b) => (first.indexOf(a.for) + 1 || 99) - (first.indexOf(b.for) + 1 || 99)); };
// The names of these offices are in Chinese or English; the country in the reader's language tells whose they are.
const homeName = x => /^(zh|en)/.test(state.lang) ? content(x.name) : `${countryName(x.for)} ${content(x.name)}`;
function sosNumbers(e) {
  return [e.all && [e.all, t('sosAllShort')], ...[['police', 'sosPolice'], ['ambulance', 'sosAmbulance'], ['fire', 'sosFire']].filter(([k]) => e[k] && e[k] !== e.all).map(([k, label]) => [e[k], t(label)])].filter(Boolean);
}
function sosHtml(p) {
  const { code, here, local } = sosFor(p), e = RULES[code]?.emergency;
  if (!e) return '';
  const nums = sosNumbers(e), local_ = local.flatMap(x => x.lines || []), known = new Set(local_.map(x => x.tel));
  const lines = [...local_, ...(here?.lines || []).filter(x => !known.has(x.tel))];
  const road = (h, name) => `<p><b>${esc(t('sosRoadIn', { name }))}</b><br>${esc(content(h.how))}<br>${esc(content(h.cost))}</p>`;
  // The names say what each line is for, in Chinese or English; other languages get the kind of line above it.
  const row = x => `<li>${x.kind && !/^(zh|en)/.test(state.lang) ? `<span>${esc(t(`sosKind_${x.kind}`))}</span> ` : ''}<b>${esc(x.for ? homeName(x) : content(x.name))}</b> ${telLink(x.tel, content(x.show || ''))}${x.note ? `<small>${esc(content(x.note))}</small>` : ''}</li>`;
  const cited = [...local, here].filter(Boolean).flatMap(x => [...(x.lines || []), ...(x.highway ? [x.highway, { url: x.highway.url2, title: x.highway.title2 }] : [])]).filter(x => x.url);
  const home = homeLines();
  return `<div class="guide sos"><details data-section="sos"${openSections.has('sos') ? ' open' : ''}><summary>${esc(t('sosTitle'))}<small>${esc(nums.map(([n]) => n).join(' / '))}</small></summary>
    <p class="sos-nums">${nums.map(([n, label]) => `<a href="tel:${esc(n)}"><b>${esc(n)}</b><small>${esc(label)}</small></a>`).join('')}</p>
    ${local.filter(x => x.highway).map(x => road(x.highway, x.label)).join('')}${here?.highway ? road(here.highway, landName(code)) : ''}
    ${lines.length ? `<p><b>${esc(t('sosLines'))}</b></p><ul class="sos-lines">${lines.map(row).join('')}</ul>` : ''}
    ${here?.tips?.length ? `<ul class="lines">${here.tips.map(x => `<li>${esc(content(x))}</li>`).join('')}</ul>` : ''}
    <p class="hint">${esc(t('sosNote'))}</p>${sourceHtml({ checked: SOS.checked, sources: [...new Map(cited.map(x => [x.url, { title: x.title, url: x.url }])).values()] })}
    <details class="home"><summary>${esc(t('sosHome'))}</summary><ul class="sos-lines">${home.map(row).join('')}</ul>${sourceHtml({ checked: SOS.checked, sources: home.map(x => ({ title: x.title, url: x.url })) })}</details>
  </details></div>`;
}
// Which side to drive on: one for the whole country, but for the parts of it named in `sides` (the U.S. Virgin Islands drive on the left).
const sideAt = p => { const c = RULES[core.countryAt(p)]; return c?.sides?.[p.state] || c?.side; };
const sideText = side => t(side === 'L' ? 'sideL' : 'sideR');
// The driving rules of the country, folded away under one line.
function landHtml(p) {
  const code = core.countryAt(p), c = RULES[code];
  return c ? `<div class="guide"><details><summary>${esc(t('drvIn', { name: landName(code) }))}<small>${dots(sideText(sideAt(p)), c.emergency.all || c.emergency.police)}</small></summary>${rulesHtml(code, [p])}</details></div>` : '';
}
const onOsm = () => plan.days.some(d => d.legs.some(l => l.way ? l.way.some(x => x.road && x.miles > 60) : !l.sea && core.roadBetween(l.from, l.to))); // the trip drives on roads whose data need a credit
const OSM = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
// Added places were located with OpenStreetMap, whose licence asks for a credit.
const aiNote = () => inChinese() ? '' : `<p class="hint">${esc(t('englishNote'))}</p>`;
const noteHtml = added => `<p class="hint">${esc(`${t('englishNote')} ${t('refNote')}`.trim())}${added ? `<br>${esc(t('placeData'))} ${OSM}` : ''}</p>`;
const cardHead = (title, sub) => `<header><div><h2 id="cardTitle">${esc(title)}</h2><p class="sub">${sub}</p></div><button type="button" class="x" data-card="close" aria-label="${esc(t('close'))}">×</button></header>`;

// ===================================================================== park guides and campgrounds
const { GUIDES, US_CAMPS } = DATA;
const campsOf = id => GUIDES[id]?.camps?.length ? GUIDES[id].camps : US_CAMPS.parks[id] || [];
// A campsite whose position nobody gives is told by name only. `km` is our own estimate of how far it is from the stop, when that is far.
const placed = c => c.lat !== undefined;
const hasPark = id => id in GUIDES || campsOf(id).length > 0;
// Guide names read "中文名 English name". Other interface languages get the English part.
const guideName = s => state.lang.startsWith('zh') ? content(s) : s.match(new RegExp(`[A-Za-zÀ-ž][^${CJK}]*$`))?.[0] || content(s);
const oneDecimal = n => intl('NumberFormat', { maximumFractionDigits: 1 }).format(n);
// Limits are rounded down, never up: a vehicle has to fit.
function lengthText(ft, m) {
  const metres = m || Math.floor(ft * 3.048) / 10, feet = ft || Math.floor(m / 0.3048);
  return `${oneDecimal(metres)} m (${feet} ft)`;
}
const awayText = w => state.lang.startsWith('zh') ? content(w.distance_text) : `${w.distance_m} m (${Math.round(w.distance_m / 0.9144)} yd)`;
const dayText = d => intl('DateTimeFormat', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d));
const outLink = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(apart(text))}</a>`;
// In mainland China the links open Amap, which expects the shifted positions used on Chinese maps.
const inChina = o => core.isInMainlandChina(o.lat, o.lon);
function amapLink(from, to, mode) {
  const at = o => { const { lat, lng } = core.wgs84ToGcj02(o.lat, o.lon); return `${lng.toFixed(6)},${lat.toFixed(6)}`; };
  return `https://uri.amap.com/navigation?${from ? `from=${at(from)}&` : ''}to=${at(to)}&mode=${mode}`;
}
// an unconfirmed pin must not become a navigation target, so those are searched by name
// Google gives no driving directions in South Korea yet (the press expects it in early 2027), so those links open KakaoMap.
const nearestTo = o => STOPS.reduce((a, p) => { const d = core.straightMiles(o, p); return d < a.d ? { p, d } : a; }, { d: Infinity }).p;
const inKorea = o => o.lat > 33 && o.lat < 38.7 && o.lon > 124.5 && o.lon < 132 && core.countryOf(nearestTo(o)) === 'KR';
const kakaoAt = (o, i = 0) => `${encodeURIComponent((o.name || String(i + 1)).replace(/[,/]/g, ' '))},${o.lat},${o.lon}`;
const directions = o => outLink(!o.approx && inChina(o) ? amapLink(null, o, 'car') : !o.approx && inKorea(o) ? `https://map.kakao.com/link/to/${kakaoAt(o)}` : `https://www.google.com/maps/dir/?api=1&destination=${o.approx ? encodeURIComponent(o.approx) : `${o.lat},${o.lon}`}`, t('directions'));
// Something without a position is looked up by its own name, on the map that knows the country best.
const findLink = (o, id) => outLink({ CN: `https://uri.amap.com/search?keyword=${encodeURIComponent(o.find)}`, KR: `https://map.kakao.com/link/search/${encodeURIComponent(o.find)}` }[core.countryAt(POIS[id])] || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.find)}`, t('mapFind'));
const approxNote = o => o.approx ? `<span class="dim">${esc(t('approx'))}</span>` : '';
const goTo = (o, name) => `<button type="button" class="link" data-go="${o.lat},${o.lon}">${esc(name)}</button>`;

const isRv = () => state.travel === 'rv';
const campLimitFt = c => (state.rvType === 'trailer' && c.trailerMaxFt) || c.rvMaxFt || (c.rvMaxM ? c.rvMaxM / 0.3048 : 0);
// 0 fits, 1 no published limit, 2 does not fit
function campFit(c) {
  if (!c.rv) return 2;
  const limit = campLimitFt(c);
  return !limit ? 1 : state.rvFt <= limit + 0.05 ? 0 : 2;
}
const byFit = camps => isRv() ? [...camps].sort((a, b) => campFit(a) - campFit(b)) : camps;
const unreadNote = o => o.unread ? `<span class="dim">${esc(t('unread'))}</span>` : '';
function campHeadline(c) {
  const limit = campLimitFt(c), own = isRv() && c.rv;
  if (own) return `<b class="fit${campFit(c)}">${esc(limit ? t(campFit(c) ? 'fitNo' : 'fitYes', { n: lengthText(state.rvType === 'trailer' && c.trailerMaxFt || c.rvMaxFt, c.rvMaxM) }) : t('fitUnknown'))}</b>`;
  return `<b class="${c.rv ? '' : 'dim'}">${esc(!c.rv ? t(c.walkIn ? 'walkInCamp' : 'rvNotListed') : limit ? t('rvMax', { n: lengthText(c.rvMaxFt, c.rvMaxM) }) : t('rvNoLimit'))}</b>`;
}
function campHtml(c, id) {
  const today = new Date().toISOString().slice(0, 10);
  const amenity = k => c[k] && (c[k] === 'seasonal' ? `${t(k)} (${t('seasonal')})` : t(k));
  const trailer = !(isRv() && state.rvType === 'trailer') && c.trailerMaxFt && c.trailerMaxFt !== c.rvMaxFt;
  const shut = c.closed?.find(([, end]) => end >= today);
  return `${c.shut ? `<b>${esc(content(c.season))}</b>` : campHeadline(c)}
    <span>${dots(trailer && t('trailerMax', { n: lengthText(c.trailerMaxFt) }), c.sites && t('sites', { n: c.sites }), amenity('hookups') && t('hookups'), amenity('dump'), amenity('water'), amenity('showers'))}</span>
    ${c.price ? `<span>${esc(content(c.price))}</span>` : ''}${c.season && !c.shut ? `<span>${esc(content(c.season))}</span>` : ''}${shut ? `<span>${esc(t(shut[0] === shut[1] ? 'closedDay' : 'closedSpan', { a: dayText(shut[0]), b: dayText(shut[1]) }))}</span>` : ''}
    ${c.reserve ? `<span>${esc(content(c.reserve))}</span>` : !c.bookUrl && (c.reservable || c.firstCome) ? `<span>${esc(t(c.reservable ? 'reservableNoLink' : 'firstCome'))}</span>` : ''}
    ${unreadNote(c)}${approxNote(c)}${placed(c) ? '' : `<span class="dim">${esc(t('noPin'))}</span>`}${c.hearsay ? `<span class="dim">${esc(t('hearsay'))}</span>` : ''}<span class="acts">${[c.bookUrl && !c.shut && outLink(c.bookUrl, t('bookCamp')), c.url && outLink(c.url, t('moreInfo') + gate(c.url)), placed(c) ? directions(c) : findLink(c, id)].filter(Boolean).join('')}</span>`;
}
const viewFacts = v => `<span>${dots(t('reach_' + v.reach) + (v.walk ? ` ${content(v.walk)}` : ''), t('rv_' + v.rv), v.light && t(v.light))}</span>${approxNote(v)}`;
const entranceFacts = e => `<span>${dots(content(e.road), content(e.season))}</span>${e.note ? `<span>${esc(content(e.note))}</span>` : ''}${approxNote(e)}`;

// ---------------------------------------------------------------- roads inside a park: best way in, best drive, what is closed
const ROADS = DATA.PARK_ROADS;
const utcToday = () => Date.parse(today());
// These parks publish their road status as an open map layer and edit it themselves. Read only when someone looks at the park.
const NPS_LAYERS = 'https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/';
const LIVE_ROADS = {
  yose: { layer: 'YOSE_TRANS_Road_Incidents/FeatureServer/0', where: "vehicle_impact='all-lanes-closed'", name: p => (p.road_names || '').replace(/[[\]']/g, ''), note: p => p.description },
  dv: { layer: 'DEVA_Trans_Road_Status_WebsiteView_ln/FeatureServer/0', where: "RoadStatus='Closed'", name: p => p.RoadName, note: p => p.Notes },
  grandteton: { layer: 'GRTE_MajorRoadStatus_(PublicView)/FeatureServer/0', where: 'CurrentStatus>=3', name: p => p.RDNAME, note: p => p.NOTES || p.SEASDESC },
  rainier: { layer: 'MORA_Road_Status_v/FeatureServer/2', where: "Road_Status LIKE 'Closed%'", name: p => p.Name, note: p => p.Comments },
  jt: { layer: 'JOTR_Rd_Closures_2026/FeatureServer/0', where: "RDSTATUS='Closed'", name: p => [p.RDNAME, p.SUFFIX].filter(Boolean).join(' '), note: () => '' },
  denali: { layer: 'DENA_Park_Road_Segments/FeatureServer/0', where: "public_='closed'", name: p => p.name, note: () => '' }
};
const LIVE_MINUTES = 15, LIVE_DAYS = 2; // how long a reading is kept, and how far ahead it still says something
const live = {}; // park id -> { at, edited, roads: [{ name, note, lines }] }, or { at, failed: true }
let roadsVersion = 0;
async function loadLive(id) {
  const src = LIVE_ROADS[id];
  if (!src || live[id] && Date.now() - live[id].at < LIVE_MINUTES * 6e4) return;
  live[id] = { ...live[id], at: Date.now() };
  const get = url => fetch(url, { signal: AbortSignal.timeout(15000) }).then(r => r.json());
  try {
    const url = NPS_LAYERS + src.layer;
    const [info, found] = await Promise.all([get(`${url}?f=json`),
      get(`${url}/query?where=${encodeURIComponent(src.where)}&outFields=*&outSR=4326&geometryPrecision=5&maxAllowableOffset=0.0002&f=geojson`)]);
    const roads = {};
    for (const { properties: p, geometry: g } of found.features) {
      const name = String(src.name(p) || '').trim();
      if (!name || !g) continue;
      const road = roads[name] ||= { name, note: String(src.note(p) || '').trim(), lines: [] };
      (g.type === 'LineString' ? [g.coordinates] : g.coordinates).forEach(l => road.lines.push(l.map(([lon, lat]) => [lat, lon])));
    }
    live[id] = { at: Date.now(), edited: info.editingInfo?.dataLastEditDate || info.editingInfo?.lastEditDate, roads: Object.values(roads) };
  } catch {
    live[id] = { at: Date.now(), failed: true };
  }
  roadsVersion++;
  engine().refreshMicro();
  if (state.card?.id === id) renderCard();
}
// The day to judge a park's roads by: the day the trip gets there, the first day of the trip, or today.
const isAt = (x, id) => x === id || homeOf(x) === id; // a trip to a place in the city is a trip to the city
function parkDay(id) {
  if (!state.startDate) return utcToday();
  const i = plan.days.findIndex(d => d.legs.some(l => isAt(l.to, id) && l.part === l.parts) || isAt(d.legs[0]?.from, id));
  return i < 0 ? Date.parse(state.startDate) : plan.clock.days[i].day;
}
const plainName = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Every road worth naming on that day. A reading from the park itself replaces the usual dates for the roads it covers.
function parkRoads(id, day = parkDay(id)) {
  const now = live[id]?.roads && day - utcToday() <= LIVE_DAYS * 864e5 ? live[id].roads : null;
  const named = new Set();
  const usual = (ROADS.parks[id]?.roads || []).map(r => {
    const span = core.roadSpan(r, day), match = now && r.live ? now.filter(x => r.live.some(n => plainName(x.name).includes(plainName(n)))) : [];
    match.forEach(x => named.add(x));
    return { ...r, span, shut: now && r.live ? match.length > 0 : span.shut, note: match[0]?.note, lines: match.length ? match.flatMap(x => x.lines) : (r.line || []).map(core.decodeLine) };
  });
  const extra = (now || []).filter(x => !named.has(x)).map(x => ({ ...x, kind: 'shut', shut: true, extra: true }));
  return [...usual, ...extra].sort((a, b) => b.shut - a.shut || (a.kind === 'limited') - (b.kind === 'limited'));
}
const roadDay = (ms, year) => intl('DateTimeFormat', { month: 'short', day: 'numeric', year: year ? 'numeric' : undefined, timeZone: 'UTC' }).format(ms);
const roadState = r => `<em class="st ${r.shut ? r.kind : 'open'}">${esc(t(!r.shut ? 'stOpen' : r.kind === 'limited' ? 'stLimited' : 'stShut'))}</em>`;
function roadFacts(r) {
  if (r.extra) return r.note ? `<span lang="en">${esc(r.note)}</span>` : '';
  const s = r.span.allYear ? t('spanAll') : r.span.from ? t(r.guess ? 'spanGuess' : r.fixed ? 'spanFixed' : 'spanUsual', { a: roadDay(r.span.from, r.year), b: roadDay(r.span.to, r.year) }) : '';
  return `${r.stretch ? `<span>${esc(content(r.stretch))}</span>` : ''}${s ? `<span>${esc(r.open ? t('spanOpen') : t(r.kind === 'limited' ? 'whenLimited' : 'whenShut', { s }))}</span>` : ''}
    <span>${esc(content(r.how))}</span>${r.note ? `<span class="dim" lang="en">${esc(r.note)}</span>` : ''}${unreadNote(r)}<span>${outLink(r.url, t('moreInfo'))}</span>`;
}
const midPoint = lines => { const l = [...lines].sort((a, b) => b.length - a.length)[0]; return l?.[l.length >> 1]; };
function roadsHtml(id) {
  const g = ROADS.parks[id];
  if (!g) return '';
  const day = parkDay(id), roads = parkRoads(id, day), spot = (list, name) => list.find(x => x.name === name), park = GUIDES[id];
  const small = roads.filter(r => r.extra).length > 8; // a long list from the park is kept to names
  const row = r => `<li>${midPoint(r.lines) ? goTo({ lat: midPoint(r.lines)[0], lon: midPoint(r.lines)[1] }, r.extra ? r.name : guideName(r.name)) : `<b>${esc(r.extra ? r.name : guideName(r.name))}</b>`} ${roadState(r)}${small && r.extra && !r.note ? '' : roadFacts(r)}</li>`;
  let html = '';
  if (g.gate) html += `<h4>${esc(t('bestGate'))}</h4><p>${goTo(spot(park.entrances, g.gate.name), guideName(g.gate.name))}<br>${esc(content(g.gate.why))}${g.gate.avoid ? `<br>${esc(content(g.gate.avoid))}` : ''}</p><p>${unreadNote(g.gate)} ${outLink(g.gate.url, t('moreInfo'))}</p>`;
  if (g.drive) html += `<h4>${esc(t('bestDrive'))}</h4><p><b>${esc(guideName(g.drive.name))}</b><br>${esc(content(g.drive.note))}</p>
    ${roads.some(r => r.shut && r.kind === 'shut' && r.lines.some(l => g.drive.line.some(d => core.sharesRoad(core.decodeLine(d), l)))) ? `<p class="cut">${esc(t('driveShut'))}</p>` : ''}<ol class="drive">${g.drive.stops.map(n => `<li>${goTo(spot(park.viewpoints, n), guideName(n))}</li>`).join('')}</ol>
    <p>${unreadNote(g.drive)}<button type="button" class="link" data-card="drive">${esc(t('viewDrive'))}</button><i class="sep"></i>${outLink(g.drive.url, t('moreInfo'))}</p>`;
  const l = live[id], recent = day - utcToday() <= LIVE_DAYS * 864e5;
  html += `<h4>${esc(t('roadsOn', { d: roadDay(day) }))}</h4>${state.startDate ? '' : `<p><button type="button" class="link" data-card="date">${esc(t('clockSet'))}</button></p>`}`;
  if (recent && l?.roads) html += `<p class="hint">${outLink(NPS_LAYERS + LIVE_ROADS[id].layer, t('liveRoads', { d: roadDay(l.edited) }))}${l.roads.length ? '' : `<br>${esc(t('liveNone'))}`}</p>`;
  else if (recent && l?.failed) html += `<p class="hint">${esc(t('liveFail'))}</p>`;
  html += roads.length ? `<ul>${roads.map(row).join('')}</ul>` : `<p>${esc(t('noRoads'))}</p>`;
  return section('roads', 0, html);
}
// Lines drawn inside a park at street zooms, from the bottom up: restricted roads, the recommended drive, roads closed that day.
function parkLines(parks) {
  return parks.flatMap(id => {
    const g = ROADS.parks[id];
    if (!g) return [];
    const drive = (g.drive?.line || []).map(l => ({ kind: 'drive', pts: core.decodeLine(l), popup: `<div class="zone-pop"><b>${esc(guideName(g.drive.name))}</b><span>${esc(content(g.drive.note))}</span></div>` }));
    const shut = parkRoads(id).filter(r => r.shut).flatMap(r => r.lines.map(pts => ({ kind: r.kind, pts, popup: roadPopup(r) })));
    return [...shut.filter(l => l.kind === 'limited'), ...drive, ...shut.filter(l => l.kind === 'shut')];
  });
}
// Mountain roads that are shut for part of the year, on a drive: the way taken instead and how much longer it is, that there is none,
// or, on a trip without a date, when the road is shut.
function winterNotes(l, day) {
  if (l.sea || l.part > 1) return [];
  const roads = core.WINTER.roads, more = l.round && listText([l.round.miles >= 3 && distText(l.round.miles, l.from), l.round.hours >= 0.17 && hoursText(l.round.hours)].filter(Boolean));
  const note = (i, key, bad, words) => {
    const r = roads[i], span = core.roadSpan(r, day), s = t('spanFixed', span.allYear ? { a: roadDay(Date.parse(`2027-${r.from}`)), b: roadDay(Date.parse(`2027-${r.to}`)) } : { a: roadDay(span.from), b: roadDay(span.to) });
    // Closed this once, after a flood for instance: until when, and not "usually".
    if (r.year) return { bad, url: r.url, text: t({ tipLeg: 'onceLeg', legRound: 'onceRound', legRoundSame: 'onceRoundSame' }[key], { road: guideName(r.name), b: roadDay(span.allYear ? Date.parse(`${r.year}-${r.to}`) : span.to, true), ...words }) };
    return { bad, url: r.url, text: t(key, { road: guideName(r.name), s, ...words }) };
  };
  if (l.blocked) return l.blocked.map(i => note(i, 'tipLeg', true));
  if (l.round) return l.round.shut.map(i => note(i, more ? 'legRound' : 'legRoundSame', false, { more }));
  return state.startDate ? [] : l.over.filter(i => !roads[i].year).map(i => note(i, 'legSeason'));
}
const shutHtml = list => list.map(x => `<li class="tip${x.bad ? ' bad' : ''}">${esc(x.text)} ${outLink(x.url, t('airSource'))}</li>`).join('');
const listText = names => intl('ListFormat', { type: 'conjunction' }).format(names);
const roadPopup = r => `<div class="zone-pop"><b>${esc(r.extra ? r.name : guideName(r.name))}</b> ${roadState(r)}${roadFacts(r)}</div>`;
// Drawing order and look of those lines. Routes keep to the blue-violet range and red is left to safety zones, so closures are dark with a broken white centre.
const PARK_LINE = {
  drive: [{ color: '#ffffff', weight: 8, opacity: 0.95 }, { color: '#4f46e5', weight: 4.5, opacity: 0.95 }],
  shut: [{ color: '#ffffff', weight: 9, opacity: 0.95 }, { color: '#15181d', weight: 6, opacity: 1 }, { color: '#ffffff', weight: 2, opacity: 1, dash: [7, 8] }],
  limited: [{ color: '#ffffff', weight: 7, opacity: 0.95 }, { color: '#5b6470', weight: 4, opacity: 1 }]
};

const openSections = new Set(['access', 'roads', 'wildlife', ...(state.travel === 'rv' ? ['rules', 'camps'] : [])]);
function section(key, n, html) {
  return `<details data-section="${key}"${openSections.has(key) ? ' open' : ''}><summary>${esc(t(key))}${n ? `<small>${n}</small>` : ''}</summary>${html}</details>`;
}
function parkHtml(id) {
  const g = GUIDES[id], all = campsOf(id), camps = byFit(all);
  if (!hasPark(id)) return '';
  const rows = (list, fn) => `<ul>${list.map(x => `<li>${fn(x)}</li>`).join('')}</ul>`;
  const isPark = !g || !!g.access; // city entries hold only campgrounds and driving rules
  let html = `<div class="row-between"><h3>${esc(t(isPark ? 'guide' : 'rvGuide'))}</h3>${isPark || all.some(placed) ? `<button type="button" class="link" data-card="park">${esc(t(isPark ? 'viewPark' : 'viewCamps'))}</button>` : ''}</div><div class="guide">`;
  if (g?.rules?.length) html += section('rules', g.rules.length, rows(g.rules, r => `<b>${esc(content(r.name))}</b><span>${esc(content(r.note))}</span>${unreadNote(r)}<span>${outLink(r.url, t('moreInfo'))}</span>`));
  if (g?.access) {
    const lines = g.access.note.match(/[^。]+。?/g);
    html += section('access', 0, `<p><b>${esc(t('need_' + g.access.need))}</b></p><ul class="lines">${lines.map(x => `<li>${esc(content(x))}</li>`).join('')}</ul><p>${outLink(g.access.url, t('officialSite'))}<br><small>${esc(t('checkedOn', { d: dayText(g.checked) }))}. ${esc(t('roadsChange'))}</small></p>`);
    html += roadsHtml(id);
    html += section('wildlife', g.wildlife.length, rows(g.wildlife, w => `<b>${esc(content(w.name))}${w.distance_m ? ` <em>${esc(t('keepAway', { d: awayText(w) }))}</em>` : ''}</b><span>${esc(content(w.note))}</span>`));
    if (g.hazards.length) html += section('hazards', g.hazards.length, rows(g.hazards, h => `<b>${esc(content(h.name))}</b><span>${esc(content(h.note))}</span>`));
    html += section('entrances', g.entrances.length, rows(g.entrances, e => goTo(e, guideName(e.name)) + entranceFacts(e)));
    html += section('viewpoints', g.viewpoints.length, rows(g.viewpoints, v => `${goTo(v, guideName(v.name))}<span>${esc(content(v.note))}</span>${viewFacts(v)}`));
  }
  if (camps.length) html += section('camps', camps.length, rows(camps, c => (placed(c) ? goTo(c, guideName(c.name)) : `<b>${esc(guideName(c.name))}</b>`) + campHtml(c, id)) + (US_CAMPS.parks[id] === all ? sourceHtml({ checked: US_CAMPS.checked, sources: [{ title: US_CAMPS.source, url: US_CAMPS.url }] }) + `<p class="hint">${esc(t('campSource'))}</p>` : ''));
  return `${html}</div>${g ? sourceHtml(g) : ''}${g?.access && !POIS[id].estimated && (!DATA.CHECKS.stops[id] || DATA.CHECKS.stops[id].open) ? `<p class="hint">${esc(t('olderData'))}</p>` : ''}`;
}

// ---------------------------------------------------------------- leaving the car outside a city
const { TRANSIT } = DATA;
// Live timetables are left to the map services.
function rideLink(from, to) {
  const at = o => `${o.lat},${o.lon}`;
  const url = inChina(to) ? amapLink(from, to, 'bus') : `https://www.google.com/maps/dir/?api=1${from ? `&origin=${at(from)}` : ''}&destination=${at(to)}&travelmode=transit`;
  return outLink(url, t('rideGo', { site: t(inChina(to) ? 'amap' : 'gmap') }));
}
const lotFacts = (x, id) => `<span>${esc(content(x.ride))}</span>${x.cost ? `<span>${esc(content(x.cost))}</span>` : ''}
  <b class="${x.overnight === true ? '' : 'dim'}">${esc(t(x.overnight === true ? 'lotNight' : x.overnight === false ? 'lotNoNight' : 'lotNightUnknown'))}</b>${x.tall ? `<b>${esc(content(x.tall))}</b>` : ''}${x.near ? `<span class="dim">${esc(t('lotNear'))}</span>` : ''}
  <span class="acts">${directions(x)}${rideLink(x, POIS[id])}${outLink(x.url, t('details'))}</span>`;
// Where cars from elsewhere, or all cars, may not go at some hours or not without a permit. `quiet` ones are told on the card only:
// they hold back few travellers, or nobody could say whether they still apply.
const { LIMITS } = DATA;
// Road works and closures with a last day (`ends`) are no longer told once that day has passed.
const limitOf = (id, on = today()) => { const x = LIMITS.stops[id]; return x && !(x.ends < on) ? x : null; };
// The hours a trip arrives in, when they are limited on that weekday. Holidays and working Saturdays are not known here.
function limitedAt(id, at, day) {
  const x = LIMITS.stops[id], clock = ((at % 24) + 24) % 24, hour = s => +s.slice(0, 2) + s.slice(3) / 60;
  return x.hours && state.startDate && x.days.includes(new Date(day + Math.floor(at / 24) * 864e5).getUTCDay()) && x.hours.find(([a, b]) => clock >= hour(a) && clock < hour(b)) || null;
}
function limitNote(id, at, day) {
  const on = new Date(day + Math.floor(at / 24) * 864e5).toISOString().slice(0, 10), date = on.slice(5), x = limitOf(id, state.startDate ? on : today());
  if (!x || x.quiet || state.startDate && x.season && !x.season.some(([a, b]) => date >= a && date <= b)) return [];
  const now = limitedAt(id, at, day), name = nameOf(POIS[id]);
  return [{ info: !now, limit: true, id, text: now ? t('limitsNow', { name, h: digits(now.join('–')) }) : t('limitsTip', { name }) }];
}
function limitHtml(id) {
  const x = limitOf(id);
  return x ? `<h3>${esc(t('limits'))}</h3><p>${esc(content(x.text))}</p>${x.unread ? `<p class="hint">${esc(t('unread'))}</p>` : ''}${sourceHtml({ checked: x.checked || LIMITS.checked, sources: [{ title: x.title, url: x.url }] })}` : '';
}
// Where to leave the car. Half of China's answers come from drivers and travel sites, which the card says.
// `gone`: the page behind the answer was taken down and no other was found, so its source is a name without a link.
function parkingHtml(id) {
  const { checked, stops } = DATA.PARKING, x = stops[id];
  return x ? `<h3>${esc(t('parkCar'))}</h3><p>${esc(content(x.text))}</p>${x.gone || x.hearsay || x.unread ? `<p class="hint">${esc(t(x.gone ? 'pageGone' : x.hearsay ? 'parkHearsay' : 'unread'))}</p>` : ''}${sourceHtml({ checked: x.checked || checked, sources: [{ title: x.title, url: x.url }] })}` : '';
}
function transitHtml(id) {
  const p = POIS[id], r = TRANSIT.cities[id];
  if (p.type !== 'city') return '';
  if (!r) return `<h3>${esc(t('rideOnly'))}</h3><p>${rideLink(null, p)}</p>`;
  const line = (key, text, url) => text ? `<p class="gap"><b>${esc(t(key))}</b><br>${esc(content(text))}${url ? ` ${outLink(url, t('details'))}` : ''}</p>` : '';
  return `<div class="row-between"><h3>${esc(t('ride'))}</h3><button type="button" class="link" data-card="lots">${esc(t('showPlace'))}</button></div>
    <p>${esc(content(r.verdict))}</p><ul class="lots">${r.park.map(x => `<li>${goTo(x, content(x.name))}${lotFacts(x, id)}</li>`).join('')}</ul>
    ${line('rideTicket', r.ticket, r.ticketUrl)}${line('rideLast', r.last, r.lastUrl)}
    ${r.trips?.length ? `<p class="gap"><b>${esc(t('rideTrips'))}</b></p><ul class="lines">${r.trips.map(x => `<li>${outLink(x.url, sightName({ name: x.to }))} ${esc(content(x.by))}</li>`).join('')}</ul>` : ''}
    ${sourceHtml({ checked: TRANSIT.checked, sources: r.sources })}`;
}

// ---------------------------------------------------------------- public toilets
// data/toilets.json keeps one as [north, east, who and what, hours, name, price]: hundred-thousandths of a degree from the middle of the city, bits as in
// tools/toilets.py, and which of the ways to write the hours. A name, a price or hours may be missing.
const WC_ZOOM = 14, WC_MOST = 160, WC_NEAR = 3; // from how near they are drawn, how many at once, and how many miles from a city one still asks for its toilets
const wcRead = new Map();
function wcOf(id) {
  if (!DATA.TOILETS.cities[id]) return [];
  if (!wcRead.has(id)) {
    const { at: [lat, lon], list } = DATA.TOILETS.cities[id];
    wcRead.set(id, list.map(([y, x, bits, hours, name = '', cost = ''], i) => ({ key: `${id}${i}`, lat: +(lat + y / 1e5).toFixed(5), lon: +(lon + x / 1e5).toFixed(5), name, cost, hours: hours ? DATA.TOILETS.hours[hours - 1] : '',
      who: bits & 3, fee: bits >> 2 & 3, wheel: bits >> 4 & 3, baby: !!(bits & 64), season: !!(bits & 128), later: !!(bits & 256) })));
  }
  return wcRead.get(id);
}
const wcName = w => w.name || t('wc');
// The hours as OpenStreetMap writes them (Mo-Fr 08:00-18:00; Su off) in the words of the reader; nothing for what this does not understand.
const OH = /\b(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|off|closed|sunrise|sunset)\b/g;
function openText(s) {
  if (s === '24/7' || /^(Mo-Su )?00:00-(24:00|23:59)$/.test(s)) return t('wcAllDay');
  if (s === 'trains') return t('wcTrains');
  if (!s || /[^\d\s:;,+-]/.test(s.replace(OH, ''))) return '';
  const day = i => intl('DateTimeFormat', { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + i)), month = i => intl('DateTimeFormat', { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, i, 1));
  const says = x => { const d = 'MoTuWeThFrSaSu'.indexOf(x) / 2, m = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(x) / 3;
    return x.length === 2 && Number.isInteger(d) && d >= 0 ? day(d) : x.length === 3 && Number.isInteger(m) && m >= 0 ? month(m) : t({ PH: 'wcHoliday', off: 'wcShut', closed: 'wcShut', sunrise: 'wcDawn', sunset: 'wcDusk' }[x]); };
  const plain = s.replace(/^Mo-Su (?=[\d:, -]+$)/, ''), out = plain.replace(OH, says).replace(/\s*;\s*/g, semi()).replace(/\s*,\s*/g, listSep()).replace(/\s*-\s*/g, '–');
  return /^[\d:, -]+$/.test(plain) ? t('wcDaily', { h: out }) : out;
}
const wcWho = w => w.who ? t(['', 'wcAny', 'wcBuy', 'wcKey'][w.who]) : '', wcFee = w => w.cost ? `${t('wcPay')} ${w.cost}` : w.fee ? t(['', 'wcFree', 'wcPay'][w.fee]) : '';
const wcBits = w => dots(w.wheel && t(['', 'wcWheel', 'wcPart', 'wcSteps'][w.wheel]), w.baby && t('wcBaby'));
const wcHours = w => dots(openText(w.hours) || t('wcNoHours'), w.later && t('wcLater'), w.season && t('wcSeason'));
// On foot, on the map that knows the country.
const onFoot = o => inChina(o) ? outLink(amapLink(null, o, 'walk'), t('directions')) : inKorea(o) ? directions(o) : outLink(`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${o.lat},${o.lon}`, t('directions'));
const wcPopup = w => `<div class="zone-pop"><b>${esc(wcName(w))}</b>${w.name ? `<span>${esc(t('wc'))}</span>` : ''}<span>${dots(wcWho(w), wcFee(w))}</span><span>${wcHours(w)}</span><span>${wcBits(w)}</span><span class="acts">${onFoot(w)}</span></div>`;
// As far as one walks: feet or metres, and miles or kilometres from half a mile on.
const walkText = (mi, id) => usesMiles(id) ? mi < 0.5 ? unitFmt(Math.max(50, Math.round(mi * 5280 / 50) * 50), 'foot', 0) : unitFmt(mi, 'mile', 1) : mi < 0.6 ? unitFmt(Math.max(10, Math.round(mi * 160.9344) * 10), 'meter', 0) : unitFmt(mi * 1.609344, 'kilometer', 1);
const wcNearMe = id => { const { at: [lat, lon] } = DATA.TOILETS.cities[id] || { at: [0, 0] }; return me.at && core.straightMiles(me.at, { lat, lon }) < 20 ? wcOf(id).map(w => ({ w, d: core.straightMiles(me.at, w) })).filter(x => x.d < WC_NEAR).sort((a, b) => a.d - b.d) : []; };
function wcHtml(id) {
  const all = wcOf(id), n = test => all.filter(test).length, say = (key, k) => k && `${t(key)} ${intl('NumberFormat').format(k)}`;
  if (!all.length) return '';
  const near = wcNearMe(id).slice(0, 3), from = DATA.TOILETS.from[DATA.TOILETS.cities[id].from];
  return `<div class="row-between"><h3>${esc(t('wc'))} ${esc(intl('NumberFormat').format(all.length))}</h3><button type="button" class="link" data-card="wc">${esc(t('showPlace'))}</button></div>
    <p>${dots(say('wcFree', n(w => w.fee === 1)), say('wcPay', n(w => w.fee === 2)), say('wcBuyers', n(w => w.who === 2)), say('wcKeys', n(w => w.who === 3)), say('wcAllDay', n(w => openText(w.hours) === t('wcAllDay'))), say('wcWheel', n(w => w.wheel === 1)))}</p>
    ${near.length ? `<p class="gap"><b>${esc(t('wcNear'))}</b></p><ul class="lines">${near.map(({ w, d }) => `<li>${goTo(w, wcName(w))} ${dots(walkText(d, id), w.who > 1 && t(w.who === 2 ? 'wcBuyers' : 'wcKeys'))} ${onFoot(w)}</li>`).join('')}</ul>` : ''}
    <p class="hint">${esc(t('wcCode'))}<br>${esc(t('wcOld'))}</p>${sourceHtml({ checked: from.day, sources: [from, ...from.terms ? [from.terms] : []] }, 'wcData')}`;
}
// Those on the screen, the ones around its middle first.
function wcInView(center, cities) {
  if (!state.wc || !center || state.zoom < WC_ZOOM) return [];
  const seen = engine().sees(), far = w => Math.hypot(w.lat - center[0], (w.lon - center[1]) * Math.cos(center[0] * Math.PI / 180));
  return cities.flatMap(wcOf).filter(seen).map(w => [far(w), w]).sort((a, b) => a[0] - b[0]).slice(0, WC_MOST).map(x => x[1]);
}
function setWc(on) { state.wc = on; save(); engine().refreshMicro(); }
// To the traveller if they are in the city, else to the toilet closest to the middle of its sights.
function showWc(id) {
  const mine = wcNearMe(id)[0]?.w, [lat, lon] = CITY_ATTRACTIONS[id]?.length ? sightsMiddle(id) : [POIS[id].lat, POIS[id].lon];
  const at = mine || wcOf(id).reduce((a, w) => core.straightMiles({ lat, lon }, w) < core.straightMiles({ lat, lon }, a) ? w : a), zoom = WC_ZOOM + 1, hidden = isPhone() || !state.card ? 0 : cardOver();
  state.wc = true;
  save();
  goToPoint(at.lat, at.lon - hidden / 2 * 360 / (256 * 2 ** zoom), zoom);
  engine().refreshMicro();
}

// ---------------------------------------------------------------- where a car may stay the night
// data/night_stops.json: the rules on rest areas, streets and open land by country, by state or province and by city, and places somebody in charge says a car may
// stay at. `sleep` keeps two things apart: whether people may sleep in it there, or only the car may stand there. Long official lists come short, as
// [north, east, name, state, bits] with what they share told once.
const { NIGHTS } = DATA;
const NIGHT_ZOOM = 7, NIGHT_MOST = 120, NIGHT_NEAR = 50, NIGHT_FAR = 150, NIGHT_SHOWN = 5; // from how near they are drawn, how many at once, how many miles from a stop still counts, or in a search, how many a card shows at first
const NIGHT_TOPICS = ['rest', 'street', 'land'], NIGHT_CAN = { yes: 'nsYes', limited: 'nsLimited', no: 'nsNo', unclear: 'nsUnclear' }, NIGHT_SLEEP = { yes: 'nsSleep', no: 'nsCarOnly', unstated: 'nsUnsaid' };
let nightRead = null;
const nightList = () => nightRead ||= [...NIGHTS.places, ...NIGHTS.lists.flatMap(({ rows, at, ...shared }) => rows.map(([lat, lon, name, region, stop, bits = 0]) => ({ ...shared, lat, lon, name, region, stop, ...(bits & 1 && { toilet: true }), ...(at?.[region] || {}) })))].map((x, i) => ({ ...x, key: i }));
const nightRules = id => { const at = homeOf(id), of = { ...NIGHTS.rules[core.countryAt(POIS[at])], ...NIGHTS.rules[NIGHTS.at[at]] }; const { sleep, park } = NIGHTS.cities[at] || {}; return { ...of, ...(sleep && { citySleep: sleep }), ...(park && { cityPark: park }), ...(sleep && sleep.can !== 'unclear' && !sleep.part && { street: undefined }) }; }; // what the city itself says takes the place of what holds for streets in general
// Those around a stop that are reached without a ferry, the closest first. `also`: the stops on islands for which a car may be left there, at the port.
const nightsNear = id => id ? nightList().map(a => ({ a, d: core.straightMiles(POIS[homeOf(id)], a) })).filter(x => x.d <= NIGHT_NEAR && (x.a.stop === homeOf(id) || x.a.also?.includes(homeOf(id)) || !core.seaLegType(homeOf(id), x.a.stop))).sort((a, b) => a.d - b.d) : [];
const nightSays = a => [a.hours && t('nsHours', { n: a.hours }), a.price && content(a.price), a.toilet && t('nsToilet'), a.open && content(a.open), a.book && t('bookMust')].filter(Boolean);
const nightFacts = (a, d) => `<b class="${a.sleep === 'yes' ? '' : 'dim'}">${esc(t(NIGHT_SLEEP[a.sleep]))}</b><span>${dots(t(`ns_${a.kind}`), d > 1 && t('distAway', { d: distText(d) }), ...nightSays(a))}</span>
  ${a.note ? `<span>${esc(content(a.note))}</span>` : ''}${a.hearsay ? `<span class="dim">${esc(t('hearsayOther'))}</span>` : ''}${a.credit ? `<span class="dim">${outLink(a.licence, a.credit)}</span>` : ''}<span class="acts">${directions(a)}${outLink(a.url, t('details'))}</span>`;
const shortPlace = s => state.lang.startsWith('zh') ? content(s.match(NAME_SPLIT)?.[1] || s) : guideName(s);
// A place in a quarter that asks for care says so: the quarters are boxes.
const careAt = a => Object.values(CITY_MICRO).flatMap(c => c.zones).find(z => z.tier !== 'safe' && [a.lat, a.lon].every((x, i) => { const side = z.coords.map(c => c[i]); return x >= Math.min(...side) && x <= Math.max(...side); }));
const nightPopup = a => { const z = careAt(a); return `<div class="zone-pop"><b>${esc(guideName(a.name))}</b>${nightFacts(a)}${z ? `<span>${score(`${z.score} ${z.grade}`, z.tier)} ${esc(content(z.name))}${/^zh|^ja/.test(state.lang) ? '：' : ': '}${esc(content(z.note))}</span>` : ''}</div>`; };
function nightStopsHtml(id) {
  const rules = nightRules(id), topics = ['citySleep', 'cityPark', ...NIGHT_TOPICS].filter(k => rules[k]), near = nightsNear(id), row = ({ a, d }) => `<li><button type="button" class="link" data-night-at="${a.key}">${esc(guideName(a.name))}</button>${nightFacts(a, d)}</li>`;
  if (!topics.length && !near.length) return '';
  return `<div class="row-between" data-section="nights"><h3>${esc(t('ns'))}</h3>${near.length ? `<button type="button" class="link" data-card="nights">${esc(t('showPlace'))}</button>` : ''}</div>
    ${topics.map(k => `<p class="gap"><b>${esc(t(`ns_on_${POIS[homeOf(id)].type === 'park' ? k.replace('city', 'park') : k}`))}${/^zh|^ja/.test(state.lang) ? '：' : ': '}${esc(t(NIGHT_CAN[rules[k].can]))}</b><br>${esc(content(rules[k].text))}</p>`).join('')}
    ${near.length ? `<ul class="lots sleeps">${near.slice(0, NIGHT_SHOWN).map(row).join('')}</ul>${near.length > NIGHT_SHOWN ? `<details class="tips"><summary>${esc(t('findMore', { n: near.length - NIGHT_SHOWN }))}</summary><ul class="lots sleeps">${near.slice(NIGHT_SHOWN, NIGHT_SHOWN + 25).map(row).join('')}</ul></details>` : ''}` : ''}
    <p class="hint">${esc(t('nsHint'))}</p>${sourceHtml({ checked: NIGHTS.checked, sources: [...new Map(topics.map(k => [rules[k].url, { title: rules[k].title, url: rules[k].url }])).values()] })}`;
}
// Under the night of a day: how many places there are to sleep in the car, and how far the closest is.
function nightsLine(id) {
  const list = nightsNear(id).filter(x => x.a.sleep === 'yes');
  return list.length ? `<button type="button" class="link" data-nights="${homeOf(id)}">${esc(t('nsDayLine', { r: distText(NIGHT_NEAR), n: list.length, d: distText(Math.max(1, list[0].d)) }))}</button>` : '';
}
function nightsInView(center) {
  if (!state.nights || !center || state.zoom < NIGHT_ZOOM) return [];
  const seen = engine().sees(), far = x => Math.hypot(x.lat - center[0], (x.lon - center[1]) * Math.cos(center[0] * Math.PI / 180));
  return nightList().filter(seen).map(x => [far(x), x]).sort((a, b) => a[0] - b[0]).slice(0, NIGHT_MOST).map(x => x[1]);
}
const openNight = a => openSpot({ kind: 'night', id: a.stop, a });
// The card of a stop, at what it says about the night.
function openNights(id) {
  openStopCard(POIS[id]);
  $('card').querySelector('[data-section=nights]')?.scrollIntoView();
}
function seeNights(on) { state.nights = on; save(); engine().refreshMicro(); }
// The stop in the middle, and as much around it as the closest of its places need.
function showNights(id) {
  const some = nightsNear(id).slice(0, NIGHT_SHOWN), far = some.at(-1).d;
  state.nights = true;
  save();
  const p = POIS[homeOf(id)], box = $('stage').getBoundingClientRect(), room = Math.min(box.width - (isPhone() ? 0 : cardOver()), box.height) / 2 - 45;
  const zoom = Math.max(NIGHT_ZOOM, Math.min(13, Math.floor(Math.log2(EARTH_ROUND * Math.cos(p.lat * Math.PI / 180) * room / (256 * Math.max(far, 1) * 1609.344)))));
  if (isPhone()) goToPoint(p.lat, p.lon, zoom); else engine().setView(besideCard(p, zoom), true);
  engine().refreshMicro();
}
// ---------------------------------------------------------------- real places of anime
// data/anime.json: the anime on the left, the place on the right. Of Studio Ghibli the still it offers itself, small and with its line; of all others the
// title and the way to their own site, for they have not given their pictures out. `tie`: the story is set there, or the pictures were drawn from it.
const { ANIME } = DATA;
const ANIME_ZOOM = 7, ANIME_SHOWN = 2;
const workTitle = w => { const x = ANIME.works[w]; return state.lang === 'zh-TW' ? apart(x.zh) : state.lang === 'zh-CN' ? x.cn || toSimplified(x.zh) : apart(x[I18N_FIELD[state.lang]] || x.en); };
const workName = w => { const [a, b] = inChinese() ? ['《', '》'] : state.lang === 'ja' ? ['『', '』'] : state.lang === 'ko' ? ['〈', '〉'] : ['', '']; return `${a}${workTitle(w)}${b}`; };
const workYear = w => inChinese() || state.lang === 'ja' ? `${workName(w)}（${ANIME.works[w].year}）` : `${workName(w)} (${ANIME.works[w].year})`;
const animeName = a => state.lang === 'ja' ? a.ja : guideName(a.name), shortAnime = a => state.lang === 'ja' ? a.ja : shortPlace(a.name);
const animeAt = id => ANIME.places.find(a => a.id === id), animeOf = id => ANIME.places.filter(a => a.stop === id);
// Found by the name of a work in every language, and all of Ghibli's by the name of the studio.
const animeWords = a => [a.ja, ...a.works.flatMap(w => { const x = ANIME.works[w]; return [x.zh, x.cn, bothSimplified(x.zh), x.en, x.ja, x.ko, x.fr, x.es, x.pt, x.by && `${x.by} 吉卜力 スタジオジブリ 지브리 غيبلي`]; })].filter(Boolean);
const openAnime = a => openSpot({ kind: 'anime', id: a.stop, a });
const openAnimePhoto = id => showPhoto(animeAt(id).photo, animeAt(id).photo.large, `[data-anime-photo="${id}"]`);
function seeAnime(on) { state.anime = on; save(); engine().refreshMicro(); }
function animeInView(center) {
  if (!state.anime || !center || state.zoom < ANIME_ZOOM) return [];
  return ANIME.places.filter(engine().sees());
}
function animePair(a) {
  const w = a.works[0], x = ANIME.works[w], p = a.photo, side = (cls, top, name, told) => `<figure class="side ${cls}">${top}<figcaption><b>${esc(t(name))}</b> ${told}</figcaption></figure>`;
  const link = (body, cls) => `<a class="${cls}" href="${esc(x.url)}" target="_blank" rel="noopener">${body}</a>`;
  const left = a.still ? side('drawn', link(`<img src="anime/${a.id}-a.webp?v=${a.still}" width="640" height="346" loading="lazy" decoding="async" alt="${esc(`${workName(w)} ${t('anStill')}`)}">`, 'frame'), 'anDrawn', [esc(x.by), outLink(x.url, t('anStill'))].join('<i class="sep"></i>'))
    : x.url && side('drawn', link(`<b>${esc(workName(w))}</b><small>${esc(t('anSite'))}</small>`, 'frame title'), 'anDrawn', esc(x.ja === workTitle(w) ? '' : x.ja));
  const terms = p && DATA.PHOTO_TERMS[p.terms];
  return !left && !p ? '' : `<div class="pair">${left || ''}${p ? side('real', `<button type="button" class="frame" data-anime-photo="${a.id}" aria-label="${esc(t('photoOpen', { what: content(p.caption) }))}"><img src="anime/${a.id}.webp?v=${p.v}" width="640" height="346" loading="lazy" decoding="async" alt=""></button>`, 'anReal',
    [esc(p.title ? p.by : content(p.by)), terms.url && outLink(terms.url, terms.name), outLink(p.page, new URL(p.page).host.replace(/^www\./, ''))].filter(Boolean).join('<i class="sep"></i>')) : ''}</div>`;
}
const animeTold = a => `${animePair(a)}<p>${esc(content(a.text))}${a.area ? ` ${esc(t('anArea'))}` : ''}</p>`, animeWorks = a => a.works.map(workYear).join(listSep());
const animeSources = a => sourceHtml({ checked: ANIME.checked, sources: a.sources });
const animePopup = a => `<div class="zone-pop scene"><b>${esc(animeName(a))}</b><span class="works">${dots(animeWorks(a), t(a.tie === 'setting' ? 'anSetting' : 'anModel'))}</span>${animeTold(a)}<span class="acts">${directions(a)}<button type="button" class="link" data-inside="${a.stop}">${esc(nameOf(POIS[a.stop]))}</button></span>${animeSources(a)}</div>`;
function animeHtml(id) {
  const all = animeOf(id);
  if (!all.length) return '';
  const row = a => `<li><p><b>${esc(animeWorks(a))}</b><i class="sep"></i><small>${esc(t(a.tie === 'setting' ? 'anSetting' : 'anModel'))}</small><br><button type="button" class="link" data-anime="${a.id}">${esc(animeName(a))}</button></p>${animeTold(a)}${animeSources(a)}</li>`, rest = all.slice(ANIME_SHOWN);
  return `<section class="anime"><h3>${esc(t('an'))}${all.length > 1 ? ` ${all.length}` : ''}</h3><ul>${all.slice(0, ANIME_SHOWN).map(row).join('')}</ul>
    ${rest.length ? `<details data-section="anime"${openSections.has('anime') ? ' open' : ''}><summary>${esc(t('findMore', { n: rest.length }))}</summary><ul>${rest.map(row).join('')}</ul></details>` : ''}<p class="hint">${esc(t('anHint'))}</p></section>`;
}

// ---------------------------------------------------------------- entrance fees and annual passes
const { PASSES } = DATA;
function passHtml(id) {
  const p = PASSES.stops[id];
  if (!p) return '';
  const lines = [p.car && t('feeCar', { n: p.car }), p.person && t('feePerson', { n: p.person }), p.own && t('ownPass', { n: p.own }), p.nonresident && t('feeForeign', { n: p.nonresident })].filter(Boolean);
  const others = (p.passes || []).map(k => PASSES.passes[k]);
  return `<h3>${esc(t('passes'))}</h3>${p.atb ? `<p><b class="atb ${p.atb}">${esc(t('atb_' + p.atb))}</b></p>` : ''}
    ${lines.length ? `<ul class="lines">${lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${p.note ? `<p>${esc(content(p.note))}</p>` : ''}
    ${others.length ? `<ul class="passes">${others.map(o => `<li><b>${outLink(o.url, content(o.name))}</b><span>${esc(content(o.price))}</span><span>${esc(content(o.covers))}</span>${unreadNote(o)}</li>`).join('')}</ul>` : ''}
    ${p.atb === 'yes' ? `<p class="hint">${esc(t('passCovers'))}</p>` : ''}${unreadNote(p)}${sourceHtml({ checked: p.checked || PASSES.checked, sources: [{ title: p.title || t('officialSite'), url: p.url }, ...(p.more || []).map(url => ({ title: new URL(url).hostname.replace(/^www\./, ''), url }))] })}`;
}
// Adds up what one car would pay on this trip, and sets it against the price of the pass.
function passDeal() {
  const seen = new Set(), parks = [...new Set([...order.keys()].map(id => homeOf(id)))].map(id => [id, PASSES.stops[id]]).filter(([id, p]) => {
    if (p?.atb !== 'yes' || !(p.car || p.person) || seen.has(p.park || id)) return false; // Sequoia and Kings Canyon share one fee
    return seen.add(p.park || id);
  }).map(([, p]) => p);
  if (parks.length < 2) return '';
  const people = state.costs.people, sum = parks.reduce((s, p) => s + (p.car || p.person * people), 0), extra = parks.filter(p => p.nonresident).length;
  const { resident, nonresident, year, url } = PASSES.atb;
  const verdict = d => t(d >= 0 ? 'passSaves' : 'passCosts', { n: Math.abs(d) });
  return `<section class="deal"><h2>${esc(t('passDeal'))}</h2><p>${esc(t('passSum', { n: parks.length, s: sum, w: people }))}</p>
    <ul class="lines"><li>${esc(t('passHome', { p: resident, v: verdict(sum - resident) }))}</li><li>${esc(t('passAway', { p: nonresident, v: verdict(sum + extra * 100 * people - nonresident) }))}</li></ul>
    ${extra ? `<p>${esc(t('passForeign', { n: extra, w: people }))}</p>` : ''}<p class="hint">${esc(t('passYear', { y: year }))} ${outLink(url, t('officialSite'))}</p></section>`;
}

// ===================================================================== prices in the traveller's own money
// Card texts keep the price as it was published; the approximate amount is added behind it when a card is drawn.
// Rates come once a day from ExchangeRate-API, asked for only after a currency has been chosen, and are kept for the next visit.
const RATES = 'sjrt01_rates';
let rates = null, ratesAsked = 0, ratesFailed = false;
const readRates = x => x?.rates?.USD === 1 && x.time_last_update_unix > 0 ? { at: x.time_last_update_unix * 1e3, next: x.time_next_update_unix * 1e3 || 0, rates: x.rates } : null;
try { rates = JSON.parse(store.get(RATES)); if (!(rates?.rates?.USD === 1 && rates.at > 0)) rates = null; } catch { /* unreadable rates: ask again */ }
async function loadRates() {
  if (!state.currency || rates && Date.now() < rates.next || Date.now() - ratesAsked < 6e4) return;
  ratesAsked = Date.now();
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(15000) }), fresh = r.ok && readRates(await r.json());
    if (fresh) store.set(RATES, JSON.stringify(rates = fresh));
  } catch { /* offline or refused: the last known rates stay, with their date */ }
  ratesFailed = !rates;
  pricesChanged();
}
// Three figures are as exact as a daily rate deserves. Signs name the country, so that $ is never in doubt.
const moneyFormat = new Map();
function moneyText(n, c = state.currency) {
  if (!moneyFormat.has(c)) moneyFormat.set(c, new Intl.NumberFormat('en', { style: 'currency', currency: c, maximumSignificantDigits: 3 }));
  return moneyFormat.get(c).formatToParts(n).map(p => p.type === 'currency' && p.value === '$' ? 'US$' : p.value).join('');
}
function inOwnMoney({ code, low, high }) {
  const from = rates?.rates[code], to = rates?.rates[state.currency];
  if (!(from > 0 && to > 0) || code === state.currency) return '';
  const a = moneyText(low / from * to), b = moneyText(high / from * to);
  return `≈ ${a === b ? a : `${a}–${b.replace(/^[^\d]+/, '')}`}`;
}
// Adds the amounts to every text inside an element; returns how many prices in other currencies it holds.
function addPrices(root, local) {
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.src, a, button, select') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }), found = [];
  while (texts.nextNode()) {
    const prices = /\d/.test(texts.currentNode.data) ? core.findPrices(texts.currentNode.data, local).filter(x => x.code !== state.currency) : [];
    if (prices.length) found.push([texts.currentNode, prices]);
  }
  for (const [node, prices] of found) {
    for (const p of prices.reverse()) {
      const own = state.currency && inOwnMoney(p);
      if (!own) continue;
      const el = document.createElement('span');
      el.className = 'fx';
      el.textContent = ` ${own}`;
      node.splitText(p.end).before(el);
    }
  }
  return found.length;
}
// The same for the small windows on the map, which are given as text. Their money is that of the nearest stop.
function pricedPopup(html, lat, lon) {
  if (!state.currency || !rates) return html;
  const box = document.createElement('template');
  box.innerHTML = `<div>${html}</div>`;
  addPrices(box.content.firstChild, core.currencyOf(nearestTo({ lat, lon })));
  return box.content.firstChild.innerHTML;
}
let currencyList = '';
function currencyOptions() {
  let names;
  try { names = intl('DisplayNames', { type: 'currency' }); } catch { /* codes alone will do */ }
  return `<option value="">${esc(t('fxOff'))}</option>` + CURRENCIES.map(c => `<option value="${c}">${c} ${esc(names?.of(c) || '')}</option>`).join('');
}
const rateNote = () => !state.currency ? '' : rates
  ? `${esc(t('fxRate', { d: new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(rates.at) }))} <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a>`
  : esc(t(ratesFailed ? 'fxFail' : 'fxWait'));
// A card with foreign prices offers the choice where the prices are.
function cardPrices(body, id) {
  if (!addPrices(body, core.currencyOf(POIS[id]))) return;
  const row = document.createElement('div');
  row.className = 'fx-row';
  row.innerHTML = `<label><span>${esc(t('fxLabel'))}</span><select data-currency>${currencyList}</select></label>${state.currency ? `<p>${rateNote()}</p>` : ''}`;
  row.querySelector('select').value = state.currency;
  const first = body.querySelector(':scope > h3');
  first ? first.before(row) : body.prepend(row);
}
function chooseCurrency(code) {
  state.currency = code;
  save();
  loadRates();
  pricesChanged();
}
function pricesChanged() {
  $('currency').value = state.currency;
  $('currencyNote').innerHTML = rateNote();
  renderTrip();
  renderCard();
}

// ===================================================================== driving rules by country
const RULES = DATA.DRIVING.countries;
const landName = code => code === 'HK' ? nameOf(POIS.hongkong) : code === 'MO' ? nameOf(POIS.macau) : countryName(code);
const landMoney = code => core.currencyOf(code === 'MO' ? POIS.macau : { id: '', state: code === 'US' ? 'US' : `X-${code}` });
const bloodText = n => n ? `${n}% (${+(n * 10).toFixed(2)} g/L)` : t('alcNone');
function sosText(e) {
  if (e.all) return t('sosAll', { n: e.all });
  const by = [['police', 'sosPolice'], ['ambulance', 'sosAmbulance'], ['fire', 'sosFire']].filter(([k]) => e[k]);
  return by.map(([k, label]) => `${t(label)} ${e[k]}`).join(' / ');
}
const tollKind = (c, k) => t(k === 'electronic' && c.toll.kinds.includes('booths') ? 'toll_partly' : `toll_${k}`);
// A charge that is decided or announced but not in force yet. Left out for a trip that ends before it starts.
function tollPlanned(c) {
  const { kind, from } = c.toll.planned || {};
  if (!kind || state.startDate && plan.clock.days.length && plan.clock.days.at(-1).day < Date.parse(from)) return '';
  return t('tollPlanned', { d: dayText(from), what: t(`toll_${kind}`) });
}
const sosShort = c => c.emergency.all || sosText(c.emergency);
// The side of the road for these places; where one of them keeps to the other side, with its name.
function sidesOf(code, at) {
  const mine = at.filter(p => core.countryAt(p) === code), other = [...new Set(mine.filter(p => sideAt(p) !== RULES[code].side).map(p => p.state))];
  const parts = other.map(s => `${stateName(s)}: ${sideText(RULES[code].sides[s])}`);
  return [mine.length && mine.every(p => other.includes(p.state)) ? '' : sideText(RULES[code].side), ...parts].filter(Boolean).join(' / ');
}
// The facts of one country: [label, text, link]. Numbers and kinds read in every language; the longer notes are in Chinese.
function ruleRows(code, at = []) {
  const c = RULES[code], a = c.alcohol, v = c.speed, plus = (x, note) => [x, note && content(note)].filter(Boolean).join(state.lang.startsWith('zh') || state.lang === 'ja' ? '。' : '. ');
  const speeds = [['town', 'spdTown'], ['road', 'spdRoad'], ['motorway', 'spdMotorway']].filter(([k]) => v[k]).map(([k, label]) => `${t(label)} ${v[k]}`).join(' / ');
  return [
    ['warn', c.warn && `${t(`warn_${c.warn.level}`)} (${dayText(c.warn.updated)})`, c.warn && [c.warn.url, 'GOV.UK']],
    ['sos', sosText(c.emergency)],
    ['side', sidesOf(code, at)],
    ['alc', plus(a.limit === null ? t('alcUnknown') : bloodText(a.limit) + (a.novice === null || a.novice === a.limit ? '' : ` / ${t('alcNovice')} ${bloodText(a.novice)}`), a.note)],
    ['spd', plus(speeds && `${speeds} ${v.unit}`, v.note)],
    ['toll', plus([...c.toll.kinds.map(k => tollKind(c, k)), tollPlanned(c)].filter(Boolean).join(' / '), c.toll.text), c.toll.url && [c.toll.url, content(c.toll.site)]],
    ...c.rules.map(x => ['drvFine', content(x.text), [x.url, t('details')]])
  ].filter(([, text]) => text);
}
// What helps on the road there: renting, fuel, parking and so on, folded away under one line.
const TIP_KINDS = ['rent', 'laws', 'nav', 'fuel', 'ev', 'park', 'sleep', 'rv', 'scooter', 'night', 'rain', 'snow', 'mountain', 'altitude', 'animals', 'border', 'busy'];
const tipsOf = code => TIP_KINDS.filter(k => RULES[code].tips?.[k]).map(k => [k, RULES[code].tips[k]]);
function tipsHtml(code) {
  const list = tipsOf(code);
  return list.length ? `<details class="tips"><summary>${esc(t('tips'))}</summary>${list.map(([k, rows]) => `<p><b>${esc(t(`tip_${k}`))}</b></p><ul class="lines">${rows.map(x => `<li>${esc(content(x.text))} ${outLink(x.url, t('details'))}${unreadNote(x)}</li>`).join('')}</ul>`).join('')}</details>` : '';
}
function rulesHtml(code, at) {
  const rows = ruleRows(code, at), one = ([, text, link]) => `${esc(text)}${link ? ` ${outLink(link[0], link[1])}` : ''}`, fines = rows.filter(([k]) => k === 'drvFine'), n = licenceOf(code);
  return rows.filter(([k]) => k !== 'drvFine').map(x => `<p><b>${esc(t(x[0]))}</b><br>${one(x)}</p>`).join('') +
    (fines.length ? `<p><b>${esc(t('drvFine'))}</b></p><ul class="lines">${fines.map(x => `<li>${one(x)}</li>`).join('')}</ul>` : '') +
    (n ? `<p><b>${esc(t('licence'))}</b><br>${esc(n.text)} ${n.link}</p>${licenceList(code, at)}` : '') + tipsHtml(code) +
    sourceHtml({ checked: DATA.DRIVING.checked, sources: RULES[code].sources });
}
// The countries of this trip in driving order, and what changes at every border. A country without a stop is only passed.
let landsOpen = false;
let landsFor = null, landsKnown = null;
function tripLands() {
  if (landsFor === plan) return landsKnown;
  const order = [], borders = new Map(), stops = new Set(plan.route.map(id => core.countryAt(POIS[id])));
  let at = plan.route.length ? core.countryAt(POIS[plan.route[0]]) : '';
  if (at) order.push(at);
  for (const d of plan.days) for (const l of d.legs) {
    if (l.part > 1) continue;
    const to = POIS[l.to];
    if (to && POIS[l.from] && core.countryAt(to) === at && sideAt(POIS[l.from]) !== sideAt(to) && core.countryAt(POIS[l.from]) === at) borders.set(l, [{ code: at, text: t('enters', { name: stateName(to.state), list: sideText(sideAt(to)) }) }]);
    for (const code of core.landsBetween(l.from, l.to)) {
      if (code === at) continue;
      const a = RULES[at], b = RULES[code], first = !order.includes(code);
      if (first) order.push(code);
      const news = b ? [a?.side !== b.side && sideText(b.side), ...(first ? [
        ...['vignette', 'electronic'].filter(k => b.toll.kinds.includes(k)).map(k => tollKind(b, k)),
        tollPlanned(b), b.warn?.level !== 'parts' && b.warn && t(`warn_${b.warn.level}`),
        b.alcohol.limit !== null && (a?.alcohol.limit ?? 1) > b.alcohol.limit && `${t('alc')} ${bloodText(b.alcohol.limit)}`,
        (!a || sosShort(a) !== sosShort(b)) && `${t('sos')} ${sosShort(b)}`
      ] : [])].filter(Boolean) : [];
      if (news.length) borders.set(l, [...(borders.get(l) || []), { code, text: t(stops.has(code) ? 'enters' : 'passesBy', { name: landName(code), list: news.join(state.lang.startsWith('zh') || state.lang === 'ja' ? '、' : ', ') }) }]);
      at = code;
    }
  }
  landsFor = plan;
  return landsKnown = { order: order.filter(code => RULES[code]), borders, stops };
}
function landsHtml() {
  const { order, stops } = tripLands();
  if (!order.length || !here(['common'])) return '';
  const abroad = order.some(code => !stops.has(code));
  // Closed at first, or it would push the first day off the screen. A travel warning is told all the same.
  return `<details id="lands"${landsOpen ? ' open' : ''}><summary>${esc(t('drv'))}<small>${dots(intl('NumberFormat').format(order.length), order.some(code => RULES[code].warn) && t('warn'))}</small></summary><div class="guide">${order.map(code => {
    const c = RULES[code];
    return `<details data-land="${code}"><summary>${esc(landName(code))}<small>${dots(!stops.has(code) && t('onlyPassed'), sideText(c.side), c.emergency.all || c.emergency.police, c.toll.kinds.includes('vignette') && t('tollShort'), c.warn && t('warn'))}</small></summary>${rulesHtml(code, plan.route.map(id => POIS[id]))}</details>`;
  }).join('')}</div><p class="hint">${esc([t('drvNote'), t('drvTap'), abroad && t('drvPassNote'), isRv() && t('drvRv')].filter(Boolean).join(' '))}</p></details>`;
}
function openLand(code) {
  const el = document.querySelector(`#lands [data-land="${code}"]`);
  if (!el) return;
  $('lands').open = el.open = true;
  el.scrollIntoView({ block: 'start' });
  el.querySelector('summary').focus({ preventScroll: true });
}

// ===================================================================== what the trip costs
function cleanCosts(c) {
  const amounts = (o, max) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => /^[\w-]{2,60}$/.test(k) && v > 0 && v <= max));
  return { people: Math.min(9, Math.max(1, Math.round(c?.people) || 2)), usHome: c?.usHome === true, noTolls: c?.noTolls === true, litres: amounts(c?.litres, 99), own: amounts(c?.own, 1e6),
    noBeds: c?.noBeds === true, rooms: Math.min(9, Math.max(0, Math.round(c?.rooms) || 0)), level: [0, 1, 2].includes(c?.level) ? c.level : 1, beds: amounts(c?.beds, 1e8), ferries: amounts(c?.ferries, 1e8),
    diesel: Object.fromEntries(['car', 'motor', 'trailer'].filter(k => typeof c?.diesel?.[k] === 'boolean').map(k => [k, c.diesel[k]])) };
}
const GALLON = 3.785411784, MPG = 235.214583; // litres in a US gallon; miles per gallon = this / litres per 100 km
const vehicle = () => isRv() ? state.rvType : 'car';
const bigRvs = () => ['US', 'CA', 'MX'].includes(core.countryOf(POIS[state.origin])); // North American motorhomes are larger and run on petrol
const USUAL = { car: [8, 8], motor: [24, 12], trailer: [20, 13] }; // litres per 100 km: in North America, elsewhere
const litresUsed = () => state.costs.litres[vehicle()] || USUAL[vehicle()][bigRvs() ? 0 : 1];
const onDiesel = () => state.costs.diesel[vehicle()] ?? (isRv() && !bigRvs());
const inGallons = code => code === 'US'; // what the pumps there show
// Each unit of fuel use, and how it turns into litres per 100 km. The same sum leads back.
const USE_UNITS = { kml: ['km/L', n => 100 / n], l100: ['L/100 km', n => n], mpg: ['mpg (US)', n => MPG / n] };
const useUnit = () => state.useUnit || (usesMiles() ? 'mpg' : /^(zh-TW|ja|ko|es|pt|ar)/.test(state.lang) ? 'kml' : 'l100');
const costsNow = () => core.tripCosts(plan, { people: state.costs.people, usHome: state.costs.usHome, litres: litresUsed(), diesel: onDiesel(), own: state.costs.own, tollRoads: !state.costs.noTolls,
  rv: isRv(), dated: !!state.startDate, clock: plan.clock, ferries: state.costs.ferries, beds: state.costs.noBeds ? null : { rooms: state.costs.rooms, level: state.costs.level, own: state.costs.beds } });
const roomsUsed = () => state.costs.rooms || Math.ceil(state.costs.people / 2);
const inOwn = (n, cur) => state.currency && cur !== state.currency && rates?.rates[cur] > 0 && rates.rates[state.currency] > 0 ? n / rates.rates[cur] * rates.rates[state.currency] : null;
function costText(n, cur) {
  const own = inOwn(n, cur);
  return moneyText(n, cur) + (own === null ? '' : ` ≈ ${moneyText(own)}`);
}
// One amount when everything can be brought to one currency, otherwise one per currency.
function totalOf(sums, share = 1) {
  const list = Object.entries(sums).map(([cur, n]) => [cur, n / share]);
  if (!list.length) return '';
  const own = list.map(([cur, n]) => cur === state.currency ? n : inOwn(n, cur));
  return own.every(x => x !== null) ? moneyText(own.reduce((a, b) => a + b, 0)) : list.map(([cur, n]) => moneyText(n, cur)).join(' + ');
}
const sumOf = list => list.reduce((s, x) => (x.cost && !x.unknown && (s[x.cur] = (s[x.cur] || 0) + x.cost), s), {});
const crossingName = x => content(x.names[LANG_COL[state.lang]]);
// The estimate as sections of rows: { key, sum, rows: [{ name, text, note, url, field }] }. A field is a price the traveller
// can set: { is: 'pump' or 'bed', key, value (what they typed), usual, unit, label }.
// The lowest one-way fares we know for this trip's flights.
function knownFares() {
  const seen = plan.days.flatMap(d => d.legs).filter(l => l.sea === 'flight' && l.part === 1).flatMap(l => crossing(l.from, l.to)).filter(f => lowFare(f.key) && !lowFare(f.key).round);
  return seen.length ? t('hopFares', { list: listText([...new Set(seen.map(f => `${f.from}–${f.to} ${farePrice(lowFare(f.key))}`))]) }) : '';
}
function costParts(c) {
  const area = code => landName(code), stop = id => nameOf(POIS[id]), num = (n, d = 2) => intl('NumberFormat', { maximumFractionDigits: d }).format(n);
  const times = n => n > 1 ? ` × ${n}` : '';
  const fuel = c.fuel.map(f => ({ code: f.code, name: area(f.code), text: f.unknown ? t('costNoPrice') : costText(f.cost, f.cur), cur: f.cur, note: [distText(f.miles), !state.costs.own[f.code] && DATA.COSTS.fuel[f.code]?.asOf && t('costPriceOf', { d: monthText(DATA.COSTS.fuel[f.code].asOf) })].filter(Boolean).join(' · '), url: state.costs.own[f.code] ? '' : DATA.COSTS.fuel[f.code]?.url,
    field: { is: 'pump', key: f.code, value: state.costs.own[f.code] ? +(state.costs.own[f.code] * perUnit(f.code)).toPrecision(4) : '', usual: f.unknown ? '' : +(f.cost / f.litres * perUnit(f.code)).toPrecision(3), unit: priceUnit(f.cur, f.code), label: t('costPump') } }));
  const tolls = c.tolls.map(x => {
    const used = x.passes && [...new Set(x.passes)].sort((a, b) => a - b).map(d => (d >= 365 ? t('costYearPass') : t('costDayPass', { n: d })) + times(x.passes.filter(y => y === d).length));
    return { name: x.crossing ? crossingName(x.crossing) + times(x.times) : area(x.code), text: costText(x.cost, x.cur), note: used ? listText(used) : x.km ? t(x.diesel ? 'costDieselKm' : 'costTollKm', { d: distText(x.km / 1.609344) }) : '', url: x.km ? DATA.COSTS.tolls[x.code].url : '' };
  });
  const beds = c.beds.map(b => ({ name: area(b.code), text: b.unknown ? t('costNoPrice') : costText(b.cost, b.cur), note: [t('costNights', { n: num(b.nights) }), !isRv() && b.many > 1 && t('costRoomsOf', { n: b.many })].filter(Boolean).join(' × '),
    url: DATA.LODGING[isRv() ? 'campLinks' : 'links'][b.code] || '', field: { is: 'bed', key: b.key, value: state.costs.beds[b.key] || '', usual: b.unknown ? '' : +(b.cost / b.nights / b.many).toPrecision(3), unit: `${b.cur}/${t('costANight')}`, label: t(isRv() ? 'costPitch' : 'costRoom') } }));
  const rough = c.beds.filter(b => b.rough).map(b => area(b.code));
  const ships = c.ferries.map(x => { const l = FERRIES.lines[x.line]; return { name: ferryName(x.line) + times(x.times), text: x.unknown ? t('costNoPrice') : costText(x.cost, x.cur), note: state.costs.ferries[x.key] ? '' : ferryFare(l), url: shipLink(l.firms.find(f => f.code === l.by) || l.firms[0]),
    field: { is: 'ferry', key: x.key, value: state.costs.ferries[x.key] || '', usual: x.usual ? +x.usual.toPrecision(4) : '', unit: x.cur, label: t('costOneWay') } }; });
  const paid = c.tickets.filter(x => x.cost), free = c.tickets.filter(x => !x.cost && !x.same && !c.tickets.some(y => y.pass && y.stops.includes(x.id)));
  const tickets = paid.map(x => x.pass
    ? { name: x.pass === 'atb' ? 'America the Beautiful' : 'Parks Canada Discovery Pass', text: costText(x.cost, x.cur), note: t('costPassInstead', { n: num(x.stops.length), s: moneyText(x.instead, x.cur) }) }
    : { name: stop(x.id), text: costText(x.cost, x.cur), note: [x.label && content(x.label), x.days > 1 && t('costDays', { n: x.days })].filter(Boolean).join(' · '), url: x.url });
  const left = [state.costs.noBeds && t(isRv() ? 'costPitches' : 'costBeds'), t('costLeftAlways'), plan.voyage && t('crCostLeft'), c.left.sea && [t('costLeftSea', { n: c.left.sea }), knownFares()].filter(Boolean).join(' '), c.left.toll.length && !state.costs.noTolls && t('costLeftToll', { list: listText(c.left.toll.map(area)) }),
    c.left.fuel.length && t('costLeftFuel', { list: listText(c.left.fuel.map(area)) }), c.left.beds.length && t('costLeftBeds', { list: listText(c.left.beds.map(area)) }), c.left.tickets.length && t('costLeftTickets', { list: listText(c.left.tickets.map(stop)) })].filter(Boolean);
  return { left, free: free.length ? t('costFree', { list: listText(free.map(x => stop(x.id))) }) : '',
    parts: [{ key: isRv() ? 'costPitches' : 'costBeds', sum: totalOf(sumOf(c.beds)), rows: beds, hints: [rough.length && t('costRough', { list: listText(rough) }), t(isRv() ? 'costPitchNote' : 'costBedNote')].filter(Boolean) }, { key: 'costFuel', hints: [t('costPumpNote')], sum: totalOf(sumOf(c.fuel)), rows: fuel }, { key: 'costTolls', sum: totalOf(sumOf(c.tolls)), rows: tolls }, { key: 'ferries', hints: [t('costFerryNote')], sum: totalOf(sumOf(c.ferries)), rows: ships }, { key: 'costTickets', sum: totalOf(sumOf(c.tickets)), rows: tickets }].filter(p => p.rows.length) };
}
const monthText = iso => intl('DateTimeFormat', { year: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 7)));
const perUnit = code => inGallons(code) ? GALLON : 1;
const priceUnit = (cur, code) => `${cur}/${inGallons(code) ? 'gal' : 'L'}`;
const fuelDate = () => DATA.COSTS.checked;
const costNotes = c => [t('costNote', { d: dayText(fuelDate()) }), !state.startDate && c.tickets.length && t('costNoDate'), isRv() && t('drvRv')].filter(Boolean).join(' ');
function costOut(c) {
  const { parts, left, free } = costParts(c), total = totalOf(c.sums), mixed = total.includes(' + ');
  return `${parts.map(p => `<h3>${esc(t(p.key))}<b>${esc(p.sum)}</b></h3><ul class="costs">${p.rows.map(r => `<li><span>${esc(r.name)}${r.note ? `<small>${esc(r.note)}</small>` : ''}${r.url ? `<small>${outLink(r.url, t('sources'))}</small>` : ''}</span>${
      r.field ? `<label class="pump"><input type="number" inputmode="decimal" min="0" step="any" data-price="${r.field.is}" data-key="${r.field.key}" value="${r.field.value}" placeholder="${r.field.usual}" aria-label="${esc(`${r.field.label} ${r.name}`)}">${esc(r.field.unit)}</label>` : ''
    }<b>${esc(r.text)}</b></li>`).join('')}</ul>${p.key === 'costTickets' && free ? `<p class="hint">${esc(free)}</p>` : ''}${(p.hints || []).map(x => `<p class="hint">${esc(x)}</p>`).join('')}`).join('')}
    ${total ? `<p class="total"><span>${esc(t('costTotal'))}<small>${state.costs.people > 1 ? esc(t('costEach', { n: totalOf(c.sums, state.costs.people) })) : ''}</small></span><b>${esc(total)}</b></p>` : ''}
    ${mixed || state.currency ? `<div class="fx-row"><label><span>${esc(t(mixed ? 'costMixed' : 'fxLabel'))}</span><select data-currency>${currencyList}</select></label>${state.currency ? `<p>${rateNote()}</p>` : ''}</div>` : ''}
    <h3>${esc(t('costLeft'))}</h3><ul class="lines">${left.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="hint">${esc(costNotes(c))}</p>`;
}
let costsOpen = false;
function chooseUnit(key, value) {
  const inside = document.activeElement?.closest('#costs');
  state[key] = value;
  save();
  renderSummary();
  renderTrip();
  renderPlaces();
  renderPrefs();
  renderCard();
  if (inside) $('costs')?.querySelector(`[data-unit="${key}"]`).focus({ preventScroll: true });
}
const useShown = () => +USE_UNITS[useUnit()][1](litresUsed()).toFixed(1);
function costsHtml() {
  if (!plan.days.some(d => d.legs.length)) return '';
  const c = costsNow(), us = [...order.keys()].map(id => PASSES.stops[homeOf(id)]).some(x => x?.atb === 'yes' && (x.car || x.person));
  const check = (key, on) => `<label class="choice"><input type="checkbox" data-cost="${key}"${on ? ' checked' : ''}><span>${esc(t(key))}</span></label>`;
  return `<details id="costs"${costsOpen ? ' open' : ''}><summary>${esc(t('cost'))}<small id="costSum">${esc(costHead(c))}</small></summary>
    <div class="cost-form">
      <label class="field-row"><span>${esc(t('costPeople'))}</span><input type="number" inputmode="numeric" min="1" max="9" step="1" data-cost="people" value="${state.costs.people}"></label>
      <label class="field-row"><span>${esc(t('costUse'))}<small>${esc(t('costUseNote'))}</small></span><span class="unit"><input type="number" inputmode="decimal" min="1" max="99" step="any" data-cost="use" value="${useShown()}"><select data-unit="useUnit" aria-label="${esc(t('unitUse'))}">${Object.entries(USE_UNITS).map(([k, [name]]) => `<option value="${k}"${k === useUnit() ? ' selected' : ''}>${name}</option>`).join('')}</select></span></label>
      <label class="field-row"><span>${esc(t('unitDist'))}</span><select data-unit="distUnit">${['km', 'mi'].map(k => `<option value="${k}"${(k === 'mi') === usesMiles() ? ' selected' : ''}>${esc(t(k))}</option>`).join('')}</select></label>
      <div class="segmented" role="group" aria-label="${esc(t('costKind'))}">${['petrol', 'diesel'].map(k => `<button type="button" data-kind="${k}" aria-pressed="${onDiesel() === (k === 'diesel')}">${esc(t(k))}</button>`).join('')}</div>
      ${plan.days.length > 1 ? check(isRv() ? 'costPitches' : 'costBeds', !state.costs.noBeds) + (isRv() ? '' : `<div id="bedForm"${state.costs.noBeds ? ' hidden' : ''}><label class="field-row"><span>${esc(t('costRooms'))}</span><input type="number" inputmode="numeric" min="1" max="9" step="1" data-cost="rooms" value="${state.costs.rooms || ''}" placeholder="${roomsUsed()}"></label>
      <p class="unit-name">${esc(t('costLevel'))}</p><div class="segmented" role="group" aria-label="${esc(t('costLevel'))}">${[0, 1, 2].map(k => `<button type="button" data-level="${k}" aria-pressed="${state.costs.level === k}">${esc(t(`costLevel${k}`))}</button>`).join('')}</div></div>`) : ''}
      ${check('costTollRoads', !state.costs.noTolls)}${us ? check('costUsHome', state.costs.usHome) : ''}
    </div><div id="costOut">${costOut(c)}</div></details>`;
}
const costHead = c => { const x = totalOf(c.sums); return x ? t('costAbout', { n: x }) : ''; };
// The numbers change under the traveller's hands, so the fields themselves are left alone.
function costsChanged() {
  save();
  if (!$('costs')) return;
  const c = costsNow(), { price, key } = document.activeElement?.dataset || {}, currency = document.activeElement?.matches('#costs [data-currency]');
  $('costSum').textContent = costHead(c);
  $('costOut').innerHTML = costOut(c);
  for (const s of $('costs').querySelectorAll('[data-currency]')) s.value = state.currency;
  for (const b of $('costs').querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', onDiesel() === (b.dataset.kind === 'diesel'));
  for (const b of $('costs').querySelectorAll('[data-level]')) b.setAttribute('aria-pressed', state.costs.level === +b.dataset.level);
  for (const el of $('dayList').querySelectorAll('[data-room]')) el.textContent = roomNear(el.dataset.room, +el.dataset.night);
  if ($('bedForm')) { $('bedForm').hidden = state.costs.noBeds; $('bedForm').querySelector('input').placeholder = roomsUsed(); }
  if (price || currency) $('costs').querySelector(price ? `[data-price="${price}"][data-key="${key}"]` : '[data-currency]')?.focus({ preventScroll: true });
}
function costInput(el) {
  const n = +el.value, { price, key, cost } = el.dataset, c = state.costs;
  if (price) { const own = { pump: c.own, bed: c.beds, ferry: c.ferries }[price]; if (n > 0) own[key] = price === 'pump' ? n / perUnit(key) : n; else delete own[key]; }
  else if (cost === 'people') { if (!(n >= 1 && n <= 9)) return; c.people = Math.round(n); }
  else if (cost === 'rooms') c.rooms = n >= 1 && n <= 9 ? Math.round(n) : 0;
  else if (cost === 'costBeds' || cost === 'costPitches') c.noBeds = !el.checked;
  else if (cost === 'use') { if (n > 0) c.litres[vehicle()] = Math.min(99, USE_UNITS[useUnit()][1](n)); else delete c.litres[vehicle()]; }
  else if (cost === 'costTollRoads') c.noTolls = !el.checked;
  else if (cost === 'costUsHome') c.usHome = el.checked;
  else return;
  // Tab moves on after the change is told, so the numbers are drawn once the next field has the cursor.
  setTimeout(costsChanged);
}

// ===================================================================== the trip as text
// One text for three uses: to read without a signal, to send to a companion, and to paste into any AI assistant.
const SITE = 'https://roadtripbutler.com/';
const exporting = { as: 'text', full: true, from: -1 }; // text, gpx or kml; the day its part begins at, or -1 for the whole trip
const thisRoute = () => ({ ...Object.fromEntries(ROUTE_KEYS.map(k => [k, state[k]])), days: plan.days.length, stops: tripStops().length });
// A park is driven to by its recommended gate, not by the point in its middle.
function driveTo(id) {
  const gates = GUIDES[id]?.entrances || [], gate = gates.find(e => e.name === ROADS.parks[id]?.gate?.name) || gates[0];
  return { lat: gate?.lat ?? POIS[id].lat, lon: gate?.lon ?? POIS[id].lon, name: nameOf(POIS[id]) };
}
// Links that open a whole day in a map service. On phones Google takes three stops on the way and Kakao five; Amap gets one leg at a time.
function dayLinks(d) {
  const links = [], chains = [];
  const quay = e => e.port ? { lat: FERRIES.ports[e.port].lat, lon: FERRIES.ports[e.port].lon, name: portName(e.port) } : driveTo(e.id);
  const add = (from, to, late) => { if (chains.at(-1)) chains.at(-1).pts.push(to()); else chains.push({ here: late, pts: [from(), to()] }); };
  for (const l of d.legs) {
    if (l.way) for (const x of l.way) x.road ? x.miles >= 1 && add(() => quay(x.from), () => quay(x.to), x.f0 > 0) : chains.push(null);
    else if (l.sea) chains.push(null);
    else add(() => driveTo(l.from), () => driveTo(l.to), l.part > 1);
  }
  for (const { pts, here } of chains.filter(Boolean)) { // here: already under way, from where the phone is
    const kind = pts.some(inChina) ? 'amap' : pts.some(inKorea) ? 'kakao' : 'google', most = { amap: 1, kakao: 6, google: 4 }[kind];
    for (let i = 0; i < pts.length - 1; i += most) {
      const part = pts.slice(i, i + most + 1), from = here && !i ? null : part[0], to = part.at(-1), at = o => `${o.lat},${o.lon}`;
      const url = kind === 'amap' ? amapLink(from, to, 'car')
        : kind === 'kakao' ? (from ? `https://map.kakao.com/link/by/car/${part.map(kakaoAt).join('/')}` : `https://map.kakao.com/link/to/${kakaoAt(to)}`)
        : `https://www.google.com/maps/dir/?api=1${from ? `&origin=${at(from)}` : ''}&destination=${at(to)}${part.length > 2 ? `&waypoints=${part.slice(1, -1).map(at).join('%7C')}` : ''}&travelmode=driving`;
      const via = from?.name === to.name ? part.slice(1, -1).map(o => o.name) : []; // from the ship to the stop and back to the same quay
      links.push({ url, name: `${from ? `${from.name} ` : ''}${arrow()} ${[...via, to.name].join(` ${arrow()} `)}` });
    }
  }
  return links;
}
const navHtml = d => { const list = dayLinks(d); return list.length ? `<p class="nav"><b>${esc(t('directions'))}</b>${list.map(x => outLink(x.url, x.name)).join('')}</p>` : ''; };
// The route in the address after #, which browsers do not send to the server.
function shareLink() {
  const q = new URLSearchParams({ o: state.origin, s: state.selected.join('.') });
  if (state.end) q.set('e', state.end);
  for (const k of ROUTE_KEYS) if (!['origin', 'end', 'selected', 'voyage', 'stays'].includes(k) && state[k] !== DEFAULTS[k]) q.set(k, state[k]);
  if (ownStays().length) q.set('stays', ownStays().map(id => `${id}-${state.stays[id]}`).join('.'));
  if (state.voyage) q.set('cruise', [state.voyage.port, state.voyage.nights, state.voyage.trip].join('~'));
  return `${/^https?:$/.test(location.protocol) ? location.origin + location.pathname : SITE}#trip?${String(q).replaceAll('%7E', '~')}`;
}
// A chat shows a link with the picture of the page it leads to. A suggested route that was left as it is goes by its own page, which
// has a picture of its own and hands whoever opens it on to the map, see tools/route_pages.mjs.
const PAGE_OF = { 'zh-TW': 'zh-hant', 'zh-CN': 'zh-hans' };
function routeLink() {
  const link = shareLink(), x = core.tour(state.tour), stops = new Set(plan.route);
  if (!x || state.voyage || !/^https:\/\/[^/]+\/#/.test(link) || state.origin !== x.origin || state.end !== x.end || stops.size !== x.stops.length || !x.stops.every(id => stops.has(id))) return link;
  const plain = core.plainTour(x), miles = trip => trip.days.reduce((s, d) => s + d.miles, 0);
  if (plain.days.length !== plan.days.length || Math.abs(miles(plain) / miles(plan) - 1) > .05) return link; // the picture would say something else
  return link.replace('#', `${PAGE_OF[state.lang] || 'en'}/${x.id.replaceAll('_', '-')}#`);
}
// The same trip under a short address, which the site keeps (src/trips.js). It gets only codes, numbers and the date, and one trip always has the same
// address. What it cannot take in, or when it does not answer, goes by the long link, which needs nobody.
const shorts = new Map(), shortKey = () => `${state.lang} ${shareLink()}`; // an address, or the promise of one
const tripUrl = () => { const short = state.shortLink && shorts.get(shortKey()); return typeof short === 'string' ? short : routeLink(); };
function shorten() {
  const key = shortKey();
  if (!state.shortLink || location.protocol !== 'https:' || !plan.route.length) return null;
  if (!shorts.has(key)) shorts.set(key, askShort().then(url => { if (url) shorts.set(key, url); else shorts.delete(key); return url; }));
  return shorts.get(key);
}
const tripDist = () => `${Math.round(tourMiles(plan) * (usesMiles() ? 1 : 1.609344))}${usesMiles() ? 'mi' : 'km'}`;
async function askShort() {
  const legs = plan.days.flatMap(d => d.legs).filter(l => l.part === l.parts);
  let way = plan.route[0], last = way;
  for (const l of legs) { if (l.from !== last) way += `!${l.from}`; way += `${l.sea ? '!' : '.'}${last = l.to}`; }
  const body = { trip: shareLink().split('#trip?')[1], way, lang: state.lang, days: plan.days.length, dist: tripDist(), tour: /\/#/.test(routeLink()) ? '' : state.tour };
  try {
    const r = await fetch('/api/trip', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) }), { id } = r.ok ? await r.json() : {};
    return SHORT_ID.test(id) ? `${location.origin}/t/${id}` : '';
  } catch { return ''; }
}
const SHORT_ID = /^[2-9A-HJ-NP-Za-km-z]{8,12}$/;
// Limits of the sliders: a link is written by anyone.
const SHARED_LIMITS = { tripDays: [0, MOST_DAYS], radius: [50, 3000], detour: [25, 2000], idealHours: [3, 10], limitHours: [4, 14], mixPct: [0, 100], safetyWeight: [0, 100], departHour: [5, 12], way: [0, 360], restDays: [-1, MOST_DAYS] };
function readShared(hash) {
  if (!hash.startsWith('#trip?')) return null;
  const q = new URLSearchParams(hash.slice(6)), known = id => !!placeAt(id), r = {};
  if (!known(q.get('o'))) return null;
  for (const k of ROUTE_KEYS) {
    const v = q.get(k), d = DEFAULTS[k];
    r[k] = d;
    if (v === null) continue;
    if (typeof d === 'boolean') r[k] = v === 'true';
    else if (typeof d === 'number') { const [lo, hi] = SHARED_LIMITS[k] || [d, d]; r[k] = v !== '' && +v >= lo && +v <= hi ? +v : d; }
  }
  Object.assign(r, { origin: q.get('o'), end: known(q.get('e')) && q.get('e') !== q.get('o') ? q.get('e') : '', selected: [...new Set((q.get('s') || '').split('.').filter(known))],
    via: known(q.get('via')) ? q.get('via') : '', tour: core.tour(q.get('tour')) ? q.get('tour') : '', travel: q.get('travel') === 'rv' ? 'rv' : 'car', startDate: isDay(q.get('startDate')) ? q.get('startDate') : '' });
  r.restDays = Math.round(r.restDays);
  const [port, nights, ...name] = (q.get('cruise') || '').split('~');
  r.voyage = cleanVoyage({ port, nights: +nights, trip: name.join('~') });
  r.stays = cleanStays(Object.fromEntries((q.get('stays') || '').split('.').map(x => x.split('-')).map(([id, n]) => [id, n ? +n : NaN])));
  if (!r.selected.includes(r.origin)) r.selected.unshift(r.origin);
  return r;
}
function openShared() {
  const r = readShared(location.hash), q = new URLSearchParams(location.hash.split('?')[1]), view = q.get('view'), read = VIEWS.includes(view);
  if (!r) return false;
  if (!read) history.replaceState(null, '', location.pathname + location.search); // else it stays while it is read, so that loading the page again shows it again
  state.started = true;
  document.querySelectorAll('dialog[open]').forEach(x => x.close());
  openRoute(r);
  if (SHORT_ID.test(q.get('t'))) shorts.set(shortKey(), `${location.origin}/t/${q.get('t')}`); // it came by one, so it has one
  if (read) openRead(view); else toast(t('toastShared', { route: routeTitle(thisRoute()) }));
  return true;
}

// A page of the site in one language leads here, with a suggested route or without: #go?lang=ja&tour=jp_hokkaido
function openFromPage() {
  if (!location.hash.startsWith('#go?')) return false;
  const q = new URLSearchParams(location.hash.slice(4)), lang = q.get('lang'), tour = core.tour(q.get('tour'));
  history.replaceState(null, '', location.pathname + location.search);
  if (LANG_COL.hasOwnProperty(lang) && lang !== state.lang) { $('langSelect').value = lang; $('langSelect').dispatchEvent(new Event('change')); }
  if (!tour) return false;
  state.started = true;
  document.querySelectorAll('dialog[open]').forEach(x => x.close());
  openPlan({ origin: tour.origin }, false); // taken at once, so nobody sees the questions
  chooseTour(tour.id);
  applyPlan();
  if (isPhone()) openSheet(false); // the map is what the page promised
  return true;
}

// What the text and the map file both tell: amounts also in the traveller's own money, places as numbers to type in, and all there is to know about a stop.
function telling(full) {
  const zh = /^(zh|ja)/.test(state.lang), told = new Set();
  const pair = (k, v) => v ? `${k}${zh ? '：' : ': '}${v}` : '', and = (...x) => x.filter(Boolean).join(zh ? '，' : listSep());
  const place = o => digits(`${(+o.lat).toFixed(4)}, ${(+o.lon).toFixed(4)}`);
  // Prices also in the traveller's own money, as on the cards.
  const inMoney = (s, code) => {
    if (state.currency && rates) for (const p of core.findPrices(s, code).filter(x => x.code !== state.currency).reverse()) { const own = inOwnMoney(p); if (own) s = `${s.slice(0, p.end)} ${own}${s.slice(p.end)}`; }
    return s;
  };
  const say = (text, id) => inMoney(content(text || '').trim(), core.currencyOf(POIS[id]));
  const title = id => { const p = POIS[id], local = p.stop ? latinOwn(p) : p.localName || p.latinName; if (p.stop && local === innerName(p)) return nameOf(p); return local && local !== nameOf(p) ? `${nameOf(p)} (${local})` : nameOf(p); };
  // A place inside a stop: what is known of it, and then once what there is to know about its stop.
  const insideFacts = (p, i) => {
    const a = p.of, home = p.stop, rows = [], first = !told.has(home), row = (k, v) => { const x = pair(k, v); if (x) rows.push(`  - ${x}`); };
    row(t('xpPlace'), place(p));
    if (p.kind === 'zone') row(t('safetyScore'), `${a.score} ${a.grade} ${say(a.note, home)}`);
    if (p.kind === 'zone') row(t(a.advice ? 'advice' : 'hotels'), say(a.advice || a.hotels, home));
    if (full && a?.why) rows.push(`  - ${say(a.why, home)}`);
    if (p.kind === 'sight') {
      row(t('stay'), stayText(DATA.STAYS.sights[a.id]));
      row(t('hours'), say(a.hours, home));
      row(t('cutoff'), say(a.cutoff, home));
      row(t('booking'), a.reserve ? say(a.reserve, home) : a.book && t({ must: 'bookMust', advised: 'bookAdvised', none: 'bookNone' }[a.book]));
      row(t('beforeYouGo'), say(a.note, home));
      row(t('officialSite'), a.resUrl || a.url);
    }
    return [...rows, ...(first ? [`  - ${t('insideOf', { name: title(home) })}`, ...facts(home, i)] : [])];
  };
  // What to know about a stop. In short: where it is, when it is open, and what must be booked.
  const facts = (id, i) => {
    if (told.has(id)) return [];
    told.add(id);
    if (POIS[id].stop) return insideFacts(POIS[id], i);
    const p = POIS[id], g = GUIDES[id], gate = g?.entrances?.length && driveTo(id), fees = PASSES.stops[id], ride = TRANSIT.cities[id], c = CLIMATE[id], day = state.startDate ? plan.clock.days[i].day : parkDay(id), rows = [];
    const row = (k, v) => { const x = pair(k, v); if (x) rows.push(`  - ${x}`); };
    if (p.advisory) row(t(`warn_${p.advisory.level}`), `${say(p.advisory.text, id)} (GOV.UK ${p.advisory.updated})`);
    if (DATA.NOTICES?.[id]) row(t('notice'), say(DATA.NOTICES[id].text, id));
    for (const x of sosFor(p).local) {
      if (x.highway) row(t('sosRoadIn', { name: x.label }), `${say(x.highway.how, id)} ${say(x.highway.cost, id)}`);
      if (x.lines?.length) row(`${t('sosLines')} (${x.label})`, x.lines.map(l => `${content(l.name)} ${digits(content(l.show))}`).join(semi()));
    }
    if (full && (p.summary || p.why)) rows.push(`  - ${say(p.summary || p.why, id)}`);
    row(t('xpPlace'), place(p));
    if (isPort(p)) {
      // where this trip's cruise leaves or comes in, the cruise itself is told on its day
      const port = CRUISE.ports[id], sailing = plan.voyage && [plan.voyage.port, plan.voyage.to].includes(id);
      if (!sailing) row(t('crSeason'), monthsText(port.season));
      if (!sailing) row(t('crTrips'), port.trips.map(x => `${content(x.name)} (${and(nightsText(x.nights), monthsText(x.months))})`).join(semi()));
      if (port.terminals.length > 1) row(t('crTerminals'), port.terminals.map(x => `${guideName(x.name)} (${place(x)})`).join('; '));
      if (port.parking && !(sailing && id === plan.voyage.port && !plan.voyage.to)) row(t('crParking'), say(port.parking.text, id));
      if (full) for (const k of linesFrom(port)) {
        const help = CRUISE.lines[k].emergency.find(e => e.for === 'family');
        if (help) row(`${lineName(k)} ${t('crFor_family')}`, `${digits(help.show)}${help.hours ? ` (${content(help.hours)})` : ''}`);
      }
      row(t('crSchedule'), port.schedule?.url);
      row(t('officialSite'), port.url);
    }
    if (limitOf(id)) row(t('limits'), say(limitOf(id).text, id));
    if (DATA.PARKING.stops[id]) row(t('parkCar'), say(DATA.PARKING.stops[id].text, id));
    { const x = DATA.SEA.stops[id], lines = [...(full ? seaLines(id, new Date(day).getUTCMonth()) : []), x && say(x.text, id), x?.number && pair(content(x.number.what), digits(x.number.tel))].filter(Boolean); if (lines.length) row(t('sea'), lines.join(state.lang.startsWith('zh') ? '；' : '; ')); }
    if (gate) row(t('bestGate'), `${guideName((g.entrances.find(e => e.lat === gate.lat && e.lon === gate.lon) || g.entrances[0]).name)} (${place(gate)})`);
    row(t('hours'), say(p.hours, id));
    row(t('cutoff'), say(p.cutoff, id));
    row(t('booking'), say(p.reserve, id));
    if (fees) row(t('passes'), and(fees.atb && t(`atb_${fees.atb}`), ...[fees.car && t('feeCar', { n: fees.car }), fees.person && t('feePerson', { n: fees.person }), fees.nonresident && t('feeForeign', { n: fees.nonresident })].filter(Boolean).map(x => say(x, id)), !(fees.car || fees.person) && say(fees.note, id)));
    if (g?.access) {
      row(t('wildlife'), g.wildlife.map(w => content(w.name) + (w.distance_m ? ` ${t('keepAway', { d: awayText(w) })}` : '')).join(zh ? '、' : semi()));
      row(t('hazards'), g.hazards.map(h => full ? `${content(h.name)} (${content(h.note)})` : content(h.name)).join(semi()));
    }
    if (ride) row(t('ride'), and(content(ride.park[0].name), place(ride.park[0]), full && say(ride.park[0].ride, id), full && say(ride.park[0].cost, id)));
    if (full) {
      if (p.truth?.fact) row(t('truth'), say(p.truth.fact, id));
      if (p.tour) row(t('uniEnter'), say(p.tour, id));
      const sights = (CITY_ATTRACTIONS[id] || []).slice(0, FIRST_SIGHTS);
      if (sights.length) row(t(isPark(id) ? 'parkSights' : 'attractions'), sights.map(a => `${sightName(a)} (${stayText(DATA.STAYS.sights[a.id])})`).join(semi()));
      const scenes = animeOf(id);
      if (scenes.length) row(t('an'), scenes.map(a => `${animeName(a)} (${a.works.map(workName).join(listSep())}; ${place(a)})`).join(semi()));
      if (CITY_MICRO[id]?.foods?.length) row(t('foods'), CITY_MICRO[id].foods.map(f => content(noEmoji(f.name))).join(semi()));
      if (c) { const m = new Date(day).getUTCMonth(); row(t('weather'), t('wxUsual', { m: intl('DateTimeFormat', { month: 'long', timeZone: 'UTC' }).format(day), hi: degrees(c.hi[m], id), lo: degrees(c.lo[m], id), mm: rtl() ? rainText(c.rain[m], id) : `${c.rain[m]} mm` })); }
    }
    row(t(p.media ? 'mediaSite' : 'officialSite'), p.resUrl || p.url);
    return rows;
  };
  const dayName = i => t('dayN', { n: i + 1 }) + (state.startDate ? ` ${dateText(plan.clock.days[i].day)}` : '');
  return { zh, pair, and, place, inMoney, say, title, facts, dayName };
}

// Of a long trip one part can be taken alone. What to know is then told for that part: where it goes, the countries, and every stop from the beginning.
function tripText(full = true, part = null) {
  const first = part ? part.i : 0, end = part ? part.i + part.n : plan.days.length, inPart = plan.days.slice(first, end);
  const route = part ? [...new Set(inPart.flatMap(d => [d.stay, ...d.legs.flatMap(l => [l.part === 1 && l.from, l.part === l.parts && l.to]), d.cruise?.ashore && d.cruise.to]).filter(Boolean))] : plan.route;
  const out = [], put = (...lines) => out.push(...lines.filter(x => x || x === ''));
  const { zh, pair, and, place, inMoney, say, title, facts, dayName } = telling(full);
  chineseLeft = false;
  // The cruise, told on the day of boarding.
  const voyageLines = (d, i) => {
    const v = plan.voyage, x = voyageTrip(state.voyage), port = CRUISE.ports[v.port];
    return [`${t('crCruiseOf', { name: content(x.name) })} (${t('crAboard', { n: v.nights })})`,
      `  - ${pair(t('crBoard'), title(v.port))}${semi()}${t(d.legs.length ? 'crBoardSame' : 'crBoardEve')}`,
      `  - ${pair(t('crMayCall'), x.calls.map(guideName).join(` ${arrow()} `))}`,
      `  - ${pair(t('crLines'), [...(x.lines || []).map(lineName), ...(x.others || []).map(content)].join(listSep()))}`,
      v.to ? `  - ${t('crNoCar', { name: nameOf(POIS[v.to]) })}` : `  - ${t('crParkWhile')}${zh ? '' : ' '}${port.parking ? `${say(port.parking.text, v.port)} ${port.parking.url}` : content(port.parking_none)}`,
      x.to_note && `  - ${content(x.to_note)}`, x.plan_note && `  - ${content(x.plan_note)}`,
      `  - ${pair(t('sources'), `${pageName(x)} ${x.url}`)}`,
      t('crAshoreAt', { n: i + v.nights + 1, name: title(v.to || v.port) })];
  };
  // Who flies or sails, how often, at what price, and whom to call.
  const crossingLines = l => {
    const say = x => content(x).replace(/。$/, '');
    const ship = (line, from) => {
      const f = FERRIES.lines[line], quay = FERRIES.ports[from], off = seasonOf(f, null);
      return [`  - ${and(`${shipKind(f)} ${ferryName(line, from)}`, sailText(f.min), ferryFare(f), off?.text, vanAsk(f).replace(/[。.]$/, ''))} (${quay.lat}, ${quay.lon})`,
        ...f.firms.map(y => `    - ${and(shipName(y.code), y.often && say(y.often), rawFare(y.fare), FERRIES.firms[y.code].phone)} ${shipLink(y)}`),
        ...(full ? [...f.firms.map(y => FERRIES.firms[y.code].limits && pair(shipName(y.code), say(FERRIES.firms[y.code].limits))), f.limits && pair(t('ferryLimits'), say(f.limits)), f.rental && pair(t('ferryRental'), say(f.rental)), f.border && pair(t('ferryBorder'), say(f.border)), f.note && say(f.note)].filter(Boolean).map(x => `    - ${x}`) : [])];
    };
    if (!l.sea && !l.way) {
      const { on, dry, or } = roadShips(l);
      return [...on.flatMap(x => ship(x.line, x.from)), dry && `  - ${t('ferryDry', { h: hoursText(dry) })}`, ...(or ? [`  - ${t('ferryBeside', { h: hoursText(or.hours) }).replace(/\s*[:：]$/, '')}`, ...ship(or.line, or.from)] : [])].filter(Boolean);
    }
    if (l.way) return l.way.flatMap(x => x.road ? [wayDrive(x, l, l.way.some(y => !y.road))].filter(Boolean).map(y => `  - ${y}`) : ship(x.line, x.from.port))
      .concat(l.way.some(x => !x.road) ? `  - ${t(l.way.every(x => x.road || FERRIES.lines[x.line].car) ? 'hopAsk' : 'hopFoot')}` : []);
    const legs = crossing(l.from, l.to).filter((f, i, all) => l.sea === 'flight' || all.length === 1), rows = [`  - ${t(l.sea === 'flight' ? 'hopCar' : 'hopAsk')}`];
    if (l.sea === 'flight' || full) for (const f of legs) {
      const { airlines, alt } = HOPS.routes[f.key];
      rows.push(`  - ${t('flightLeg')} ${flightName(f)}`);
      for (const x of airlines) {
        const o = firm(x.code);
        rows.push(`    - ${and(flyerName(o), o.banned && say(o.banned), x.flights && say(x.flights), x.min && minutesText(x.min), x.price && fareText(x.price), o.phone && content(o.phone.show))} ${x.url}`);
        if (full && o.bags) rows.push(`      ${pair(t('hopBags'), say(o.bags.what))}`);
      }
      if (full && alt) rows.push(`  - ${pair(t('hopWithCar'), [alt.what, alt.rental].filter(Boolean).map(say).join(semi()))}`);
    }
    return rows;
  };
  const sum = k => inPart.reduce((s, d) => s + d[k], 0);
  put(`RoadTrip Butler | ${routeTitle(thisRoute())}`, part && t('xpPart', { part: part.name, days: daysText(plan.days.length) }), and(distText(sum('miles')), `${Math.round(sum('driveHours'))} ${t('driveUnit')}`, sum('seaHours') && t('seaHours', { h: sum('seaHours').toFixed(1) }), plan.voyage && inPart.some(d => d.cruise) && t('crInPlan', { name: content(voyageTrip(state.voyage).name), n: plan.voyage.nights }), t('leaveAt', { t: timeText(state.departHour) }), isRv() && pair(t('travelRv'), lengthText(state.rvFt))),
    t('xpMade', { d: new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date()) }), t('xpOffline'), pair(t('xpOpen'), shareLink()), t('englishNote'), '{chinese}');
  if (state.currency && rates) put(t('fxRate', { d: new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(rates.at) }) + ' Rates By Exchange Rate API https://www.exchangerate-api.com');
  if (onOsm()) put(`${t('roadData')} © OpenStreetMap contributors https://www.openstreetmap.org/copyright`);
  put('', `== ${t('xpOverview')} ==`);
  inPart.forEach((d, k) => put(`${dayName(first + k)}${zh ? '：' : ': '}${dayParts(d).join(` ${arrow()} `)}`));
  const ports = full && route.length ? portsBy(route, NEAR_PORT) : [];
  if (ports.length) put('', pair(t('crOnTrip', { n: ports.length, d: distText(NEAR_PORT) }), ports.map(({ p }) => `${nameOf(p)} (${portRegions(p)})`).join(semi())));
  const lands = part && new Set([...route.map(id => core.countryAt(POIS[id])), ...inPart.flatMap(d => d.legs.flatMap(l => [core.countryAt(POIS[l.from]), ...core.landsBetween(l.from, l.to)]))]);
  const order = tripLands().order.filter(code => !part || lands.has(code)), stopsIn = part ? new Set(route.map(id => core.countryAt(POIS[id]))) : tripLands().stops;
  if (order.length) put('', `== ${t('drv')} ==`);
  for (const code of order) {
    put(landName(code) + (stopsIn.has(code) ? '' : ` (${t('onlyPassed')})`));
    const rows = ruleRows(code, route.map(id => POIS[id])), fines = rows.filter(([k]) => k === 'drvFine').map(([, text]) => inMoney(text.replace(/。$/, ''), landMoney(code)));
    for (const [k, text, link] of rows) if (k !== 'drvFine' && (full || k !== 'spd')) put(`  - ${pair(t(k), inMoney(text, landMoney(code)))}${link && ['toll', 'warn'].includes(k) ? ` ${link[0]}` : ''}`);
    if (full && fines.length) put(`  - ${pair(t('drvFine'), fines.join(semi()))}`);
    if (full && licenceOf(code)) put(`  - ${pair(t('licence'), inMoney(licenceOf(code).text, landMoney(code)))}`);
    if (full) for (const x of licenceIn(code, route.map(id => POIS[id]))) put(`    - ${pair(x.name, x.text)}`);
    if (full && stopsIn.has(code)) for (const [k, rows] of tipsOf(code)) put(`  - ${pair(t(`tip_${k}`), inMoney(rows.map(x => content(x.text).trim()).join(/^(zh|ja)/.test(state.lang) ? '' : ' '), landMoney(code)))}`);
    const h = SOS.countries[code]?.highway;
    if (h) put(`  - ${pair(t('sosRoad'), inMoney(`${content(h.how)} ${content(h.cost)}`, landMoney(code)))}`);
  }
  if (order.length) put(`${t('sosHome')}${zh ? '：' : ': '}${homeLines().slice(0, Math.min(3, HOME[state.lang].length)).map(x => `${homeName(x)} ${digits(x.show)}`).join(semi())}`);
  if (order.length) put(t('drvNote'), order.some(code => !stopsIn.has(code)) && t('drvPassNote'), isRv() && t('drvRv'));
  plan.days.forEach((d, i) => {
    if (i < first || i >= end) return;
    put('', `== ${dayName(i)} ==`);
    if (d.stay) put(t('originPlayDay', { name: title(d.stay) }), ...facts(d.stay, i));
    else if (d.legs.length) {
      const f = dayFacts(d, i), last = i === plan.days.length - 1;
      put(and(distText(d.miles), hoursText(d.driveHours + d.seaHours)));
      if (!f.onWay) put(`${title(f.from)} ${t('leaveAt', { t: timeText(f.rec.start) })}`, d.ashore && `  - ${t('crAshoreGo')}`, ...f.notes.map(n => `  ! ${n.text}`), ...(i > first ? [] : facts(f.from, i)));
      f.legs.forEach(({ l, borders, shut, at, stay, notes }, k) => {
        put(`  ↓ ${and(legRoad(l), legDist(l), legTime(l), legPart(l), legBoat(l))}`, ...borders.map(x => `  ! ${x.text}`), ...shut.map(x => `  ! ${x.text} ${x.url}`), ...(l.way || l.part === 1 ? crossingLines(l) : []));
        if (l.part < l.parts) return put(t('overnight'));
        const home = last && k === f.legs.length - 1 && !state.end;
        put(`${timeText(at)} ${title(l.to)}${stay ? ` | ${stay}` : ''}`, ...notes.filter(n => !n.lot && !(n.limit && n.info)).map(n => `  ! ${n.text}`), ...(home ? [] : facts(l.to, i)));
      });
    }
    if (d.cruise?.night === 1) put(...voyageLines(d, i));
    else if (d.cruise?.night && i === first) put(t('crAboardNight', { n: d.cruise.night }), ...voyageLines(plan.days[plan.voyage.firstNight], plan.voyage.firstNight), title(plan.voyage.to || plan.voyage.port), ...facts(plan.voyage.to || plan.voyage.port, i));
    else if (d.cruise?.night) put(t('crAboardNight', { n: d.cruise.night }));
    else if (d.cruise?.ashore) put(`${title(d.cruise.to)} | ${t('crAshoreEnd')}`, ...facts(d.cruise.to, i));
    const n = i < plan.days.length - 1 && !d.cruise && nightPicks(d, i);
    if (n && !isRv()) { const where = and(n.remote || n.zones.map(z => content(z.name)).join(zh ? '、' : semi()), roomNear(n.id, i)); if (where) put(pair(t('nightArea'), where)); }
    const cars = n ? nightsNear(n.id).filter(x => x.a.sleep === 'yes').slice(0, 2) : [];
    if (cars.length) put(pair(t('tip_sleep'), cars.map(({ a, d }) => `${guideName(a.name)} (${place(a)}; ${[d > 5 && t('distAway', { d: distText(d) }), ...nightSays(a)].filter(Boolean).join(semi())})`).join(semi())));
    const own = n?.camps ? campsOf(n.id) : [];
    if (n?.camps) put(pair(t('nightCamp'), n.camps.map(x => `${guideName(x.c.name)} (${placed(x.c) ? `${place(x.c)}; ` : x.c.find !== guideName(x.c.name) ? `${x.c.find}; ` : ''}${campLine(x).filter(Boolean).join(semi())})`).join(semi()) || (n.any || !own.length ? t(n.shut ? 'noCampOpen' : n.any ? 'noCampFit' : 'noCampData', { d: distText(NIGHT_MILES) }) : [t('noCampAsk', { n: own.length }), ...own.map(c => `${guideName(c.name)}${c.reserve ? ` (${content(c.reserve)})` : ''}`)].join(semi()))));
    dayLinks(d).forEach(x => put(`${pair(t('directions'), x.name)} ${x.url}`));
  });
  if (plan.days.some(d => d.legs.length)) {
    const c = costsNow(), { parts, left, free } = costParts(c), total = totalOf(c.sums);
    // Annual passes and toll passes hold for months, so a part has no costs of its own.
    if (part) put('', `== ${t('cost')} ==`, t('xpPartCost', { days: daysText(plan.days.length), total }));
    else put('', `== ${t('cost')} ==`, pair(t('costTotal'), and(total, state.costs.people > 1 && t('costEach', { n: totalOf(c.sums, state.costs.people) }))),
      and(`${t('costPeople')} ${state.costs.people}`, `${t('costUse')} ${useShown()} ${USE_UNITS[useUnit()][0]}`, t(onDiesel() ? 'diesel' : 'petrol')));
    if (!part) for (const p of parts) put(pair(t(p.key), p.sum), ...p.rows.map(r => `  - ${pair(r.name, r.text)}${r.note || r.field?.usual ? ` (${[r.note, r.field?.usual && `${r.field.usual} ${r.field.unit}`].filter(Boolean).join('; ')})` : ''}`));
    if (!part) put(free, `${t('costLeft')}${zh ? '：' : ':'}`, ...left.map(x => `  - ${x}`), costNotes(c));
  }
  put('', `== ${t('xpAiTitle')} ==`, t('xpAi', { site: SITE }));
  return out.filter(x => x !== '{chinese}' || chineseLeft).join('\n').replace('{chinese}', t('contentNote')).replace(/\n{3,}/g, '\n\n') + '\n';
}
// ===================================================================== the trip as a file for map apps
// Places to steer to and a line for every day, in the positions all of these apps use (WGS 84). What the short file leaves out is what lies round a stop.
const MAP_KINDS = { // name, colour on the map, and the sign GPS devices know it by
  stop: ['xpStops', '#2563eb', 'Flag, Blue'], quay: ['xpQuays', '#475569', 'Anchor'], camp: ['camps', '#8a5a2b', 'Campground'], gate: ['entrances', '#8a5a2b', 'Park'],
  view: ['viewpoints', '#8a5a2b', 'Scenic Area'], lot: ['ride', '#475569', 'Parking Area'], sight: ['attractions', '#0369a1', 'Museum'], anime: ['an', '#0369a1', 'Movie Theater']
};
function tripMap(full, part) {
  const first = part ? part.i : 0, end = part ? part.i + part.n : plan.days.length, { and, say, facts, dayName } = telling(full);
  const places = [], lines = [], visits = new Map(), known = new Set();
  chineseLeft = false;
  const put = (kind, o, name, text, url) => {
    const key = `${kind} ${(+o.lat).toFixed(4)},${(+o.lon).toFixed(4)}`; // neighbouring stops can list the same campsite
    if (!known.has(key)) places.push({ kind, lat: +o.lat, lon: onGlobe(+o.lon), name, text: text.filter(Boolean), url });
    known.add(key);
  };
  const line = (name, parts, color, text) => { if (parts.length) lines.push({ name, color, text: text || '', parts: joinWays(parts).flatMap(cutAtDateLine) }); };
  const visit = (id, i, text) => { if (!visits.has(id)) visits.set(id, { i, when: [] }); visits.get(id).when.push(`${dayName(i)} ${text}`); };
  const camp = (c, night) => placed(c) && put('camp', c, guideName(c.name), [night, campLine({ c, d: 0 }).filter(Boolean).join(semi()), c.sites && t('sites', { n: c.sites }), c.price && content(c.price), c.season && content(c.season), c.reserve && content(c.reserve)], c.bookUrl || c.url);
  plan.days.forEach((d, i) => {
    if (i < first || i >= end) return;
    const name = dayName(i), whole = `${name} ${dayParts(d).join(` ${arrow()} `)}`, last = d.legs.at(-1), ways = { drive: [], guess: [], ferry: [], flight: [] };
    if (d.stay) visit(d.stay, i, daysAt(d.stay, 1));
    if (d.legs.length) {
      const f = dayFacts(d, i);
      if (!f.onWay) visit(f.from, i, t('leaveAt', { t: timeText(f.rec.start) }));
      for (const { l, at, stay } of f.legs) if (l.part === l.parts) visit(l.to, i, and(timeText(at), stay));
    }
    for (const l of d.legs) {
      if (l.way) for (const x of core.crossingPaths(l.way)) x.again || ways[x.sea ? 'ferry' : 'drive'].push(x.pts);
      else if (l.sea) l.part === 1 && ways[l.sea].push(core.seaPaths(l.from, l.to)[0]);
      else for (const x of core.drivePaths(l)) ways[x.sea ? 'ferry' : l.estimated ? 'guess' : 'drive'].push(x.pts);
      const ships = l.way ? l.way.filter(x => !x.road).map(x => [x.line, x.from.port, x.to.port]) : core.shipsOn(l.boats, l.from).map(({ line, from }) => { const { a, b } = FERRIES.lines[line]; return [line, from, from === a ? b : a]; });
      for (const [id, from, to] of ships) for (const key of [from, to]) put('quay', FERRIES.ports[key], portName(key), [name, `${shipKind(FERRIES.lines[id])} ${ferryName(id, from)}`], shipLink(FERRIES.lines[id].firms[0]));
      if (l.sea === 'flight' && !l.way && l.part === 1) for (const f of crossing(l.from, l.to)) for (const code of [f.from, f.to]) put('quay', HOPS.airports[code], airportText(code), [name, `${t('flightLeg')} ${flightName(f)}`]);
    }
    line(whole, ways.drive, d.color, and(distText(d.miles), hoursText(d.driveHours)));
    line(`${whole} (${t('estimatedRoad')})`, ways.guess, d.color);
    line(`${whole} (${t('ferryLeg')})`, ways.ferry, d.color);
    line(`${whole} (${t('flightLeg')})`, ways.flight, d.color);
    if (last && last.part < last.parts) {
      const [lat, lon] = (last.way ? core.crossingPaths(last.way).at(-1).pts : core.slicePath(core.roadPath(last.from, last.to), last.fracFrom, last.fracTo)).at(-1);
      put('stop', { lat, lon }, `${name} ${t('overnight')}`, []);
    }
    if (d.cruise?.ashore) visit(d.cruise.to, i, t('crAshoreEnd'));
    if (d.cruise?.night === 1 || d.cruise?.night && i === first) {
      const v = plan.voyage, trip = t('crCruiseOf', { name: content(voyageTrip(state.voyage).name) });
      line(trip, [core.cruisePaths(v)[0]], plan.days[v.firstNight].color);
      for (const id of new Set([v.port, v.to || v.port])) for (const x of CRUISE.ports[id].terminals) put('quay', x, guideName(x.name), [trip], CRUISE.ports[id].url);
    }
    if (state.nights && i < plan.days.length - 1 && !d.cruise) for (const { a } of nightsNear(nightPicks(d, i)?.id).filter(x => x.a.sleep === 'yes').slice(0, 2)) put('camp', a, guideName(a.name), [`${name} ${t('tip_sleep')}`, nightSays(a).join(semi()), content(a.note || '')], a.url);
    if (isRv() && i < plan.days.length - 1 && !d.cruise) for (const x of nightPicks(d, i)?.camps || []) camp(x.c, `${name} ${t('nightCamp')}`);
  });
  const stops = [...visits].map(([id, { i, when }]) => ({ kind: 'stop', ...driveTo(id), name: `${order.has(id) ? `${String(order.get(id) + 1).padStart(2, 0)} ` : ''}${nameOf(POIS[id])}`, text: [...when, ...facts(id, i).map(x => x.replace(/^ +- /, ''))], url: (POIS[id].of || POIS[id]).resUrl || (POIS[id].of || POIS[id]).url }));
  if (full) for (const id of new Set([...visits.keys()].map(id => homeOf(id)))) {
    GUIDES[id]?.entrances?.forEach(e => put('gate', e, guideName(e.name), [and(content(e.road), content(e.season)), content(e.note || '')]));
    GUIDES[id]?.viewpoints?.forEach(v => put('view', v, guideName(v.name), [and(t(`reach_${v.reach}`), v.walk && content(v.walk), t(`rv_${v.rv}`), v.light && t(v.light)), content(v.note || '')]));
    TRANSIT.cities[id]?.park.forEach(x => put('lot', x, content(x.name), [say(x.ride, id), say(x.cost, id), content(x.tall || '')], x.url));
    if (state.camps || isRv()) campsOf(id).forEach(c => camp(c));
    animeOf(id).forEach(a => put('anime', a, animeName(a), [and(t('an'), a.works.map(workName).join(listSep())), say(a.text, id)], ANIME.works[a.works[0]].url));
    (CITY_ATTRACTIONS[id] || []).forEach(a => visits.has(core.insideId(id, 'sight', a)) || put('sight', a, sightName(a), [and(a.kind && t(`kind_${a.kind}`), stayText(DATA.STAYS.sights[a.id]), a.book === 'must' && t('bookMust')), say(a.why, id), say(a.note, id)], a.url));
  }
  return {
    lines, places: [...stops, ...places], link: shareLink(), name: ['RoadTrip Butler', routeTitle(thisRoute()), part?.name].filter(Boolean).join(' | '),
    text: [part && t('xpPart', { part: part.name, days: daysText(plan.days.length) }), t('xpMade', { d: new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date()) }), t('xpMapLines'), chineseLeft && t('contentNote'),
      onOsm() && `${t('roadData')} © OpenStreetMap contributors https://www.openstreetmap.org/copyright`].filter(Boolean)
  };
}
const onGlobe = lon => (lon % 360 + 540) % 360 - 180;
// Drives that go on where the last one ended become one line, so that an app can follow the day in one go.
function joinWays(parts) {
  const out = [];
  for (const pts of parts) {
    const end = out.at(-1)?.at(-1), start = pts[0];
    if (end && Math.abs(end[0] - start[0]) < .002 && Math.abs(end[1] - start[1]) < .002) out.at(-1).push(...pts.slice(1)); else out.push([...pts]);
  }
  return out;
}
// Cut where it crosses 180 degrees: apps would draw it right round the world.
function cutAtDateLine(pts) {
  const out = [[]];
  let was = null;
  for (const [lat, far] of pts) {
    const lon = onGlobe(far);
    if (was && Math.abs(lon - was[1]) > 180) {
      const side = was[1] > 0 ? 180 : -180, mid = was[0] + (lat - was[0]) * (side - was[1]) / (lon + 2 * side - was[1]);
      out.at(-1).push([mid, side]);
      out.push([[mid, -side]]);
    }
    out.at(-1).push(was = [lat, lon]);
  }
  return out;
}
const xml = s => esc(String(s).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '')), at5 = n => Math.min(179.99999, +n.toFixed(5)); // GPX knows no 180, it is -180 there
function gpxOf(m) {
  const tag = (name, text) => text ? `<${name}>${xml(text)}</${name}>` : '', color = c => `<extensions><osmand:color>${c}</osmand:color></extensions>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RoadTrip Butler" xmlns="http://www.topografix.com/GPX/1/1" xmlns:osmand="https://osmand.net/docs/technical/osmand-file-formats/osmand-gpx">
<metadata>${tag('name', m.name)}${tag('desc', m.text.join('\n'))}<link href="${xml(m.link)}">${tag('text', t('xpOpen'))}</link><time>${new Date().toISOString().slice(0, 19)}Z</time></metadata>
${m.places.map(p => `<wpt lat="${at5(p.lat)}" lon="${at5(p.lon)}">${tag('name', p.name)}${tag('desc', p.text.join('\n'))}${p.url ? `<link href="${xml(p.url)}"/>` : ''}${tag('sym', MAP_KINDS[p.kind][2])}${tag('type', t(MAP_KINDS[p.kind][0]))}${color(MAP_KINDS[p.kind][1])}</wpt>`).join('\n')}
${m.lines.map(l => `<trk>${tag('name', l.name)}${tag('desc', l.text)}${color(l.color)}${l.parts.map(pts => `<trkseg>${pts.map(([lat, lon]) => `<trkpt lat="${at5(lat)}" lon="${at5(lon)}"/>`).join('')}</trkseg>`).join('')}</trk>`).join('\n')}
</gpx>
`;
}
function kmlOf(m) {
  const kinds = Object.keys(MAP_KINDS).filter(k => m.places.some(p => p.kind === k)), colors = [...new Set(m.lines.map(l => l.color))];
  const paint = c => `<color>ff${c.slice(5, 7)}${c.slice(3, 5)}${c.slice(1, 3)}</color>`, tag = (name, text) => text ? `<${name}>${xml(text)}</${name}>` : '';
  const lines = l => l.map(xml).join('<br>'), folder = (name, all) => all.length ? `<Folder>${tag('name', name)}\n${all.join('\n')}\n</Folder>\n` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${tag('name', m.name)}${tag('description', `${lines(m.text)}<br><a href="${xml(m.link)}">${xml(t('xpOpen'))}</a>`)}
${kinds.map(k => `<Style id="${k}"><IconStyle>${paint(MAP_KINDS[k][1])}</IconStyle></Style>`).join('')}${colors.map(c => `<Style id="day${c.slice(1)}"><LineStyle>${paint(c)}<width>5</width></LineStyle></Style>`).join('')}
${folder(t('xpLines'), m.lines.flatMap(l => l.parts.map(pts => `<Placemark>${tag('name', l.name)}${tag('description', l.text)}<styleUrl>#day${l.color.slice(1)}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${pts.map(([lat, lon]) => `${at5(lon)},${at5(lat)}`).join(' ')}</coordinates></LineString></Placemark>`)))}${
    kinds.map(k => folder(t(MAP_KINDS[k][0]), m.places.filter(p => p.kind === k).map(p => `<Placemark>${tag('name', p.name)}${tag('description', lines(p.text) + (p.url ? `<br><a href="${xml(p.url)}">${xml(p.url)}</a>` : ''))}<styleUrl>#${k}</styleUrl><Point><coordinates>${at5(p.lon)},${at5(p.lat)}</coordinates></Point></Placemark>`))).join('')}</Document></kml>
`;
}

const exportPart = () => tripParts().find(x => x.i === exporting.from) || null;
function openExport() {
  exporting.from = -1; // the whole trip, or a part chosen for another one would be taken for all of it
  $('exportDialog').showModal();
  renderExport();
  $('exportTitle').focus();
}
const EXPORTS = { text: ['txt', 'text/plain;charset=utf-8'], gpx: ['gpx', 'application/gpx+xml'], kml: ['kml', 'application/vnd.google-earth.kml+xml'] };
const MY_MAPS = { places: 2000, bytes: 5e6 }; // the most Google My Maps takes at once
let exported = null; // the file as it is saved or shared
function renderExport() {
  const { as, full } = exporting, need = ofTrip(), wait = !here(need), part = exportPart(), asText = as === 'text', m = !wait && !asText && tripMap(full, part);
  const text = wait ? t(lostText(need) || 'loading') : m ? (as === 'gpx' ? gpxOf : kmlOf)(m) : tripText(full, part), [end, type] = EXPORTS[as];
  exported = new File([text], `roadtrip-${homeOf(state.origin)}-${plan.days.length}d${part ? `-day${part.i + 1}-${part.i + part.n}` : ''}.${end}`, { type });
  for (const id of ['exportCopy', 'exportShare', 'exportSave']) $(id).disabled = wait;
  const parts = tripParts();
  $('exportDays').hidden = !parts.length;
  $('exportPart').innerHTML = `<option value="-1">${esc(t('xpAll', { days: daysText(plan.days.length) }))}</option>${partOptions(parts)}`;
  $('exportPart').value = part?.i ?? -1;
  press('#exportAs button', 'as', as);
  press('#exportSize button', 'size', full ? 'full' : 'short');
  $('exportHint').textContent = t({ text: 'xpHint', gpx: 'xpGpxHint', kml: 'xpKmlHint' }[as]);
  $('exportText').hidden = $('exportCopy').hidden = !asText;
  $('exportText').value = asText ? text : '';
  $('exportText').scrollTop = 0;
  const number = n => intl('NumberFormat', { maximumFractionDigits: 1 }).format(n), all = m && m.places.length + m.lines.length;
  $('exportMap').hidden = asText;
  $('exportMap').innerHTML = !m ? asText ? '' : `<li>${esc(text)}</li>` : [['xpLines', m.lines.length], ...Object.entries(MAP_KINDS).map(([k, [name, color]]) => [name, m.places.filter(p => p.kind === k).length, color])].filter(x => x[1])
    .map(([name, n, color]) => `<li><i${color ? ` style="--dot:${color}"` : ' class="way"'}></i>${esc(t(name))}<b>${number(n)}</b></li>`).join('');
  $('exportCount').textContent = asText ? t('xpCount', { n: number([...text].length) }) : as === 'kml' && (all > MY_MAPS.places || exported.size > MY_MAPS.bytes) ? t('xpTooBig', { n: number(all), mb: number(exported.size / 1e6) }) : t('xpMapLines');
  $('exportSave').textContent = asText ? t('xpSave') : t('xpSaveAs', { type: as.toUpperCase() });
  $('exportSave').classList.toggle('primary', !asText);
  $('exportShare').hidden = !navigator.share || !asText && !navigator.canShare?.({ files: [exported] });
}
const copyExport = () => copyText($('exportText'), 'toastCopied');
// ===================================================================== sending the trip to others
// As a link that opens it here, as a picture with words to go with it, or as a PDF (src/share.js).
const sharing = { as: 'link', code: true, job: 0, file: null, shown: '' };
function openShare() {
  sharing.as = 'link';
  $('shareDialog').showModal();
  renderShare();
  $('shareTitle').focus();
}
const sharesFiles = () => sharing.file && navigator.canShare?.({ files: [sharing.file] });
const drawing = wait => `<p role="status">${esc(t(!wait ? 'shDrawing' : lostText(ofTrip()) || 'loading'))}</p>`;
// The picture or the PDF as a file, and how its pages look. `still` tells whether it is wanted: `n` pages are done.
async function makeShare(as, code, still) {
  await Promise.all([document.fonts.load('400 24px Overpass'), document.fonts.load('700 24px Overpass'), new Promise(ok => setTimeout(ok, 30))]).catch(() => {}); // the window is seen first
  if (!still(0)) return null;
  const file = (part, end, type) => new File([part], `roadtrip-${homeOf(state.origin)}-${plan.days.length}d.${end}`, { type });
  if (as === 'picture') { const jpg = await tripPicture(code).then(canvas => new Promise(ok => canvas.toBlob(ok, 'image/jpeg', .92))); return { file: file(jpg, 'jpg', 'image/jpeg'), pages: [jpg] }; }
  const made = await tripPdf(still);
  return { file: file(made.blob, 'pdf', 'application/pdf'), pages: made.jpgs.map(x => new Blob([x], { type: 'image/jpeg' })) };
}
const pagesDone = (id, n) => { const p = $(id).querySelector('p'); if (n && p) p.textContent = `${t('shDrawing')} ${digits(String(n))}`; };
async function renderShare() {
  const { as, code } = sharing, job = ++sharing.job, link = as === 'link', offer = as === 'offer', wait = !link && !offer && !here(ofTrip()), touch = matchMedia('(pointer: coarse)').matches;
  sharing.file = null;
  press('#shareAs button', 'as', as);
  $('shareAs').querySelector('[data-as=offer]').hidden = !/^https?:$/.test(location.protocol);
  $('shareHint').textContent = t({ link: 'shLinkHint', picture: 'shPicHint', pdf: 'shPdfHint', offer: 'ofHint' }[as]);
  for (const id of ['offerForm', 'offerSays']) $(id).hidden = !offer;
  if (offer) {
    for (const id of ['shareLinkRow', 'shareShortBox', 'shareWords', 'shareCodeRow', 'shareView', 'shareSend']) $(id).hidden = true;
    return renderOffer();
  }
  $('shareLinkRow').hidden = false;
  const url = () => { const x = tripUrl(), view = as === 'picture' && !code ? 'plain' : as; $('shareLink').value = link ? x : `${x}${/\/t\/\w+$/.test(x) ? '?' : '&view='}${view}`; };
  const short = shorten(), say = key => { $('shareShortHint').textContent = t(key); };
  url();
  $('shareShortBox').hidden = !link || location.protocol !== 'https:';
  $('shareShort').checked = state.shortLink;
  say('shShortHint');
  const shortened = Promise.resolve(short).then(got => { if (job !== sharing.job) return; url(); if (state.shortLink && !got) say('shShortNot'); });
  $('shareLinkRow').classList.toggle('view', !link);
  for (const id of ['shareWords', 'shareCodeRow']) $(id).hidden = as !== 'picture';
  $('shareText').value = '';
  $('shareCode').checked = code;
  $('shareView').hidden = link;
  $('shareView').innerHTML = link ? '' : drawing(wait);
  $('shareDo').hidden = false;
  const buttons = () => {
    const send = link ? !!navigator.share : !!sharesFiles();
    $('shareDo').textContent = t({ link: 'shCopyLink', picture: 'shSavePic', pdf: 'shSavePdf' }[as]);
    $('shareSend').hidden = !send;
    $('shareDo').disabled = !link && !sharing.file;
    $('shareDo').classList.toggle('primary', !(send && touch));
    $('shareSend').classList.toggle('primary', send && touch);
  };
  buttons();
  if (link || wait) return;
  const still = n => { if (job !== sharing.job) return false; pagesDone('shareView', n); return true; };
  await shortened; // the code on the picture and the words beside it are of that address
  if (job !== sharing.job) return;
  if (as === 'picture') $('shareText').value = shareWords();
  const made = await makeShare(as, code, still);
  if (!made || job !== sharing.job) return; // something else was asked for meanwhile
  sharing.file = made.file;
  const note = as === 'pdf' ? t('shPages', { n: made.pages.length, mb: intl('NumberFormat', { maximumFractionDigits: 1 }).format(Math.max(.1, made.file.size / 1e6)) }) : code && !qrCode(tripUrl()) ? t('shCodeLong') : '';
  URL.revokeObjectURL(sharing.shown);
  sharing.shown = URL.createObjectURL(made.pages[0]);
  $('shareView').innerHTML = `<img src="${sharing.shown}" alt="${esc(`${shareTitle()} ${shareFacts()}`)}">${note ? `<p>${esc(note)}</p>` : ''}`;
  buttons();
}
// To offer the trip to everybody: the owner of the site reads it first (src/routes.js). The day it begins stays here.
const CONTACT = /https?:|www\.|\b[\w-]+\.(com|net|org|cn|tw|hk|jp|kr|io|me|app|co|shop|top|xyz)\b|\S@\S+\.\w|(\d[\s().-]*){9,}/i; // as in src/routes.js
function offerTrip() {
  const q = new URLSearchParams(shareLink().split('#trip?')[1]);
  q.delete('startDate');
  return String(q);
}
// Why this trip cannot be offered, or that it already was.
const offerNot = () => sharing.offered === offerTrip() ? sharing.said : !/\/#/.test(routeLink()) ? 'ofTour' : plan.route.some(id => core.advisedAgainst(POIS[homeOf(id)])) ? 'ofAway' : '';
function renderOffer() {
  const not = offerNot(), box = $('offerMonth'), kept = box.value || `${state.startDate ? +state.startDate.slice(5, 7) : ''}`, title = $('offerForm').elements.title;
  $('offerSays').textContent = not ? t(not) : '';
  $('offerForm').hidden = !!not;
  $('shareDo').hidden = !!not;
  $('shareDo').disabled = false;
  $('shareDo').classList.add('primary');
  $('shareDo').textContent = t('ofDo');
  box.innerHTML = `<option value="">${esc(t('ofAnyMonth'))}</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${esc(monthsText([i + 1]))}</option>`).join('')}`;
  box.value = kept;
  title.placeholder = shareTitle();
  $('offerTerms').textContent = t('ofTerms', { send: t('ofDo'), report: t('report') });
}
async function sendOffer() {
  const form = $('offerForm'), x = Object.fromEntries(new FormData(form)), say = key => { $('offerSays').textContent = t(key); $('offerSays').scrollIntoView({ block: 'nearest' }); }, trip = offerTrip();
  const missing = !x.title.trim() ? 'title' : !x.note.trim() ? 'note' : '';
  if (missing) { say('ofMissing'); return form.elements[missing].focus(); }
  if (CONTACT.test([x.title, x.note, x.nick].join('\n'))) return say('ofContact');
  $('shareDo').disabled = true;
  say('reportSending');
  const body = JSON.stringify({ ...x, month: +x.month || 0, trip, lang: state.lang, days: plan.days.length, dist: tripDist() });
  const status = await fetch('/api/routes', { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15e3) }).then(r => r.status, () => 0);
  if (status === 201 || status === 200) {
    Object.assign(sharing, { offered: trip, said: status === 201 ? 'ofThanks' : 'ofTwice' });
    if (status === 201) form.reset();
    if (sharing.as === 'offer') renderOffer();
  } else { $('shareDo').disabled = false; say(status === 429 ? 'ofBusy' : status === 400 ? 'ofRefused' : 'reportFailed'); }
}
// The other end of such a link: whoever opens it sees the picture or the PDF at once, can leaf through it and keep it. Nothing was
// stored anywhere: the trip stands in the link, and the browser draws it again. Behind it waits the trip on the map.
const VIEWS = ['picture', 'plain', 'pdf'], reading = { as: '', job: 0, file: null, urls: [] };
function openRead(as) {
  reading.as = as;
  $('readDialog').showModal();
  $('readTitle').focus();
  renderRead();
}
async function renderRead() {
  const job = ++reading.job, wait = !here(ofTrip()), pdf = reading.as === 'pdf', still = n => { if (job !== reading.job) return false; pagesDone('readView', n); return true; };
  $('readTitle').textContent = shareTitle();
  $('readFacts').textContent = shareFacts();
  $('readSave').textContent = t(pdf ? 'shSavePdf' : 'shSavePic');
  $('readSave').disabled = true;
  $('readView').innerHTML = drawing(wait);
  if (wait) return;
  const made = await makeShare(pdf ? 'pdf' : 'picture', reading.as !== 'plain', still);
  if (!made || job !== reading.job) return;
  dropRead();
  reading.file = made.file;
  reading.urls = made.pages.map(x => URL.createObjectURL(x));
  $('readView').innerHTML = reading.urls.map((url, i) => `<img src="${url}" alt="${esc(i ? digits(`${i + 1} / ${reading.urls.length}`) : `${shareTitle()} ${shareFacts()}`)}" decoding="async">`).join('');
  $('readSave').disabled = false;
}
const dropRead = () => { reading.urls.splice(0).forEach(url => URL.revokeObjectURL(url)); reading.file = null; };
function closedRead() {
  reading.job++;
  dropRead();
  $('readView').innerHTML = '';
  history.replaceState(null, '', location.pathname + location.search);
}
async function copyText(box, done) {
  try { await navigator.clipboard.writeText(box.value); } catch {
    box.select(); // pages without a secure address have no clipboard
    if (!document.execCommand('copy')) return;
  }
  toast(t(done));
}
function shareDo() {
  if (sharing.as === 'offer') return sendOffer();
  if (sharing.as === 'link') return copyText($('shareLink'), 'toastLink');
  saveFile(sharing.file);
}
async function shareSend() {
  const title = `RoadTrip Butler | ${routeTitle(thisRoute())}`, what = { link: { title, text: routeTitle(thisRoute()), url: tripUrl() }, picture: { files: [sharing.file], text: $('shareText').value }, pdf: { files: [sharing.file], title } }[sharing.as];
  try { await navigator.share(what); } catch (e) { if (e.name !== 'AbortError') shareDo(); } // some browsers offer to and then refuse
}
function saveFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}
const saveExport = () => saveFile(exported);
// Some browsers offer to share any file and then refuse this kind; it is saved there instead.
function shareExport() {
  const title = ['RoadTrip Butler', routeTitle(thisRoute()), exportPart()?.name].filter(Boolean).join(' | '), asText = exporting.as === 'text';
  navigator.share(asText ? { title, text: $('exportText').value } : { files: [exported] }).catch(e => { if (!asText && e.name !== 'AbortError') saveExport(); }); // closing the share sheet is no error
}

// ===================================================================== how long to stay
// Sources speak of half days (4 h), full days (8 h) and several days.
function stayText({ min, max }) {
  const short = h => h < 1 || (h < 2 && h * 2 % 1 > 0); // 75 minutes, not 1.3 hours
  const minutes = h => Math.round(h * 12) * 5; // The data say 1.7 hours for 100 minutes, which would become 102
  const unit = h => h >= 8 ? daysText(Math.round(h / 4) / 2) : short(h) ? minutesText(minutes(h)) : hoursText(h);
  if (!max || max === min) return t(max ? 'stayAbout' : 'stayLeast', { h: unit(min) });
  const same = (min >= 8) === (max >= 8) && short(min) === short(max);
  if (!same) return t('stayRange', { a: unit(min), b: unit(max) });
  const number = h => (h >= 8 ? Math.round(h / 4) / 2 : short(h) ? minutes(h) : h).toLocaleString(locale(), { maximumFractionDigits: 2 });
  return unit(max).replace(number(max), `${number(min)}–${number(max)}`);
}
function stayHtml(s, id) {
  if (!s) return '';
  const short = id && s.min > core.planStay(id) ? `<p class="hint">${esc(t('stayShort', { h: hoursText(core.planStay(id)) }))}</p>` : '';
  return `<h3>${esc(t('stay'))}</h3><p><b>${esc(s.url ? stayText(s) : t('guess', { x: stayText(s) }))}</b>${s.note ? `<br>${esc(content(s.note))}` : ''}</p>${short}${s.url ? unreadNote(s) + sourceHtml({ checked: s.checked || DATA.STAYS.checked, sources: [{ title: s.title, url: s.url }] }) : `<p class="hint">${esc(t('stayGuess'))}</p>`}`;
}
// What it takes to see everything listed for a city.
function sightsTime(list) {
  const h = list.reduce((s, a) => { const x = DATA.STAYS.sights[a.id]; return s + (x.min + (x.max || x.min)) / 2; }, 0);
  return `<p class="hint">${esc(t('stayAll', { n: list.length, h: h >= 8 ? daysText(Math.round(h / 4) / 2) : hoursText(Math.round(h)) }))}</p>`;
}

// ===================================================================== weather
// Usual weather is stored for every month. A forecast comes from MET Norway for the next nine days, and official
// warnings from the U.S. National Weather Service; both are asked for from the visitor's browser, only for places looked at
// and for the stops of a trip that starts soon.
const CLIMATE = DATA.CLIMATE, FORECAST_DAYS = 9, weather = {};
async function loadWeather(id) {
  const c = CLIMATE[id];
  if (!c || weather[id] && Date.now() - weather[id].at < 36e5) return;
  const w = weather[id] = { ...weather[id], at: Date.now() };
  const [lat, lon] = c.at, get = url => fetch(url, { signal: AbortSignal.timeout(15000) }).then(r => r.ok ? r.json() : Promise.reject());
  const warned = core.countryOf(POIS[id]) === 'US' ? get(`https://api.weather.gov/alerts/active?point=${lat},${lon}`) : null;
  const [forecast, alerts] = await Promise.allSettled([get(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat}&lon=${lon}`), warned]);
  if (forecast.value) try { w.days = readForecast(id, forecast.value); } catch { /* an answer in another shape counts as none */ }
  w.alerts = (alerts.value?.features || []).map(f => f.properties).filter(a => a.status === 'Actual' && a.messageType !== 'Cancel');
  w.failed = !w.days;
  if (state.card?.id === id) renderCard();
  // only the words change: the whole list drawn anew at each answer would move under the reader
  for (const el of $('dayList').querySelectorAll('.stop [data-open] .wx')) { const at = el.closest('[data-open]').dataset.open; if (homeOf(at) === id) el.innerHTML = wxText(at); }
}
// Highs, lows, rain and wind for each local day that the forecast covers from the morning on.
function readForecast(id, { properties: { timeseries } }) {
  const days = {};
  for (const { time, data } of timeseries) {
    const utc = Date.parse(time), ahead = data.next_1_hours || data.next_6_hours, span = data.next_1_hours ? 1 : 6;
    const local = utc + core.zoneOffset(id, Math.floor(utc / 864e5) * 864e5) * 36e5, middle = local + span * 18e5;
    const day = ms => days[Math.floor(ms / 864e5) * 864e5] ||= { hi: -99, lo: 99, rain: 0, wind: 0, first: 24, last: 0, sky: '', off: 24 };
    const now = day(local), hour = local % 864e5 / 36e5, see = (d, v) => { d.hi = Math.max(d.hi, v); d.lo = Math.min(d.lo, v); };
    see(now, data.instant.details.air_temperature);
    now.wind = Math.max(now.wind, data.instant.details.wind_speed);
    now.first = Math.min(now.first, hour);
    now.last = Math.max(now.last, hour);
    if (!ahead) continue;
    const d = day(middle), x = ahead.details, off = Math.abs(middle % 864e5 / 36e5 - 13);
    d.rain += x.precipitation_amount || 0;
    if (span === 6) [x.air_temperature_max, x.air_temperature_min].forEach(v => v !== undefined && see(d, v));
    if (off < d.off) Object.assign(d, { off, sky: ahead.summary.symbol_code });
  }
  return Object.fromEntries(Object.entries(days).filter(([, d]) => d.first <= 9 && d.last >= 15));
}
const skyKey = code => /thunder/.test(code) ? 'skyThunder' : /snow|sleet/.test(code) ? 'skySnow' : /rain/.test(code) ? 'skyRain' : /fog/.test(code) ? 'skyFog' : /cloudy$/.test(code) && !/partly/.test(code) ? 'skyCloud' : /partly/.test(code) ? 'skyPart' : 'skyClear';
const inF = c => Math.round(c * 1.8 + 32);
const degrees = (c, id) => state.lang === 'en' && core.countryOf(POIS[id]) === 'US' ? `${inF(c)}°F` : apart(`${Math.round(c)}°C`);
const rainText = (mm, id) => state.lang === 'en' && core.countryOf(POIS[id]) === 'US' ? `${(mm / 25.4).toFixed(1)} in` : rtl() ? unitFmt(mm, 'millimeter', 0) : `${Math.round(mm)} mm`;
// { hi, lo, sky?, usual } for the day, from the forecast when it reaches that far.
function weatherOn(id, day) {
  const f = weather[id]?.days?.[day], c = CLIMATE[id], m = new Date(day).getUTCMonth();
  return f ? { ...f, forecast: true } : c && { hi: c.hi[m], lo: c.lo[m], rain: c.rain[m] };
}
// By the sea: how warm the water is in the month of the visit, and what the town or its lifeguards say about going in.
const longMonth = i => intl('DateTimeFormat', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2027, i, 15));
const COLD_SEA = 'https://www.weather.gov/safety/coldwater', RIP_CURRENT = 'https://www.weather.gov/mlb/ripcurrent_rules', SEA_TEMPS = 'https://www.ncei.noaa.gov/products/optimum-interpolation-sst';
function seaLines(id, m) {
  const c = CLIMATE[id]?.sea, x = DATA.SEA.stops[id], best = c && c.t.indexOf(Math.max(...c.t)), dayIn = s => roadDay(Date.parse(`2027-${s}`));
  return [c && t(Math.round(c.t[m]) >= Math.round(c.t[best]) ? 'seaBest' : 'seaUsual', { m: longMonth(m), c: degrees(c.t[m], id), b: longMonth(best), h: degrees(c.t[best], id) }),
    x?.guards && (x.guards.from === '01-01' && x.guards.to === '12-31' ? t('seaGuarded') : t('seaGuards', { a: dayIn(x.guards.from), b: dayIn(x.guards.to) })) + (x.guards.hours ? ` ${digits(x.guards.hours)}` : '')].filter(Boolean);
}
function seaHtml(id) {
  const c = CLIMATE[id]?.sea, x = DATA.SEA.stops[id];
  if (!c && !x) return '';
  const m = new Date(parkDay(id)).getUTCMonth(), cold = c && c.t[m] < 15, n = x?.number, links = [...(c ? [[SEA_TEMPS, t('seaSource')]] : []), ...(cold ? [[COLD_SEA, 'National Weather Service']] : !x ? [[RIP_CURRENT, 'National Weather Service']] : [])];
  return `<h3>${esc(t('sea'))}</h3>${seaLines(id, m).map(l => `<p>${esc(l)}</p>`).join('')}${cold ? `<p>${esc(t('seaCold'))}</p>` : ''}<p>${esc(x ? content(x.text) : t('seaRip'))}</p>` +
    (n ? `<p>${esc(content(n.what))}${state.lang.startsWith('zh') ? '：' : ': '}${telLink(n.tel.replace(/[^+\d]/g, ''), digits(n.tel))}</p>` : '') + (x ? sourceHtml({ checked: x.checked || DATA.SEA.checked, sources: x.sources }) : '') +
    (c ? `<p class="hint">${esc(t('seaNote', { d: distText(c.km / 1.609344, id) }))}</p>` : '') + `<small class="src">${esc(t('sources'))}: ${links.map(([url, name]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`).join('<i class="sep"></i>')}</small>`;
}
function weatherHtml(id) {
  const c = CLIMATE[id];
  if (!c) return '';
  const day = parkDay(id), m = new Date(day).getUTCMonth(), w = weather[id] || {}, near = day - utcToday() < FORECAST_DAYS * 864e5;
  const month = longMonth, sea = c.sea?.t;
  let html = `<h3>${esc(t('weather'))}</h3>`;
  const alerts = day - utcToday() <= 2 * 864e5 ? w.alerts || [] : [];
  if (alerts.length) {
    html += `<div class="cut"><b>${esc(t('wxAlerts'))}</b><ul class="lines">${alerts.slice(0, 4).map(a => `<li lang="en">${esc(a.event)}${a.ends || a.expires ? ` <span lang="${state.lang}">${esc(t('wxUntil', { d: new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', hour: 'numeric' }).format(new Date(a.ends || a.expires)) }))}</span>` : ''}</li>`).join('')}</ul></div>`;
  }
  const days = Object.keys(w.days || {}).map(Number).sort((a, b) => a - b).filter(d => d >= (state.startDate ? day - 864e5 : 0)).slice(0, 3);
  if (near && days.length) {
    html += `<ul class="forecast">${days.map(d => { const f = w.days[d]; return `<li${d === day && state.startDate ? ' class="on"' : ''}><b>${esc(roadDay(d))}</b><span>${esc(t(skyKey(f.sky)))}</span><span>${degrees(f.hi, id)} / ${degrees(f.lo, id)}</span><small>${esc([f.rain >= 0.5 && t('wxRain', { mm: rainText(f.rain, id) }), f.wind >= 12 && t('wxWind')].filter(Boolean).join(' · '))}</small></li>`; }).join('')}</ul>`;
  } else if (near && w.failed) html += `<p class="hint">${esc(t('wxFailed'))}</p>`;
  html += `<p>${esc(t('wxUsual', { m: month(m), hi: degrees(c.hi[m], id), lo: degrees(c.lo[m], id), mm: rainText(c.rain[m], id) }))}</p>`;
  const tips = [c.hi[m] >= 35 && 'wxHot', c.lo[m] <= 0 && 'wxIce', c.rain[m] >= 200 && 'wxWet'].filter(Boolean);
  html += tips.map(k => `<p>${esc(t(k))}</p>`).join('');
  html += `<details class="year"><summary>${esc(t('wxYear'))}</summary><table><thead><tr><th></th><th>${esc(t('wxHigh'))}</th><th>${esc(t('wxLow'))}</th><th>${esc(t('wxRainHead'))}</th>${sea ? `<th>${esc(t('seaHead'))}</th>` : ''}</tr></thead><tbody>${c.hi.map((hi, i) => `<tr${i === m ? ' class="on"' : ''}><th>${esc(month(i))}</th><td>${degrees(hi, id)}</td><td>${degrees(c.lo[i], id)}</td><td>${rainText(c.rain[i], id)}</td>${sea ? `<td>${degrees(sea[i], id)}</td>` : ''}</tr>`).join('')}</tbody></table></details>`;
  const us = core.countryOf(POIS[id]) === 'US';
  const links = [['https://www.chelsa-climate.org/datasets/chelsa_climatologies', t('wxSourceUsual')], ...(c.station || c.usual ? [['https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily', c.usual ? t('wxShore') : t('wxStation', { name: c.station, y: digits(c.years) })]] : []),
    ...(days.length ? [['https://api.met.no/', t('wxSourceForecast')]] : []),
    us ? [`https://forecast.weather.gov/MapClick.php?lat=${c.at[0]}&lon=${c.at[1]}`, 'National Weather Service'] : ['https://severeweather.wmo.int/', t('wxSourceWarn')]];
  return html + `${c.place ? `<p class="hint">${esc(t('wxPlace', { name: content(c.place) }))}</p>` : ''}<small class="src">${esc(t('sources'))}: ${links.map(([url, name]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`).join('<i class="sep"></i>')}</small>`;
}
// A trip that starts within the forecast asks for the weather at each of its stops, a few at a time.
let weatherQueue = 0;
async function loadTripWeather() {
  const run = ++weatherQueue;
  if (!state.startDate) return;
  const soon = [...new Set(plan.route.map(id => homeOf(id)))].filter(id => { const ahead = parkDay(id) - utcToday(); return ahead >= 0 && ahead < FORECAST_DAYS * 864e5; });
  for (const id of soon.slice(0, 25)) {
    if (run !== weatherQueue) return;
    await loadWeather(id);
  }
}

// One photo on top of a card, fetched when the card opens: a strip of it, and the whole of it on a tap (tools/photos.py).
// Where it comes from is said on the card; what allows its use, and that it was cut, under the large one. One of our own has no page to link.
const photoBy = p => t('photoBy', { by: state.lang === 'ja' && p.by === '日本環境省' ? '環境省' : p.title ? p.by : content(p.by) });
const photoFrom = (p, site) => p.page ? [outLink(p.page, t('photoFrom', { site: site(new URL(p.page).host) }))] : [];
// Where the rules keep our photos off: the official pages that show the place.
const officialHtml = id => DATA.OFFICIAL_PHOTOS[id] ? `<p class="official">${esc(t('photoOfficial'))} ${DATA.OFFICIAL_PHOTOS[id].map(x => outLink(x.url, x.title)).join('<i class="sep"></i>')}</p>` : '';
function photoHtml(id) {
  const p = DATA.PHOTOS[id], links = officialHtml(id);
  if (!p) return links;
  const what = content(p.caption);
  return `<figure class="photo" data-key="${state.lang} ${id}"><button type="button" data-card="photo" aria-label="${esc(t('photoOpen', { what }))}"><img src="${photoSrc(id)}" width="1280" height="533" alt=""></button>
    <figcaption><span>${esc(what)}</span> <span>${[esc(photoBy(p)), ...photoFrom(p, host => host.replace(/^www\./, ''))].join('<i class="sep"></i>')}</span></figcaption></figure>${links}`;
}
// `n` is one of the further photos of the stop, which only the journal shows; without it, the one on its card.
const photoOf = (id, n) => n ? DATA.MORE_PHOTOS[id][n - 1] : DATA.PHOTOS[id];
const photoSrc = (id, n, large) => `photos/${id}${n ? `-${n + 1}` : large ? '-l' : ''}.webp?v=${photoOf(id, n).v}`;
const openPhoto = (id, n) => showPhoto(photoOf(id, n), photoSrc(id, n, true));
let photoBack = '.photo button'; // where the focus goes when the photo closes
function showPhoto(p, src, back = '.photo button') {
  const [w, h] = p.size, box = $('photoDialog'), terms = DATA.PHOTO_TERMS[p.terms];
  photoBack = back;
  const told = [...(p.title ? [esc(t('photoName', { name: p.title }))] : []), p.author ? outLink(p.author, photoBy(p)) : esc(photoBy(p)), ...photoFrom(p, host => DATA.PHOTO_SITES[host]),
    ...(terms.url ? [outLink(terms.url, t('photoTerms', { name: terms.name })), esc(t('photoCut')), ...(terms.alike ? [esc(t('photoAlike'))] : [])] : [esc(t(p.page ? 'photoFree' : 'photoOwn'))])];
  box.style.setProperty('--w', w);
  box.style.setProperty('--h', h);
  box.innerHTML = `<div class="shown"><p role="status">${esc(t('loading'))}</p><img src="${src}" width="${w}" height="${h}" alt=""></div><button type="button" class="x" data-close aria-label="${esc(t('close'))}">×</button>
    <div class="told"><h2 id="photoTitle">${esc(content(p.caption))}</h2><p>${told.join('<i class="sep"></i>')}</p></div>`;
  box.showModal();
}

// ===================================================================== the trip before the trip
// The chosen route as a journal to read before leaving: day by day in the order of the drive, each stop once, with its photos, what it looks
// like and what to see there. The words for it are its own (data/intros.json); those on the cards, on parking and closed roads, are for the drive.
// Who saves data gets the small photo of each stop and no further ones.
const JOURNAL_SIGHTS = 5, JOURNAL_LINE = 90; // so many sights to a stop, so many points to a line on the small map
let journalAt = null; // the route last read and the chapter it was left at
const sparing = () => !!navigator.connection?.saveData;
const morePhotos = id => !sparing() && DATA.MORE_PHOTOS[id] || [];
function shotHtml(id, n, told = '', cover) {
  const p = photoOf(id, n), [w, h] = p.size, what = content(p.caption), strip = !n && sparing();
  return `<figure class="shot${told ? ' told' : ''}"><button type="button" data-shot="${id}"${n ? ` data-n="${n}"` : ''} aria-label="${esc(t('photoOpen', { what }))}"><img src="${photoSrc(id, n, !strip)}" width="${strip ? 1280 : w}" height="${strip ? 533 : h}"${cover ? '' : ' loading="lazy"'} decoding="async" alt=""></button>
    <figcaption>${told || `<span>${esc(what)}</span>`}<small>${[esc(photoBy(p)), ...photoFrom(p, host => host.replace(/^www\./, ''))].join('<i class="sep"></i>')}</small></figcaption></figure>`;
}
// What there is to see at a stop, the sights of a city before the viewpoints of a park: key, name and what the eye meets there.
function sightsOf(id) {
  const views = DATA.INTROS[id]?.views || {};
  return [...(CITY_ATTRACTIONS[id] || []).map(a => [a.id, sightName(a), content(a.why || a.review.replace(/^客觀真實評價：/, ''))]),
    ...(GUIDES[id]?.viewpoints || []).map(v => [v.name, guideName(v.name), content(views[v.name] || ''), v.light])];
}
const sightTold = ([, name, text, light], what) => `<b>${esc(name)}</b> ${text || what ? `<span>${esc(text || what)}</span>` : ''}${light ? ` <small>${esc(t(light))}</small>` : ''}`;
// The photos first, each beside the words on what it shows, then some more sights in words.
function seeHtml(id, cover) {
  const all = sightsOf(id), more = morePhotos(id).map((p, i) => [p, i + 1]).filter(([, n]) => cover?.id !== id || cover.n !== n), shown = new Set(more.map(([p]) => p.sight));
  const words = all.filter(x => !shown.has(x[0]) && !order.has(`${id}~${x[0]}`)).slice(0, JOURNAL_SIGHTS);
  return (more.length ? `<div class="shots">${more.map(([p, n]) => { const x = p.sight && all.find(y => y[0] === p.sight); return shotHtml(id, n, x && sightTold(x, content(p.caption))); }).join('')}</div>` : '') +
    (words.length ? `<h5>${esc(t('journalSee'))}</h5><ul>${words.map(x => `<li>${sightTold(x)}</li>`).join('')}</ul>` : '');
}
// A place inside a stop: its own words, and the photo that shows it if we have one.
function leafInside(p, cover) {
  const a = p.of, home = p.stop, n = morePhotos(home).findIndex(x => a && x.sight === a.id) + 1, text = !a ? '' : p.kind === 'sight' ? a.why || a.review.replace(/^客觀真實評價：/, '') : p.kind === 'zone' ? a.note : a.why;
  return `<article>${n && !(cover?.id === home && cover.n === n) ? shotHtml(home, n) : ''}<h4>${esc(innerName(p))}</h4><p class="where">${esc(kindLine(p))}</p>${text ? `<p>${esc(content(text))}</p>` : ''}${p.kind === 'zone' ? `<p>${zoneTip(a)}</p>` : ''}<button type="button" class="link" data-stop="${p.id}">${esc(t('journalCard'))}</button></article>`;
}
function leafStop(id, day, see, cover) {
  if (POIS[id].stop) return leafInside(POIS[id], cover);
  const p = POIS[id], c = state.startDate && CLIMATE[id], m = new Date(day).getUTCMonth(), notice = DATA.NOTICES?.[id], intro = DATA.INTROS[id];
  return `<article>${DATA.PHOTOS[id] && !(cover?.id === id && !cover.n) ? shotHtml(id) : ''}<h4>${esc(nameOf(p))}</h4><p class="where">${dots(placeLine(p), c && t('wxUsual', { m: intl('DateTimeFormat', { month: 'long', timeZone: 'UTC' }).format(day), hi: degrees(c.hi[m], id), lo: degrees(c.lo[m], id), mm: rainText(c.rain[m], id) }))}</p>
    ${p.advisory ? `<p class="cut"><b>${esc(t(`warn_${p.advisory.level}`))}</b> ${esc(content(p.advisory.text))}</p>` : ''}${notice ? `<p class="cut"><b>${esc(t('notice'))}</b> ${esc(content(notice.text))}</p>` : ''}
    ${intro?.text ? `<p>${esc(content(intro.text))}</p>` : `${p.summary ? `<p>${esc(content(p.summary))}</p>` : ''}${p.why ? `<p>${esc(content(p.why))}</p>` : ''}`}${see ? seeHtml(id, cover) : ''}${officialHtml(id)}
    ${p.truth?.fact ? `<p class="truth"><b>${esc(t('truth'))}</b> ${esc(content(p.truth.fact))}</p>` : ''}${intro ? sourceHtml(intro) : ''}<button type="button" class="link" data-stop="${id}">${esc(t('journalCard'))}</button></article>`;
}
// One leaf for each block of the day list. A stop is told where the trip first comes to it; where whole days follow, what to see there stands with them.
function journalLeaves(cover) {
  const told = new Set(), leaves = [];
  plan.days.forEach((d, i) => {
    const run = d.cruise ? +(d.cruise.night === 1) && plan.voyage.nights : runAt(plan.days, i);
    if (!run && !d.cruise?.ashore) return;
    const ids = d.stay ? [d.stay] : d.legs.length ? [...(d.legs[0].part > 1 ? [] : [d.legs[0].from]), ...d.legs.filter(l => l.part === l.parts).map(l => l.to)] : [];
    // after a place inside a city the city itself is told, unless the trip has a stop for it
    const day = plan.clock.days[i].day, later = plan.days[i + 1]?.stay, fresh = [...new Set(ids.flatMap(id => POIS[id].stop && !plan.route.includes(homeOf(id)) ? [id, homeOf(id)] : [id]))].filter(id => !told.has(id) && !isPort(POIS[id]));
    fresh.forEach(id => told.add(id));
    const roads = [...new Set(d.legs.map(legRoad))], drive = d.legs.length && dots(roads.length < 4 && roads.join(' / '), distText(d.miles), hoursText(d.driveHours + d.seaHours));
    leaves.push({ i, run: run || 1, ids: fresh, html: `<section class="leaf" data-leaf="${i}" style="--c:${d.color}"><header><p>${dots(runName(i, run || 1), state.startDate && runDates(i, run || 1))}</p><h3>${esc(d.cruise?.night ? [...dayParts(d, run), t('crCruiseOf', { name: cruiseName(voyageTrip(state.voyage)) })].filter((_, k, l) => k !== l.length - 2).join(` ${arrow()} `) : dayParts(d, run || 1).join(` ${arrow()} `))}</h3>${drive ? `<p>${drive}</p>` : ''}</header>${
      fresh.map(id => leafStop(id, day, id !== later, cover)).join('')}${d.stay && !fresh.length ? `<article>${seeHtml(homeOf(d.stay), cover)}</article>` : ''}${d.cruise?.night ? `<article>${callsHtml(voyageTrip(state.voyage))}</article>` : ''}</section>` });
  });
  return leaves;
}
// The line of the route without a map under it: north is up, and a line across the Pacific stays in one piece. As wide as asked, and as high as
// asked or as the route is, within reason.
function sketchShape(W, high) {
  const rad = Math.PI / 180, y = lat => -Math.log(Math.tan((45 + lat / 2) * rad)) / rad, start = POIS[plan.route[0]];
  const near = lon => lon + 360 * Math.round((start.lon - lon) / 360);
  const lines = routeLines().map(({ pts, color, sea }) => {
    const step = Math.max(1, Math.ceil(pts.length / JOURNAL_LINE)), out = [];
    pts.forEach(([lat, lon], i) => { if (i % step && i < pts.length - 1) return; const last = out.at(-1)?.[0] ?? near(lon); out.push([lon + 360 * Math.round((last - lon) / 360), y(lat)]); });
    return { out, color, sea };
  });
  const dot = id => [near(POIS[id].lon), y(POIS[id].lat)], all = [...lines.flatMap(l => l.out), ...plan.route.map(dot)];
  const [x0, x1, y0, y1] = [0, 1].flatMap(k => { const v = all.map(p => p[k]); return [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]; });
  const H = high || Math.max(110, Math.min(300, W * (y1 - y0) / (x1 - x0 || 1))), k = Math.min(W / (x1 - x0 || 1), H / (y1 - y0 || 1));
  const at = ([a, b]) => [(a - x0) * k + (W - (x1 - x0) * k) / 2, (b - y0) * k + (H - (y1 - y0) * k) / 2].map(n => Math.round(n * 10) / 10);
  return { H, lines: lines.map(({ out, color, sea }) => ({ pts: out.map(at), color, sea })), at: id => at(dot(id)) };
}
function sketchHtml(names) {
  const W = 400, { H, lines, at } = sketchShape(W), pin = (id, r) => { const [a, b] = at(id); return `<circle cx="${a}" cy="${b}" r="${r}"/>`; };
  return `<svg class="sketch" viewBox="-12 -12 ${W + 24} ${Math.round(H) + 24}" role="img" aria-label="${esc(names)}">${lines.map(l => `<polyline points="${l.pts.join(' ')}" stroke="${l.color}"${l.sea ? ' stroke-dasharray="5 5"' : ''}/>`).join('')}${plan.route.length <= 80 ? plan.route.map(id => pin(id, 4)).join('') : ''}${pin(plan.route[0], 7)}</svg>`;
}
// The photo on the cover stands nowhere else in the journal: one of the further photos marked for it, else a wide one, from as far out as there is one.
// A route without any takes the photo of its far end.
function coverOf() {
  const away = id => core.straightMiles(POIS[plan.route[0]], POIS[id]), ids = [...new Set(plan.route.map(id => homeOf(id)))].filter(id => !isPort(POIS[id])).toSorted((a, b) => (b === homeOf(state.end)) - (a === homeOf(state.end)) || away(b) - away(a));
  for (const fit of [p => p.cover, p => p.size[0] > p.size[1] * 1.4]) for (const id of ids) {
    const n = morePhotos(id).findIndex(fit) + 1;
    if (n) return { id, n };
  }
  const id = ids.find(id => DATA.PHOTOS[id]);
  return id && { id, n: 0 };
}
const journalKey = () => `${state.lang} ${state.startDate} ${plan.route} ${plan.days.length}`;
function openJournal() {
  $('journalDialog').showModal();
  renderJournal();
  $('journalTitle').focus();
}
function renderJournal() {
  const box = $('journalBody'), jump = $('journalJump'), key = journalKey(), place = journalAt?.key === key ? journalAt.i : 0;
  const need = ofTrip();
  jump.hidden = !here(need);
  if (!here(need)) return void (box.innerHTML = waiting(need));
  const cover = coverOf(), leaves = journalLeaves(cover), ids = leaves.flatMap(l => l.ids), title = routeTitle(thisRoute());
  const n = ids.reduce((s, id) => s + !!DATA.PHOTOS[id] + morePhotos(id).length, 0), lent = ids.some(id => (CITY_ATTRACTIONS[id] || []).some(a => a.why && !a.sources));
  box.innerHTML = `<div class="cover">${cover ? shotHtml(cover.id, cover.n, '', true) : ''}<div><div><h3>${esc(title)}</h3><p>${dots(distText(tourMiles(plan)), t('journalPhotos', { n: intl('NumberFormat').format(n) }))}</p><p class="hint">${esc(t('journalSeason'))}${sparing() ? ` ${esc(t('journalLite'))}` : ''}</p><p class="hint" id="journalLost" hidden>${esc(t('journalLost'))}</p></div>${sketchHtml(title)}</div></div>` +
    leaves.map(l => l.html).join('') + `<p class="hint">${esc(`${t('englishNote')} ${t('refNote')}`.trim())}${lent ? `<br>${esc(t('sources'))}: <a href="https://en.wikivoyage.org/" target="_blank" rel="noopener">Wikivoyage</a> (CC BY-SA)` : ''}</p>`;
  jump.innerHTML = leaves.map(l => `<option value="${l.i}">${esc(runName(l.i, l.run))}</option>`).join('');
  journalAt = { key, i: 0 };
  box.scrollTop = 0;
  if (place) toLeaf(place);
}
const leafEl = i => $('journalBody').querySelector(`[data-leaf="${i}"]`);
function toLeaf(i) { leafEl(i)?.scrollIntoView({ block: 'start' }); followJournal(); }
// The menu names the leaf in view, and a journal opened again goes on from there.
function followJournal() {
  const box = $('journalBody'), line = box.getBoundingClientRect().top + 80, leaf = [...box.querySelectorAll('.leaf')].findLast(e => e.getBoundingClientRect().top <= line);
  if (!journalAt) return;
  journalAt.i = +(leaf?.dataset.leaf || 0);
  $('journalJump').value = journalAt.i;
}

function poiCard(id) {
  const p = POIS[id], micro = CITY_MICRO[id];
  const notice = DATA.NOTICES?.[id], warn = p.advisory;
  let body = photoHtml(id) + (warn ? `<div class="cut advised ${warn.level}"><h3>${esc(t(`warn_${warn.level}`))}</h3><p>${esc(content(warn.text))}</p>${sourceHtml({ checked: warn.updated, sources: [{ title: 'GOV.UK', url: warn.url }] })}</div>` : '');
  body += notice ? `<div class="cut"><h3>${esc(t('notice'))}</h3><p>${esc(content(notice.text))}</p>${sourceHtml(notice)}</div>` : '';
  const intro = DATA.INTROS[id];
  body += `<p>${esc(content(p.summary))}</p>${intro?.text ? `<p>${esc(content(intro.text))}</p>${sourceHtml(intro)}` : ''}${animeHtml(id)}${limitHtml(id)}${parkingHtml(id)}${nightStopsHtml(id)}${stayHtml(DATA.STAYS.stops[id], id)}${sightsHtml(id)}${seaHtml(id)}${airHtml(id)}${ferriesHtml(id)}${hopsHtml(id)}${transitHtml(id)}${wcHtml(id)}${weatherHtml(id)}${passHtml(id)}${parkHtml(id)}`;
  body += `<h3>${esc(t('truth'))}</h3><p><b>${esc(content(noEmoji(p.truth.badge)))}</b><br>${esc(content(p.truth.fact))}</p>${p.estimated || p.safetyCap ? `<p class="hint">${esc(t({ advisory: 'safetyAdvisedNote', country: 'safetyCountryNote' }[p.safetyCap] || 'safetyGuessNote'))}</p>` : ''}`;
  const check = DATA.CHECKS.stops[id];
  body += factsHtml(p) + (check ? sourceHtml({ checked: DATA.CHECKS.checked, sources: check.sources }) + (check.open ? `<p class="hint">${esc(t('cardOpen'))}</p>` : '') : '') + licenceHtml(p) + landHtml(p) + sosHtml(p);
  if (micro) {
    body += `<div class="row-between"><h3>${esc(t('zonesTitle'))}</h3><button type="button" class="link" data-card="fly">${esc(t('viewZones'))}</button></div>
      <ul class="zones">${micro.zones.map(z => `<li class="t-${z.tier}"><div><button type="button" data-sight="${insideKey('zone', z)}">${esc(content(z.name))}</button><span>${z.score} ${esc(z.grade)}</span></div>${esc(content(z.note))}<small>${zoneTip(z)}</small>${sourceHtml(z)}</li>`).join('')}</ul>
      <p class="hint">${esc(t('legApprox'))}${micro.zones[0].sources ? `<br>${esc(t('scoreRule'))}` : ''}</p>`;
    if (micro.viral?.length) body += `<h3>${esc(t('photoSpots'))}</h3><ul class="links">${micro.viral.map(v => `<li><button type="button" data-sight="${insideKey('view', v)}">${esc(content(noEmoji(v.name)))}</button></li>`).join('')}</ul>`;
    if (micro.foods?.length) {
      const seen = micro.foods.filter(f => f.url);
      body += `<h3>${esc(t('foods'))}</h3><ul class="foods">${micro.foods.map(f => `<li><b>${esc(content(noEmoji(f.name)))}</b>${f.why ? `<small>${esc(content(f.why))}</small>` : ''}</li>`).join('')}</ul>`
        + (seen.length ? sourceHtml({ checked: seen[0].checked, sources: seen.map(f => ({ title: f.title, url: f.url })) }) : '');
    }
  }
  const unis = campusesBy([id], NEAR_CAMPUS), ports = portsBy([id], NEAR_PORT);
  if (unis.length) body += `<h3>${esc(t('uniNear'))}</h3>${campusRows(unis)}`;
  if (ports.length) body += `<h3>${esc(t('crNear'))}</h3>${portRows(ports)}`;
  body += socialHtml(socialTags(p)) + noteHtml(CITY_ATTRACTIONS[id] || GUIDES[id]);

  const sub = `<span>${esc(placeLine(p))}</span><span>${esc(t(p.type === 'city' ? 'typeCity' : 'typePark'))}</span><span>${esc(t(p.estimated ? 'safetyGuess' : 'safetyScore'))} ${score(p.safety)}</span>`;
  return cardHead(nameOf(p) === p.localName ? nameOf(p) : `${nameOf(p)} ${p.localName}`, sub) + `<div class="body">${body}</div>${tripFoot(id)}`;
}
// What can be done with a place, a stop or one inside it: into the trip, or where it starts or ends.
function tripFoot(id) {
  const on = order.has(id), end = id === state.end;
  return `<footer>${id === state.origin ? `<p>${esc(t('isOrigin'))}</p>`
    : (end ? `<button type="button" data-card="loop">${esc(t('makeLoop'))}</button>` : `<button type="button" data-card="toggle"${on ? '' : ' class="primary"'}>${esc(t(on ? 'removeStop' : 'addStop'))}</button>`) +
      `<button type="button" data-card="origin">${esc(t('setOrigin'))}</button>${end ? '' : `<button type="button" data-card="end">${esc(t('setEnd'))}</button>`}`}</footer>`;
}
const insideKey = (kind, a) => core.insideId('', kind, a).slice(1); // the part of its id after that of the stop
// The first few sights, and the rest on request.
const FIRST_SIGHTS = 6;
function sightsHtml(id) {
  const all = CITY_ATTRACTIONS[id] || [];
  if (!all.length) return '';
  const row = a => `<li><button type="button" data-sight="${a.id}">${esc(sightName(a))}</button><small>${dots(a.kind && t(`kind_${a.kind}`), stayText(DATA.STAYS.sights[a.id]), a.book === 'must' && t('bookMust'))}</small></li>`;
  const rest = all.slice(FIRST_SIGHTS);
  return `<div class="row-between"><h3>${esc(t(isPark(id) ? 'parkSights' : 'attractions'))} ${all.length}</h3><button type="button" class="link" data-card="sights">${esc(t('showPlace'))}</button></div>
    <p class="hint">${esc(t('insideHint'))}</p>${sightsTime(all)}<ul class="links">${all.slice(0, FIRST_SIGHTS).map(row).join('')}</ul>${rest.length ? `<details data-section="sights"${openSections.has('sights') ? ' open' : ''}><summary>${esc(t('moreSights', { n: rest.length }))}</summary><ul class="links">${rest.map(row).join('')}</ul></details>` : ''}`;
}
// The Chinese part of a sight's name, or the name visitors with another language will find on signs.
function sightName(a) {
  if (state.lang.startsWith('zh')) return content(a.name);
  return apart(a.i18n?.[I18N_FIELD[state.lang]] || a.name.match(NAME_SPLIT)?.[2] || content(a.name));
}
const siteLink = url => url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">${esc(t('officialSite'))}</a></p>` : '';
// Above what a card says of a place inside a stop: back to the stop, and where it is.
const insideTop = city => `<p class="acts inside"><button type="button" class="link" data-card="back">${esc(t('back', { name: city }))}</button><button type="button" class="link" data-card="show">${esc(t('showPlace'))}</button></p>`;
// Shorter entries: what is there, whether to book, and the official page for the hours of the day.
function briefCard(p, city, foot) {
  const a = p.of;
  return cardHead(sightName(a), `<span>${esc(kindLine(p))}</span><span>${esc(t(`kind_${a.kind}`))}</span>`) +
    `<div class="body">${insideTop(city)}<p>${esc(content(a.why))}</p>${stayHtml(DATA.STAYS.sights[a.id])}
      ${a.book ? `<h3>${esc(t('booking'))}</h3><p>${esc(t({ must: 'bookMust', advised: 'bookAdvised', none: 'bookNone' }[a.book]))}</p>` : ''}
      ${a.note ? `<h3>${esc(t('beforeYouGo'))}</h3><p>${esc(content(a.note))}</p>` : ''}
      <p class="hint">${esc(t(a.sources ? 'briefChecked' : 'briefUnread'))}</p>${siteLink(a.url)}
      ${a.sources ? sourceHtml(a) : `<small class="src">${esc(t('sources'))}: <a href="https://en.wikivoyage.org/" target="_blank" rel="noopener">Wikivoyage</a> (CC BY-SA)</small>`}
      <p class="acts">${directions(a)}</p>${noteHtml(false)}</div>${foot}`;
}
// A quarter with its safety score, and a photo spot: all there is on them, and the sights that lie in the quarter.
function zoneCard(p, city, foot) {
  const z = p.of, [lats, lons] = [0, 1].map(i => z.coords.map(c => c[i])), within = (v, l) => v >= Math.min(...l) && v <= Math.max(...l);
  const sights = (CITY_ATTRACTIONS[p.stop] || []).filter(a => within(a.lat, lats) && within(a.lon, lons)).slice(0, 12);
  return cardHead(innerName(p), `<span>${esc(kindLine(p))}</span><span>${esc(t('safetyScore'))} ${score(`${z.score} ${z.grade}`, z.tier)}</span>`) +
    `<div class="body">${insideTop(city)}<p>${esc(content(z.note))}</p><p>${zoneTip(z)}</p>${sourceHtml(z)}<p class="hint">${esc(t('legApprox'))}${z.sources ? `<br>${esc(t('scoreRule'))}` : ''}</p>${stayHtml(core.stayOf(p.id))}
      ${sights.length ? `<h3>${esc(t('zoneSights'))}</h3><ul class="links">${sights.map(a => `<li><button type="button" data-sight="${a.id}">${esc(sightName(a))}</button><small>${esc(stayText(DATA.STAYS.sights[a.id]))}</small></li>`).join('')}</ul>` : ''}
      <p class="acts">${directions(p)}</p>${noteHtml(false)}</div>${foot}`;
}
const viewCard = (p, city, foot) => cardHead(innerName(p), esc(kindLine(p))) + `<div class="body">${insideTop(city)}${p.of.why ? `<p>${esc(content(p.of.why))}</p>` : ''}${stayHtml(core.stayOf(p.id))}<p class="acts">${directions(p)}</p>${noteHtml(false)}</div>${foot}`;
function campusCard(id) {
  const p = POIS[id], lists = DATA.UNI_LISTS, on = order.has(id);
  const near = STOPS.map(x => ({ x, d: core.straightMiles(p, x) })).sort((a, b) => a.d - b.d)[0];
  const body = `${p.why ? `<p>${esc(content(p.why))}</p>` : ''}
    <h3>${esc(t('uniEnter'))}</h3><p><b>${esc(t(p.enter ? `enter_${p.enter}` : 'enter_unknown'))}</b></p>${p.tour ? `<p>${esc(content(p.tour))}</p>` : ''}${siteLink(p.url)}
    <h3>${esc(t('uniRank'))}</h3><ul class="lines">${['qs', 'us'].filter(k => p[k]).map(k => `<li><a href="${esc(lists[k].url)}" target="_blank" rel="noopener">${esc(lists[k].title)}</a>: ${esc(t('uniPlace', { n: p[k] }))}</li>`).join('')}</ul>
    ${weatherHtml(id)}
    <h3>${esc(t('uniStop'))}</h3><ul class="links"><li><button type="button" data-open="${near.x.id}">${esc(nameOf(near.x))}</button><small>${esc(distText(Math.max(1, near.d)))}</small></li></ul>
    <p class="hint">${esc(t('uniNoScore'))}</p><p class="acts">${directions(p)}</p>${sourceHtml(p)}${noteHtml(true)}`;
  const foot = id === state.origin ? `<p>${esc(t('isOrigin'))}</p>`
    : id === state.end ? `<button type="button" data-card="loop">${esc(t('makeLoop'))}</button>`
    : `<button type="button" data-card="toggle"${on ? '' : ' class="primary"'}>${esc(t(on ? 'removeStop' : 'addStop'))}</button>`;
  const place = placeLine(p), town = state.lang.startsWith('zh') && p.town ? content(p.town) : '';
  return cardHead(state.lang.startsWith('zh') ? `${nameOf(p)} ${p.latinName}` : nameOf(p), `<span>${esc(place)}${town && !place.includes(town) ? ` ${esc(town)}` : ''}</span><span>${esc(t('typeCampus'))}</span>`) +
    `<div class="body">${body}</div><footer>${foot}<button type="button" data-card="show">${esc(t('showPlace'))}</button></footer>`;
}
// ===================================================================== cruise ports and lines
const CRUISE = DATA.CRUISE;
const monthName = m => intl('DateTimeFormat', { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2027, m - 1, 15));
// Months as runs, 5–9 or 11–3 across the new year.
function monthsText(list) {
  const has = new Set(list), next = m => m % 12 + 1, prev = m => (m + 10) % 12 + 1;
  if (has.size === 12) return t('crAllYear');
  const runs = [];
  for (let m = 1; m <= 12; m++) {
    if (!has.has(m) || has.has(prev(m))) continue;
    let end = m;
    while (has.has(next(end))) end = next(end);
    runs.push(end === m ? monthName(m) : `${monthName(m)}–${monthName(end)}`);
  }
  return runs.join(listSep());
}
const regionName = code => t(`cr_${code}`);
const portRegions = p => [...new Set(CRUISE.ports[p.id].trips.map(x => x.region))].slice(0, 3).map(regionName).join(' / ');
const cruiseName = x => readable() ? content(x.name) : regionName(x.region);
const nightsText = ([a, b]) => t('crNights', { n: a === b ? a : `${a}–${b}` });
const lineName = id => { const l = CRUISE.lines[id]; return state.lang.startsWith('zh') ? content(l.name.match(NAME_SPLIT)?.[1] || l.name) : l.latin; };
const linesFrom = port => [...new Set(port.trips.flatMap(x => x.lines || []))];
const chip = k => `<button type="button" data-line="${k}">${esc(lineName(k))}</button>`;
const listSep = () => /^(zh|ja)/.test(state.lang) ? '、' : rtl() ? '، ' : ', ', semi = () => /^(zh|ja)/.test(state.lang) ? '；' : rtl() ? '؛ ' : '; ', colon = () => /^(zh|ja)/.test(state.lang) ? '：' : ': ';
function fareHtml(f) {
  const day = intl('DateTimeFormat', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(f.seen));
  const p = intl('NumberFormat', { style: 'currency', currency: f.cur, maximumFractionDigits: 0 }).format(f.from);
  return `<p class="fare">${esc(t('crPrice', { s: content(f.sailing), cabin: t(`cabin_${f.cabin}`), p, d: day }))} ${outLink(f.url, t('officialSite'))}</p>`;
}
const callsHtml = x => `<p>${esc(t('crCalls') + colon())}${esc(x.calls.map(guideName).join(` ${arrow()} `))}</p>${x.scenic?.length ? `<p>${esc(t('crScenic') + colon())}${esc(x.scenic.map(guideName).join(listSep()))}</p>` : ''}`;
function cruiseHtml(x, i, id) {
  const lines = [...(x.lines || []).map(k => `<button type="button" class="link" data-line="${k}">${esc(lineName(k))}</button>`), ...(x.others || []).map(y => esc(content(y)))];
  const mine = state.voyage?.port === id && state.voyage.trip === x.name;
  const act = x.ends_at ? `<p class="hint">${esc(t('crEndsAway', { name: guideName(x.ends_at) }))}</p>`
    : mine ? `<p class="planned"><b>${esc(t('crPlanned'))}</b> <button type="button" class="link" data-card="unvoyage">${esc(t('crRemove'))}</button></p>`
    : `<button type="button" class="add" data-card="voyage" data-trip="${i}">${esc(t('crPlan'))}</button>`;
  return `<li${mine ? ' class="mine"' : ''}><div class="row-between"><b>${esc(content(x.name))}</b><small>${dots(nightsText(x.nights), monthsText(x.months))}</small></div>
    ${content(x.name).includes(regionName(x.region)) ? '' : `<small>${esc(regionName(x.region))}</small>`}
    ${callsHtml(x)}
    ${x.to ? `<p>${esc(t('crOneWay', { name: nameOf(POIS[x.to]) }))}${x.to_note ? ` ${esc(content(x.to_note))}` : ''}</p>` : ''}${x.plan_note ? `<p class="hint">${esc(content(x.plan_note))}</p>` : ''}
    <p>${esc(t('crLines') + colon())}${lines.join(listSep())}</p>${x.price ? fareHtml(x.price) : ''}<p>${outLink(x.url, pageName(x))}</p>${act}</li>`;
}
// ===================================================================== sightseeing flights: helicopters, small planes, seaplanes and balloons
const AIR = DATA.AIR, AIR_KINDS = ['helicopter', 'plane', 'seaplane', 'balloon'];
let RIDES = [];
// The name they use themselves; one in Chinese or Japanese script only for those who read it.
const ownName = x => !inChinese() && (state.lang === 'ja' && x.japan || !/[\u3040-\u9fff]/.test(x.latin)) ? x.latin : content(x.name);
const rideName = ownName, flyer = r => AIR.operators[r.op], flyerName = ownName;
const flyerTitle = o => inChinese() && flyerName(o) !== o.latin ? `${flyerName(o)} ${o.latin}` : flyerName(o);
const ridePrice = r => t(r.price.per === 'person' ? 'airFrom' : 'airFromAll', { p: intl('NumberFormat', { style: 'currency', currency: r.price.cur, maximumFractionDigits: 0 }).format(r.price.amount) });
const rideFacts = r => [t(`air_${r.kind}`), r.air_min && t('airAloft', { m: minutesText(r.air_min) }), r.total_h && t('airTotal', { h: hoursText(r.total_h) }), r.price && ridePrice(r)];
// Some texts give the address of a report: it becomes a link.
const airText = s => esc(content(s)).replace(/https:\/\/[^\s）；。，、]+/g, u => outLink(u, t('airSource')));
const airRules = x => `${x.note ? `<p>${airText(x.note)}</p>` : ''}${x.rules.length ? `<ul class="lines">${x.rules.map(r => `<li>${airText(r.what)} ${outLink(r.url, t('airSource'))}</li>`).join('')}</ul>` : ''}`;
function airHtml(id) {
  const rides = AIR.rides[id];
  if (!rides) return AIR.places[id] ? `<h3>${esc(t('air'))}</h3>${airRules(AIR.places[id])}` : ''; // stopped or banned here: say so
  return `<div class="row-between"><h3>${esc(t('air'))} ${rides.length}</h3><button type="button" class="link" data-card="air">${esc(t('airAll'))}</button></div>
    <ul class="links air">${rides.map((r, i) => `<li><button type="button" data-ride="${i}">${esc(rideName(r))}</button><small>${dots(...rideFacts(r))}</small></li>`).join('')}</ul>`;
}
function rideCard(id, i) {
  const r = AIR.rides[id][i], o = flyer(r), place = AIR.places[id], city = nameOf(POIS[id]), mapped = r.from.lat != null, far = mapped && core.straightMiles(POIS[id], r.from);
  const body = `<p>${airText(r.sees)}</p>
    <dl class="ride">${factRow('airTime', esc([r.air_min && t('airAloft', { m: minutesText(r.air_min) }), r.total_h && t('airTotal', { h: hoursText(r.total_h) })].filter(Boolean).join(listSep())))}
      ${factRow('airPrice', r.price && `${esc(ridePrice(r))} <small>${esc(t('checkedOn', { d: dayOf(r.price.asOf) }))}${r.price.note ? ` · ${airText(r.price.note)}` : ''}</small>`)}
      ${factRow('airMonths', r.months && esc(monthsText(r.months)))}${factRow('airWhen', r.when && airText(r.when))}
      ${factRow('airPlace', (mapped ? `<button type="button" class="link" data-go="${r.from.lat},${r.from.lon}">${esc(content(r.from.name))}</button>` : esc(content(r.from.name))) + (far > 30 ? ` <small>${esc(t('airFar', { name: city, d: distText(far) }))}</small>` : ''))}
      ${factRow('airLimits', r.limits && airText(r.limits))}${factRow('airWeather', r.weather && airText(r.weather))}${factRow('airBook', r.book && airText(r.book))}</dl>
    ${r.note ? `<p class="hint">${airText(r.note)}</p>` : ''}${sourceHtml({ checked: r.checked, sources: [{ title: o.latin, url: r.url }] })}
    ${place ? `<h3>${esc(t('airRules'))}</h3>${airRules(place)}` : ''}
    <h3>${esc(t('airOperator'))}</h3><p><b>${esc(flyerTitle(o))}</b> ${outLink(o.url, t('officialSite'))}</p>
    ${o.phone ? `<p>${telLink(o.phone.tel, content(o.phone.show))}${o.phone.note ? ` <small>${esc(content(o.phone.note))}</small>` : ''}</p>` : ''}
    <p>${o.licence ? `${airText(o.licence.what)} ${outLink(o.licence.url, t('airSource'))}${o.licence.weak ? ` <small>${esc(t('airLicenceOwn'))}</small>` : ''}` : esc(t('airLicenceNone'))}</p>
    <h3>${esc(t('crSafety'))}</h3><p class="hint">${esc(t('airSafetyNote'))}</p>
    ${o.accidents.length ? `<ul class="lines">${o.accidents.map(eventRow).join('')}</ul>` : `<p>${esc(t('airAccidentsNone'))}</p>`}${o.safety_note ? `<p class="hint">${airText(o.safety_note)}</p>` : ''}`;
  return cardHead(rideName(r), `<span>${esc(t(`air_${r.kind}`))}</span><span>${esc(city)}</span>`) +
    `<div class="body">${body}${noteHtml(true)}</div><footer><button type="button" data-card="back">${esc(t('back', { name: city }))}</button></footer>`;
}
// Every flight on one list, by continent and country, or one kind at a time.
function renderAir(q) {
  const { group, land, air } = picker, all = RIDES.filter(r => !air || r.kind === air), at = r => landAt(r.stop);
  const row = r => `<li><button type="button" data-fly="${r.stop}/${r.i}"><b>${esc(rideName(r))}</b><span class="rank">${esc(nameOf(POIS[r.stop]))}</span><small>${dots(...rideFacts(r), flyerName(flyer(r)))}</small></button></li>`;
  const kinds = `<div class="segmented kinds">${['', ...AIR_KINDS].map(k => `<button type="button" data-kind="${k}" aria-pressed="${k === (air || '')}">${esc(t(k ? `air_${k}` : 'airAny'))}</button>`).join('')}</div>`;
  const list = rides => {
    const by = {};
    for (const r of rides) (by[at(r)] ||= []).push(r);
    return Object.entries(by).map(([c, rs]) => [countryName(c), rs]).sort((a, b) => b[1].length - a[1].length || byName(a[0], b[0]))
      .map(([name, rs]) => `<h3>${esc(name)}</h3><ul class="tours">${rs.sort((a, b) => byName(nameOf(POIS[a.stop]), nameOf(POIS[b.stop]))).map(row).join('')}</ul>`).join('');
  };
  if (q) {
    const found = all.filter(r => has(fold([rideName(r), bothSimplified(r.name), r.name, r.latin, flyer(r).name, flyer(r).latin].join('\n')), q) || has(haystack().get(r.stop), q) || inArea(POIS[r.stop], q));
    $('originBody').innerHTML = kinds + (found.length ? list(found) : `<p class="empty">${esc(t('noResults', { q: picker.q.trim() }))}</p>`);
    return;
  }
  const groups = GROUPS.filter(g => RIDES.some(r => core.continentOf(POIS[r.stop]) === g));
  $('originRegions').innerHTML = groups.map(g => `<button type="button" data-region="${g}" aria-pressed="${g === group}">${esc(t('reg' + g))}</button>`).join('');
  const here = all.filter(r => core.continentOf(POIS[r.stop]) === group), lands = [...new Set(here.map(at))].map(c => [countryName(c), c]).sort((a, b) => byName(a[0], b[0]));
  const choose = lands.length < 2 ? '' : `<div class="tour-by"><select id="tourLand" aria-label="${esc(t('tourLand'))}"><option value="">${esc(t('tourLands'))}</option>${lands.map(([name, c]) => `<option value="${c}"${c === land ? ' selected' : ''}>${esc(`${name} (${here.filter(r => at(r) === c).length})`)}</option>`).join('')}</select></div>`;
  $('originBody').innerHTML = kinds + choose + (list(land ? here.filter(r => at(r) === land) : here) || `<p class="empty">${esc(t('airNoKind'))}</p>`);
}
function openAir(id = '') {
  openPicker('air');
  showOrigin({ group: POIS[id] ? core.continentOf(POIS[id]) : picker.group, air: '' });
}
function chooseRide(key) {
  const [stop, i] = key.split('/'), ride = AIR.rides[stop][i], from = ride.from.lat == null ? POIS[stop] : ride.from;
  $('originDialog').close();
  openCard(stop, null, null, +i);
  engine().setView(besideCard(from, 12), true);
}

// ===================================================================== scheduled flights between islands
const HOPS = DATA.HOPS;
let HOP_KEYS = [];
const airportName = code => { const { city } = HOPS.airports[code]; return state.lang.startsWith('zh') ? content(city[0]) : city[1]; };
const airportText = code => `${airportName(code)} ${code}`;
const flightName = c => `${airportText(c.from)} ${arrow()} ${airportText(c.to)}`;
const firm = code => HOPS.airlines[code], firmsOf = key => HOPS.routes[key].airlines.map(x => flyerName(firm(x.code)));
const firmsText = key => { const names = firmsOf(key); return names.length > 2 ? t('hopFirms', { a: names[0], n: names.length }) : listText(names); };
// The flights between two stops, as far as we know them: [{ key, from, to }].
const crossing = (a, b) => {
  const legs = core.hopBetween(a, b)?.legs || [];
  return legs;
};
const minutesOf = key => { const all = HOPS.routes[key].airlines.map(x => x.min).filter(Boolean); return all.length ? Math.min(...all) : 0; };
const farePrice = p => intl('NumberFormat', { style: 'currency', currency: p.cur, maximumFractionDigits: 0 }).format(p.amount);
const inUsd = p => p.amount / (rates?.rates[p.cur] || 1);
const fareText = (p, own) => t(p.round ? 'hopReturn' : 'hopFrom', { p: farePrice(p) + (own && inOwn(p.amount, p.cur) !== null ? ` ≈ ${moneyText(inOwn(p.amount, p.cur))}` : '') });
const lowFare = key => HOPS.routes[key].airlines.map(x => x.price).filter(Boolean).sort((a, b) => !!a.round - !!b.round || inUsd(a) - inUsd(b))[0];
const hopFacts = key => { const min = minutesOf(key), low = lowFare(key); return [min && minutesText(min), firmsText(key), low && fareText(low)]; };
// Flights from a stop: from the airports an island's visitors use, and from the nearest one elsewhere.
const hopsAt = id => core.airportsOf(id).filter(x => x.miles <= (HOPS.airports[x.code].isle ? 95 : 45)).flatMap(x => HOP_KEYS.filter(k => k.split('-').includes(x.code)).map(key => {
  const [a, b] = key.split('-');
  return { key, from: x.code, to: a === x.code ? b : a };
}));
function hopsHtml(id) {
  const list = hopsAt(id);
  if (!list.length) return '';
  return `<div class="row-between"><h3>${esc(t('hops'))} ${list.length}</h3><button type="button" class="link" data-card="hops">${esc(t('airAll'))}</button></div>
    <ul class="links air">${list.map(c => `<li><button type="button" data-hop="${c.from}-${c.to}">${esc(flightName(c))}</button><small>${dots(...hopFacts(c.key))}</small></li>`).join('')}</ul>`;
}
const eventRow = x => `<li><b>${esc(dayOf(x.date))}</b> <span>${esc([x.deaths ? t('crDeaths', { n: x.deaths }) : '', x.missing ? t('airMissing', { n: x.missing }) : '', x.injured ? t('airHurt', { n: x.injured }) : ''].filter(Boolean).join(listSep()))}</span> <small>${airText(x.what)} ${outLink(x.url, pageName(x))}${x.news ? ` ${esc(t('airNews'))}` : ''}</small></li>`;
const factRow = (key, text) => text ? `<dt>${esc(t(key))}</dt><dd>${text}</dd>` : '';
const weekdays = list => listText(list.map(d => intl('DateTimeFormat', { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, 0, d)))); // 1 January 2024 was a Monday
// An airline: how it flies this route, then what holds for all its flights.
const sourceLinks = (urls = []) => urls.map((u, i) => ` <span class="nb">${outLink(u, t('airSource') + (urls.length > 1 ? ` ${i + 1}` : ''))}</span>`).join('');
function firmHtml(x) {
  const o = firm(x.code);
  return `<h3>${esc(flyerTitle(o))}</h3>${x.operated_by ? `<p class="hint">${esc(t('hopBy', { name: guideName(x.operated_by) }))}</p>` : ''}${o.banned ? `<p><b>${esc(content(o.banned))}</b>${sourceLinks([HOPS.eu.url])}</p>` : ''}
    <dl class="ride">${factRow('airWhen', [x.flights && airText(x.flights), x.days?.length && x.days.length < 7 && esc(weekdays(x.days))].filter(Boolean).join('<br>'))}${factRow('airTime', x.min && esc(minutesText(x.min)))}${factRow('airMonths', x.months?.length && x.months.length < 12 && esc(monthsText(x.months)))}
      ${factRow('airPrice', x.price ? `${esc(fareText(x.price, true))} <small>${esc(t('checkedOn', { d: dayOf(x.price.asOf) }))}${x.price.note ? ` · ${airText(x.price.note)}` : ''}${x.price.url ? ` ${outLink(x.price.url, t('airSource'))}` : ''}</small>` : esc(t('hopNoFare')))}</dl><p>${outLink(x.url, t('hopTimes'))} · ${outLink(o.url, t('officialSite'))}</p>
    <details class="record"><summary>${esc(t('hopMore'))}</summary>
      <dl class="ride">${factRow('hopBags', o.bags && `${airText(o.bags.what)}${sourceLinks([o.bags.url, ...(o.bags.urls || [])])}`)}${factRow('airLimits', o.small && airText(o.small))}
      ${factRow('hopPhone', o.phone && `${telLink(o.phone.tel, content(o.phone.show))}${o.phone.note ? ` <small>${esc(content(o.phone.note))}</small>` : ''}`)}
      ${factRow('hopHelp', o.help && `${airText(o.help.what)}${o.help.tel ? ` ${telLink(o.help.tel, o.help.show || o.help.tel)}` : ''} ${sourceLinks([o.help.url, ...(o.help.urls || [])])}`)}</dl>
      <h4>${esc(t('crSafety'))}</h4><p class="hint">${esc(t('airSafetyNote'))}</p>${o.banned ? '' : `<p>${esc(t('hopEuOk', { d: dayOf(HOPS.eu.date) }))}${sourceLinks([HOPS.eu.url])}</p>`}
      ${o.accidents.length ? `<ul class="lines">${o.accidents.map(eventRow).join('')}</ul>` : `<p>${esc(t('airAccidentsNone'))}</p>`}${o.safety_note ? `<p class="hint">${airText(o.safety_note)}${sourceLinks(o.safety_urls)}</p>` : ''}</details>`;
}
// ===================================================================== ferries
const FERRIES = DATA.FERRIES;
const portName = key => { const p = FERRIES.ports[key]; return state.lang.startsWith('zh') && p.zh ? content(p.zh) : state.lang === 'ja' && p.ja || p.name; };
const ferryName = (i, from) => { const { a, b } = FERRIES.lines[i], back = from === b; return `${portName(back ? b : a)} ${arrow()} ${portName(back ? a : b)}`; };
const shipName = code => { const c = FERRIES.firms[code]; return state.lang.startsWith('zh') && c.zh ? content(c.zh) : state.lang === 'ja' && c.ja || c.name; };
const shipKind = l => t(l.rail ? 'railLeg' : 'ferryLeg'); // the train through the Channel Tunnel carries cars as well
const shipFirms = l => apart(listText(l.firms.map(f => shipName(f.code))));
const vanAsk = l => isRv() && l.car && !l.rv ? t('ferryVanAsk') : ''; // nobody told us whether it takes motorhomes
const sailText = min => min < 120 ? minutesText(min) : hoursText(min / 60);
// What the traveller's own party would pay one way on the cheapest line: everyone, and the car or the motorhome.
function ferryFare(l, f = l.fare) {
  const n = state.costs.people, amount = core.partyFare(l, f, n, isRv());
  return amount === null ? '' : t(!l.car ? 'ferryFarePeople' : isRv() ? 'ferryFareRv' : 'ferryFareCar', { n, p: farePrice({ cur: f.cur, amount }) });
}
// The fares one by one: an adult, a car, a motorhome.
function rawFare(f) {
  if (!f) return '';
  const p = n => { const x = farePrice({ cur: f.cur, amount: n }); return f.low ? t('ferryFrom', { p: x }) : x; };
  return [f.person && t('ferryAdult', { p: p(f.person) }), f.car && t(f.driver ? 'ferryCarDriver' : 'ferryCar', { p: p(f.car) }), f.rv && t(f.driver ? 'ferryVanDriver' : 'ferryVan', { p: p(f.rv) })].filter(Boolean).join(' · ');
}
const shipLink = f => f.book || f.url || f.timetable || FERRIES.firms[f.code].url;
// A line that rests for part of the year: when it sails, and whether that is wrong for the day of the crossing.
function seasonOf(l, day) {
  if (!l.months) return null;
  const bad = day !== null && !l.months.includes(new Date(day).getUTCMonth() + 1);
  return { bad, text: t(bad ? 'ferryShut' : 'ferrySeason', { m: monthsText(l.months) }) };
}
function ferryCard(id, i, from) {
  const l = FERRIES.lines[i], city = nameOf(POIS[id]), ends = from === l.b ? [l.b, l.a] : [l.a, l.b], say = x => x && airText(x);
  const firm = f => {
    const c = FERRIES.firms[f.code], raw = rawFare(f.fare), own = l.firms.length > 1 && ferryFare(l, f.fare);
    const price = [raw && `<b>${esc(raw)}</b>`, f.fare?.person === 0 && !f.price && esc(t('ferryAllIn')), own && esc(own), f.fare?.site && esc(t('ferrySite')), say(f.price)].filter(Boolean).join('<br>');
    return `<h3>${esc(shipName(f.code))}</h3><dl class="ride">${factRow('airWhen', [say(f.often), say(f.season)].filter(Boolean).join('<br>'))}
      ${factRow('airPrice', price ? `${price} <small>${esc(t('checkedOn', { d: dayOf(f.asOf || l.checked) }))}</small>` : esc(t('ferryNoFare')))}${factRow('ferryLimits', say(c.limits))}
      ${factRow('hopPhone', c.phone && telLink(c.phone.replace(/[^\d+]/g, ''), c.phone))}</dl>
      <p>${[f.book && outLink(f.book, t('ferryBook')), f.timetable && f.timetable !== f.book && outLink(f.timetable, t('ferryTimes')), f.url && f.url !== f.timetable && f.url !== f.book && outLink(f.url, t('ferryFares')), c.url && c.url !== f.url && outLink(c.url, t('officialSite'))].filter(Boolean).join(' · ')}</p>
      ${c.safety ? `<details class="record"><summary>${esc(t('crSafety'))}</summary><p>${say(c.safety)}${sourceLinks(c.safetyUrl ? [c.safetyUrl] : [])}</p></details>` : ''}`;
  };
  const season = seasonOf(l, null), part = (key, text) => text ? `<h3>${esc(t(key))}</h3><p>${say(text)}</p>` : '';
  return cardHead(ferryName(i, from), `<span>${esc(shipKind(l))}</span>`) + `<div class="body hop">
    <dl class="ride">${factRow('airTime', l.min && esc(sailText(l.min)))}${factRow('ferryWait', l.wait && esc(sailText(l.wait)))}${factRow('hopCarRow', !l.stopped && [esc(t(l.car ? 'hopTakes' : 'hopNoCars')), vanAsk(l) && `<b>${esc(vanAsk(l))}</b>`].filter(Boolean).join('<br>'))}${factRow('ferryOurs', ferryFare(l) && esc(ferryFare(l)))}
      ${factRow('ferryQuays', ends.map(k => goTo(FERRIES.ports[k], portName(k))).join(' '))}</dl>${season ? `<p>${esc(season.text)}</p>` : ''}${l.stopped ? `<p><b>${say(l.stopped)}</b></p>` : ''}
    ${part('ferryLimits', l.limits)}${part('ferryRental', l.rental)}${part('ferryBorder', l.border)}${l.note ? `<p>${say(l.note)}</p>` : ''}${l.firms.map(firm).join('')}
    <small class="src">${esc(t('checkedOn', { d: dayOf(l.checked) }))}</small>${noteHtml(true)}</div><footer><button type="button" data-card="back">${esc(t('back', { name: city }))}</button></footer>`;
}
const PORT_MILES = 45;
const ferriesAt = id => FERRIES.lines.flatMap((l, line) => [l.a, l.b].filter(k => FERRIES.ports[k].near === id || core.straightMiles(POIS[id], FERRIES.ports[k]) <= PORT_MILES && !core.seaLegType(id, FERRIES.ports[k].near)).map(from => ({ line, from })).slice(0, 1));
const ferryFacts = l => l.stopped ? [t('ferryStopped')] : [l.rail && shipKind(l), sailText(l.min), shipFirms(l), !l.car && t('ferryNoCars')];
function ferriesHtml(id) {
  const list = ferriesAt(id);
  return !list.length ? '' : `<div class="row-between"><h3>${esc(t('ferries'))} ${list.length}</h3><button type="button" class="link" data-card="ferries">${esc(t('airAll'))}</button></div>
    <ul class="links air">${list.map(x => `<li><button type="button" data-hop="ferry:${x.line}:${x.from}">${esc(ferryName(x.line, x.from))}</button><small>${dots(...ferryFacts(FERRIES.lines[x.line]))}</small></li>`).join('')}</ul>`;
}
function altHtml(alt) {
  if (!alt) return '';
  return `<h3>${esc(t('hopWithCar'))}</h3><p>${airText(alt.what)}${alt.hours && !/小時|分鐘/.test(alt.what) ? ` ${esc(t('hopAbout', { h: hoursText(alt.hours) }))}` : ''}${sourceLinks(alt.url ? [alt.url] : [])}</p>${alt.rental ? `<p>${airText(alt.rental)}${sourceLinks(alt.rental_url ? [alt.rental_url] : [])}</p>` : ''}`;
}
function airportHtml(code) {
  const a = HOPS.airports[code], line = x => `<p>${airText(x.what)}${sourceLinks([x.url, ...(x.urls || [])])}</p>`;
  return `<h3>${esc(airportText(code))}</h3>${a.name ? `<p>${goTo(a, state.lang.startsWith('zh') ? content(a.name) : a.latin)}</p>` : ''}${a.rental ? line(a.rental) : ''}${a.town ? line(a.town) : ''}`;
}
// One crossing: a ferry "ferry:line:port" or a flight "AAA-BBB".
function hopCard(id, at) {
  if (at.startsWith('ferry:')) return ferryCard(id, +at.split(':')[1], at.split(':')[2]);
  const [a, b] = at.split('-'), c = { from: a, to: b, key: [`${a}-${b}`, `${b}-${a}`].find(k => HOPS.routes[k]) };
  const r = HOPS.routes[c.key], city = nameOf(POIS[id]);
  const body = `<p class="hint">${esc(t('hopHow'))}</p>${r.stops && r.stops !== '直飛' ? `<p>${airText(r.stops)}</p>` : ''}${r.note ? `<p>${airText(r.note)}${sourceLinks(r.note_urls)}</p>` : ''}
    ${altHtml(r.alt) + r.airlines.map(firmHtml).join('') + [a, b].filter(x => HOPS.airports[x].rental || HOPS.airports[x].town).map(airportHtml).join('')}<small class="src">${esc(t('checkedOn', { d: dayOf(r.checked) }))}</small>`;
  return cardHead(flightName(c), `<span>${esc(t('hopScheduled'))}</span>`) +
    `<div class="body hop">${body}${noteHtml(true)}</div><footer><button type="button" data-card="back">${esc(t('back', { name: city }))}</button></footer>`;
}
// Every flight on one list, by continent and country of the island.
const hopIso = key => { const codes = key.split('-'), isle = codes.find(c => HOPS.airports[c].isle) || codes[0]; return core.countryOf(POIS[HOPS.airports[isle].near]); }, hopLand = key => listLand(hopIso(key));
const hopGroup = key => { const codes = key.split('-'), isle = codes.find(c => HOPS.airports[c].isle) || codes[0]; return core.continentOf(POIS[HOPS.airports[isle].near]); };
function renderHops(q) {
  const { group, land } = picker;
  const row = key => { const [from, to] = key.split('-'); return `<li><button type="button" data-flight="${key}"><b>${esc(`${airportText(from)} – ${airportText(to)}`)}</b><small>${dots(...hopFacts(key))}</small></button></li>`; };
  const list = keys => {
    const by = {};
    for (const k of keys) (by[hopLand(k)] ||= []).push(k);
    by.CN?.sort((a, b) => chinaRank(hopIso(a)) - chinaRank(hopIso(b)));
    return Object.entries(by).map(([c, ks]) => [countryName(c), ks]).sort((a, b) => b[1].length - a[1].length || byName(a[0], b[0])).map(([name, ks]) => `<h3>${esc(name)}</h3><ul class="tours">${ks.map(row).join('')}</ul>`).join('');
  };
  if (q) {
    const words = key => fold([...key.split('-').flatMap(c => { const a = HOPS.airports[c]; return [c, a.city[0], bothSimplified(a.city[0]), a.city[1], a.name || '', a.latin || '', nameOf(POIS[a.near])]; }), ...HOPS.routes[key].airlines.flatMap(x => [firm(x.code).name, bothSimplified(firm(x.code).name), firm(x.code).latin]), countryName(hopIso(key)), countryName(hopLand(key))].join('\n'));
    const found = HOP_KEYS.filter(k => has(words(k), q));
    $('originBody').innerHTML = found.length ? list(found) : `<p class="empty">${esc(t('noResults', { q: picker.q.trim() }))}</p>`;
    return;
  }
  const groups = GROUPS.filter(g => HOP_KEYS.some(k => hopGroup(k) === g));
  $('originRegions').innerHTML = groups.map(g => `<button type="button" data-region="${g}" aria-pressed="${g === group}">${esc(t('reg' + g))}</button>`).join('');
  const here = HOP_KEYS.filter(k => hopGroup(k) === group), lands = [...new Set(here.map(hopLand))].map(c => [countryName(c), c]).sort((a, b) => byName(a[0], b[0]));
  const choose = lands.length < 2 ? '' : `<div class="tour-by"><select id="tourLand" aria-label="${esc(t('tourLand'))}"><option value="">${esc(t('tourLands'))}</option>${lands.map(([name, c]) => `<option value="${c}"${c === land ? ' selected' : ''}>${esc(`${name} (${here.filter(k => hopLand(k) === c).length})`)}</option>`).join('')}</select></div>`;
  $('originBody').innerHTML = `<p class="hint">${esc(t('hopIntro'))}</p>${choose}${list(land ? here.filter(k => hopLand(k) === land) : here) || `<p class="empty">${esc(t('airNoKind'))}</p>`}`;
}
function openHops(id = '') {
  openPicker('hops');
  const has = g => HOP_KEYS.some(k => hopGroup(k) === g), group = POIS[id] ? core.continentOf(POIS[id]) : picker.group;
  showOrigin({ group: has(group) ? group : GROUPS.find(has) });
}
// Every ferry on one list, by continent and by the two countries it joins.
const portStop = k => POIS[FERRIES.ports[k].near], landsOf = l => [...new Set([l.a, l.b].map(k => listLand(FERRIES.ports[k].land || core.countryOf(portStop(k)))))], ferryGroup = l => core.continentOf(portStop(l.b));
function renderFerries(q) {
  const { group, land } = picker, all = FERRIES.lines.map((l, i) => ({ l, i }));
  const row = ({ l, i }) => `<li><button type="button" data-ferry="${i}"><b>${esc(`${portName(l.a)} – ${portName(l.b)}`)}</b><small>${dots(...ferryFacts(l))}</small></button></li>`;
  const list = some => {
    const by = {};
    for (const x of some) (by[landsOf(x.l).map(countryName).sort(byName).join(' – ')] ||= []).push(x);
    return Object.entries(by).sort((a, b) => b[1].length - a[1].length || byName(a[0], b[0])).map(([name, some]) => `<h3>${esc(name)}</h3><ul class="tours">${some.map(row).join('')}</ul>`).join('');
  };
  if (q) {
    const words = l => fold([l.a, l.b].flatMap(k => { const p = FERRIES.ports[k]; return [p.name, p.zh || '', bothSimplified(p.zh || ''), p.ja || '', nameOf(POIS[p.near])]; }).concat(l.firms.flatMap(f => { const c = FERRIES.firms[f.code]; return [c.name, c.zh || '', bothSimplified(c.zh || '')]; })).join('\n'));
    const found = all.filter(x => has(words(x.l), q));
    $('originBody').innerHTML = found.length ? list(found) : `<p class="empty">${esc(t('noResults', { q: picker.q.trim() }))}</p>`;
    return;
  }
  const groups = GROUPS.filter(g => all.some(x => ferryGroup(x.l) === g)), here = all.filter(x => ferryGroup(x.l) === group);
  $('originRegions').innerHTML = groups.map(g => `<button type="button" data-region="${g}" aria-pressed="${g === group}">${esc(t('reg' + g))}</button>`).join('');
  const lands = [...new Set(here.flatMap(x => landsOf(x.l)))].map(c => [countryName(c), c]).sort((a, b) => byName(a[0], b[0]));
  const choose = lands.length < 2 ? '' : `<div class="tour-by"><select id="tourLand" aria-label="${esc(t('tourLand'))}"><option value="">${esc(t('tourLands'))}</option>${lands.map(([name, c]) => `<option value="${c}"${c === land ? ' selected' : ''}>${esc(`${name} (${here.filter(x => landsOf(x.l).includes(c)).length})`)}</option>`).join('')}</select></div>`;
  $('originBody').innerHTML = `<p class="hint">${esc(t('ferryIntro'))}</p>${choose}${list(land ? here.filter(x => landsOf(x.l).includes(land)) : here)}`;
}
function openFerries(id = '') {
  openPicker('ferries');
  const has = g => FERRIES.lines.some(l => ferryGroup(l) === g), group = POIS[id] ? core.continentOf(POIS[id]) : picker.group;
  showOrigin({ group: has(group) ? group : GROUPS.find(has) });
}
function chooseFerry(i) {
  const l = FERRIES.lines[i];
  $('originDialog').close();
  openCrossing(FERRIES.ports[l.b].near, `ferry:${i}:${l.a}`);
}
function chooseFlight(key) {
  const [a, b] = key.split('-').map(c => HOPS.airports[c]), isle = b.isle || !a.isle ? b : a;
  $('originDialog').close();
  openCrossing(isle.near, key);
}
// The ferry or flight whose card is open is on the map: a dashed line, and its two ends with their names. One that the trip
// takes has its line there already.
const CROSSING = '#7c3aed';
function cardCrossing() {
  const at = state.card?.hop;
  if (!at) return null;
  const [, i, from] = at.split(':'), l = FERRIES.lines[i], keys = !l ? at.split('-') : from === l.b ? [l.b, l.a] : [l.a, l.b];
  const ends = keys.map(k => l ? { ...FERRIES.ports[k], name: portName(k) } : { ...HOPS.airports[k], name: airportText(k) });
  const ours = (a, b) => keys.includes(a) && keys.includes(b);
  const own = plan.days.some(d => d.legs.some(x => l ? x.way?.some(w => !w.road && ours(w.from.port, w.to.port)) : x.sea && !x.way && (([hop, more]) => hop && !more && ours(hop.from, hop.to))(crossing(x.from, x.to))));
  return { ends, own, lines: core.seaArcs(...ends).map((pts, n) => ({ pts, color: CROSSING, sea: true, again: n > 0 })) };
}
// The name of the southern end stands below it, so that the two do not cover each other. Both come before the names of green and yellow zones, and after the red ones.
const crossingItems = x => x.ends.map((e, i) => ({ lat: e.lat, lon: e.lon, z: 9000, title: state.labelMode === 'none' ? '' : e.name, open: fitCrossing, html: `<div class="item dot quay"></div>${label(e.lat < x.ends[1 - i].lat ? 'near under' : 'near', e.name, 1.5)}` }));
function fitCrossing() {
  const { ends, lines } = cardCrossing(), name = e => state.labelMode !== 'none' && e.name;
  engine().fit([...ends.map(e => [e.lat, e.lon, name(e)]), ...lines[0].pts], 14);
}
function openCrossing(id, at) {
  openCard(id, null, null, null, at);
  fitCrossing();
}
let crossShown = '';
function showCrossing() {
  const at = state.card?.hop || '';
  if (at === crossShown) return;
  crossShown = at;
  if (!engine().map) return;
  engine().drawCrossing();
  engine().tidy();
}
// Back from there to the card of a stop, whose pin may be out of sight now.
function backToStop(id) {
  const far = state.card.hop && !engine().sees()(POIS[id]);
  openCard(id);
  far ? engine().setView(besideCard(POIS[id], Math.min(engine().view().zoom, 9)), true) : uncover(POIS[id]);
}

// ===================================================================== a cruise in the trip
// A cruise belongs with a trip that starts in the part of the world it leaves from or comes in to.
const fitsFrom = (v, origin) => !!voyageTrip(v) && !!POIS[origin] && [v.port, voyageTrip(v).to].filter(Boolean).some(id => core.continentOf(POIS[id]) === core.continentOf(POIS[origin]));
const voyageFits = origin => fitsFrom(state.voyage, origin);
// The days on land stay as many as they were: a trip planned by days grows or shrinks by the nights on board.
const moreDays = n => { if (state.tripDays) state.tripDays = Math.min(MOST_DAYS, Math.max(0, state.tripDays + n)); };
function addVoyage(port, i) {
  const x = CRUISE.ports[port].trips[i];
  if (!x || x.ends_at) return;
  const v = { port, trip: x.name, nights: nightsFor(x)[0] };
  if (!fitsFrom(v, state.origin)) {
    // no trip yet, or one elsewhere: a new one from the city by the port to the one where the ship comes in
    keepRoute();
    dropPast(state);
    const start = POIS[port].near, end = x.to ? (isPort(POIS[x.to]) ? POIS[x.to].near : x.to) : '';
    rememberStart(start);
    Object.assign(state, FRESH, { origin: start, end: end === start ? '' : end, selected: [start], preset: '', group: core.continentOf(POIS[start]), states: [] });
  } else moreDays(v.nights - (state.voyage?.nights || 0));
  state.voyage = v;
  tripChanged({ fit: true });
  showTab('trip');
  if (isPhone()) { closeCard(); openSheet(true); }
  toast(t('crAdded', { name: cruiseName(x), n: v.nights }));
}
function removeVoyage() {
  if (!state.voyage) return;
  moreDays(-state.voyage.nights);
  state.voyage = null;
  tripChanged({ fit: true });
  toast(t('crRemoved'));
}
function setNights(n) {
  const v = cleanVoyage({ ...state.voyage, nights: n });
  if (!v) return;
  moreDays(v.nights - state.voyage.nights);
  state.voyage = v;
  tripChanged();
  $('dayList').querySelector('[data-voyage-nights]')?.focus();
}
// The drive to the ship and every call.
function fitCruise() {
  const v = plan.voyage, d = plan.days[v.firstNight];
  engine().fit([...d.legs.flatMap(l => core.slicePath(core.roadPath(l.from, l.to), l.fracFrom, l.fracTo)), ...core.cruisePaths(v)[0]]);
  if (isPhone()) openSheet(false);
}
function portCard(id) {
  const p = POIS[id], port = CRUISE.ports[id], near = POIS[p.near];
  const terminal = x => `<li>${goTo(x, guideName(x.name))}${x.url ? ` ${outLink(x.url, t('officialSite'))}` : ''}<small>${directions(x)}</small></li>`;
  const body = `<p>${esc(t('crIntro'))}</p>${siteLink(port.url)}
    <h3>${esc(t('crSeason'))}</h3><p>${esc(monthsText(port.season))}</p>
    ${port.trips.some(x => x.region === 'antarctica') ? `<p><button type="button" class="link" data-ice="guide">${esc(t('iceGuide'))}</button></p>` : ''}
    <h3>${esc(t('crTrips'))} ${port.trips.length}</h3><ul class="cruises">${port.trips.map((x, i) => cruiseHtml(x, i, id)).join('')}</ul>
    <h3>${esc(t('crLinesHere'))}</h3><p class="chips">${linesFrom(port).map(chip).join('')}</p><p class="hint">${esc(t('crLineHint'))}</p>
    <details class="more-lines"><summary>${esc(t('crOtherLines'))}</summary><p class="chips">${Object.keys(CRUISE.lines).filter(k => !linesFrom(port).includes(k)).map(chip).join('')}</p></details>
    <h3>${esc(t('crTerminals'))}</h3><ul class="links">${port.terminals.map(terminal).join('')}</ul>
    <h3>${esc(t('crParking'))}</h3>${port.parking ? `<p>${esc(content(port.parking.text))}</p><p>${outLink(port.parking.url, pageName(port.parking))}</p>` : `<p>${esc(content(port.parking_none))}</p>`}
    ${port.tips?.length ? `<h3>${esc(t('crTips'))}</h3><ul class="lines">${port.tips.map(x => `<li>${esc(content(x))}</li>`).join('')}</ul>` : ''}
    <h3>${esc(t('crSchedule'))}</h3>${port.schedule ? `<p>${outLink(port.schedule.url, pageName(port.schedule))}</p>` : `<p>${esc(content(port.schedule_none))}</p>`}
    <h3>${esc(t('crNearStop'))}</h3><ul class="links"><li><button type="button" data-open="${near.id}">${esc(nameOf(near))}</button><small>${esc(distText(Math.max(1, core.straightMiles(p, near))))}</small></li></ul>
    ${sosHtml(p)}<p class="hint">${esc(t('crHint'))}</p>${sourceHtml(p)}${aiNote()}`;
  const foot = (id === state.origin ? `<p>${esc(t('isOrigin'))}</p>` : `<button type="button" data-card="origin">${esc(t('crStart'))}</button>`) +
    (id === state.end ? `<button type="button" data-card="loop">${esc(t('makeLoop'))}</button>` : id === state.origin ? '' : `<button type="button" data-card="end">${esc(t('crEnd'))}</button>`);
  return cardHead(state.lang.startsWith('zh') ? `${nameOf(p)} ${p.latinName}` : nameOf(p), `<span>${esc(placeLine(p))}</span><span>${esc(t('typePort'))}</span>`) +
    `<div class="body">${body}</div><footer>${foot}<button type="button" data-card="show">${esc(t('showPlace'))}</button></footer>`;
}
const dayOf = s => intl('DateTimeFormat', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(s));
// ===================================================================== Antarctica: where ships land, the ways to get there, and the rules
// Nobody drives there, so its places are no stops: they have dots and names of their own, and dashed lines for the ways that lead to them.
const ICE = DATA.ICE, ICE_COLORS = ['#2563eb', '#7c3aed', '#4f46e5', '#3b82f6', '#9333ea', '#1d4ed8', '#6d28d9', '#4338ca', '#8b5cf6'], ICE_LAT = -53;
const onIce = () => state.group === 'AN' && !state.query.trim();
const iceName = s => state.lang === 'zh-TW' ? s.zh : state.lang === 'zh-CN' ? toSimplified(s.zh) : s.i18n?.[I18N_FIELD[state.lang]] || s.en;
const iceMapName = s => state.labelMode === 'local' || state.labelMode === 'latin' ? s.en : iceName(s);
const iceMark = key => `site:${key}`, iceArea = s => t(`ice_${s.area}`);
const iceStay = w => w.nights ? nightsText(w.nights) : w.days ? (([a, b]) => a === b ? daysText(a) : `${a}–${daysText(b)}`)(w.days) : (([a, b]) => a === b ? hoursText(a) : `${a}–${hoursText(b)}`)(w.hours);
const iceWayName = w => readable() ? content(w.name) : `${t({ ship: 'iceShip', both: 'iceFlyShip', fly: 'iceFly', over: 'iceOver' }[w.kind])} · ${iceStay(w)}`;
const iceWayRow = id => { const w = ICE.ways[id]; return `<li><button type="button" data-ice="way:${id}"><b>${esc(iceWayName(w))}</b><small>${dots(w.from.map(iceName).join(listSep()), iceStay(w), w.months && monthsText(w.months))}</small></button></li>`; };
const iceSiteRow = id => { const s = ICE.sites[id]; return `<li><button type="button" class="open" data-ice="${iceMark(id)}"><b>${esc(iceName(s))}</b><small>${esc(iceArea(s))}</small></button></li>`; };
const iceIds = () => Object.keys(ICE.sites);
function iceList() {
  return `<li><button type="button" class="open" data-ice="guide"><b>${esc(t('iceGuide'))}</b></button></li>` +
    Object.keys(ICE.ways).map(id => { const w = ICE.ways[id]; return `<li><button type="button" class="open" data-ice="way:${id}"><b>${esc(iceWayName(w))}</b><small>${dots(w.from.map(iceName).join(listSep()), iceStay(w))}</small></button></li>`; }).join('') + iceIds().map(iceSiteRow).join('');
}
// The guide to Antarctica when its name is asked for, or a place there, and the places with this name.
function iceFound(q) {
  if (q.length < 2) return [];
  const all = has(fold(['南極洲\n南极洲\nantarctica', t('regAN')].join('\n')), q);
  const found = iceIds().filter(id => { const s = ICE.sites[id]; return has(fold([s.zh, s.alias || '', bothSimplified(`${s.zh} ${s.alias || ''}`), s.en, ...Object.values(s.i18n || {})].join('\n')), q); });
  return [...(all || found.length ? ['guide'] : []), ...found.slice(0, 12).map(iceMark)];
}
const iceHits = q => iceFound(q).map(key => key === 'guide' ? `<li><button type="button" class="open" data-ice="guide"><b>${esc(t('iceGuide'))}</b><small>${esc(t('regAN'))}</small></button></li>` : iceSiteRow(key.slice(5))).join('');
const openIce = key => openCard(Object.keys(CRUISE.ports).find(id => CRUISE.ports[id].trips.some(x => x.region === 'antarctica')) || PORTS[0].id, null, null, null, null, key);
// The place or the whole way in view, and its card.
function showIce(key, map) {
  const [kind, id] = key.split(':'), s = kind === 'site' && ICE.sites[id];
  openIce(key);
  // on a phone the card would cover what is asked for
  if (map && isPhone()) { openSheet(false); closeCard(); if (kind === 'way') onlyWays(id); }
  if (kind === 'way') return engine().fit(ICE.ways[id].lines.flat());
  if (!s || s.lat < -85) return engine().fit(iceIds().filter(k => ['peninsula', 'shetland', 'weddell'].includes(ICE.sites[k].area)).map(k => [ICE.sites[k].lat, ICE.sites[k].lon]));
  const half = 36000 / (256 * 2 ** Math.max(8, s.zoom)), up = half * Math.cos(s.lat * Math.PI / 180) / 2; // 100 pixels to either side, 50 up and down
  engine().fit([[s.lat - up, s.lon - half], [s.lat + up, s.lon + half]]);
}
function iceSiteCard(id) {
  const s = ICE.sites[id], ways = Object.keys(ICE.ways).filter(k => ICE.ways[k].sites.includes(id));
  const body = `<h3>${esc(t('iceSee'))}</h3><p>${esc(content(s.what))}</p><h3>${esc(t('iceRule'))}</h3><p>${esc(content(s.rule))}</p>
    ${s.lat < -85 ? `<p class="hint">${esc(t('iceNoPin'))}</p>` : ''}
    ${ways.length ? `<h3>${esc(t('iceWays'))}</h3><ul class="tours">${ways.map(iceWayRow).join('')}</ul><p class="hint">${esc(t('iceMayNote'))}</p>` : ''}
    <p class="hint">${esc(t('iceNotStop'))}</p>${sourceHtml({ checked: ICE.checked, sources: s.sources })}${aiNote()}`;
  return cardHead(state.lang.startsWith('zh') ? `${iceName(s)} ${s.en}` : iceName(s), `<span>${esc(t('regAN'))}</span><span>${esc(iceArea(s))}</span>`) +
    `<div class="body">${body}</div><footer><button type="button" data-ice="guide">${esc(t('iceGuide'))}</button>${s.lat < -85 ? '' : `<button type="button" data-ice-map="${iceMark(id)}">${esc(t('showPlace'))}</button>`}</footer>`;
}
function iceWayCard(id) {
  const w = ICE.ways[id], port = w.trip && CRUISE.ports[w.trip[0]], i = port ? port.trips.findIndex(x => x.name === w.trip[1]) : -1, mine = i >= 0 && state.voyage?.port === w.trip[0] && state.voyage.trip === w.trip[1];
  const price = p => `<p class="fare">${esc(t('icePrice', { what: content(p.what), p: intl('NumberFormat', { style: 'currency', currency: p.cur, maximumFractionDigits: 0 }).format(p.from), d: dayOf(p.seen) }))} ${outLink(p.url, t('officialSite'))}</p>`;
  const body = `<p>${esc(content(w.what))}</p>
    <h3>${esc(t('iceFrom'))}</h3><p>${esc(w.from.map(iceName).join(listSep()))}</p>
    <h3>${esc(t('iceTime'))}</h3><p>${dots(iceStay(w), w.months && monthsText(w.months))}</p>
    ${w.sites.length ? `<h3>${esc(t('iceMay'))}</h3><p class="chips">${w.sites.map(k => `<button type="button" data-ice="${iceMark(k)}">${esc(iceName(ICE.sites[k]))}</button>`).join('')}</p><p class="hint">${esc(t('iceMayNote'))}</p>` : ''}
    <h3>${esc(t('iceFirms'))}</h3><ul class="lines">${w.firms.map(f => `<li>${f.line ? `<button type="button" class="link" data-line="${f.line}">${esc(lineName(f.line))}</button> ${outLink(f.url, t('officialSite'))}` : outLink(f.url, f.name)}${f.note ? `<small>${esc(content(f.note))}</small>` : ''}</li>`).join('')}</ul>
    ${(w.prices || []).map(price).join('')}${w.prices ? `<p class="hint">${esc(t('icePriceNote'))}</p>` : ''}
    ${i < 0 ? '' : mine ? `<p class="planned"><b>${esc(t('crPlanned'))}</b> <button type="button" class="link" data-card="unvoyage">${esc(t('crRemove'))}</button></p>` : `<p><button type="button" class="wide" data-card="voyage" data-port="${w.trip[0]}" data-trip="${i}">${esc(t('crPlan'))}</button></p>`}
    <p class="hint">${esc(t('iceLines'))}</p>${sourceHtml({ checked: ICE.checked, sources: w.sources })}${aiNote()}`;
  return cardHead(iceWayName(w), `<span>${esc(t('regAN'))}</span><span>${esc(t({ ship: 'iceShip', both: 'iceFlyShip', fly: 'iceFly', over: 'iceOver' }[w.kind]))}</span>`) +
    `<div class="body">${body}</div><footer><button type="button" data-ice="guide">${esc(t('iceGuide'))}</button><button type="button" data-ice-map="way:${id}">${esc(t('iceWayMap'))}</button></footer>`;
}
function iceGuideCard() {
  const rule = r => `<li>${esc(content(r.zh))}${r.tel ? ` ${r.tel.map(x => telLink(x.replace(/\D/g, '').replace(/^/, '+'), x)).join(listSep())}` : ''} ${r.url ? `<small>${outLink(r.url, pageName(r))}</small>` : ''}</li>`;
  const part = (key, title, n, html) => `<div class="guide"><details data-section="${key}"${openSections.has(key) ? ' open' : ''}><summary>${esc(title)}<small>${n}</small></summary>${html}</details></div>`;
  const areas = [...new Set(iceIds().map(id => ICE.sites[id].area))];
  const body = `<p>${esc(t('iceIntro'))}</p>
    <h3>${esc(t('iceWays'))}</h3><ul class="tours">${Object.keys(ICE.ways).map(iceWayRow).join('')}</ul><p class="hint">${esc(t('iceMayNote'))}</p>
    <h3>${esc(t('iceSites'))} ${iceIds().length}</h3>${areas.map(a => { const ids = iceIds().filter(id => ICE.sites[id].area === a); return part(`ice_${a}`, t(`ice_${a}`), ids.length, `<p class="chips">${ids.map(k => `<button type="button" data-ice="${iceMark(k)}">${esc(iceName(ICE.sites[k]))}</button>`).join('')}</p>`); }).join('')}
    <h3>${esc(t('beforeYouGo'))}</h3>${ICE.rules.map(g => part(`iceR_${g.key}`, t(`iceR_${g.key}`), g.list.length, `<ul class="lines">${g.list.map(rule).join('')}</ul>`)).join('')}
    <p class="hint">${esc(t('checkedOn', { d: dayOf(ICE.checked) }))}</p>${aiNote()}`;
  return cardHead(t('iceGuide'), `<span>${esc(t('regAN'))}</span>`) + `<div class="body">${body}</div><footer><button type="button" data-ice-map="guide">${esc(t('showPlace'))}</button></footer>`;
}
const iceCard = key => { const [kind, id] = key.split(':'); return kind === 'site' ? iceSiteCard(id) : kind === 'way' ? iceWayCard(id) : iceGuideCard(); };
// Its lines would mean nothing to a trip in Chile or New Zealand, so they are there only while the map looks at the far south
// or the card of one is open.
const iceNear = () => !!engine().map && (!!iceShown || engine().view().lat < ICE_LAT), iceLegend = () => { const { lat, lon } = engine().view(); renderLegend(nearby([lat, lon])); };
const iceRoutes = () => Object.entries(ICE.ways).flatMap(([way, w], i) => w.lines.map(pts => ({ way, pts, color: ICE_COLORS[i % ICE_COLORS.length], sea: true })));
// While the card of a way is open only its line is drawn, and with the card of a place the ways that lead there.
let iceShown = '';
function onlyWays(...ids) {
  if (ids.join() === iceShown) return;
  iceShown = ids.join();
  if (!engine().map) return;
  engine().seeIce();
  engine().styleLines();
  engine().place?.();
  engine().tidy();
}
const waysOfCard = () => { const [kind, id] = (state.card?.ice || '').split(':'); return kind === 'way' ? [id] : kind === 'site' ? Object.keys(ICE.ways).filter(k => ICE.ways[k].sites.includes(id)) : []; };
// A trip with such a voyage has its own line on the map already.
const hiddenWay = way => !!way && (iceShown ? !iceShown.split(',').includes(way) : !!plan.voyage?.way);
const hideWays = root => { for (const l of root.querySelectorAll('.lbl[data-way]')) l.hidden = hiddenWay(l.dataset.way); };
const iceWayItems = () => Object.entries(ICE.ways).map(([id, w], i) => { const [lat, lon] = w.at || halfWay(w.lines[0]); return { lat, lon: (lon + 540) % 360 - 180, z: 800, open: () => showIce(`way:${id}`), html: `<div class="item lbl day" data-way="${id}" data-p="35" style="--day:${ICE_COLORS[i % ICE_COLORS.length]}">${esc(iceWayName(w))}</div>` }; });
const iceDots = () => iceIds().filter(id => ICE.sites[id].lat >= -85).map(id => {
  const s = ICE.sites[id], from = s.zoom ? ` from${s.zoom}` : '', name = iceMapName(s);
  return { of: iceMark(id), from: s.zoom, lat: s.lat, lon: s.lon, z: 100, title: state.labelMode === 'none' ? '' : name, open: () => { openIce(iceMark(id)); uncover(s); },
    html: `<div class="item dot ice${from}" data-ice="${iceMark(id)}"></div>${label(`near${from}`, name, 40)}` };
});
// By whom each number is for; where a line lists one number per ship, the first few show and the rest fold away.
function helpLines(list, row) {
  return ['family', 'guest', 'medical'].map(k => list.filter(e => e.for === k)).filter(g => g.length).map(g => `<p class="help-for"><b>${esc(t(`crFor_${g[0].for}`))}</b></p>` + (g.length <= 4
    ? `<ul class="sos-lines">${g.map(row).join('')}</ul>`
    : `<ul class="sos-lines">${g.slice(0, 3).map(row).join('')}</ul><details><summary>${esc(t('crMoreNumbers', { n: g.length - 3 }))}</summary><ul class="sos-lines">${g.slice(3).map((e, i) => row(e, i + 3, g)).join('')}</ul></details>`)).join('');
}
function lineCard(portId, id) {
  const l = CRUISE.lines[id], v = CRUISE.vsp, c = CRUISE.cvssa, mine = c.lines[id];
  const help = (e, i, all) => `<li>${telLink(e.tel, e.show)}${e.hours ? ` <span>${esc(content(e.hours))}</span>` : ''}<small>${esc(content(e.note))}${i && all[i - 1].url === e.url ? '' : ` ${outLink(e.url, pageName(e))}`}</small></li>`;
  const event = x => `<li><b>${x.year}${x.ship ? ` ${esc(x.ship)}` : ''}</b>${x.deaths ? ` <span>${esc(t('crDeaths', { n: x.deaths }))}</span>` : ''}<small>${esc(content(x.what))} ${outLink(x.url, pageName(x))}</small></li>`;
  const ships = l.vsp || [];
  const quarters = c.quarters.map(q => q.q);
  const body = `${siteLink(l.url)}
    <h3>${esc(t('crRegions'))}</h3><p>${esc(l.regions.map(regionName).join(listSep()))}${l.ships ? ` · ${esc(t('crShips', { n: l.ships }))}` : ''}</p>
    <h3>${esc(t('crEmergency'))}</h3>${l.emergency.length ? helpLines(l.emergency, help) : `<p>${esc(l.emergency_note ? content(l.emergency_note) : t('crEmergencyNone'))}</p>`}
    ${l.onboard ? `<p><b>${esc(t('crOnboard'))}</b> ${esc(content(l.onboard.text))} ${outLink(l.onboard.url, pageName(l.onboard))}</p>` : ''}
    <h3>${esc(t('crSafety'))}</h3><p class="hint">${esc(t('crSafetyNote'))}</p>
    <div class="guide"><details data-section="vsp"${openSections.has('vsp') ? ' open' : ''}><summary>${esc(t('crVsp'))}<small>${ships.length ? esc(t('crVspSum', { n: ships.length, lo: Math.min(...ships.map(x => x.score)), hi: Math.max(...ships.map(x => x.score)) })) : ''}</small></summary>
      <p class="hint">${esc(t('crVspNote'))}</p>
      ${ships.length ? `<table class="vsp"><tbody>${ships.map(x => `<tr><th>${esc(x.ship)}</th><td>${x.score}${x.score <= 85 ? ` <em>${esc(t('crVspFail'))}</em>` : ''}</td><td>${esc(dayOf(x.date))}</td></tr>`).join('')}</tbody></table>` : `<p>${esc(t('crVspNone'))}</p>`}
      ${sourceHtml({ checked: v.seen, sources: [{ title: v.title, url: v.url }] })}</details></div>
    <div class="guide"><details data-section="cvssa"${openSections.has('cvssa') ? ' open' : ''}><summary>${esc(t('crCvssa'))}<small>${mine ? mine.total : ''}</small></summary>
      <p class="hint">${esc(t('crCvssaNote'))}</p>
      ${!Object.keys(c.lines).length ? `<p>${esc(t('crCvssaOpen'))}</p>` : mine ? `<p>${esc(t('crCvssaSum', { n: mine.total, q: `${quarters[quarters.length - 1]}–${quarters[0]}` }))}</p>
        <ul class="lines">${Object.entries(mine.kinds).filter(([, n]) => n).map(([k, n]) => `<li lang="en">${esc(k)}: ${n}</li>`).join('')}</ul>
        <p class="hint">${esc(quarters.map(q => `${q}: ${mine.by[q] || 0}`).join(' · '))}</p>` : `<p>${esc(t('crCvssaNone'))}</p>`}
      <p>${esc(t('crQuarters'))}: ${c.quarters.map(q => outLink(q.url, q.q)).join(' ')}</p></details></div>
    <div class="guide"><details data-section="incidents"${openSections.has('incidents') ? ' open' : ''}><summary>${esc(t('crIncidents'))}<small>${l.incidents.length}</small></summary>
      <p class="hint">${esc(t('crIncidentsNote'))}</p>
      ${l.incidents.length ? `<ul class="lines">${l.incidents.map(event).join('')}</ul>` : `<p>${esc(t('crIncidentsNone'))}</p>`}</details></div>
    <div class="guide"><details data-section="actions"${openSections.has('actions') ? ' open' : ''}><summary>${esc(t('crActions'))}<small>${l.actions.length}</small></summary>
      <p class="hint">${esc(t('crActionsNote'))}</p>
      ${l.actions.length ? `<ul class="lines">${l.actions.map(event).join('')}</ul>` : `<p>${esc(t('crActionsNone'))}</p>`}</details></div>
    ${sourceHtml({ checked: l.checked || CRUISE.checked, sources: l.sources })}${aiNote()}`;
  return cardHead(lineName(id) === l.latin ? l.latin : `${lineName(id)} ${l.latin}`, `<span>${esc(t(`tier_${l.tier}`))}</span><span>${esc(l.group)}</span>`) +
    `<div class="body">${body}</div><footer><button type="button" data-card="back">${esc(t('back', { name: nameOf(POIS[portId]) }))}</button></footer>`;
}
function insideCard(cityId, key) {
  const p = placeAt(`${cityId}~${key}`), a = p.of, city = nameOf(POIS[cityId]), foot = tripFoot(p.id);
  if (p.kind !== 'sight') return (p.kind === 'zone' ? zoneCard : viewCard)(p, city, foot);
  if (a.brief) return briefCard(p, city, foot);
  return cardHead(sightName(a), esc(kindLine(p))) +
    `<div class="body">${insideTop(city)}<p>${esc(content(a.review.replace(/^客觀真實評價：/, '')))}</p>${stayHtml(DATA.STAYS.sights[a.id])}${factsHtml(a)}${a.official === false ? `<p class="hint">${esc(t('unofficial'))}</p>` : ''}${sourceHtml(a)}${socialHtml(a.tags)}${noteHtml(a.sources)}</div>${foot}`;
}
// A stop too small for this zoom is on the map while its card is open.
const openStop = () => state.card && (state.card.ice || state.card.id);
function markOpenStop() {
  engine().pinStops?.();
  for (const d of document.querySelectorAll('.dot.here')) d.classList.remove('here');
  if (state.card) for (const d of document.querySelectorAll(state.card.ice ? `.dot[data-ice="${CSS.escape(state.card.ice)}"]` : `.dot[data-stop="${CSS.escape(state.card.id)}"]`)) d.classList.add('here');
}
// A way to say that something on this card is wrong. It goes to src/worker.js, so it is only there on the site itself.
const REPORT_ABOUT = ['price', 'hours', 'place', 'closed', 'drive', 'text', 'other']; // as in src/worker.js
function reportBox(key) {
  const box = document.createElement('details');
  box.className = 'report';
  box.dataset.key = key;
  box.innerHTML = `<summary>${esc(t('report'))}</summary><form novalidate>
    <p>${esc(t('reportIntro'))}</p>
    <label><span>${esc(t('reportAbout'))}</span><select name="about"><option value="">${esc(t('reportPick'))}</option>${REPORT_ABOUT.map(k => `<option value="${k}">${esc(t(`report_${k}`))}</option>`).join('')}</select></label>
    <label><span>${esc(t('reportMessage'))}</span><textarea name="message" rows="3" maxlength="1000"></textarea></label>
    <label><span>${esc(t('reportSource'))}</span><input name="source" type="text" maxlength="300" placeholder="${esc(t('reportSourceHint'))}"></label>
    <input name="website" type="text" class="sr" tabindex="-1" autocomplete="off" aria-hidden="true">
    <small>${esc(t('reportPrivacy'))}</small>
    <p role="status"></p>
    <button type="submit" class="wide primary">${esc(t('reportSend'))}</button></form>`;
  return box;
}
// In Chinese whatever the visitor's language, since that is what the data are kept in.
function reportCard() {
  const { id, sight, line, ride, hop, ice } = state.card, sub = sight ? core.inside(id, sight).of.name : line ? CRUISE.lines[line].name : ride != null || hop ? $('cardTitle').textContent : '';
  if (ice) return `南極洲 › ${$('cardTitle').textContent}`;
  return [`${POIS[id].zh} ${POIS[id].latinName}`, sub].filter(Boolean).join(' › ');
}
async function sendReport(form) {
  const news = form.querySelector('[role=status]'), say = key => { news.textContent = t(key); }, x = Object.fromEntries(new FormData(form)), button = form.querySelector('button');
  const missing = !x.about ? 'about' : !x.message.trim() ? 'message' : '';
  if (missing) { say('reportMissing'); return form.elements[missing].focus(); }
  button.disabled = true;
  say('reportSending');
  const about = form.closest('[data-n]')?.dataset.n; // one of the routes visitors offered, else what the card shows
  const body = JSON.stringify({ ...x, card: about ? `旅人投稿 #${about}：${offered.find(o => o.n === +about)?.title}` : reportCard(), key: about ? `offered/${about}` : $('card').dataset.key, lang: state.lang, version: document.querySelector('meta[name=version]').content });
  const status = await fetch('/api/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15e3) }).then(r => r.status, () => 0);
  button.disabled = false;
  say(status === 201 ? 'reportThanks' : status === 429 ? 'reportBusy' : 'reportFailed');
  if (status === 201) for (const el of [...form.children]) if (el !== news) el.remove();
}
function renderCard() {
  const c = state.card, el = $('card');
  markOpenStop();
  el.hidden = !c;
  el.classList.toggle('low', !!c?.hop);
  if (!c) return;
  const top = el.querySelector('.body')?.scrollTop || 0, asked = el.querySelector('.report'), typing = asked?.contains(document.activeElement) ? document.activeElement : null,
    photo = el.querySelector('.photo'), held = ['[data-currency]', '.photo button'].find(x => document.activeElement?.matches(`#card ${x}`));
  const need = c.ice ? cards() : cards(c.id);
  el.innerHTML = !here(need) ? `${c.ice ? cardHead(t('regAN'), '') : cardHead(nameOf(POIS[c.id]), esc(placeLine(POIS[c.id])))}<div class="body">${waiting(need)}</div>` : c.ice ? iceCard(c.ice) : c.sight ? insideCard(c.id, c.sight) : c.line ? lineCard(c.id, c.line) : c.ride != null ? rideCard(c.id, c.ride) : c.hop ? hopCard(c.id, c.hop) : isCampus(POIS[c.id]) ? campusCard(c.id) : isPort(POIS[c.id]) ? portCard(c.id) : poiCard(c.id);
  const again = el.querySelector('.photo');
  if (photo && again?.dataset.key === photo.dataset.key) again.replaceWith(photo); // the same picture stays, so that it does not blink
  el.dataset.key = c.ice ? `antarctica/${c.ice}` : `${c.id}/${c.sight || c.line || c.ride || c.hop || ''}`;
  cardPrices(el.querySelector('.body'), c.id);
  if (here(need) && /^https?:$/.test(location.protocol)) {
    // the weather or the exchange rates may arrive while someone is writing: the same box goes back in
    const key = `${state.lang} ${el.dataset.key}`;
    el.querySelector('.body').append(asked?.dataset.key === key ? asked : reportBox(key));
    typing?.focus({ preventScroll: true });
  }
  if (held) el.querySelector(held)?.focus({ preventScroll: true });
  el.querySelector('.body').scrollTop = top;
}
// On Android, Back closes what lies over the map, the last one opened first, and only then leaves the site. Windows (<dialog>) do so by themselves.
// Elsewhere this would take over Esc, which has its own rules further down.
const BACK = window.CloseWatcher && /Android/.test(navigator.userAgent), backs = {};
function backCloses(what, open, close) {
  if (!BACK || open === !!backs[what]) return;
  if (!open) { backs[what].destroy(); delete backs[what]; return; }
  (backs[what] = new CloseWatcher()).onclose = () => { delete backs[what]; close(); };
}
let cardOpener = null;
function openCard(id, sight = null, line = null, ride = null, hop = null, ice = null) {
  endTap();
  if (!state.card) cardOpener = document.activeElement;
  const at = placeAt(id) && homeOf(id);
  if (at && at !== id) { // a place inside a stop; a crossing to it stands on the card of the stop
    if (line === null && ride === null && hop === null) sight = id.slice(at.length + 1);
    id = at;
  }
  state.card = { id, sight, line, ride, hop, ice };
  backCloses('card', true, closeCard);
  seeTo(true);
  if (!ice) loadLive(id);
  if (!ice) loadWeather(id);
  loadRates();
  $('card').querySelector('.photo[hidden]')?.remove(); // did not load the last time: try again
  renderCard();
  onlyWays(...waysOfCard());
  showCrossing();
  $('card').querySelector('.body').scrollTop = 0;
  $('card').focus({ preventScroll: true });
}
function closeCard() {
  state.card = null;
  backCloses('card', false);
  renderCard();
  onlyWays();
  showCrossing();
  if (cardOpener?.isConnected) cardOpener.focus({ preventScroll: true });
}

// ===================================================================== what the map shows
// Both engines draw from these, so they cannot drift apart.
const isMicro = () => state.zoom >= MICRO_ZOOM;
const TIER_COLOR = { safe: '#10b981', warn: '#eab308', danger: '#f43f5e' };

function routeLines() {
  const lines = [];
  plan.days.forEach(d => d.legs.forEach(l => {
    if (l.way) {
      for (const x of core.crossingPaths(l.way)) lines.push({ ...x, color: d.color, ends: [l.from, l.to] });
    } else if (l.sea) {
      if (l.part === 1) core.seaPaths(l.from, l.to).forEach((pts, i) => lines.push({ pts, color: d.color, sea: true, again: i > 0, ends: [l.from, l.to] }));
    } else {
      for (const x of core.drivePaths(l)) lines.push({ ...x, color: d.color });
    }
  }));
  if (plan.voyage) core.cruisePaths(plan.voyage).forEach((pts, i) => lines.push({ pts, color: plan.days[plan.voyage.firstNight].color, sea: true, again: i > 0 }));
  return lines;
}
// Spec: routes stay at full strength when planning, and fade to 0.34 inside a city.
function lineStyle() {
  const cross = { crossCasing: { weight: 7.2, opacity: 0.92 }, cross: { weight: 4.2, opacity: 0.94 } }; // asked for, so never faded
  return isMicro() ? { ...cross, casing: { weight: 4.5, opacity: 0.22 }, colour: { weight: 2.5, opacity: 0.34 }, iceCasing: { weight: 4.5, opacity: 0.22 }, ice: { weight: 2.5, opacity: 0.34 } }
    : { ...cross, casing: { weight: 7.2, opacity: 0.92 }, colour: { weight: 4.2, opacity: 0.94 }, iceCasing: { weight: 5, opacity: 0.85 }, ice: { weight: 2.6, opacity: 0.9 } };
}
const label = (cls, text, prio, tier = '') => state.labelMode === 'none' ? '' : `<span class="lbl ${cls}${tier && ' t-' + tier}" data-p="${prio}">${esc(text)}</span>`;

const insideOnTrip = () => [...order.keys()].filter(id => POIS[id].stop);
function stationItems() {
  return [...iceDots(), ...[...Object.values(POIS).filter(isShown), ...insideOnTrip().map(id => POIS[id])].map(p => {
    const on = order.has(p.id), start = p.id === state.origin || p.id === state.end;
    return {
      of: p.id, from: on ? 0 : p.zoom, lat: p.lat, lon: p.lon, z: start ? 3000 : on ? 2000 : 0, title: state.labelMode === 'none' ? '' : mapName(p), open: () => { openCard(p.id); uncover(p); },
      html: on ? `<div class="item">${pinHtml(p.id, 'div')}</div>${label('poi', mapName(p), start ? 5 : CITY_MICRO[p.id] ? 20 : 30)}`
        : `<div class="item dot ${p.type}${p.zoom ? ` from${p.zoom}` : ''}" data-stop="${p.id}"></div>`
    };
  })];
}
// How long each day's drive is, half-way along its longest stretch, and where a long drive stops for the night.
function dayItems() {
  const items = [];
  plan.days.forEach((d, i) => {
    const drives = d.legs.filter(l => !l.sea || l.drive >= 0.5), last = d.legs[d.legs.length - 1];
    if (!drives.length) return;
    const longest = way => core.crossingPaths([way.filter(x => x.road).reduce((a, b) => b.hours > a.hours ? b : a)])[0].pts;
    const pathOf = l => l.way ? longest(l.way) : core.slicePath(core.roadPath(l.from, l.to), l.fracFrom, l.fracTo);
    const [lat, lon] = halfWay(pathOf(drives.reduce((a, b) => (b.drive ?? b.hours) > (a.drive ?? a.hours) ? b : a))), name = `${t('dayN', { n: i + 1 })} ${hoursText(d.driveHours)}`;
    items.push({ lat, lon, z: 1000, open: () => fitDay(i), html: `<div class="item lbl day" data-p="25" style="--day:${d.color}">${esc(name)}</div>` });
    if (last.part < last.parts) {
      const [lat, lon] = (last.way ? core.crossingPaths(last.way).at(-1).pts : pathOf(last)).at(-1);
      items.push({ lat, lon, z: 900, title: t('overnight'), open: () => fitDay(i), html: '<div class="item bed"></div>' });
    }
  });
  if (plan.voyage) {
    const v = plan.voyage, [lat, lon] = halfWay(core.cruisePaths(v)[0]);
    items.push({ lat, lon: (lon + 540) % 360 - 180, z: 1000, open: fitCruise, html: `<div class="item lbl day" data-p="25" style="--day:${plan.days[v.firstNight].color}">${esc(t('crMapLabel', { n: v.nights }))}</div>` });
  }
  return items;
}
function halfWay(path) {
  const step = path.map((p, i) => i ? Math.hypot(p[0] - path[i - 1][0], (p[1] - path[i - 1][1]) * Math.cos(p[0] * Math.PI / 180)) : 0);
  let left = step.reduce((a, b) => a + b, 0) / 2;
  return path[Math.max(0, step.findIndex(s => (left -= s) <= 0))];
}
let sightCities = [];
function microCities(center) {
  return sightCities.filter(id => {
    const [lat, lon] = CITY_MICRO[id]?.center || [POIS[id].lat, POIS[id].lon];
    return Math.abs(lat - center[0]) < 2 && Math.abs(lon - center[1]) < 3;
  });
}
// Between a country and a city: the sights inside the map that stand clear of every stop and of each other (tools/zoom_from.mjs).
let clearSights = [];
function sightsInView() {
  const z = Math.round(state.zoom);
  if (isMicro() || z < 7) return [];
  const seen = engine().sees();
  return clearSights.filter(({ a }) => a.zoom <= z && seen(a));
}
let parkIds = [];
function microParks(center) {
  return parkIds.filter(id => Math.abs(POIS[id].lat - center[0]) < 1.5 && Math.abs(POIS[id].lon - center[1]) < 2);
}
// The shelves with what the map shows between and around the stops: nothing from afar, on the way in what lies on the screen, near by what is drawn around its middle.
function shelvesNear(center) {
  const z = Math.round(state.zoom);
  if (!center || z < 7) return [];
  const seen = isMicro() ? p => Math.abs(p.lat - center[0]) < 2 && Math.abs(p.lon - center[1]) < 3 : engine().sees();
  return [...new Set(STOPS.filter(seen).map(p => shelfOf(p.id)))];
}
// What is worth drawing around this point. The key changes only when the answer does.
function nearby(center) {
  const shelves = shelvesNear(center);
  if (String(shelves) !== String(inSight)) { inSight = shelves; seeTo(); }
  const cities = center && isMicro() ? microCities(center) : [], parks = center && isMicro() ? microParks(center) : [];
  // the zone colours need explaining only when zones are near enough to see
  const zones = cities.some(id => CITY_MICRO[id] && Math.abs(CITY_MICRO[id].center[0] - center[0]) < 0.5 && Math.abs(CITY_MICRO[id].center[1] - center[1]) < 0.8);
  const unis = center && isMicro() ? shownCampuses().filter(p => !order.has(p.id) && Math.abs(p.lat - center[0]) < 1 && Math.abs(p.lon - center[1]) < 1.5) : [];
  const ports = center && isMicro() && HERE.has('routes') ? PORTS.filter(p => isShown(p) && Math.abs(p.lat - center[0]) < 1 && Math.abs(p.lon - center[1]) < 1.5) : [];
  const sights = sightsInView(), wcs = wcInView(center, cities), nights = nightsInView(center), scenes = animeInView(center);
  return { cities, parks, zones, unis, ports, sights, wcs, nights, scenes, key: `${wcs.map(w => w.key)}|${scenes.map(a => a.id)}|${nights.map(x => x.key)}|${cities}|${parks}|${zones}|${unis.map(p => p.id)}|${ports.map(p => p.id)}|${sights.map(s => s.a.id)}|${parks.length && [state.camps, state.travel, state.rvType, state.rvFt, state.startDate, roadsVersion]}|${insideOnTrip()}` };
}
function parkItems(parks) {
  const items = [], seen = new Set();
  const pin = (o, kind, name, prio, html, off, text = '') => {
    const key = `${kind} ${o.lat},${o.lon}`; // neighbouring parks can list the same campground
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ lat: o.lat, lon: o.lon, z: 250, title: name, popup: `<div class="zone-pop"><b>${esc(name)}</b>${html}</div>`, html: `<div class="item spot ${kind}${off ? ' off' : ''}">${text}</div>${label('near', name, prio)}` });
  };
  for (const id of parks) {
    const g = GUIDES[id], r = ROADS.parks[id], steps = r?.drive?.stops || [];
    loadLive(id);
    g?.entrances?.forEach(e => {
      const best = r?.gate?.name === e.name;
      pin(e, best ? 'gate best' : 'gate', best ? `${t('bestGate')}: ${guideName(e.name)}` : guideName(e.name), best ? 6 : 8,
        `${best ? `<span>${esc(content(r.gate.why))}</span>` : ''}${entranceFacts(e)}<span class="acts">${directions(e)}</span>`);
    });
    g?.viewpoints?.forEach(v => {
      const n = steps.indexOf(v.name) + 1;
      pin(v, n ? 'scenic step' : 'scenic', guideName(v.name), 9, `<span>${esc(content(v.note))}</span>${viewFacts(v)}<span class="acts">${directions(v)}</span>`, false, n || '');
    });
    const shut = new Set(); // one sign per road, however many pieces it is drawn in
    parkRoads(id).filter(x => x.shut && x.kind === 'shut' && midPoint(x.lines)).slice(0, 20).forEach(x => {
      const [lat, lon] = midPoint(x.lines), name = x.extra ? x.name : guideName(x.name);
      if (shut.has(name)) return;
      shut.add(name);
      items.push({ lat, lon, z: 260, title: name, popup: roadPopup(x), html: `<div class="item spot noentry"></div>${label('near', `${name} ${t('stShut')}`, 7)}` });
    });
    if (state.camps) campsOf(id).filter(placed).forEach(c => pin(c, 'camp', guideName(c.name), c.rv ? 13 : 14, campHtml(c), isRv() && campFit(c) === 2));
  }
  return items;
}
function microZones(cities) {
  const rank = { safe: 0, warn: 1, danger: 2 }; // the more cautious zone is drawn on top where two overlap
  return cities.flatMap(id => (CITY_MICRO[id]?.zones || []).map(z => ({ ...z, at: core.insideId(id, 'zone', z) }))).sort((a, b) => rank[a.tier] - rank[b.tier]);
}
function zonePopup(z) {
  return `<div class="zone-pop"><b>${esc(content(z.name))}</b>${score(`${z.score} ${z.grade}`, z.tier)}<br>${esc(content(z.note))}<br>${zoneTip(z)}<br><button type="button" class="link" data-inside="${z.at}">${esc(t('insideUse'))}</button></div>`;
}
// 「夫子廟與老城南 Confucius Temple and the old south」 is wider than a phone: on the map a Chinese reader gets the Chinese half, the card has all of it.
// Names that mix the two (「Marina Bay 濱海灣 / Clarke Quay」) stay whole.
const ZONE_SPLIT = new RegExp(`^([${CJK}][${CJK}\\d·–-]*)\\s+[^${CJK}]+$`);
const shortZone = z => content(state.lang.startsWith('zh') && z.name.match(ZONE_SPLIT)?.[1] || z.name);
const shortSight = a => state.lang.startsWith('zh') ? content(a.name.match(NAME_SPLIT)?.[1] || a.name) : sightName(a);
function microItems({ cities, unis, ports, sights, wcs, nights, scenes }) {
  const items = sights.filter(({ id, a }) => !order.has(core.insideId(id, 'sight', a))).map(({ id, a }) => ({ lat: a.lat, lon: a.lon, z: 0, title: state.labelMode === 'none' ? '' : shortSight(a), open: () => { openCard(id, a.id); uncover(a); }, html: '<div class="item spot sight clear"></div>' }));
  for (const w of wcs) items.push({ lat: w.lat, lon: w.lon, z: 150, title: wcName(w), popup: wcPopup(w), html: `<div class="item spot wc${w.who > 1 ? ' ask' : ''}">WC</div>` });
  for (const x of nights) items.push({ lat: x.lat, lon: x.lon, z: 160, title: guideName(x.name), popup: nightPopup(x), html: `<div class="item spot moon${x.sleep === 'yes' ? '' : ' maybe'}"></div>${isMicro() ? label('near', shortPlace(x.name), 9) : ''}` });
  for (const a of scenes) items.push({ lat: a.lat, lon: a.lon, z: 170, title: animeName(a), popup: animePopup(a), wide: true, html: `<div class="item spot anime${isMicro() ? '' : ' far'}"></div>${isMicro() ? label('near', shortAnime(a), 9) : ''}` });
  for (const p of unis) items.push({ lat: p.lat, lon: p.lon, z: 310, title: mapName(p), open: () => { openCard(p.id); uncover(p); }, html: `<div class="item dot campus"></div>${label('near', mapName(p), 9)}` });
  for (const p of ports) for (const x of CRUISE.ports[p.id].terminals) {
    const name = CRUISE.ports[p.id].terminals.length > 1 ? guideName(x.name) : mapName(p);
    items.push({ lat: x.lat, lon: x.lon, z: 320, title: name, open: () => { openCard(p.id); uncover(x); }, html: `<div class="item dot port"></div>${label('near', name, 9)}` });
  }
  for (const id of cities) {
    for (const z of CITY_MICRO[id]?.zones || []) {
      const lat = Math.max(...z.coords.map(c => c[0])); // label sits on the top edge, clear of the colour
      const lon = (Math.min(...z.coords.map(c => c[1])) + Math.max(...z.coords.map(c => c[1]))) / 2;
      items.push({ lat, lon, z: z.tier === 'danger' ? 4000 : 100, html: label('zone', `${shortZone(z)} ${z.score}`, { danger: 1, warn: 2, safe: 3 }[z.tier], z.tier) });
    }
    const spot = (s, kind) => {
      const name = content(noEmoji(s.name));
      items.push({ lat: s.lat, lon: s.lon, z: 200, title: name, popup: `<div class="zone-pop"><b>${esc(name)}</b>${s.why ? `<br>${esc(content(s.why))}` : ''}</div>`, html: `<div class="item spot ${kind}"></div>${label('near', name, 12)}` });
    };
    (CITY_MICRO[id]?.viral || []).forEach(s => {
      const at = core.insideId(id, 'view', s), name = content(noEmoji(s.name));
      if (!order.has(at)) items.push({ lat: s.lat, lon: s.lon, z: 200, title: name, open: () => { openCard(at); uncover(s); }, html: `<div class="item spot view"></div>${label('near', name, 11)}` });
    });
    (TRANSIT.cities[id]?.park || []).forEach(x => items.push({ lat: x.lat, lon: x.lon, z: 270, title: content(x.name), popup: `<div class="zone-pop"><b>${esc(content(x.name))}</b>${lotFacts(x, id)}</div>`,
      html: `<div class="item spot lot">P</div>${label('near', content(x.name), 7)}` }));
    (CITY_MICRO[id]?.foods || []).forEach(s => spot(s, 'food'));
    // Flights from the same airport share one marker, which opens the list on the stop's card.
    const fields = {};
    (AIR.rides[id] || []).forEach((r, i) => r.from.lat != null && (fields[`${r.from.lat.toFixed(2)},${r.from.lon.toFixed(2)}`] ||= []).push({ r, i }));
    for (const list of Object.values(fields)) {
      const { r, i } = list[0], title = list.length > 1 ? `${t('air')} ${list.length}` : rideName(r);
      items.push({ lat: r.from.lat, lon: r.from.lon, z: 280, title, open: () => { openCard(id, null, null, list.length > 1 ? null : i); uncover(r.from); if (list.length > 1) $('card').querySelector('.links.air').previousElementSibling.scrollIntoView(); }, html: `<div class="item spot air">${WINGS}</div>${label('near', title, 8)}` });
    }
    (CITY_ATTRACTIONS[id] || []).forEach(a => {
      if (order.has(core.insideId(id, 'sight', a))) return; // it has a pin of the trip
      const name = shortSight(a);
      items.push({ lat: a.lat, lon: a.lon, z: 300, title: name, open: () => { openCard(id, a.id); uncover(a); }, html: `<div class="item spot sight"></div>${label('near', name, a.brief ? 13 : 10)}` });
    });
  }
  return items;
}
// Hide labels that would cover a more important one. Red zones come first, always.
function declutter(root) {
  hideWays(root);
  const labels = [...root.querySelectorAll('.lbl')].sort((a, b) => a.dataset.p - b.dataset.p);
  const boxes = labels.map(l => l.getBoundingClientRect());
  const frame = $('stage').getBoundingClientRect(), kept = [];
  const hide = boxes.map(b => {
    if (!b.width) return false; // one that waits for a nearer map
    if (b.right < frame.left || b.left > frame.right || b.bottom < frame.top || b.top > frame.bottom) return false;
    if (kept.some(k => b.left < k.right + 3 && b.right > k.left - 3 && b.top < k.bottom + 2 && b.bottom > k.top - 2)) return true;
    kept.push(b);
    return false;
  });
  labels.forEach((l, i) => l.classList.toggle('off', hide[i]));
}

// ===================================================================== engine: Esri tiles on Leaflet
const ESRI = 'https://services.arcgisonline.com/arcgis/rest/services/';
const TILES = {
  roadmap: ['World_Street_Map', 18], terrain: ['World_Topo_Map', 18], satellite: ['World_Imagery', 18],
  labels: ['Reference/World_Boundaries_and_Places', 18],
  // For "hide names". The street canvas has no lettering at city zooms but prints country
  // and sea names further out, so relief stands in for it there.
  plainRelief: ['World_Shaded_Relief', 13], plainStreets: ['Canvas/World_Light_Gray_Base', 16]
};
// Esri has no street or relief tiles past zoom 13-14 in mainland China and South Korea, and answers
// with a grey "no data" picture. Ask for an error instead and enlarge the closest real tile.
const EsriTiles = L.TileLayer.extend({
  initialize(url, options) {
    L.TileLayer.prototype.initialize.call(this, url, options);
    // stop downloading tiles the map has already flown past
    this.on('tileunload tileabort', ({ tile }) => {
      const img = tile.firstChild;
      img.onload = img.onerror = null;
      img.src = L.Util.emptyImageUrl;
    });
  },
  createTile({ x, y, z }, done) {
    const box = document.createElement('div'), img = box.appendChild(new Image());
    let up = 0;
    const load = () => {
      const n = 1 << up;
      Object.assign(img.style, { position: 'absolute', width: `${256 * n}px`, height: `${256 * n}px`, left: `${-256 * (x % n)}px`, top: `${-256 * (y % n)}px` });
      img.src = L.Util.template(this._url, { x: Math.floor(x / n), y: Math.floor(y / n), z: z - up });
    };
    const finish = error => { box.complete = true; done(error, box); };
    box.style.overflow = 'hidden';
    box.complete = false; // Leaflet reads this to decide which tiles to keep while zooming
    img.alt = '';
    img.onload = () => finish(null);
    img.onerror = () => { if (++up <= 5 && z >= up) load(); else finish(new Error('tile')); };
    load();
    return box;
  }
});
// Zoom with one finger, as in the map apps of a phone: a tap, and a second touch soon after it. Moved down the map comes nearer,
// moved up it goes away; lifted at once it comes one step nearer. Leaflet has no such thing, so this moves the map the way its own two-finger zoom does.
const STEP_PX = 80, SOON = 300; // pixels for one zoom step; milliseconds between the two touches
function oneFingerZoom(map) {
  const box = map.getContainer(), apart = (a, f) => Math.hypot(f.clientX - a.x, f.clientY - a.y);
  const within = z => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z));
  let down = null, last = null, pull = null, frame = 0, wait = 0, again = false, owed = false;
  // Where the middle of the map must be for the place under the finger to stay there.
  const middle = z => map.unproject(map.project(pull.place, z).subtract(pull.at.subtract(map.getSize().divideBy(2))), z);
  const finger = e => [...e.touches, ...e.changedTouches].find(f => f.identifier === pull.id);
  const hush = e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  function move(e) {
    hush(e);
    const by = finger(e).clientY - pull.y;
    if (!pull.moved) {
      if (Math.abs(by) < 8) return;
      pull.moved = true;
      map._moveStart(true, false);
    }
    pull.zoom = within(pull.from + by / STEP_PX);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => map._move(middle(pull.zoom), pull.zoom, { pinch: true, round: false }));
  }
  function end(e) {
    hush(e);
    if (![...e.changedTouches].some(f => f.identifier === pull.id)) return;
    for (const [type, fn] of LISTEN) pull.el.removeEventListener(type, fn);
    cancelAnimationFrame(frame);
    const { from, zoom, moved } = pull;
    let to = moved ? Math.round(zoom) : e.type === 'touchend' ? within(from + 1) : from;
    if (moved && to === from && Math.abs(zoom - from) > 0.25) to = within(from + Math.sign(zoom - from)); // a short pull is still a wish
    if (moved) map.options.zoomAnimation ? map._animateZoom(middle(to), to, true, map.options.zoomSnap) : map._resetView(middle(to), to);
    else if (to !== from) map.setZoomAround(pull.at, to);
    pull = last = null;
  }
  const LISTEN = [['touchmove', move], ['touchend', end], ['touchcancel', end]];
  box.addEventListener('touchstart', e => {
    const f = e.changedTouches[0];
    if (pull) return hush(e); // another finger changes nothing
    if (e.touches.length > 1 || map._animatingZoom || e.target.closest('a, button, .leaflet-popup')) { down = last = null; return; }
    if (!last || e.timeStamp - last.time > SOON || apart(last, f) > 40) { last = null; owed = false; down = { time: e.timeStamp, x: f.clientX, y: f.clientY }; return; }
    hush(e);
    clearTimeout(wait);
    owed = !last.clicked;
    map._stop();
    const at = me.follow ? map.getSize().divideBy(2) : map.mouseEventToContainerPoint(f), from = map.getZoom(); // the own place stays in the middle
    pull = { id: f.identifier, el: e.target, y: f.clientY, at, place: map.containerPointToLatLng(at), from, zoom: from, moved: false };
    for (const [type, fn] of LISTEN) pull.el.addEventListener(type, fn, { passive: false }); // on what was touched: it may be taken off the map on the way
  }, { capture: true, passive: false });
  box.addEventListener('touchend', e => {
    if (pull) return;
    const f = e.changedTouches[0];
    last = down && !e.touches.length && e.timeStamp - down.time < 250 && apart(down, f) < 10 ? { time: e.timeStamp, x: f.clientX, y: f.clientY } : null;
    down = null;
  }, true);
  // A card would cover the map before the second touch, so a tap on a dot waits for as long as one may still come.
  // On a busy phone the click of the first tap comes only after the second touch: it belongs to the zoom and opens nothing.
  box.addEventListener('click', e => {
    if (last) last.clicked = true;
    if (again || tap || !last && !owed || !e.target.closest('.leaflet-marker-icon, .leaflet-interactive')) return;
    e.stopPropagation();
    if (owed) { owed = false; return; }
    const el = e.target, { clientX, clientY } = e;
    clearTimeout(wait);
    wait = setTimeout(() => {
      again = true;
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX, clientY }));
      again = false;
    }, Math.max(0, SOON - (e.timeStamp - last.time)));
  }, true);
  return () => !!pull;
}

// The map has a top and a bottom; sideways it goes on for ever. The pictures end at 85 degrees, north and south.
const TOP = 85.0511;
function keepInside(map) {
  const limit = map._limitCenter;
  const bounds = map.options.maxBounds = L.latLngBounds([-TOP, -Infinity], [TOP, Infinity]);
  map._limitCenter = (center, zoom) => limit.call(map, center, zoom, bounds);
  // Leaflet itself only brings the map back once a zoom is over, so the blank beyond the edge would show meanwhile.
  for (const name of ['_move', '_animateZoom']) {
    const own = map[name];
    map[name] = (center, zoom = map.getZoom(), ...rest) => own.call(map, map._limitCenter(center, zoom), zoom, ...rest);
  }
  // A finger stops a map that still glides. Leaflet stops it only at the first move, and then counts from the wrong place.
  map.dragging._draggable.on('down', () => map._panAnim?.stop());
  // For a finger that draws the map. On a tall screen the smallest map would be lower than the screen, so it stays larger there.
  const fresh = () => { map.setMinZoom(Math.max(2, Math.ceil(Math.log2(map.getSize().y / 256)))); };
  map.on('resize', fresh);
  fresh();
}

const leafletEngine = {
  map: null, tiles: [], lines: [], marks: [], stops: [], pins: new Map(), others: [], cityKey: '',
  init() {
    if (this.map) return;
    const map = this.map = L.map('leafletMap', { center: [36.8, -115.6], zoom: 5, zoomControl: false, minZoom: 2, maxZoom: 18, maxBoundsViscosity: 1, bounceAtZoomLimits: false });
    keepInside(map);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    map.createPane('zones').style.zIndex = 390; // below the faded route line
    this.ice = L.layerGroup();
    this.routes = L.layerGroup().addTo(map);
    this.cross = L.layerGroup().addTo(map);
    this.stations = L.layerGroup().addTo(map);
    this.copies = L.layerGroup().addTo(map);
    this.micro = L.layerGroup();
    this.spots = L.layerGroup().addTo(map);
    const pulling = oneFingerZoom(map);
    this.held = () => pulling() || map.touchZoom._zooming;
    map.on('zoomend', () => zoomChanged(map.getZoom()));
    map.on('move', mapMoved);
    map.on('move', () => { if (Math.abs(map.getCenter().lng - this.placedAt) > 30) this.place(); });
    map.on('moveend', () => { this.pinStops(); this.place(); this.seeIce(); this.drawMicro(); this.tidy(); renderHint(); this.answer(); });
  },
  sees() { const b = this.map.getBounds(); return p => b.contains([p.lat, this.near(p.lon)]); },
  // The map repeats sideways without end: going west from America reaches a second Asia. So everything
  // is drawn on the copy of the world that is nearest to the middle of the screen.
  near(lon) { return lon + 360 * Math.round((this.map.getCenter().lng - lon) / 360); },
  place() {
    this.placedAt = this.map.getCenter().lng;
    const moved = (l, by) => l.pts.map(([lat, lon]) => [lat, lon + by]);
    for (const m of this.marks) {
      const lon = this.near(m.it.lon);
      if (lon !== m.lon) m.layer.setLatLng([m.it.lat, m.lon = lon]);
    }
    for (const l of this.lines) {
      const by = this.near(l.mid) - l.mid;
      if (by !== l.by) l.layer.setLatLngs(moved(l, l.by = by));
    }
    // Zoomed right out, a wide screen shows some places twice.
    this.copies.clearLayers();
    const b = this.map.getBounds(), west = b.getWest(), east = b.getEast(), style = lineStyle();
    if (east - west > 360) for (const side of [-360, 360]) {
      const seen = lon => lon + side > west && lon + side < east;
      for (const l of this.lines) if (this.map.hasLayer(l.layer) && seen(l.mid + l.by)) L.polyline(moved(l, l.by + side), { ...l.layer.options, ...style[l.kind], ...(hiddenWay(l.way) && { opacity: 0 }) }).addTo(this.copies);
      for (const m of this.marks) if (this.map.hasLayer(m.layer) && seen(m.lon)) this.marker(m.it, m.lon + side).addTo(this.copies);
    }
  },
  show(on) { $('leafletMap').hidden = !on; if (on) { this.init(); this.map.invalidateSize(); } },
  setBase() {
    this.tiles.forEach(l => l.remove());
    const add = (key, minZoom = 0, maxZoom = 18) => new EsriTiles(`${ESRI}${TILES[key][0]}/MapServer/tile/{z}/{y}/{x}?blankTile=false`, { minZoom, maxZoom, maxNativeZoom: TILES[key][1], attribution: `Tiles © Esri | ${OSM}` })
      .on('tileerror', tileFailed).on('tileload', () => { tileErrors = -1; }).addTo(this.map);
    const plain = state.labelMode === 'none';
    if (state.base === 'satellite') this.tiles = plain ? [add('satellite')] : [add('satellite'), add('labels')];
    else if (!plain) this.tiles = [add(state.base)];
    else if (state.base === 'terrain') this.tiles = [add('plainRelief')];
    else this.tiles = [add('plainRelief', 0, MICRO_ZOOM - 1), add('plainStreets', MICRO_ZOOM)];
  },
  view() { const c = this.map.getCenter().wrap(); return { lat: c.lat, lon: c.lng, zoom: this.map.getZoom() }; },
  setView(v, smooth) { const at = [v.lat, this.near(v.lon)]; smooth ? this.map.flyTo(at, v.zoom, { duration: 0.9 }) : this.map.setView(at, v.zoom, smooth === false ? { animate: false } : undefined); },
  at(x, y) { const p = this.map.containerPointToLatLng([x, y]).wrap(); return { lat: p.lat, lon: p.lng }; },
  drawSpots() {
    const { items, ring } = spotItems();
    this.spots.clearLayers();
    if (ring) L.circle([ring.lat, this.near(ring.lon)], { radius: ring.metres, pane: 'zones', color: RING.color, weight: RING.line, fillOpacity: RING.fill, interactive: false }).addTo(this.spots);
    items.forEach(it => this.marker(it).addTo(this.spots));
    this.tidy();
  },
  zoomBy(d) { this.map.setZoom(this.map.getZoom() + d); },
  fit(pts, most = 9) {
    if (pts.length === 1) return this.setView({ lat: pts[0][0], lon: pts[0][1], zoom: most - 1 });
    // Los Angeles and Tokyo belong on one screen across the Pacific, not the long way round.
    const span = list => Math.max(...list) - Math.min(...list), lons = pts.map(p => p[1]), east = lons.map(x => x < 0 ? x + 360 : x);
    const use = span(east) < span(lons) ? east : lons, mid = (Math.max(...use) + Math.min(...use)) / 2, by = this.near(mid) - mid;
    const at = pts.map((p, i) => [p[0], use[i] + by, p[2]]), m = margins(at, most, most > 9);
    this.map.fitBounds(L.latLngBounds(at.map(p => [p[0], p[1]])), { paddingTopLeft: [m.left, m.top], paddingBottomRight: [m.right, m.bottom], maxZoom: most });
  },
  answer() {
    const it = askedPin(this.micro.getLayers().map(m => m.it));
    if (it) this.micro.getLayers().find(m => m.it === it).openPopup();
  },
  marker(it, lon = this.near(it.lon)) {
    const m = L.marker([it.lat, lon], { icon: L.divIcon({ className: '', html: it.html, iconSize: [0, 0] }), keyboard: false, interactive: !!(it.open || it.popup), zIndexOffset: it.z });
    if (it.title && !it.html.includes('"lbl poi')) m.bindTooltip(esc(it.title), { className: 'tip', direction: 'top', offset: [0, -8] });
    if (it.open) m.on('click', it.open);
    // one with pictures stays clear of the buttons on top, and on a phone of those down the side, which would lie on its closing sign; where it is higher than the
    // map it scrolls, or the map would move on until the pin is out of sight, and the popup gone with it
    const side = isPhone() ? 46 : 6, room = this.map.getSize();
    if (it.popup) m.bindPopup(() => pricedPopup(it.popup, it.lat, it.lon), it.wide ? { maxWidth: Math.min(360, room.x - side - 44), maxHeight: Math.max(110, room.y - 130), offset: [0, -12], autoPanPaddingTopLeft: [rtl() ? side : 6, 62], autoPanPaddingBottomRight: [rtl() ? 6 : side, 6] } : { maxWidth: 290 });
    m.it = it;
    return m;
  },
  // A small stop gets its pin once the map is near enough to show it and close by, or its card is open. There are more of them than of all others.
  pinStops() {
    const z = Math.round(this.map.getZoom()), around = this.map.getBounds().pad(1), open = openStop();
    for (const it of this.stops) {
      if (this.pins.has(it.key) || it.from && it.of !== open && (it.from > z || !around.contains([it.lat, this.near(it.lon)]))) continue;
      const lon = this.near(it.lon);
      this.pins.set(it.key, { it, lon, layer: this.marker(it, lon).addTo(this.stations) });
    }
    this.marks = [...this.pins.values(), ...this.others];
  },
  make(kind, list, group) {
    return list.filter(l => !l.again).map(l => ({
      kind, way: l.way, pts: l.pts, mid: (l.pts[0][1] + l.pts.at(-1)[1]) / 2, by: 0, layer: L.polyline(l.pts, { color: /casing/i.test(kind) ? '#ffffff' : l.color, dashArray: l.sea ? '10 9' : null, lineCap: l.sea ? 'butt' : 'round', lineJoin: 'round', interactive: false }).addTo(group)
    }));
  },
  mark(it, group) { return { it, group, lon: this.near(it.lon), layer: this.marker(it).addTo(group) }; },
  drawCrossing() {
    const x = cardCrossing(), line = x && !x.own ? x.lines : [];
    this.cross.clearLayers();
    this.lines = [...this.lines.filter(l => !/^cross/.test(l.kind)), ...this.make('crossCasing', line, this.cross), ...this.make('cross', line, this.cross)];
    this.others = [...this.others.filter(m => m.group !== this.cross), ...(x ? crossingItems(x).map(it => this.mark(it, this.cross)) : [])];
    this.styleLines();
    this.pinStops();
    this.place();
  },
  draw() {
    this.routes.clearLayers();
    // a flight over the date line comes twice, once for each side; one is enough here, as place() moves it
    this.ice.clearLayers();
    const route = routeLines(), ice = iceRoutes();
    this.lines = [...this.make('iceCasing', ice, this.ice), ...this.make('ice', ice, this.ice), ...this.make('casing', route, this.routes), ...this.make('colour', route, this.routes)];
    this.styleLines();
    // Most stops look the same as before: their pins stay, since hundreds of new ones take a phone a good while.
    this.stops = stationItems().map(it => ({ ...it, key: [it.lat, it.lon, it.z, it.title, it.html].join('|') }));
    const keys = new Set(this.stops.map(it => it.key));
    for (const m of this.others) this.stations.removeLayer(m.layer);
    for (const [key, m] of this.pins) if (!keys.has(key)) { this.stations.removeLayer(m.layer); this.pins.delete(key); }
    this.others = [...dayItems().map(it => this.mark(it, this.stations)), ...iceWayItems().map(it => this.mark(it, this.ice))];
    this.seeIce();
    this.drawCrossing();
    this.drawSpots();
    this.cityKey = '';
    this.drawMicro();
    this.tidy();
  },
  seeIce() {
    const see = iceNear();
    if (this.map.hasLayer(this.ice) === see) return;
    see ? this.ice.addTo(this.map) : this.ice.remove();
    iceLegend();
  },
  styleLines() { const s = lineStyle(); this.lines.forEach(l => l.layer.setStyle(hiddenWay(l.way) ? { ...s[l.kind], opacity: 0 } : s[l.kind])); },
  drawMicro() {
    const at = this.map.getCenter(), c = at.wrap(), by = Math.round(at.lng - c.lng), around = nearby([c.lat, c.lng]), { cities, parks } = around, key = `${around.key}|${by}`;
    if (!isMicro() && !around.sights.length && !around.nights.length && !around.scenes.length) { if (this.map.hasLayer(this.micro)) { this.micro.remove(); renderLegend(around); } return; }
    this.micro.addTo(this.map);
    if (key === this.cityKey) return;
    this.cityKey = key;
    const moved = pts => pts.map(p => Array.isArray(p[0]) ? moved(p) : [p[0], p[1] + by]);
    const told = this.micro.getLayers().find(m => m.it && m.isPopupOpen())?.it; // the closures of a park arrive a moment after its pins
    this.micro.clearLayers();
    microZones(cities).forEach(z => L.polygon(moved(z.coords), { pane: 'zones', color: TIER_COLOR[z.tier], weight: 2, fillOpacity: 0.28 }).bindPopup(zonePopup(z), { maxWidth: 290 }).addTo(this.micro));
    parkLines(parks).forEach(l => PARK_LINE[l.kind].forEach(({ dash, ...s }, i) =>
      L.polyline(moved(l.pts), { ...s, dashArray: dash?.join(' '), lineCap: dash ? 'butt' : 'round', interactive: !i }).bindPopup(() => pricedPopup(l.popup, ...l.pts[0]), { maxWidth: 290 }).addTo(this.micro)));
    [...microItems(around), ...parkItems(parks)].forEach(it => this.marker(it).addTo(this.micro));
    if (told && !looking()) this.micro.getLayers().find(m => m.it?.popup && m.it.lat === told.lat && m.it.lon === told.lon && m.it.title === told.title)?.openPopup();
    renderLegend(around);
  },
  refreshMicro() { if (this.map) { this.drawMicro(); this.tidy(); } },
  tidy() {
    // Asked for many times in a row, it is done once, before the next picture: to look where the names stand the browser must lay out the whole page.
    this.soon ||= requestAnimationFrame(() => { this.soon = 0; declutter($('leafletMap')); });
    // Leaflet reports the end of a zoom while its markers are still gliding, so look again once they are at rest.
    clearTimeout(this.settle);
    this.settle = setTimeout(() => declutter($('leafletMap')), 320);
  },
  onZoom() { this.styleLines(); this.drawMicro(); }
};
let tileErrors = 0;
function tileFailed() { if (tileErrors >= 0 && ++tileErrors === 8) toast(t('toastTiles')); }

// ===================================================================== engine: Google Maps
const googleEngine = {
  map: null, lines: [], polys: [], cityKey: '',
  // Google's road and terrain maps of mainland China use GCJ-02; its satellite imagery does not.
  pos(lat, lon) { return state.base === 'satellite' ? { lat, lng: lon } : core.wgs84ToGcj02(lat, lon); },
  init() {
    if (this.map) return;
    const g = google.maps;
    const map = this.map = new g.Map($('googleMap'), {
      center: { lat: 36.8, lng: -115.6 }, zoom: 5, minZoom: 2, restriction: { latLngBounds: { north: TOP, south: -TOP, west: -180, east: 180 }, strictBounds: true }, disableDefaultUI: true, clickableIcons: false, gestureHandling: 'greedy',
      streetViewControl: true, streetViewControlOptions: { position: g.ControlPosition.RIGHT_CENTER }
    });
    this.info = new g.InfoWindow();
    const engine = this;
    // One overlay holds every HTML marker, so pins and labels look the same as on Leaflet.
    class Items extends g.OverlayView {
      constructor() { super(); this.el = document.createElement('div'); this.items = []; }
      onAdd() { this.getPanes().overlayMouseTarget.append(this.el); }
      onRemove() { this.el.remove(); }
      set(items) {
        this.items = items.map(it => {
          const el = document.createElement('div');
          el.style.cssText = `position:absolute;width:0;height:0;z-index:${it.z}`;
          el.innerHTML = it.html;
          const hit = el.querySelector('.item');
          if (hit) {
            hit.title = it.title || '';
            g.OverlayView.preventMapHitsFrom(hit);
            hit.addEventListener('click', () => it.open ? it.open() : engine.popup(it.popup, engine.pos(it.lat, it.lon)));
          }
          return { it, el, at: new g.LatLng(engine.pos(it.lat, it.lon)) };
        });
        this.el.replaceChildren(...this.items.map(i => i.el));
        this.draw();
      }
      draw() {
        const proj = this.getProjection();
        if (!proj) return;
        for (const i of this.items) {
          const p = proj.fromLatLngToDivPixel(i.at);
          i.el.style.left = `${p.x}px`;
          i.el.style.top = `${p.y}px`;
        }
        engine.tidy();
      }
    }
    this.stations = new Items();
    this.micro = new Items();
    this.spots = new Items();
    this.ice = new Items();
    this.cross = new Items();
    this.ice.setMap(map);
    this.stations.setMap(map);
    this.micro.setMap(map);
    this.spots.setMap(map);
    this.cross.setMap(map);
    map.addListener('zoom_changed', () => zoomChanged(map.getZoom()));
    map.addListener('bounds_changed', mapMoved);
    map.addListener('idle', () => { this.seeIce(); this.drawMicro(); this.tidy(); renderHint(); this.answer(); });
  },
  sees() { const b = this.map.getBounds(); return p => !!b && b.contains(this.pos(p.lat, p.lon)); },
  answer() { const it = askedPin(this.micro.items.map(x => x.it)); if (it) this.popup(it.popup, this.pos(it.lat, it.lon)); },
  popup(html, at) { // a plain place or one of Google's own
    const n = v => typeof v === 'function' ? v.call(at) : v;
    this.info.setContent(pricedPopup(html, n(at.lat), n(at.lng))); this.info.setPosition(at); this.info.open(this.map); },
  show(on) { $('googleMap').hidden = !on; if (on) this.init(); },
  setBase() {
    const plain = state.labelMode === 'none';
    this.map.setOptions({
      mapTypeId: state.base === 'satellite' ? (plain ? 'satellite' : 'hybrid') : state.base,
      styles: plain ? [{ elementType: 'labels', stylers: [{ visibility: 'off' }] }] : null
    });
  },
  view() {
    const c = this.map.getCenter(), lat = c.lat(), lon = c.lng(), s = this.pos(lat, lon);
    return { lat: 2 * lat - s.lat, lon: 2 * lon - s.lng, zoom: Math.round(this.map.getZoom()) };
  },
  at(x, y) {
    const p = this.spots.getProjection()?.fromContainerPixelToLatLng(new google.maps.Point(x, y));
    if (!p) return null;
    const s = this.pos(p.lat(), p.lng());
    return { lat: 2 * p.lat() - s.lat, lon: 2 * p.lng() - s.lng };
  },
  drawSpots() {
    const { items, ring } = spotItems();
    this.ring?.setMap(null);
    this.ring = ring && new google.maps.Circle({ center: this.pos(ring.lat, ring.lon), radius: ring.metres, strokeColor: RING.color, strokeWeight: RING.line, fillColor: RING.color, fillOpacity: RING.fill, clickable: false, map: this.map });
    this.spots.set(items);
  },
  setView(v, smooth) { const c = this.pos(v.lat, v.lon); smooth ? this.map.panTo(c) : this.map.setCenter(c); this.map.setZoom(v.zoom); },
  zoomBy(d) { this.map.setZoom(this.map.getZoom() + d); },
  fit(pts, most = 9) {
    if (pts.length === 1) return this.setView({ lat: pts[0][0], lon: pts[0][1], zoom: most - 1 });
    const b = new google.maps.LatLngBounds();
    pts.forEach(([lat, lon]) => b.extend(this.pos(lat, lon)));
    this.map.fitBounds(b, margins(pts, 21, most > 9));
  },
  make(kind, list = routeLines(), map = this.map) {
    return list.map(l => {
      const color = /casing/i.test(kind) ? '#ffffff' : l.color;
      if (l.sea) {
        const pts = l.pts.map(c => this.pos(c[0], c[1]));
        return { kind, way: l.way, sea: true, color, layer: new google.maps.Polyline({ path: pts, strokeOpacity: 0, clickable: false, zIndex: { casing: 1, colour: 2, crossCasing: 3, cross: 4 }[kind] || 0, map }) };
      }
      return { kind, color, layer: new google.maps.Polyline({ path: l.pts.map(c => this.pos(c[0], c[1])), strokeColor: color, clickable: false, zIndex: kind === 'casing' ? 1 : 2, map: this.map }) };
    });
  },
  drawCrossing() {
    const x = cardCrossing(), line = x && !x.own ? x.lines : [], old = this.lines.filter(l => /^cross/.test(l.kind));
    old.forEach(l => l.layer.setMap(null));
    this.lines = [...this.lines.filter(l => !old.includes(l)), ...this.make('crossCasing', line), ...this.make('cross', line)];
    this.styleLines();
    this.cross.set(x ? crossingItems(x) : []);
  },
  draw() {
    this.lines.forEach(l => l.layer.setMap(null));
    this.lines = [...this.make('iceCasing', iceRoutes(), null), ...this.make('ice', iceRoutes(), null), ...this.make('casing'), ...this.make('colour')];
    this.iceSeen = false;
    this.ice.set([]);
    this.seeIce();
    this.drawCrossing();
    this.stations.set([...stationItems(), ...dayItems()]);
    this.drawSpots();
    this.cityKey = '';
    this.drawMicro();
  },
  seeIce() {
    const see = iceNear();
    if (see === this.iceSeen) return;
    this.iceSeen = see;
    for (const l of this.lines) if (/ice/.test(l.kind)) l.layer.setMap(see ? this.map : null);
    this.ice.set(see ? iceWayItems() : []);
    iceLegend();
  },
  styleLines() {
    const s = lineStyle();
    for (const l of this.lines) {
      const { weight, opacity } = s[l.kind];
      if (l.way) l.layer.setOptions({ visible: !hiddenWay(l.way) });
      l.layer.setOptions(l.sea
        ? { icons: [{ icon: { path: 'M 0,-5 0,5', strokeColor: l.color, strokeOpacity: opacity, strokeWeight: weight, scale: 1 }, offset: '5px', repeat: '19px' }] }
        : { strokeWeight: weight, strokeOpacity: opacity });
    }
  },
  drawMicro() {
    const c = this.map.getCenter();
    const around = nearby(c && [c.lat(), c.lng()]), { cities, parks, key } = around;
    if (key === this.cityKey) return;
    this.cityKey = key;
    this.polys.forEach(p => p.setMap(null));
    this.polys = microZones(cities).map(z => {
      const poly = new google.maps.Polygon({
        paths: z.coords.map(c => this.pos(c[0], c[1])), strokeColor: TIER_COLOR[z.tier], strokeWeight: 2,
        fillColor: TIER_COLOR[z.tier], fillOpacity: 0.28, zIndex: 0, map: this.map
      });
      poly.addListener('click', ev => this.popup(zonePopup(z), ev.latLng));
      return poly;
    });
    parkLines(parks).forEach(l => PARK_LINE[l.kind].forEach((s, i) => {
      const line = new google.maps.Polyline({ path: l.pts.map(c => this.pos(c[0], c[1])), clickable: !i, zIndex: 3 + i, map: this.map, strokeColor: s.color, strokeWeight: s.weight,
        strokeOpacity: s.dash ? 0 : s.opacity,
        icons: s.dash && [{ icon: { path: `M 0,0 0,${s.dash[0]}`, strokeColor: s.color, strokeOpacity: s.opacity, strokeWeight: s.weight, scale: 1 }, offset: '0', repeat: `${s.dash[0] + s.dash[1]}px` }] });
      if (!i) line.addListener('click', ev => this.popup(l.popup, ev.latLng));
      this.polys.push(line);
    }));
    this.micro.set([...microItems(around), ...parkItems(parks)]);
    renderLegend(around);
  },
  refreshMicro() { if (this.map) this.drawMicro(); },
  tidy() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => declutter($('googleMap'))); },
  onZoom() { this.styleLines(); this.drawMicro(); }
};

// ===================================================================== map control
const engine = () => state.engine === 'gmaps' ? googleEngine : leafletEngine;
function drawMap() { engine().draw(); markOpenStop(); renderMapUi(); }
function zoomChanged(z) {
  state.zoom = z;
  engine().onZoom();
  renderMapUi();
}
// Stops must not end up behind the buttons along the top of the map.
const underTop = () => document.querySelector('.map-top').getBoundingClientRect().bottom - $('stage').getBoundingClientRect().top + 16;
// Names stand above their pins and are wider than them. Where one would be cut off at the edge or by the buttons, what is
// needed there comes off the margin across from it: the map moves, and the zoom stays as it was.
const ruler = document.createElement('canvas').getContext('2d');
const flatX = lon => (lon + 180) / 360 * 256, flatY = lat => 128 - 128 * Math.atanh(Math.sin(lat * Math.PI / 180)) / Math.PI, latAt = y => Math.atan(Math.sinh(Math.PI * (1 - y / 128))) * 180 / Math.PI;
function margins(pts, maxZoom, town = false) { // in a city the box that explains the signs is taller
  const { width: whole, height, left: edge } = $('stage').getBoundingClientRect(), card = $('card').getBoundingClientRect(), hop = !!state.card?.hop, aside = (state.card?.ice || hop) && !isPhone() ? rtl() ? edge + whole - card.left : card.right - edge : 0;
  const width = whole - aside, top = underTop(), foot = hop ? 58 + (isPhone() ? height - cardTop() : 0) : !town ? 44 : isPhone() ? 105 : 165, edges = hop && isPhone() ? 62 : 44, xs = pts.map(p => flatX(p[1])), ys = pts.map(p => flatY(p[0]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = 2 ** Math.min(maxZoom, Math.floor(Math.round(100 * Math.log2(Math.min((width - 2 * edges) / (x1 - x0), (height - top - foot) / (y1 - y0)))) / 100)); // rounded the way Leaflet does it
  ruler.font = `650 13px ${getComputedStyle(document.body).fontFamily}`;
  let left = -40, right = -40, up = 0; // what is missing at each edge, or below zero what there is to spare
  pts.forEach(([, , name], i) => {
    if (!name) return;
    const x = width / 2 + (xs[i] - (x0 + x1) / 2) * scale, y = (top + height - foot) / 2 + (ys[i] - (y0 + y1) / 2) * scale, half = ruler.measureText(name).width / 2 + 12;
    left = Math.max(left, half - x), right = Math.max(right, x + half - width), up = Math.max(up, top - 12 - (y - 38));
  });
  const side = left > 0 ? Math.max(0, Math.min(left, -right)) : right > 0 ? -Math.min(right, -left) : 0, down = Math.min(28, up);
  return { top: top + down, right: edges - side + (rtl() ? aside : 0), bottom: foot - down, left: edges + side + (rtl() ? 0 : aside) };
}
const OPEN_ON = { NA: [40, -98, 4], EU: [50, 10, 4], EA: [35, 118, 4], OC: [-29, 148, 4], SEA: [10, 108, 4], MEA: [18, 30, 3], SA: [-22, -62, 3] };
const named = id => [POIS[id].lat, POIS[id].lon, state.labelMode !== 'none' && mapName(POIS[id])];
// How far to go in for these places: a way inside one city is looked at from close by.
const closest = ids => ids.some(id => POIS[id].stop) && new Set(ids.map(id => homeOf(id))).size === 1 ? 14 : undefined;
function fitRoute() {
  if (!order.size) {
    const [lat, lon, zoom] = OPEN_ON[state.group] || OPEN_ON[homeGroup()];
    return engine().setView({ lat, lon, zoom: isPhone() ? zoom - 1 : zoom });
  }
  const ids = [...order.keys()];
  engine().fit([...ids.map(named), ...(plan.voyage ? core.cruisePaths(plan.voyage)[0] : [])], closest(ids));
}
function fitDay(i) {
  const d = plan.days[i];
  if (d.cruise && !d.legs.length && !d.cruise.ashore) return fitCruise();
  engine().fit(d.stay || d.cruise?.ashore ? [named(d.stay || d.cruise.to)]
    : d.legs.flatMap(l => l.way ? core.crossingPaths(l.way).flatMap(x => x.pts) : l.sea ? [l.from, l.to].map(id => [POIS[id].lat, POIS[id].lon]) : core.slicePath(core.roadPath(l.from, l.to), l.fracFrom, l.fracTo)), closest(d.stay ? [d.stay] : d.legs.flatMap(l => [l.from, l.to])));
  if (isPhone()) openSheet(false);
}
function flyToCity(id) {
  const m = CITY_MICRO[id];
  engine().setView({ lat: m.center[0], lon: m.center[1], zoom: Math.max(m.zoom, MICRO_ZOOM) }, true);
  if (isPhone()) { openSheet(false); closeCard(); }
}
function flyToPark(id) {
  const g = GUIDES[id], pts = g?.access ? [...g.viewpoints, ...g.entrances] : campsOf(id).filter(placed).slice(0, 12);
  if (!pts.length) return goToPoint(POIS[id].lat, POIS[id].lon, 11);
  // Parks can be wider than the screen: open on the spot with the most places around it.
  const around = p => pts.filter(q => Math.abs(q.lat - p.lat) < 0.14 && Math.abs(q.lon - p.lon) < 0.2);
  const group = pts.map(around).sort((a, b) => b.length - a.length)[0];
  const v = frame(group.map(p => [p.lat, p.lon]), 12);
  goToPoint(v.lat, v.lon, Math.max(v.zoom, MICRO_ZOOM));
}
// The car parks together with the city they serve.
function flyToLots(id) {
  const v = frame([POIS[id], ...TRANSIT.cities[id].park].map(p => [p.lat, p.lon]), 13);
  goToPoint(v.lat, v.lon, Math.max(v.zoom, MICRO_ZOOM));
}
// How much of the map the open card covers: from the left, or in Arabic from the right, where it counts as less than nothing.
function cardOver() {
  const map = $('stage').getBoundingClientRect(), card = $(tap ? 'pickPlace' : 'card').getBoundingClientRect();
  return rtl() ? card.left - map.right : card.right - map.left;
}
// The view that shows all these points beside the open card, or above the sheet on a phone.
function frame(pts, maxZoom) {
  const box = $('stage').getBoundingClientRect(), phone = isPhone();
  const side = phone || !state.card && !tap ? 0 : cardOver(), left = Math.abs(side);
  const top = phone && tap ? 50 : 0, bottom = !phone ? 0 : tap ? box.bottom - $('pickPlace').getBoundingClientRect().top : 230; // the row of buttons, and the sheet
  const xs = pts.map(p => flatX(p[1])), ys = pts.map(p => flatY(p[0]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const fits = (px, size) => size > 0 ? Math.log2(px / size) : maxZoom;
  const zoom = Math.min(maxZoom, Math.floor(Math.min(fits(box.width - left - 110, x1 - x0), fits(box.height - top - bottom - 110, y1 - y0))));
  const px = 2 ** zoom, cx = (x0 + x1) / 2 - side / 2 / px, cy = (y0 + y1) / 2 + (bottom - top) / 2 / px;
  return { lat: latAt(cy), lon: cx / 256 * 360 - 180, zoom };
}
// The place of the open card: on a wide screen in the middle of what is left beside it, on a phone between the buttons and
// the card, with room for the name above the pin. The card counts as high as it may still grow.
const cardTop = () => $('card').getBoundingClientRect().bottom * (1 - parseFloat(getComputedStyle($('card')).maxHeight) / 100);
function besideCard({ lat, lon }, zoom) {
  if (!isPhone()) return frame([[lat, lon]], zoom);
  const y = Math.min((underTop() + 11 + cardTop()) / 2, cardTop() - 13);
  return { lat: latAt(flatY(lat) + ($('stage').getBoundingClientRect().height / 2 - y) / 2 ** zoom), lon, zoom };
}
// A pin was pressed. On a phone its card comes up over the lower part of the map, and must not hide the pin.
function uncover(at) {
  if (!isPhone()) return;
  const v = engine().view(), y = $('stage').getBoundingClientRect().height / 2 + (flatY(at.lat) - flatY(v.lat)) * 2 ** v.zoom;
  if (y + 13 > cardTop()) engine().setView(besideCard(at, v.zoom), true);
}
function flyToDrive(id) {
  const v = frame(ROADS.parks[id].drive.line.flatMap(core.decodeLine), 14);
  if (v.zoom < MICRO_ZOOM) return flyToPark(id); // too long to see at once: open on its busiest part
  engine().setView(v, true);
  if (isPhone()) { openSheet(false); closeCard(); }
}
// Where most of a city's sights are: the middle value keeps one far-off sight from pulling the map away.
function sightsMiddle(id) {
  const mid = k => CITY_ATTRACTIONS[id].map(a => a[k]).sort((a, b) => a - b)[CITY_ATTRACTIONS[id].length >> 1];
  return [mid('lat'), mid('lon')];
}
// On a wide screen the card stays open over one side of the map, so aim at the middle of what is left.
function showSights(id, zoom = 12) {
  const [lat, lon] = sightsMiddle(id), hidden = isPhone() ? 0 : cardOver();
  goToPoint(lat, lon - hidden / 2 * 360 / (256 * 2 ** zoom), zoom);
}
function goToPoint(lat, lon, zoom = 14) {
  engine().setView({ lat, lon, zoom }, true);
  if (isPhone()) { openSheet(false); closeCard(); }
}
// Small stops, and those that would crowd others, are left out until the map is near enough (tools/zoom_from.mjs).
function hintText() {
  const z = Math.round(state.zoom), seen = engine().sees(), n = Object.values(POIS).filter(p => p.zoom > z && !order.has(p.id) && isShown(p) && seen(p)).length;
  return (n ? `<b>${esc(t('legMoreStops', { n }))}</b> ` : '') + `<span>${esc(t('legZoomHint'))}</span>`;
}
function renderHint() { const el = $('legHint'); if (el) el.innerHTML = hintText(); }
function renderLegend({ zones, parks, cities, unis, ports, sights }) {
  const spots = [sights.length && ['spot sight clear', 'legSights'], cities.some(id => CITY_ATTRACTIONS[id]) && ['spot sight', 'attractions'], isMicro() && cities.some(id => TRANSIT.cities[id]) && ['spot lot', 'ride', 'P'], isMicro() && cities.some(id => AIR.rides[id]) && ['spot air', 'air', WINGS], (isMicro() ? unis.length : showsCampuses()) && ['dot campus', 'typeCampus'],
    (isMicro() ? ports.length : PORTS.some(isShown)) && ['dot port', 'typePort'], iceNear() && ['dot ice', 'iceLegend']].filter(Boolean)
    .map(([k, s, mark = '']) => `<li><i class="${k}">${mark}</i>${esc(t(s))}</li>`).join('');
  const wcRow = isMicro() && cities.some(id => DATA.TOILETS.cities[id]) ? `<li><label><input type="checkbox" id="wcToggle"${state.wc ? ' checked' : ''}><i class="spot wc">WC</i><span>${esc(t('wc'))}${state.wc && state.zoom < WC_ZOOM ? ` <small>${esc(t('wcZoom'))}</small>` : ''}</span></label></li>` : '';
  const nightRow = nightList().length ? `<li><label><input type="checkbox" id="nightToggle"${state.nights ? ' checked' : ''}><i class="spot moon"></i><span>${esc(t('ns'))}${state.nights && state.zoom < NIGHT_ZOOM ? ` <small>${esc(t('wcZoom'))}</small>` : ''}</span></label></li>` : '';
  const animeRow = state.zoom >= ANIME_ZOOM && ANIME.places.some(engine().sees()) ? `<li><label><input type="checkbox" id="animeToggle"${state.anime ? ' checked' : ''}><i class="spot anime"></i><span>${esc(t('an'))}</span></label></li>` : '';
  const sightList = `<ul>${spots}${animeRow}${wcRow}${nightRow}</ul>`, parkList = parks.length ? `<ul>${[['gate', 'entrances'], ['scenic', 'viewpoints']].map(([k, s]) => `<li><i class="spot ${k}"></i>${esc(t(s))}</li>`).join('')}
      ${parks.some(id => ROADS.parks[id]) ? `<li><i class="ln drive"></i>${esc(t('bestDrive'))}</li><li><i class="ln shut"></i>${esc(t('legShut'))}</li>` : ''}
      <li><label><input type="checkbox" id="campToggle"${state.camps ? ' checked' : ''}><i class="spot camp"></i>${esc(t('showCamps'))}</label></li></ul>` : '';
  const zoneList = zones || !parks.length && !spots ? `<ul>${[['safe', 'legSafe'], ['warn', 'legWarn'], ['danger', 'legDanger']].map(([k, s]) => `<li class="t-${k}"><i class="box"></i>${esc(t(s))}</li>`).join('')}</ul><p>${esc(t('legApprox'))}</p>` : '';
  // On a phone only the first list shows until the button is pressed: the safety colours in a city, the entrances in a park.
  $('legend').innerHTML = `<button type="button" class="leg-more" aria-expanded="${$('legend').classList.contains('open')}"><span class="sr">${esc(t('legAll'))}</span></button>` + (!isMicro()
    ? `<ul><li><i class="ln"></i>${esc(t('legRoute'))}</li><li><i class="ln sea"></i>${esc(t('legSea'))}</li>${plan.voyage || iceNear() ? `<li><i class="ln sea"></i>${esc(t('crLegend'))}</li>` : ''}${plan.days.some(d => d.legs.some(l => l.parts > 1)) ? `<li><i class="bed"></i>${esc(t('overnight'))}</li>` : ''}${spots}</ul><p id="legHint">${hintText()}</p>${(animeRow || nightRow) && `<ul>${animeRow}${nightRow}</ul>`}`
    : zoneList ? zoneList + sightList + parkList : parkList + sightList);
}
// How long a distance is on the screen. Both maps use Web Mercator on tiles of 256 pixels, on which a pixel is worth less
// ground the farther it is from the equator, so the bar is right for the middle of the screen and only there.
const SCALE_MOST = 104, EARTH_ROUND = 40075016.686; // pixels, metres
function renderScale() {
  if (!engine().map) return; // the page is still being set up
  const { lat, zoom } = engine().view(), metres = EARTH_ROUND * Math.cos(lat * Math.PI / 180) / (256 * 2 ** zoom) * SCALE_MOST;
  if (!(metres > 0)) return;
  const [unit, size] = usesMiles() ? metres < 1609.344 ? ['foot', 0.3048] : ['mile', 1609.344] : metres < 1000 ? ['meter', 1] : ['kilometer', 1000];
  const most = metres / size, ten = 10 ** Math.floor(Math.log10(most)), n = [5, 2, 1].find(k => k * ten <= most) * ten, box = $('scale'), text = unitFmt(n, unit, 0);
  box.firstElementChild.textContent = text;
  box.lastElementChild.style.width = `${(n / most * SCALE_MOST).toFixed(1)}px`;
  box.setAttribute('aria-label', t('scale', { d: text }));
  box.title = t('scale', { d: text });
}
function renderMapUi() {
  const micro = isMicro(), stage = $('stage');
  stage.classList.toggle('far', state.zoom < 6);
  for (let z = 3; z <= 9; z++) stage.classList.toggle(`below${z}`, Math.round(state.zoom) < z);
  stage.classList.toggle('near', micro);
  $('zoomLevel').textContent = Math.round(state.zoom);
  const { lat, lon } = engine().view();
  renderLegend(nearby([lat, lon]));
  press('#labelDock button', 'label', state.labelMode);
  press('#basemap button', 'base', state.base);
  $('engineName').textContent = state.engine === 'gmaps' ? 'Google' : 'Esri';
  renderScale();
}
function switchEngine(name) {
  if (name === state.engine) return;
  const view = engine().view();
  engine().show(false);
  state.engine = name;
  engine().show(true);
  engine().setBase();
  engine().setView(view);
  state.zoom = view.zoom;
  drawMap();
}

// ===================================================================== Google loader
let googleReady = false;
function loadGoogle(key) {
  if (key.length < 30) return toast(t('toastKeyShort'));
  store.set(KEY_STORE, key);
  document.getElementById('gmaps-sdk')?.remove();
  window.__sjrtGoogleReady = () => {
    googleReady = true;
    switchEngine('gmaps');
    toast(t('toastGoogleOn'));
  };
  const s = document.createElement('script');
  s.id = 'gmaps-sdk';
  s.async = true;
  s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&callback=__sjrtGoogleReady`;
  s.onerror = () => { s.remove(); toast(t('toastGoogleOffline')); };
  document.head.append(s);
  $('engineDialog').close();
  toast(t('toastLoading'));
}
// Google calls this when it refuses the key. Clear everything so another key can be tried.
window.gm_authFailure = () => {
  googleReady = false;
  store.set(KEY_STORE, null);
  switchEngine('leaflet');
  Object.assign(googleEngine, { map: null, lines: [], polys: [], cityKey: '' });
  $('googleMap').replaceChildren();
  delete window.google;
  toast(t('toastKeyBad'));
};
function openEngineDialog() {
  $(state.engine === 'gmaps' ? 'engineGoogle' : 'engineEsri').checked = true;
  $('keyForm').hidden = true;
  $('keyInput').value = store.get(KEY_STORE) || '';
  $('engineDialog').showModal();
}

// ===================================================================== phone sheet
function openSheet(open) {
  $('panel').classList.toggle('open', open);
  backCloses('sheet', open, () => openSheet(false));
  if (open) seeToday();
}

// ===================================================================== events
const on = (id, type, fn) => $(id).addEventListener(type, fn);
const pickFrom = (id, field, fn) => on(id, 'click', e => { const b = e.target.closest(`[data-${field}]`); if (b) fn(b.dataset[field]); });

on('langSelect', 'change', e => {
  state.lang = e.target.value;
  applyLanguage();
  tripChanged();
  if (here(inUse())) settled();
});
on('originBtn', 'click', () => openPicker('start'));
on('endBtn', 'click', () => openPicker('end'));
on('originDialog', 'click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) return $('originDialog').close();
  const b = e.target.closest('button');
  if (!b) return;
  const { origin, area, region, far, tour, fly, flight, ferry, from, kind: air, ice, offered: own, wrong } = b.dataset;
  if (own) return openOffered(+own);
  if (wrong) { const box = reportBox(`offered/${wrong}`); box.open = true; b.closest('.by').replaceWith(box); return box.querySelector('select').focus(); }
  if (ice) { $('originDialog').close(); $('planDialog').close(); if (isPhone()) openSheet(false); return showIce(ice); }
  if (from) from === 'me' ? startFromMe() : openTap();
  else if (tour !== undefined) chooseTour(tour);
  else if (fly) chooseRide(fly);
  else if (flight) chooseFlight(flight);
  else if (ferry) chooseFerry(+ferry);
  else if (air !== undefined) { showOrigin({ air }); $('originBody').querySelector(`[data-kind="${air}"]`).focus(); }
  else if ('again' in b.dataset) { $('originDialog').close(); $('planDialog').close(); openPlan({ again: plan.route.length > 1 }); }
  else if ('ideas' in b.dataset) showOrigin({ kind: 'planTour', group: 'TOP' });
  else if (region) showOrigin({ group: region, area: '', land: '' });
  else if (area) showOrigin({ area });
  else if (origin !== undefined) PICKS[picker.kind].choose(origin);
  else if (b.dataset.into) showOrigin({ into: b.dataset.into, q: $('originSearch').value = '' });
  else if (b.id === 'originBack') showOrigin(picker.far ? { far: '' } : picker.into ? { into: '' } : { area: '' });
  else if (far) {
    const { far: id, kind } = picker;
    $('originDialog').close();
    if (kind === 'end') far === 'near' ? openPlan({ end: id, loop: false, days: Math.max(4, Math.min(MOST_DAYS, plan.days.length)) }) : setEnd(id);
    else far === 'near' ? startNear(id) : setOrigin(id);
  }
});
on('originBody', 'submit', e => { e.preventDefault(); sendReport(e.target); });
on('originBody', 'change', e => {
  const { id, value } = e.target;
  if (id === 'tourLand') Object.assign(picker, { land: value, area: '' }); else if (id === 'tourArea') picker.area = value; else return;
  renderOrigin();
  $(id).focus();
});
on('originSearch', 'input', e => { picker.q = e.target.value; renderOrigin(); });
on('originSearch', 'keydown', e => {
  const first = e.key === 'Enter' && picker.q.trim() && $('originBody').querySelector('[data-origin], [data-tour], [data-offered], [data-fly], [data-flight], [data-ferry]');
  if (!first) return;
  e.preventDefault();
  if (first.dataset.offered) return openOffered(+first.dataset.offered);
  PICKS[picker.kind].choose(first.dataset.fly || first.dataset.flight || first.dataset.ferry || first.dataset.tour || first.dataset.origin);
});
on('planDialog', 'click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) return $('planDialog').close();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'planMoreBtn' || b.id === 'planMoreTip') {
    draft.more = !draft.more;
    state.moreTip ||= draft.tipped;
    renderPlan();
    if (b.id === 'planMoreTip') $('planMoreBtn').focus(); // the hint has gone
  }
  else if (b.dataset.travel) { draft.prefs.travel = b.dataset.travel; renderPlan(); }
  else if (b.dataset.shape) { Object.assign(draft, { loop: b.dataset.shape === 'loop', way: 0 }); renderPlan(); }
  else if (b.dataset.way) { draft.way = +b.dataset.way; renderPlan(); $('planWays').querySelector(`[data-way="${draft.way}"]`)?.focus(); }
  else if (b.dataset.field) openPicker(b.dataset.field);
  else if ('auto' in b.dataset) { Object.assign(draft, { rangeSet: false, radius: DEFAULTS.radius, detour: DEFAULTS.detour }); renderPlan(); $('planApply').focus(); }
  else if (b.dataset.pick) askDays(+b.dataset.pick, 20); // the number first, then the plan, which can take a second or two
  else if (b.dataset.days) { Object.assign(draft, { days: +b.dataset.days, asked: 0 }); renderPlan(); $('planApply').focus(); }
  else if (b.id === 'planApply') applyPlan();
});
on('planDialog', 'input', e => {
  const key = e.target.dataset.pref, p = draft.prefs;
  if (!key) return;
  p[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : key === 'startDate' && e.target.value < planFirst() ? '' : e.target.value;
  if (key === 'idealHours') p.limitHours = Math.max(p.limitHours, p.idealHours);
  if (key === 'limitHours') p.idealHours = Math.min(p.idealHours, p.limitHours);
  prefLabels(p);
  planLater();
});
const draftRest = n => {
  const p = draft.prefs, before = draft.result;
  p.restDays = n;
  draft.days = tourGrown(core.tour(draft.tour), before, draft.origin, draft.loop ? '' : draft.end) || draft.days;
};
pickFrom('planRestWho', 'rest', who => { draftRest(restPick(who, draft.prefs, draft.result)); renderPlan(); });
onCount('planRestBox', () => draft.restDays, (n, wait) => { showCount('planRestBox', n, +$('planRestBox').max); draftRest(n); planSoon(wait); }, () => planTimer && planSoon(0));
on('planDate', 'blur', () => showDay($('planDate'), draft.prefs.startDate, planFirst()));
on('planLang', 'change', e => { $('langSelect').value = e.target.value; $('langSelect').dispatchEvent(new Event('change')); renderPlan(); });
on('planDialog', 'close', () => { clearTimeout(planTimer); planTimer = 0; state.started = true; state.moreTip ||= draft.tipped; save(); });
// While a finger or the mouse holds a slider its number follows at once, and the plan waits until the hand rests:
// a long trip takes a moment to plan. Letting go plans straight away, and so does every key press.
let planTimer = 0, holding = false;
function planNow() { clearTimeout(planTimer); planTimer = 0; renderPlan(); }
function planSoon(wait) { clearTimeout(planTimer); planTimer = setTimeout(planNow, wait); $('planSummary').ariaBusy = true; }
function planLater() { clearTimeout(planTimer); if (holding) planTimer = setTimeout(planNow, 250); else planNow(); }
on('planDialog', 'pointerdown', e => { holding = e.target.type === 'range'; });
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { if (!holding) return; holding = false; if (planTimer) planNow(); });
function askDays(n, wait) { Object.assign(draft, { days: n, asked: 0 }); showDays(n); planSoon(wait); }
onCount('planDaysBox', () => draft.days, askDays, () => planTimer && planSoon(0));
on('planRadiusSlider', 'input', e => {
  const mi = e.target.value / (usesMiles(draft.origin) ? 1 : 1.609344);
  Object.assign(draft, { rangeSet: true, [draft.loop ? 'radius' : 'detour']: mi });
  $('planRadiusOut').textContent = rangeText(draft.loop, mi, draft.origin);
  planLater();
});
pickFrom('tripTools', 'dir', v => { state.reverse = v === '1'; tripChanged(); $('tripTools').querySelector(`[data-dir="${v}"]`)?.focus(); });
for (const id of ['tripTools', 'tripNotes']) pickFrom(id, 'tool', v => ({
  plan: () => newPlan(), swap: swapEnds, timed: () => { state.timed = !state.timed; tripChanged(); },
  stays: () => { state.stays = {}; tripChanged(); toast(t('toastStaysBack', { all: daysText(plan.days.length) })); },
  clock: showDate, journal: openJournal, share: openShare, export: openExport, ways: () => { waysOpen = !waysOpen; renderTools(); $('tripTools').querySelector('[data-tool=ways]')?.focus(); }
})[v]());
waysBox.addEventListener('click', e => { const b = e.target.closest('[data-way]'); if (b) chooseWay(+b.dataset.way); });
pickFrom('exportSize', 'size', v => { exporting.full = v === 'full'; renderExport(); });
on('exportPart', 'change', e => { exporting.from = +e.target.value; renderExport(); });
on('shareAs', 'click', e => { const as = e.target.closest('[data-as]')?.dataset.as; if (as && as !== sharing.as) { sharing.as = as; renderShare(); } });
on('shareCode', 'change', e => { sharing.code = e.target.checked; renderShare(); });
on('shareLink', 'focus', e => e.target.select());
on('shareShort', 'change', e => { state.shortLink = e.target.checked; save(); renderShare(); });
on('shareDo', 'click', shareDo);
on('shareSend', 'click', shareSend);
on('shareCopy', 'click', () => copyText($('shareText'), 'toastCopied'));
on('shareDialog', 'click', e => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('shareDialog').close(); });
on('shareDialog', 'close', () => { sharing.job++; });
on('shareCopyLink', 'click', () => copyText($('shareLink'), 'toastLink'));
on('readSave', 'click', () => saveFile(reading.file));
on('readDialog', 'click', e => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('readDialog').close(); });
on('readDialog', 'close', closedRead);
on('exportCopy', 'click', copyExport);
on('exportSave', 'click', saveExport);
on('exportShare', 'click', shareExport);
pickFrom('exportAs', 'as', v => { exporting.as = v; renderExport(); });
on('exportDialog', 'click', e => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('exportDialog').close(); });
addEventListener('hashchange', () => { openShared() || openFromPage(); });
on('startDate', 'blur', () => showDay($('startDate'), state.startDate, tripFirst()));
on('startDate', 'change', e => { state.startDate = e.target.value >= tripFirst() ? e.target.value : ''; tripChanged(); });
document.querySelector('.tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (b) { showTab(b.dataset.tab); openSheet(true); }
});
document.querySelector('.tabs').addEventListener('keydown', e => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key] * (rtl() ? -1 : 1);
  if (!step) return;
  const names = ['trip', 'places', 'prefs'], next = names[(names.indexOf(state.tab) + step + 3) % 3];
  showTab(next);
  $('tab-' + next).focus();
});
on('sheetHandle', 'click', () => openSheet(!$('panel').classList.contains('open')));
{
  // Drag the sheet by its handle or the road sign.
  let startY = null;
  const panel = $('panel');
  panel.addEventListener('touchstart', e => { startY = e.target.closest('#sheetHandle, .sign') && !e.target.closest('select') ? e.touches[0].clientY : null; }, { passive: true });
  panel.addEventListener('touchend', e => {
    const dy = startY === null ? 0 : e.changedTouches[0].clientY - startY;
    if (Math.abs(dy) > 30) openSheet(dy < 0);
  });
}

pickFrom('pane-trip', 'open', id => openCard(id));
pickFrom('pane-trip', 'day', i => fitDay(+i));
pickFrom('pane-trip', 'ship', fitCruise);
pickFrom('pane-trip', 'voyage', removeVoyage);
on('pane-trip', 'click', e => { const b = e.target.closest('[data-cruise-line]'); if (b && state.voyage) openCard(state.voyage.port, null, b.dataset.cruiseLine); });
pickFrom('pane-trip', 'rules', openLand);
pickFrom('pane-trip', 'go', v => { const [lat, lon] = v.split(',').map(Number); openSheet(false); goToPoint(lat, lon); });
pickFrom('placeList', 'open', id => openCard(id));
pickFrom('placeList', 'pick', toggleStop);
pickFrom('placeList', 'ice', key => { if (isPhone()) openSheet(false); showIce(key); });
pickFrom('regionTabs', 'group', g => { state.group = g; state.states = []; save(); renderPlaces(); });
pickFrom('presetList', 'preset', applyPreset);
pickFrom('stateList', 'state', s => {
  state.states = state.states.includes(s) ? state.states.filter(x => x !== s) : [...state.states, s];
  save();
  renderPlaces();
});
on('airBtn', 'click', () => openAir());
on('hopBtn', 'click', () => openHops());
on('ferryBtn', 'click', () => openFerries());
on('clearFilter', 'click', () => { state.states = []; save(); renderPlaces(); });
pickFrom('typeFilter', 'type', v => { state.type = v; renderPlaces(); });
on('useThese', 'click', useListed);
on('placeSearch', 'input', e => { state.query = e.target.value; renderPlaces(); });

document.querySelectorAll('[name=travel]').forEach(r => r.addEventListener('change', () => {
  state.travel = r.value;
  state.camps = isRv();
  for (const k of ['rules', 'camps']) openSections[isRv() ? 'add' : 'delete'](k);
  travelChanged();
}));
pickFrom('rvType', 'rv', v => { state.rvType = v; travelChanged(); });
on('rvLenSlider', 'input', e => { state.rvFt = +e.target.value; travelChanged(); });
document.querySelectorAll('[name=startMode]').forEach(r => r.addEventListener('change', () => { state.originPlay = r.value === 'tourist'; tripChanged(); }));
const slider = (id, key, after) => on(id, 'input', e => { state[key] = +e.target.value; after(); });
slider('departSlider', 'departHour', () => tripChanged());
slider('idealSlider', 'idealHours', () => { state.limitHours = Math.max(state.limitHours, state.idealHours); hoursChanged(); });
slider('limitSlider', 'limitHours', () => { state.idealHours = Math.min(state.limitHours, state.idealHours); hoursChanged(); });
for (const id of ['idealSlider', 'limitSlider']) on(id, 'change', hoursSettled);
pickFrom('restWho', 'rest', who => { state.restDays = restPick(who, state, plan); restChanged(); });
let restTimer = 0;
const restNow = () => { clearTimeout(restTimer); restTimer = 0; restChanged(); fitRoute(); };
onCount('restBox', () => state.restDays, (n, wait) => { state.restDays = n; showCount('restBox', n, +$('restBox').max); clearTimeout(restTimer); restTimer = setTimeout(restNow, wait); }, () => restTimer && restNow());
on('hoursSee', 'click', () => { openSheet(false); fitRoute(); });
let sliderRoute = ''; // what a slider picked last
for (const [id, key] of [['safetySlider', 'safetyWeight'], ['mixSlider', 'mixPct'], ['flexSlider', 'flexPct']]) {
  slider(id, key, () => {
    if (state.planned && key !== 'flexPct') repick();
    else {
      if (routeKey(state) !== sliderRoute) keepRoute(); // once, not at every step of the slider
      autoSelect();
      sliderRoute = routeKey(state);
    }
    tripChanged();
  });
  on(id, 'change', fitRoute);
}
pickFrom('colorMode', 'color', v => { state.colorMode = v; tripChanged(); });
on('currency', 'change', e => chooseCurrency(e.target.value));
on('card', 'change', e => { if (e.target.matches('[data-currency]')) chooseCurrency(e.target.value); });
on('dayList', 'change', e => { if (e.target.matches('[data-voyage-nights]')) setNights(+e.target.value); else if (e.target.matches('[data-currency]')) chooseCurrency(e.target.value); else if (e.target.dataset.unit) chooseUnit(e.target.dataset.unit, e.target.value); else if (e.target.closest('#costs')) costInput(e.target); });
// intro.js sets both before anything is drawn, the next time the page opens.
for (const key of ['look', 'hue']) pickFrom(key, key, v => {
  state[key] = v;
  if (v) document.documentElement.dataset[key] = v; else delete document.documentElement.dataset[key];
  renderPrefs();
  save();
});
pickFrom('distUnit', 'dist', v => chooseUnit('distUnit', v));
pickFrom('useUnit', 'use', v => chooseUnit('useUnit', v));
on('dayList', 'change', e => { if (e.target.closest('#dayJump')) jumpTo(+e.target.value); });
pickFrom('dayList', 'jump', by => { const pick = $('dayJump').querySelector('select'), to = pick.options[pick.selectedIndex + +by]; if (to) jumpTo(+to.value); });
for (const type of ['pointerdown', 'wheel', 'keydown']) document.querySelector('.panes').addEventListener(type, () => { toToday = false; bringing++; aim = null; }, { passive: true });
$('panel').addEventListener('transitionend', e => { if (e.target === e.currentTarget) seeToday(); }); // the days are drawn once the sheet is up
// A phone keeps the page open for days, so another day may have begun when it is looked at again.
let lastSeen = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || today() === lastSeen) return;
  lastSeen = today();
  opened = toToday = true;
  tripChanged();
});
let followTimer = 0;
document.querySelector('.panes').addEventListener('scroll', () => { followTimer ||= requestAnimationFrame(() => { followTimer = 0; followJump(); }); }, { passive: true });
on('dayList', 'click', e => { if (!e.target.closest('[data-keepcar]')) return; state.keepCar = true; tripChanged(); toast(t('toastKeepCar')); });
on('dayList', 'click', e => { const b = e.target.closest('[data-stay]'); if (b) stepStay(b, e.timeStamp); });
on('dayList', 'click', e => { const b = e.target.closest('[data-nights]'); if (b) openNights(b.dataset.nights); });
on('dayList', 'click', e => { const b = e.target.closest('[data-hop]'); if (b) openCrossing(b.dataset.to, b.dataset.hop); });
on('dayList', 'click', e => {
  const kind = e.target.closest('[data-kind]')?.dataset.kind;
  if (kind) { state.costs.diesel[vehicle()] = kind === 'diesel'; costsChanged(); }
  const level = e.target.closest('[data-level]')?.dataset.level;
  if (level) { state.costs.level = +level; costsChanged(); }
});
$('dayList').addEventListener('toggle', e => { if (e.target.id === 'costs') costsOpen = e.target.open; else if (e.target.id === 'lands') landsOpen = e.target.open; }, true);

for (const id of ['uniQs', 'uniUs']) on(id, 'change', e => {
  state[id] = e.target.checked;
  if (!showsCampuses() && state.type === 'campus') state.type = 'all';
  save();
  renderTrip();
  renderPlaces();
  renderCard();
  drawMap();
  toast(t(state[id] ? 'toastUniOn' : 'toastUniOff', { n: CAMPUSES.filter(p => p[id === 'uniQs' ? 'qs' : 'us']).length }));
});
on('cruise', 'change', e => {
  state.cruise = e.target.checked;
  save();
  renderTrip();
  renderPlaces();
  renderCard();
  drawMap();
  toast(t(state.cruise ? 'toastCruiseOn' : 'toastCruiseOff', { n: PORTS.length }));
});
on('placeList', 'click', e => {
  const b = e.target.closest('[data-see]');
  if (b) openInside(b.dataset.see);
});
on('card', 'click', e => {
  const b = e.target.closest('[data-card], [data-sight], [data-go], [data-open], [data-line], [data-ride], [data-hop], [data-ice], [data-ice-map], [data-night-at], [data-anime], [data-anime-photo]');
  if (!b) return;
  const { id, sight } = state.card, own = sight ? `${id}~${sight}` : id;
  if (b.dataset.nightAt) return openNight(nightList()[b.dataset.nightAt]);
  if (b.dataset.anime) return openAnime(animeAt(b.dataset.anime));
  if (b.dataset.animePhoto) return openAnimePhoto(b.dataset.animePhoto);
  if (b.dataset.ice) return openIce(b.dataset.ice);
  if (b.dataset.iceMap) return showIce(b.dataset.iceMap, true);
  if (b.dataset.open) return openCard(b.dataset.open);
  if (b.dataset.line) return openCard(id, null, b.dataset.line);
  if (b.dataset.ride) return openCard(id, null, null, +b.dataset.ride);
  if (b.dataset.hop) return openCrossing(id, b.dataset.hop);
  if (b.dataset.card === 'photo') return openPhoto(id);
  if (b.dataset.card === 'air') return openAir(id);
  if (b.dataset.card === 'hops') return openHops(id);
  if (b.dataset.card === 'ferries') return openFerries(id);
  if (b.dataset.sight) return openCard(id, b.dataset.sight);
  if (b.dataset.go) return goToPoint(...b.dataset.go.split(',').map(Number));
  ({ close: closeCard, back: () => backToStop(id), toggle: () => toggleStop(own), voyage: () => addVoyage(b.dataset.port || id, +b.dataset.trip), unvoyage: removeVoyage, origin: () => chooseOrigin(own), end: () => chooseEnd(own), loop: () => setEnd(''), fly: () => flyToCity(id), lots: () => flyToLots(id), wc: () => showWc(id), nights: () => showNights(id), park: () => flyToPark(id), drive: () => flyToDrive(id), date: showDate, sights: () => showSights(id),
    show: () => { const at = placeAt(own); goToPoint(at.lat, at.lon); } })[b.dataset.card]();
});
// In the small window of a quarter on the map. Leaflet keeps presses in there to itself, so listen on the way down.
$('stage').addEventListener('click', e => {
  const b = e.target.closest('[data-inside], [data-anime-photo]');
  if (!b) return;
  if (b.dataset.animePhoto) return openAnimePhoto(b.dataset.animePhoto);
  leafletEngine.map?.closePopup();
  googleEngine.info?.close();
  openCard(b.dataset.inside);
  uncover(placeAt(b.dataset.inside));
}, true);
// Without a signal there is no photo: the card does without, the large one says so. Neither event bubbles, so listen on the way down.
$('card').addEventListener('error', e => { if (e.target.closest?.('.photo')) e.target.closest('.photo').hidden = true; else e.target.closest?.('.side')?.classList.add('lost'); }, true);
$('stage').addEventListener('error', e => e.target.closest?.('.side')?.classList.add('lost'), true);
$('photoDialog').addEventListener('error', e => { if (e.target.matches?.('img')) { e.target.hidden = true; $('photoDialog').querySelector('[role=status]').textContent = t('photoFailed'); } }, true);
on('photoDialog', 'click', e => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('photoDialog').close(); });
on('photoDialog', 'close', () => { $('photoDialog').textContent = ''; if (!$('journalDialog').open) $('card').querySelector(photoBack)?.focus({ preventScroll: true }); });
// Focus goes back to the photo in the journal by itself.
on('journalDialog', 'click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) return $('journalDialog').close();
  const b = e.target.closest('button');
  if (b?.dataset.shot) openPhoto(b.dataset.shot, +b.dataset.n || 0);
  else if (b?.dataset.stop) { $('journalDialog').close(); openCard(b.dataset.stop); }
});
// Without a signal the words still read; the photos that could not come leave no empty frames.
$('journalDialog').addEventListener('error', e => { const x = e.target.closest?.('.shot button'); if (x) { x.closest('.shot').classList.add('lost'); $('journalLost').hidden = false; } }, true);
on('journalJump', 'change', e => toLeaf(e.target.value));
$('journalBody').addEventListener('scroll', followJournal, { passive: true });
on('card', 'submit', e => { e.preventDefault(); sendReport(e.target); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.card && !document.querySelector('dialog[open]') && !e.target.closest?.('.report form')) closeCard(); });

$('card').addEventListener('toggle', e => { // does not bubble, so listen on the way down
  const { section: key } = e.target.dataset;
  if (key) openSections[e.target.open ? 'add' : 'delete'](key);
}, true);
on('legend', 'change', e => {
  if (e.target.id === 'nightToggle') { seeNights(e.target.checked); return $('nightToggle')?.focus(); }
  if (e.target.id === 'animeToggle') { seeAnime(e.target.checked); return $('animeToggle')?.focus(); }
  if (e.target.id === 'wcToggle') { setWc(e.target.checked); return $('wcToggle')?.focus(); }
  if (e.target.id !== 'campToggle') return;
  state.camps = e.target.checked;
  save();
  engine().drawMicro();
  engine().tidy();
  $('campToggle')?.focus();
});
on('findBtn', 'click', openFind);
on('findBox', 'input', () => { found.all.clear(); renderFind(); });
on('findClear', 'click', () => {
  if (!$('findBox').value) return $('findDialog').close();
  $('findBox').value = '';
  found.all.clear();
  renderFind();
  $('findBox').focus();
});
on('findDialog', 'click', e => {
  if (e.target === e.currentTarget) return $('findDialog').close();
  const { hit, more, city } = e.target.closest('button')?.dataset || {};
  if (more) { found.all.add(more); const n = $('findBody').querySelectorAll(`[data-group="${more}"] li`).length; renderFind(); $('findBody').querySelectorAll(`[data-group="${more}"] li button`)[n]?.focus(); }
  else if (city) { $('findDialog').close(); flyToCity(city); }
  else if (hit) { $('findDialog').close(); found.hits[+hit].go(); }
});
// Enter leaves the box for the first find, so that on a phone the keyboard makes room; the arrow keys go through the list.
on('findDialog', 'keydown', e => {
  const down = e.key === 'ArrowDown' || e.key === 'Enter' && e.target.id === 'findBox';
  if (e.isComposing || !down && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const list = [$('findBox'), ...$('findBody').querySelectorAll('button')], at = list.indexOf(document.activeElement);
  (list[at + (down ? 1 : -1)] || (down ? list.at(-1) : list[0])).focus();
});
// The keyboard of a phone lies over the page: the list ends above it.
if (window.visualViewport) for (const type of ['resize', 'scroll']) visualViewport.addEventListener(type, () => { if ($('findDialog').open) fitFind(); });
on('overviewBtn', 'click', fitRoute);
on('recentSelect', 'change', e => { if (e.target.value) reopenRoute(+e.target.value); });
on('resetBtn', 'click', resetMap);
// how wide a scrollbar is on this computer, so that the right margin can hold it; it changes with the zoom and with a mouse plugged in
const probe = document.body.appendChild(document.createElement('div'));
probe.className = 'probe';
probe.append(document.createElement('i'));
new ResizeObserver(() => { const wide = probe.offsetWidth - probe.firstChild.offsetWidth; if (wide || document.documentElement.style.length) document.documentElement.style.setProperty('--sb', `${wide}px`); }).observe(probe.firstChild);
// the card stops above the legend, however many lines that takes
// (told to the cards alone: a value on the map or the page is worked out again for every pin)
const tell = (name, px, ...to) => { for (const el of to) el.style.setProperty(name, `${px}px`); };
new ResizeObserver(([e]) => tell('--foot', e.target.offsetHeight, $('card'), $('pickPlace'))).observe($('legend').parentElement);
// what shows of the sheet on a phone ends with the tabs; long words take the figures to a second line
new ResizeObserver(() => { if (phone.matches) tell('--peek', document.querySelector('.tabs').getBoundingClientRect().bottom - $('panel').getBoundingClientRect().top, $('stage'), $('panel'), $('pickPlace'), $('toast')); }).observe(document.querySelector('.sign'));
// and starts below the buttons, which take two rows on a narrow map
new ResizeObserver(([e]) => tell('--head', e.target.offsetHeight, $('card'), $('pickPlace'))).observe(document.querySelector('.map-top'));
on('zoomIn', 'click', () => engine().zoomBy(1));
on('locateBtn', 'click', toggleLive);
for (const id of ['leafletMap', 'googleMap']) {
  $(id).addEventListener('pointerdown', e => { pressed = [e.clientX, e.clientY]; dragged = false; }, true);
  $(id).addEventListener('pointerup', e => { dragged = !!pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 8; }, true);
  $(id).addEventListener('click', tapped, true);
}
on('pickPlace', 'click', e => {
  const b = e.target.closest('button');
  if (b) leaveTap(b.dataset.origin);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && tap && !document.querySelector('dialog[open]')) leaveTap(); });
on('zoomOut', 'click', () => engine().zoomBy(-1));
// On a phone one button holds the kind of map and the labels, which on a wide screen stand on the map.
const baseBox = document.querySelector('.base'), phone = matchMedia('(max-width: 860px)');
function openLayers(open) {
  $('labelDock').classList.toggle('open', open);
  backCloses('layers', open, () => openLayers(false));
  $('layersBtn').setAttribute('aria-expanded', open);
}
const placeBase = () => { phone.matches ? $('labelDock').prepend(baseBox) : document.querySelector('.map-bottom').append(baseBox); openLayers(false); };
phone.addEventListener('change', placeBase);
placeBase();
on('layersBtn', 'click', () => openLayers(!$('labelDock').classList.contains('open')));
document.addEventListener('pointerdown', e => { if (!e.target.closest('#labelDock, #layersBtn')) openLayers(false); });
$('labelDock').addEventListener('keydown', e => { if (e.key === 'Escape' && phone.matches) { openLayers(false); $('layersBtn').focus(); } });
on('legend', 'click', e => {
  const b = e.target.closest('.leg-more');
  if (b) b.setAttribute('aria-expanded', $('legend').classList.toggle('open'));
});
pickFrom('labelDock', 'label', m => { state.labelMode = m; save(); engine().setBase(); drawMap(); });
// Redraw as well: on Google the China offset differs between road and satellite layers.
pickFrom('basemap', 'base', b => { state.base = b; save(); engine().setBase(); drawMap(); });

on('engineBtn', 'click', () => { openLayers(false); openEngineDialog(); });
document.querySelectorAll('[name=engine]').forEach(r => r.addEventListener('change', () => {
  if (r.value === 'gmaps' && !googleReady) {
    $('keyForm').hidden = false;
    $('keyInput').focus();
    return;
  }
  switchEngine(r.value);
  $('engineDialog').close();
}));
on('keyForm', 'submit', e => { e.preventDefault(); loadGoogle($('keyInput').value.trim()); });
on('engineDialog', 'click', e => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('engineDialog').close(); });
new ResizeObserver(() => { if (state.engine === 'leaflet') leafletEngine.map?.invalidateSize(); }).observe($('leafletMap')); // the window, or the sheet below it on a phone

// ===================================================================== welcome card
// What the site is and what it can do: once for everyone, those who came before it too, and again from the question mark.
// A shared trip opens without it, since whoever sent the link has said what it is; the card waits for the next visit.
function renderHello() {
  $('helloPrefs').textContent = t('helloPrefs', { more: t('planMore') });
  $('helloFree').textContent = t('helloFree', { share: t('shareTrip') });
  $('helloLook').textContent = t(state.started ? 'helloBack' : 'planLook');
  $('helloLang').value = state.lang;
}
function openHello() {
  renderHello();
  $('helloDialog').showModal();
  $('helloTitle').focus();
}
// Starting plans a trip, and goes straight on to choosing where it begins.
function startFromHello() {
  const first = !state.started;
  $('helloDialog').close();
  newPlan(first ? { first: true } : {});
}
on('helloBtn', 'click', openHello);
on('helloDialog', 'click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) return $('helloDialog').close();
  if (e.target.closest('#helloStart')) startFromHello();
});
on('helloLang', 'change', e => { $('langSelect').value = e.target.value; $('langSelect').dispatchEvent(new Event('change')); });
// Put aside, it is not shown again and nor are the questions after it; starting leaves those to the plan.
on('helloDialog', 'close', () => { state.hello = true; if (!$('planDialog').open) state.started = true; save(); });

// ===================================================================== start
$('langSelect').innerHTML = $('planLang').innerHTML = $('helloLang').innerHTML = LANGS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
for (const el of document.querySelectorAll('.tongue select')) for (const type of ['mousedown', 'focus', 'change']) el.addEventListener(type, stopTongues);
if (state.langAsk) turnTongues();
applyLanguage();
showTab('trip');
leafletEngine.show(true);
leafletEngine.setBase();
listData();
tripChanged();
$('intro').remove();
// Only one view at the start: Leaflet begins to zoom a moment later, and would leave a route opened by a link for the view before it.
if (!openShared() && !openFromPage()) {
  fitRoute();
  if (!state.hello) openHello();
  else if (!state.started) openPlan({ first: true });
}
loadRates();
document.fonts?.ready.then(() => engine().tidy());

// ===================================================================== the rest of the data
// Lists made from it once, and again when more has come.
function listData() {
  sightCities = [...new Set([...Object.keys(CITY_MICRO), ...Object.keys(CITY_ATTRACTIONS)])]; // not every city has safety zones
  clearSights = byStop(CITY_ATTRACTIONS).flatMap(([id, list]) => list.filter(a => a.zoom).map(a => ({ id, a })));
  parkIds = Object.keys(POIS).filter(hasPark);
  if (HERE.has('common')) for (const [stop, list] of Object.entries(AIR.rides)) if (core.countryOf(POIS[stop]) === 'JP') for (const r of list) r.japan = flyer(r).japan = true;
  RIDES = byStop(AIR.rides).flatMap(([stop, list]) => list.map((r, i) => ({ ...r, stop, i })));
  HOP_KEYS = Object.keys(HOPS.routes).filter(k => HOPS.routes[k].airlines.length);
}
// The places inside stops that a saved trip or a link names are put where they are; one we no longer have gives way to its stop.
function settlePlaces() {
  const now = [...order.keys()].some(id => POIS[id].waits && shelfCame(id)), { waited, lost } = core.settle(shelfCame);
  if (!waited) return false;
  const back = id => lost.includes(id) ? id.split('~')[0] : id;
  for (const r of lost.length ? [state, draft, ...state.trips] : []) {
    Object.assign(r, { origin: back(r.origin), end: back(r.end), via: back(r.via) });
    if (r.end === r.origin) r.end = '';
    if (r.selected) r.selected = [...new Set(r.selected.map(back))];
    if (r.stays) r.stays = Object.fromEntries(Object.entries(r.stays).map(([id, n]) => [back(id), n]));
  }
  state.recent = state.recent.map(back);
  if (state.card?.sight && !core.inside(state.card.id, state.card.sight)) state.card.sight = null;
  tripChanged({ fit: now });
  return true;
}
// More data has come, or will not: what is on the screen and made of it is drawn again. The rest of the world comes in unseen.
function arrived(names) {
  if (!names.length) return;
  const came = names.filter(x => HERE.has(x)), mine = inFull(inUse()), ours = names.some(x => mine.includes(x)), roads = came.some(x => ROADS_TOO.includes(x)) && here(ROADS_TOO);
  if (came.length) {
    listData();
    spots = landsFor = nightRead = null;
    texts &&= texts.map(x => came.includes(shelfOf(x.p.id)) || came.includes(english(shelfOf(x.p.id))) ? { p: x.p } : x);
  }
  if (roads) { Object.assign(core, createCore(DATA)); tourTrips.clear(); }
  if (ours && state.card && !state.card.ice) { loadLive(state.card.id); loadWeather(state.card.id); }
  if (!settlePlaces()) {
    if (roads) tripChanged();
    else if (ours) { if (tap) renderTap(); loadTripWeather(); redraw(); }
  }
  if (roads && $('planDialog').open) renderPlan();
  // A list that is being read is not taken away from under the finger: it is drawn again once all it waits for is here, or will not come.
  const due = id => {
    const parts = $(id).querySelector('[data-waits]')?.dataset.waits.split(' ');
    return parts && (!$(id).querySelector('button') || here(parts) || lostText(parts));
  };
  if ($('originDialog').open && due('originBody')) renderOrigin();
  if ($('findDialog').open && due('findBody')) renderFind();
  if (names.some(x => inFull(ofTrip()).includes(x))) {
    if ($('exportDialog').open) renderExport();
    if ($('shareDialog').open) renderShare();
    if ($('readDialog').open && !reading.file) renderRead();
    if ($('journalDialog').open) renderJournal();
  }
  renderNews();
  if (here(inUse()) || lostText(inUse())) settled();
}
// Nothing is waited for any more: what has come is kept on the device, and the rest of the world is fetched, so that every place opens at once and
// without a signal. Whoever is thrifty has to ask for it.
const calm = () => new Promise(ok => window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 2000 }) : setTimeout(ok, 50));
function settled() {
  if (!stocking) keepPage();
  stock();
}
async function stock() {
  const rest = () => inFull(EVERY).filter(x => !HERE.has(x) && !LOST.has(x));
  if (stocking || thrifty() && !everything || !rest().length) return;
  stocking = true;
  renderKept();
  const groups = {};
  for (const p of STOPS) groups[shelfOf(p.id)] ||= core.continentOf(p);
  for (const name of [...EVERY].sort((a, b) => (groups[b] === state.group) - (groups[a] === state.group))) {
    await want(inUse());
    if (!here([name])) { await calm(); await want([name], true); }
  }
  stocking = false;
  if (rest().length) return stock(); // the language was changed on the way
  keepPage();
  renderKept();
}
on('news', 'click', e => {
  if (!e.target.closest('button')) return;
  if (lostText(inUse()) === 'loadingOld') return location.reload();
  seeTo(true);
  redraw();
});
for (const x of ['online', 'offline']) addEventListener(x, () => {
  if (x === 'online') { LOST.clear(); tileErrors = 0; engine().setBase(); redraw(); if (here(inUse())) stock(); }
  renderNews();
  renderKept();
});

// ===================================================================== without a signal
// The page and its data are kept on the device, see sw.js. `kept`: the parts that are, once it says so.
async function keepPage() {
  if (!navigator.serviceWorker || !/^https?:$/.test(location.protocol)) return;
  try {
    navigator.serviceWorker.onmessage = e => { kept = e.data.kept && new Set(e.data.parts); renderKept(); renderNews(); };
    await navigator.serviceWorker.register('sw.js');
    (await navigator.serviceWorker.ready).active.postMessage({ version: document.querySelector('meta[name=version]').content, parts: [...HERE] });
  } catch { /* the site works without it */ }
}
function renderKept() {
  const apple = /iPhone|iPad/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, el = $('kept');
  const lacks = inFull(EVERY).filter(x => !kept || !kept.has(x)), size = lacks.reduce((s, x) => s + Object.values(FILES[x]).reduce((a, b) => a + b, 0), 0) / 1e3;
  el.hidden = !kept || !kept.size;
  el.textContent = [t(lacks.length ? 'keptPart' : 'keptNote'), apple && !navigator.standalone && t('keptApple')].filter(Boolean).join(' ');
  if (lacks.length && navigator.onLine !== false && !sparing()) el.insertAdjacentHTML('beforeend', ` <button type="button" class="link"${stocking ? ' disabled' : ''}>${esc(t(stocking ? 'keptOn' : 'keptRest', { mb: intl('NumberFormat', { maximumFractionDigits: 1 }).format(Math.max(.1, size)) }))}</button>`);
}
on('kept', 'click', e => {
  if (!e.target.closest('button')) return;
  everything = true;
  for (const [x, why] of [...LOST]) if (why === 'cut') LOST.delete(x);
  if (inFull(EVERY).every(x => HERE.has(x))) keepPage(); else stock();
});
seeTo();
if (here(inUse())) settled();
return { arrived };
