// One small page per language, for search engines and for whoever comes from them: what the site is, and the suggested
// routes, each a link that opens it on the map. The app itself is one address in nine languages, and more bytes than
// Googlebot reads of a page, so a search can find neither its words nor its other languages.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { LOGO_CSS } from './logo.mjs';
import { ROUTE_LANGS, routePage, slugOf } from './route_pages.mjs';
export const SITE = 'https://roadtripbutler.com';
// address, language tag for browsers and Google, language of the app, its own name
export const PAGES = [
  ['zh-hant', 'zh-Hant', 'zh-TW', '繁體中文'], ['zh-hans', 'zh-Hans', 'zh-CN', '简体中文'], ['en', 'en', 'en', 'English'],
  ['ko', 'ko', 'ko', '한국어'], ['ja', 'ja', 'ja', '日本語'], ['fr', 'fr', 'fr-FR', 'Français'],
  ['es', 'es', 'es-MX', 'Español'], ['pt', 'pt', 'pt-BR', 'Português'], ['ar', 'ar', 'ar', 'العربية'],
].map(([path, tag, lang, name]) => ({ path, tag, lang, name }));
// Only the name stays the same in every language. Simplified Chinese is written out, as people there search in other words.
export const TEXTS = {
  'zh-TW': {
    title: '自駕行程規劃：全球公路旅行路線與每日開車時間', head: '免費的|全球自駕|行程規劃',
    desc: '免費規劃自駕行程：選起點、終點和天數，就排出每天的路線、開車時間和過夜地點。附 {n} 條全球推薦路線、國家公園入口、露營車營地和城市治安分區，不用註冊。',
    routes: '{n} 條推薦自駕路線', leadPages: '每條都有一頁說明：每天怎麼走、每站看什麼、哪裡封閉、哪些要先預約。按「在地圖上顯示」可以打開它，再改起點、天數和每天開車的時數。',
    lead: '點一條就在地圖上打開，再改起點、天數和每天開車的時數。天數、里程和時數是估算，不含即時路況。', langs: '其他語言',
  },
  'zh-CN': {
    title: '自驾游路线规划：全球自驾路线与每日开车时间', head: '免费的|全球自驾游|路线规划',
    desc: '免费规划自驾游：选好起点、终点和天数，就排出每天的路线、开车时间和过夜地点。附 {n} 条全球推荐自驾路线、国家公园入口、房车营地和城市治安分区，不用注册。',
    routes: '{n} 条推荐自驾路线', leadPages: '每条都有一页说明：每天怎么走、每站看什么、哪里封闭、哪些要提前预约。点「在地图上显示」可以打开它，再改起点、天数和每天开车的时数。',
    lead: '点一条就在地图上打开，再改起点、天数和每天开车的时数。天数、里程和时数是估算，不含实时路况。', langs: '其他语言',
  },
  en: {
    title: 'Free Road Trip Planner with Day-by-Day Routes', head: 'Free road trip planner for the whole world',
    desc: 'Free road trip planner: choose a start, an end, and the number of days to get each day’s route, driving time, and overnight stop. {n} suggested trips worldwide, RV campgrounds, park entrances, and city safety zones.',
    routes: '{n} suggested road trips', leadPages: 'Each has a page with every day of the drive, what to see at each stop, what is closed, and what to book first. Select “Show on map” to open it and change the start, the days, or the hours you drive.',
    lead: 'Select one to open it on the map, then change the start, the days, or the hours you drive. Days, distances, and driving times are estimates without live traffic.', langs: 'Other languages',
  },
  ko: {
    title: '자동차 여행 코스 짜기, 날짜별 경로와 운전 시간', head: '전 세계 자동차 여행 코스를 무료로 계획하세요',
    desc: '무료 자동차 여행 플래너입니다. 출발지, 도착지, 일수를 고르면 날마다의 경로, 운전 시간, 묵을 곳이 나옵니다. 전 세계 추천 드라이브 코스 {n}개, 국립공원 입구, 캠핑카 캠핑장, 도시 안전 구역도 볼 수 있습니다.',
    routes: '추천 자동차 여행 코스 {n}개', lead: '코스를 누르면 지도에서 열리고, 출발지와 일수, 하루 운전 시간을 바꿀 수 있습니다. 일수, 거리, 시간은 추정치이며 실시간 교통은 반영하지 않습니다.', langs: '다른 언어',
  },
  ja: {
    title: 'ドライブ旅行のルート計画が無料、毎日の運転時間つき', head: '世界中の|ドライブ旅行を|無料で計画',
    desc: '無料のドライブ旅行プランナー。出発地・到着地・日数を選ぶと、毎日のルート、運転時間、泊まる場所が出ます。世界のおすすめドライブコース {n} 本、国立公園の入口、キャンピングカー向けキャンプ場、都市の安全ゾーンも。登録不要。',
    routes: 'おすすめドライブコース {n} 本', lead: 'コースを選ぶと地図で開き、出発地・日数・1 日の運転時間を変えられます。日数・距離・時間は目安で、リアルタイムの渋滞は含みません。', langs: 'ほかの言語',
  },
  'fr-FR': {
    title: 'planificateur de road trip gratuit, jour par jour', head: 'Préparez votre road trip gratuitement, partout dans le monde',
    desc: 'Planificateur de road trip gratuit : choisissez un départ, une arrivée et une durée pour obtenir l’itinéraire, le temps de route et l’étape de chaque nuit. {n} itinéraires conseillés dans le monde, campings pour camping-car, entrées des parcs et zones de sécurité des villes.',
    routes: '{n} idées de road trips', lead: 'Choisissez un itinéraire pour l’ouvrir sur la carte, puis changez le départ, la durée ou les heures de route. Jours, distances et temps sont estimés, sans trafic en direct.', langs: 'Autres langues',
  },
  'es-MX': {
    title: 'planificador gratis de viajes por carretera, día por día', head: 'Planea gratis tu viaje por carretera en todo el mundo',
    desc: 'Planea gratis un viaje por carretera: elige el inicio, el final y los días, y obtén la ruta, las horas de manejo y dónde dormir cada noche. {n} rutas sugeridas en todo el mundo, campamentos para RV, entradas de parques y zonas de seguridad.',
    routes: '{n} rutas sugeridas en auto', lead: 'Elige una ruta para abrirla en el mapa y cambia el inicio, los días o las horas de manejo. Los días, distancias y tiempos son estimados, sin tráfico en vivo.', langs: 'Otros idiomas',
  },
  'pt-BR': {
    title: 'planejador grátis de viagem de carro, dia a dia', head: 'Planeje de graça sua viagem de carro pelo mundo',
    desc: 'Planeje de graça uma viagem de carro: escolha a partida, a chegada e os dias para ter o roteiro, o tempo ao volante e onde dormir cada noite. {n} roteiros sugeridos no mundo todo, campings para motorhome, entradas de parques e zonas de segurança.',
    routes: '{n} roteiros de carro sugeridos', lead: 'Escolha um roteiro para abri-lo no mapa e mude a partida, os dias ou as horas ao volante. Dias, distâncias e tempos são estimativas, sem trânsito ao vivo.', langs: 'Outros idiomas',
  },
  ar: {
    title: 'مخطّط مجاني للرحلات بالسيارة يومًا بيوم', head: 'خطّط رحلتك بالسيارة حول العالم مجانًا',
    desc: 'خطّط رحلتك بالسيارة مجانًا: اختر البداية والنهاية وعدد الأيام لتحصل على مسار كل يوم ومدة القيادة ومكان المبيت. مسارات مقترحة حول العالم: {n}، مع مخيمات لعربات التخييم ومداخل المتنزهات ومناطق الأمان في المدن.',
    routes: 'مسارات مقترحة بالسيارة: {n}', lead: 'اختر مسارًا لفتحه على الخريطة، ثم غيّر البداية أو الأيام أو ساعات القيادة. الأيام والمسافات والأوقات تقديرية ولا تشمل حركة المرور الحية.', langs: 'لغات أخرى',
  },
};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const line = s => s.replaceAll('|', ''), breaks = s => esc(s).replaceAll('|', '<wbr>'); // where a heading may be broken
export const titleOf = lang => `RoadTrip Butler${/^zh/.test(lang) ? ' ' : lang === 'ja' ? '：' : lang === 'fr-FR' ? ' : ' : ': '}${TEXTS[lang].title}`;
const alternates = (pages, tail, rest) => `${pages.map(p => `<link rel="alternate" hreflang="${p.tag}" href="${SITE}/${p.path}${tail}">`).join('\n')}\n<link rel="alternate" hreflang="x-default" href="${SITE}/${rest}">`;
export const ROUTE_PAGES = PAGES.filter(p => ROUTE_LANGS.includes(p.lang)); // the languages with a page for each route
// The picture shown with a link. Its address changes with it, as the services that show links keep a picture by its address.
// A route has one of its own, by tools/route_pictures.mjs; until that has drawn it, the page shows the one of its language.
const pictureOf = path => `/share/${path}.jpg?v=${createHash('sha256').update(readFileSync(new URL(`../share/${path}.jpg`, import.meta.url))).digest('hex').slice(0, 8)}`;
// What every page says of itself in its head. An address of its own for the icon: Google shows none that is written into the page.
// slug: the page of one route.
export function headOf(page, n, slug = '') {
  const { path = '', lang, tag } = page, title = esc(page.title || titleOf(lang)), desc = esc(page.desc || TEXTS[lang].desc.replace('{n}', n)), tail = slug && `/${slug}`, url = `${SITE}/${path}${tail}`;
  return `<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
${slug ? alternates(ROUTE_PAGES, tail, `en${tail}`) : alternates(PAGES, '', '')}
<link rel="icon" type="image/png" sizes="192x192" href="${SITE}/favicon.png">
<link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48" href="${SITE}/favicon.ico">
<link rel="apple-touch-icon" href="${SITE}/icon-mask-512.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="RoadTrip Butler">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${SITE}${pictureOf(slug && existsSync(new URL(`../share/${path}/${slug}.jpg`, import.meta.url)) ? path + tail : path || PAGES.find(p => p.tag === tag).path)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`;
}
// The name Google puts above a result, and the logo of the site, are read from the home page alone.
export const SITE_NAME = [{ '@type': 'WebSite' }, { '@type': 'Organization', logo: `${SITE}/icon-512.png` }]
  .map(x => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...x, name: 'RoadTrip Butler', url: `${SITE}/` })}</script>`).join('\n');
// While the app loads, and wherever it cannot run: what this is, in every language, each a link to its page.
export const introOf = n => `<div id="intro"><h1>RoadTrip Butler</h1><i></i>${PAGES.map(p => `<p lang="${p.tag}" data-lang="${p.lang}"${p.lang === 'ar' ? ' dir="rtl"' : ''}><a href="${SITE}/${p.path}">${esc(line(TEXTS[p.lang].head))}</a> ${esc(TEXTS[p.lang].desc.replace('{n}', n))}</p>`).join('')}</div>`;

const NAME = /^(.*[\u2e80-\u9fff\uff00-\uffef])\s*([^\u2e80-\u9fff\uff00-\uffef]+)$/; // as src/app.js takes two names apart
const STYLE = `
:root { color-scheme: light dark; --bg: light-dark(#fff, #14171c); --sunk: light-dark(#f1f2f4, #1d2127); --ink: light-dark(#15181d, #eceef1); --muted: light-dark(#5a616b, #a3abb6); --line: light-dark(#dcdfe4, #333941); --act: light-dark(#173f8a, #9dbcff); --act-ink: light-dark(#fff, #0e1a33); }
*, ::before, ::after { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", "Hiragino Sans", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; -webkit-text-size-adjust: 100%; }
:root:lang(zh-Hans) body { font-family: system-ui, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif; }
header, main, footer { max-width: 920px; margin: 0 auto; padding: 0 20px; }
a { color: var(--act); text-underline-offset: 3px; }
.sign { margin: 20px 0 28px; padding: 5px; border-radius: 16px; background: #173f8a; color: #fff; }
.sign > div { padding: 22px 24px 26px; border: 2px solid #fff; border-radius: 11px; }
.sign b { display: flex; align-items: center; gap: 10px; font-size: 19px; }
.sign b::before { content: ""; flex: none; width: 30px; height: 39px; background: ${LOGO_CSS} center / contain no-repeat; }
h1 { margin: 6px 0 10px; font-size: clamp(25px, 5vw, 36px); line-height: 1.25; text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; }
.sign p { margin: 0 0 18px; max-width: 62ch; color: #dbe5fa; }
.go { display: inline-block; padding: 11px 24px; border-radius: 10px; background: #fff; color: #173f8a; font-weight: 700; text-decoration: none; }
img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: 12px; }
.what { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 4px 32px; margin: 20px 0 0; }
.what h2 { margin: 14px 0 2px; font-size: 18px; }
.what p { margin: 0; }
h2 { margin: 40px 0 6px; font-size: 25px; line-height: 1.3; }
h3 { margin: 34px 0 4px; font-size: 20px; }
h4 { margin: 18px 0 0; color: var(--muted); font-size: 15px; }
nav ul, .routes { margin: 0; padding: 0; list-style: none; }
.routes li { padding: 11px 0; border-bottom: 1px solid var(--line); }
.routes a { font-weight: 700; }
.routes span { color: var(--muted); white-space: nowrap; }
.routes small { display: block; font-size: 14.5px; }
.routes small + small { color: var(--muted); }
.routes small b { font-weight: 400; white-space: nowrap; }
.routes small + small i { display: inline-block; width: 4px; height: 4px; margin-inline: 8px 4px; border-radius: 50%; background: currentColor; vertical-align: 3px; }
.routes .map { font-weight: 400; margin-inline-start: 8px; white-space: nowrap; }
.langs, .jump { display: flex; flex-wrap: wrap; gap: 6px 18px; }
footer { margin-top: 44px; padding-block: 22px 40px; border-top: 1px solid var(--line); }
footer p { margin: 0 0 14px; }
`;

// Every route with its trip, and what is told of it in the lists.
export const tripsOf = (core, POIS) => core.TOURS.map(x => {
  const trip = core.plainTour(x);
  const sum = k => trip.days.reduce((s, d) => s + d[k], 0), legs = trip.days.flatMap(d => d.legs), by = kind => legs.filter(l => l.sea === kind).length;
  return { ...x, trip, days: trip.days.length, miles: sum('miles'), hours: Math.round(sum('driveHours')), flights: by('flight'), ferries: by('ferry'), lands: [...new Set(x.stops.map(id => core.countryOf(POIS[id])))],
    // a short route names all its stops in order, a long one those worth it most
    shown: x.stops.length <= 12 ? [...new Set(trip.route)] : x.see };
});

// What a stop and a suggested route are called in a language.
const FIELD = { ko: 'ko', ja: 'ja', 'fr-FR': 'fr', 'es-MX': 'es', 'pt-BR': 'pt', ar: 'ar' };
export function namesIn(lang, { POIS, names, text: { PRESET_NAMES, LANG_COL }, toSimplified }) {
  const zh = lang.startsWith('zh'), cn = s => lang === 'zh-CN' ? toSimplified(s) : s;
  return {
    stop: id => { const p = POIS[id]; return zh ? (lang === 'zh-CN' && p.cn) || cn(p.zh) : { ...names[id], ...p.i18n }[FIELD[lang]] || p.latinName; },
    route: x => {
      if (x.names) return zh ? cn(x.names[0]) : x.names[LANG_COL[lang]];
      const name = zh ? cn(x.preset.label.replace(/^[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D\s★]+/u, '')) : PRESET_NAMES[x.id][LANG_COL[lang] - 1].replace('{n}', x.preset.states.length);
      return name.replace(/\s*[（(]\d+ 站[)）]/, '').replace(/ (\d+) 站[)）]/, ')');
    }
  };
}
// What the server knows of the places, to take in a trip and to say what it is (src/trips.js): each with where it is and its names, Chinese and
// English always, another only where it differs from those; the routes, the cruises, and the few words of its own pages.
export function serverPlaces({ core, data, names, text, toSimplified }) {
  const { POIS } = data, langs = PAGES.map(p => p.lang), by = langs.map(lang => namesIn(lang, { POIS, names, text, toSimplified })), en = langs.indexOf('en');
  const less = row => { const out = row.map((s, i) => i !== en && i !== 0 && s === row[langs[i] === 'zh-CN' ? 0 : en] ? 0 : s); while (!out.at(-1)) out.pop(); return out; };
  const say = (key, lang) => { const s = text.STRINGS[key][text.LANG_COL[lang]]; return lang === 'zh-CN' ? toSimplified(s) : s; };
  const away = Object.values(POIS).filter(core.advisedAgainst).map(p => p.id); // no route through these is shown to others
  return { langs, away, pages: Object.fromEntries(ROUTE_PAGES.map(p => [p.lang, p.path])), words: Object.fromEntries(langs.map(l => [l, { open: say('xpOpen', l), gone: say('stGone', l), later: say('stLater', l) }])),
    tours: Object.fromEntries(core.TOURS.map(x => [x.id, by.map(n => n.route(x))])), cruises: Object.fromEntries(Object.entries(data.CRUISE.ports).map(([id, p]) => [id, p.trips.filter(x => !x.ends_at).map(x => x.name)])),
    at: Object.fromEntries(Object.values(POIS).map(p => [p.id, [+p.lat.toFixed(4), +p.lon.toFixed(4), ...less(by.map(n => n.stop(p.id)))]])) };
}

// The pages by file name. text: STRINGS, PRESET_NAMES and LANG_COL of src/i18n.js; toSimplified: src/simplified.js.
// english: Chinese text → English, of data/english.txt.
export function makePages({ core, data, names, text, toSimplified, english }) {
  const { POIS } = data, { STRINGS, LANG_COL } = text;
  const trips = tripsOf(core, POIS);
  const files = {}, HAN = /[\u3400-\u9fff]/;
  // The pages of the routes in one language, by file name.
  function routePages(page, { t, cn, country, listed, route, stop, unit, months, order }) {
    const { lang, path } = page, en = lang === 'en', out = {};
    const say = s => { if (!en) return cn(s); const e = HAN.test(s) ? english.get(s) : s; if (!e) throw new Error(`no English for: ${s}`); return e; };
    say.title = (s, url) => !en ? cn(s) : HAN.test(s) || /[\u3040-\u30ff]/.test(s) ? new URL(url).host.replace(/^www\./, '') : s; // as pageName in src/app.js
    const facts = {
      sight: a => en ? a.name.match(NAME)?.[2] || say(a.name) : cn(a.name),
      guide: s => en ? s.match(/[A-Za-zÀ-ž][^\u2e80-\u9fff\uff00-\uffef]*$/)?.[0] || say(s) : cn(s),
      season: x => `${t(x.start ? 'tourSetOff' : 'tourSeason', { m: months(x.months) }).replace(/^./, c => c.toUpperCase())}${en ? '. ' : '。'}${x.why.map(w => t(`why_${w}`)).join(en ? ' ' : '')}${x.driver ? `${en ? ' ' : ''}${t('tourDriver')}` : ''}`,
      note: x => en ? x.note[1] : cn(x.note[0]),
      langs: slug => ROUTE_PAGES.filter(p => p !== page).map(p => `<a href="/${p.path}/${slug}" hreflang="${p.tag}" lang="${p.tag}">${p.name}</a>`).join(' '),
    };
    for (const x of trips) {
      const under = listed(x), land = under ? country(under) : t('tourMixed'), slug = slugOf(x.id);
      const far = y => y.lands[0] === x.lands[0] ? 0 : 1; // Taiwan's own routes first, although all are listed under China
      const near = trips.filter(y => y !== x && listed(y) === under).sort((a, b) => (under && far(a) - far(b)) || order(route(a), route(b))).map(y => [route(y), y.id]);
      out[`${path}/${slug}.html`] = routePage({ core, data, x, lang, path, site: SITE, say, t, esc, name: route(x), stop, unit, facts, near, land, head: own => headOf({ ...page, ...own }, 0, slug), style: STYLE });
    }
    return out;
  }
  for (const page of PAGES) {
    const { lang, tag, path } = page, zh = lang.startsWith('zh'), rtl = lang === 'ar', loc = rtl ? 'ar-u-nu-latn' : lang, own = TEXTS[lang];
    const apart = v => rtl && /^[^\u2066-\u2068]*[A-Za-z\u2e80-\uffef]/.test(v) ? `\u2068${v}\u2069` : v;
    const cn = s => lang === 'zh-CN' ? toSimplified(s) : s;
    const t = (key, vars = {}) => cn(STRINGS[key][LANG_COL[lang]]).replace(/\{(\w+)\}/g, (_, k) => apart(vars[k]));
    const comma = /^(zh|ja)/.test(lang) ? '、' : rtl ? '، ' : ', ';
    const unit = (n, u, more) => new Intl.NumberFormat(loc, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: 0, ...more }).format(n);
    const month = m => new Intl.DateTimeFormat(loc, { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2027, m - 1, 15));
    const months = list => {
      const has = new Set(list), next = m => m % 12 + 1, prev = m => (m + 10) % 12 + 1, runs = [];
      if (has.size === 12) return t('crAllYear');
      for (let m = 1; m <= 12; m++) if (has.has(m) && !has.has(prev(m))) { let end = m; while (has.has(next(end))) end = next(end); runs.push(end === m ? month(m) : `${month(m)}–${month(end)}`); }
      return runs.join(comma);
    };
    const listed = x => { const lands = new Set(x.lands.map(iso => core.listedUnder(iso, lang))); return lands.size > 1 ? '' : [...lands][0]; }; // '' through several countries
    const country = iso => new Intl.DisplayNames([loc], { type: 'region' }).of(iso);
    const { stop, route } = namesIn(lang, { POIS, names, text, toSimplified });
    const ownPages = ROUTE_PAGES.includes(page), onMap = x => `/#go?lang=${lang}&amp;tour=${x.id}`;
    const row = x => `<li><a href="${ownPages ? `/${path}/${slugOf(x.id)}` : onMap(x)}">${esc(route(x))}</a> <span>${esc(t('tourAbout', { days: unit(x.days, 'day', { unitDisplay: 'long' }) }))}</span>
<small>${esc(x.shown.map(stop).map(apart).join(comma))}</small>
<small>${[x.months && t(x.start ? 'tourSetOff' : 'tourSeason', { m: months(x.months) }), t('placesN', { n: x.stops.length }), core.countryOf(POIS[x.origin]) === 'US' || core.countryOf(POIS[x.origin]) === 'GB' ? unit(x.miles, 'mile') : unit(x.miles * 1.609344, 'kilometer'),
      t('tourDrive', { h: unit(x.hours, 'hour') }), x.flights && t('tourFlights', { n: x.flights }), x.ferries && t('tourFerries', { n: x.ferries })].filter(Boolean).map((s, i, all) => `<b>${esc(s)}${i < all.length - 1 ? '<i></i>' : ''}</b>`).join(' ')}${ownPages ? ` <a class="map" href="${onMap(x)}">${esc(t('showPlace'))}</a>` : ''}</small></li>`;
    const order = new Intl.Collator(loc).compare;
    const parts = ['NA', 'EU', 'EA', 'OC', 'SEA', 'MEA', 'SA'].map(g => {
      const groups = {};
      for (const x of trips) if (core.continentOf(POIS[x.origin]) === g) (groups[listed(x)] ||= []).push(x);
      groups.CN?.sort((a, b) => core.CHINA.indexOf(a.lands[0]) - core.CHINA.indexOf(b.lands[0])); // the provinces, then Taiwan
      const lists = Object.entries(groups).map(([code, xs]) => [code, xs, code ? country(code) : t('tourMixed')]).sort((a, b) => !!a[0] - !!b[0] || b[1].length - a[1].length || order(a[2], b[2]));
      return lists.length ? `<h3 id="${g.toLowerCase()}">${esc(t('reg' + g))}</h3>\n${lists.map(([, xs, name]) => `<h4>${esc(name)}</h4>\n<ul class="routes">\n${xs.map(row).join('\n')}\n</ul>`).join('\n')}` : '';
    });
    const what = [['helloRouteT', 'helloRoute'], ['helloPrefsT', 'helloPrefs'], ['helloMapT', 'helloMap'], ['helloGoT', 'helloGo']];
    files[`${path}.html`] = `<!DOCTYPE html>
<html lang="${tag}"${rtl ? ' dir="rtl"' : ''}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headOf(page, trips.length)}
<style>${STYLE}</style>
</head>
<body>
<header>
<div class="sign"><div><b>RoadTrip Butler</b>
<h1>${breaks(own.head)}</h1>
<p>${esc(t('helloLead'))}${/^(zh|ja)/.test(lang) ? '' : ' '}${esc(t('helloFree', { share: t('shareTrip') }))}</p>
<a class="go" href="/#go?lang=${lang}">${esc(t('helloStart'))}</a></div></div>
</header>
<main>
<img src="${pictureOf(path)}" width="1200" height="630" alt="${esc(titleOf(lang))}">
<div class="what">
${what.map(([a, b]) => `<section><h2>${esc(t(a))}</h2>\n<p>${esc(t(b, { more: t('planMore') }))}</p></section>`).join('\n')}
</div>
<h2>${esc(own.routes.replace('{n}', trips.length))}</h2>
<p>${esc(ownPages ? own.leadPages : own.lead)}</p>
<nav class="jump">${['NA', 'EU', 'EA', 'OC', 'SEA', 'MEA', 'SA'].filter((g, i) => parts[i]).map(g => `<a href="#${g.toLowerCase()}">${esc(t('reg' + g))}</a>`).join(' ')}</nav>
${parts.join('\n')}
</main>
<footer>
<p><a href="/#go?lang=${lang}">${esc(t('helloStart'))}</a></p>
<nav class="langs" aria-label="${esc(own.langs)}">${PAGES.filter(p => p !== page).map(p => `<a href="/${p.path}" hreflang="${p.tag}" lang="${p.tag}">${p.name}</a>`).join(' ')}</nav>
</footer>
</body>
</html>
`;
    if (ownPages) Object.assign(files, routePages(page, { t, cn, country, listed, route, stop, unit, months, order }));
  }
  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...PAGES.map(p => p.path), ...ROUTE_PAGES.flatMap(p => trips.map(x => `${p.path}/${slugOf(x.id)}`))].map(p => `<url><loc>${SITE}/${p}</loc></url>`).join('\n')}\n</urlset>\n`;
  files['robots.txt'] = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
  return files;
}
