// The icons and the picture shown with a link to each language's page: node tools/share.mjs, after a build. Needs Playwright, the map tiles and Google Fonts.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { icon, ico, LOGO_CSS, SIGN } from './logo.mjs';
import { pageData } from './english.mjs';
import { PAGES } from './pages.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const file = p => fileURLToPath(new URL(`../${p}`, import.meta.url)), app = readFileSync(file('index.html'), 'utf8');
const browser = await chromium.launch();

// The picture: a real route of the planner on the left, what to know about three of its stops on the right. A chat shows it
// some 350 pixels wide, so there are few words and they are large. Every fact is on the card of its stop, and none goes out of date with the year.
const D = pageData(app), core = new Function(`${readFileSync(file('src/core.js'), 'utf8')};return createCore`)()(D);
const STOPS = 'la seq yose sf redwood craterlake portland olympic glacier yellowstone grandteton slc arches capitolreef bryce zion gc lv'.split(' ');
const PARKS = STOPS.filter(id => !['la', 'sf', 'portland', 'slc', 'lv'].includes(id)), SHOWN = ['yose', 'yellowstone', 'zion'];
const trip = core.buildItinerary({ origin: 'la', end: 'la', selectedIds: STOPS, startDate: '2027-09-07', today: '2026-12-27', days: 36, idealHours: 6.5, limitHours: 7, departHour: 9, mixPct: 30, safetyWeight: 75, travel: 'car' });
const legs = trip.days.flatMap((d, i) => d.legs.map(l => ({ ...l, day: i + 1 }))), miles = legs.reduce((s, l) => s + l.miles, 0);
if (trip.days.length !== 36 || STOPS.some(id => !trip.route.includes(id)) || legs.some(l => l.sea)) throw new Error('the route of the picture has changed: look at it again');
const lines = legs.map(l => ({ pts: core.slicePath(core.roadPath(l.from, l.to), l.fracFrom ?? 0, l.fracTo ?? 1), color: D.DAY_COLORS[(l.day - 1) % D.DAY_COLORS.length] }));
const daysAt = id => { const at = trip.days.findIndex(d => d.legs.at(-1)?.to === id && (d.legs.at(-1).fracTo ?? 1) > .99); let to = at; while (trip.days[to + 1]?.stay === id) to++; return [at + 1, to + 1]; };
// what the site is | the route | its days, distance and parks | the days at a stop | Los Angeles, then each stop with its fact
const WORDS = {
  'zh-TW': ['免費的全球<br>自駕行程規劃', '美國西部大環線', '{d} 天 · {km} 公里 · {n} 座國家公園', '第 {a} 天', '洛杉磯', ['優勝美地', '週末早上 9 點後，山谷停車位常滿'], ['黃石', '離熊至少 91 公尺，離野牛 23 公尺'], ['錫安', '走 Angels Landing 要先抽籤拿許可']],
  'zh-CN': ['免费的全球<br>自驾游路线规划', '美国西部大环线', '{d} 天 · {km} 公里 · {n} 座国家公园', '第 {a} 天', '洛杉矶', ['优胜美地', '周末早上 9 点后，山谷停车位常满'], ['黄石', '离熊至少 91 米，离野牛 23 米'], ['锡安', '走 Angels Landing 要先抽签拿许可']],
  en: ['Free road trip planner<br>for the whole world', 'US West grand loop', '{d} days · {mi} miles · {n} national parks', 'Days {a}', 'Los Angeles', ['Yosemite', 'Weekends: valley parking often full after 9 am'], ['Yellowstone', 'Stay 100 yards from bears, 25 from bison'], ['Zion', 'Angels Landing needs a permit, by lottery']],
  ko: ['전 세계 자동차 여행,<br>무료로 계획하세요', '미국 서부 일주', '{d}일 · {km}km · 국립공원 {n}곳', '{a}일째', '로스앤젤레스', ['요세미티', '주말엔 아침 9시 이후 주차장이 자주 만차'], ['옐로스톤', '곰과는 91m, 들소와는 23m 이상 거리 두기'], ['자이언', '앤젤스 랜딩은 추첨으로 허가를 받아야 함']],
  ja: ['世界中のドライブ旅行を<br>無料で計画', 'アメリカ西部一周', '{d} 日間 · {km} km · 国立公園 {n} か所', '{a} 日目', 'ロサンゼルス', ['ヨセミテ', '週末は朝 9 時以降、駐車場が満車になりやすい'], ['イエローストーン', 'クマから 91 m、バイソンから 23 m 離れる'], ['ザイオン', 'エンゼルス・ランディングは抽選の許可が必要']],
  'fr-FR': ['Planificateur gratuit<br>de road trips', 'Grande boucle de l’Ouest américain', '{d} jours · {km} km · {n} parcs nationaux', 'Jours {a}', 'Los Angeles', ['Yosemite', 'Le week-end, parkings souvent pleins après 9 h'], ['Yellowstone', 'Restez à 91 m des ours, à 23 m des bisons'], ['Zion', 'Angels Landing : permis par tirage au sort']],
  'es-MX': ['Planea gratis tu viaje<br>por carretera', 'Gran circuito del oeste de EE. UU.', '{d} días · {km} km · {n} parques nacionales', 'Días {a}', 'Los Ángeles', ['Yosemite', 'En fin de semana, estaciona antes de las 9 a. m.'], ['Yellowstone', 'Mantente a 91 m de osos y a 23 m de bisontes'], ['Zion', 'Angels Landing requiere permiso por sorteo']],
  'pt-BR': ['Planeje de graça<br>sua viagem de carro', 'Grande volta pelo oeste dos EUA', '{d} dias · {km} km · {n} parques nacionais', 'Dias {a}', 'Los Angeles', ['Yosemite', 'No fim de semana, estacione antes das 9h'], ['Yellowstone', 'Fique a 91 m dos ursos e a 23 m dos bisões'], ['Zion', 'Angels Landing exige permissão por sorteio']],
  ar: ['خطّط رحلتك بالسيارة<br>حول العالم مجانًا', 'جولة الغرب الأمريكي الكبرى', '{d} يومًا · {km} كم · {n} متنزهًا وطنيًا', 'الأيام {a}', 'لوس أنجلوس', ['يوسمايت', 'تمتلئ المواقف غالبًا بعد 9 صباحًا في عطلة الأسبوع'], ['يلوستون', 'ابتعد 91 مترًا عن الدببة و23 مترًا عن البيسون'], ['زايون', 'يتطلب Angels Landing تصريحًا يُمنح بالقرعة']],
};
const NOTO = { 'zh-TW': 'Noto Sans TC', 'zh-CN': 'Noto Sans SC', ko: 'Noto Sans KR', ja: 'Noto Sans JP', ar: 'Noto Sans Arabic' };
const own = (app.match(/@font-face\{[^}]*\}/g) || []).join(''), leaflet = readFileSync(file('vendor/leaflet/leaflet.js'), 'utf8'), leafletCss = readFileSync(file('vendor/leaflet/leaflet.css'), 'utf8');
const STYLE = `*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;display:grid;grid-template:630px/560px 640px;direction:ltr;color:#15181d;background:#fff;overflow:hidden}
#map{position:relative;background:#cfe3ee}.leaflet-control-container{display:none}.leaflet-map-pane{z-index:400}
.by{position:absolute;z-index:900;right:0;bottom:0;padding:2px 7px;background:#fffd;color:#333;font:500 12px/1.3 Overpass,sans-serif;direction:ltr}
.pin{position:absolute;z-index:820;width:46px;height:46px;margin:-23px;border:3px solid #fff;border-radius:12px;background:${SIGN};color:#fff;font:800 26px/43px Overpass,sans-serif;text-align:center;box-shadow:0 2px 6px #0007}.pin.from{border-radius:50%}
.pin span{position:absolute;top:50%;inset-inline-start:49px;transform:translateY(-50%);padding:7px 11px 6px;border-radius:8px;background:#fff;color:#15181d;font:800 23px/1.15 var(--face);white-space:nowrap;box-shadow:0 1px 4px #0006}.pin.left span{inset-inline:auto 49px}.pin.over span,.pin.up span{top:auto;bottom:51px;inset-inline:-14px auto;transform:none}.pin.up span{inset-inline:auto -3px}
main{display:flex;flex-direction:column;font-family:var(--face)}
header{padding:30px 40px 26px;background:${SIGN};color:#fff}header b{display:flex;align-items:center;gap:13px;font:700 28px/1 Overpass,sans-serif;direction:ltr}[dir=rtl] header b{justify-content:flex-end}
header b::before{content:"";width:35px;height:48px;background:${LOGO_CSS} center/contain no-repeat}h1{margin-top:14px;font-size:46px;line-height:1.22;font-weight:800;white-space:nowrap}
section{flex:1;display:flex;flex-direction:column;justify-content:space-evenly;padding:10px 40px 14px}h2{font-size:27px;line-height:1.3;font-weight:800;color:${SIGN}}h2 small{display:block;font-size:22px;font-weight:600;color:#5a616b}
.stop{display:grid;grid-template-columns:44px 1fr auto;align-items:center;column-gap:14px}.stop i{height:44px;border-radius:11px;background:${SIGN};color:#fff;font:800 25px/46px Overpass,sans-serif;text-align:center}.stop h3{font-size:29px;line-height:1.3;font-weight:800}.stop span{font-size:21px;font-weight:600;color:#5a616b}.stop p{grid-column:1/-1;margin-top:3px;font-size:25px;line-height:1.3;font-weight:500}`;
// Tiles two levels finer, drawn at the size of the picture: the map's own lettering then stays in the background.
const paint = D => {
  const map = window.map = L.map('map', { zoomSnap: 0, zoomControl: false, attributionControl: false, fadeAnimation: false, zoomAnimation: false }), pts = D.lines.flatMap(l => l.pts);
  map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [70, 40], paddingBottomRight: [70, 50] });
  const zoom = map.getZoom(), z = Math.floor(zoom) + 2, side = 2 ** (zoom - z) * 256, o = map.project(map.containerPointToLatLng([0, 0]), zoom), size = map.getSize(), canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), jobs = [];
  canvas.width = size.x; canvas.height = size.y; canvas.style.cssText = 'position:absolute;inset:0'; map.getContainer().prepend(canvas); pen.imageSmoothingQuality = 'high';
  for (let x = Math.floor(o.x / side); x * side < o.x + size.x; x++) for (let y = Math.floor(o.y / side); y * side < o.y + size.y; y++) jobs.push(new Promise((done, fail) => {
    const im = new Image(), at = (n, from) => Math.floor(n * side - from);
    im.onload = () => done(pen.drawImage(im, at(x, o.x), at(y, o.y), at(x + 1, o.x) - at(x, o.x), at(y + 1, o.y) - at(y, o.y)));
    im.onerror = () => fail(new Error('a map tile is missing')); im.src = `https://services.arcgisonline.com/arcgis/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
  }));
  for (const under of [true, false]) for (const l of D.lines) L.polyline(l.pts, { color: under ? '#fff' : l.color, weight: under ? 10 : 6, opacity: 1 }).addTo(map);
  for (const at of D.rest) L.circleMarker(at, { radius: 5, color: D.sign, weight: 2.5, fillColor: '#fff', fillOpacity: 1 }).addTo(map);
  for (const p of D.pins) { const { x, y } = map.latLngToContainerPoint(p.at), e = document.createElement('div'); e.className = `pin ${p.look}`; e.dir = 'ltr'; e.style.cssText = `left:${x}px;top:${y}px`; e.innerHTML = `${p.mark}<span>${p.name}</span>`; map.getContainer().append(e); }
  return Promise.all(jobs).then(() => document.fonts.ready).then(() => {
    const box = e => e.getBoundingClientRect(), bad = [];
    for (const e of document.querySelectorAll('h1,h2,h3,p,.stop span,.pin span')) { const r = document.createRange(); r.selectNodeContents(e); const a = box(r), b = e.closest('main') ? { left: 599, right: 1161, bottom: 622 } : { left: 8, right: 552, bottom: 600 }; if (a.left < b.left || a.right > b.right || a.bottom > b.bottom || e.tagName === 'P' && a.height > 40) bad.push(e.textContent); }
    const names = [...document.querySelectorAll('.pin,.pin span')];
    for (const a of names) for (const b of names) if (a.textContent < b.textContent && !a.contains(b) && !b.contains(a)) { const x = box(a), y = box(b); if (x.left < y.right + 6 && y.left < x.right + 6 && x.top < y.bottom + 2 && y.top < x.bottom + 2) bad.push(`${a.textContent} touches ${b.textContent}`); }
    return bad;
  });
};
await Promise.all(PAGES.map(async ({ path, lang, tag }) => {
  const [title, route, sums, days, from, ...stops] = WORDS[lang], num = n => Math.round(n).toLocaleString(lang === 'ar' ? 'en' : lang), at = id => [D.POIS[id].lat, D.POIS[id].lon];
  const put = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]), face = NOTO[lang], web = face ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${face.replace(/ /g, '+')}:wght@500;600;800&display=block">` : '';
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(`<!doctype html><html lang="${tag}"${lang === 'ar' ? ' dir="rtl"' : ''}><meta charset="utf-8">${web}<style>${leafletCss}${own}:root{--face:Overpass${face ? `,"${face}"` : ''},sans-serif}${STYLE}</style><div id="map"><div class="by">Tiles © Esri | © OpenStreetMap contributors</div></div>
<main${lang === 'ar' ? ' dir="rtl"' : ''}><header><b>RoadTrip Butler</b><h1>${title}</h1></header><section><h2>${route}<small>${put(sums, { d: trip.days.length, mi: num(miles), km: num(miles * 1.609344), n: PARKS.length })}</small></h2>${stops.map(([name, fact], i) => `<div class="stop"><i>${i + 1}</i><h3>${name}</h3><span>${put(days, { a: daysAt(SHOWN[i]).join('–') })}</span><p>${fact}</p></div>`).join('')}</section></main>`, { waitUntil: 'networkidle' });
  await page.addScriptTag({ content: leaflet });
  const bad = await page.evaluate(paint, { lines, sign: SIGN, rest: STOPS.filter(id => id !== 'la' && !SHOWN.includes(id)).map(at),
    pins: [{ at: at('la'), mark: '★', name: from, look: 'from' }, ...SHOWN.map((id, i) => ({ at: at(id), mark: i + 1, name: stops[i][0], look: ['over', 'left', 'up'][i] }))] });
  if (bad.length) throw new Error(`${path}: ${bad.join(' | ')}`);
  await page.screenshot({ path: file(`share/${path}.jpg`), type: 'jpeg', quality: 88 });
  await page.close();
}));
// The icon with round corners for tabs and search results, and filling its square for the home screens that cut it into a shape.
const page = await browser.newPage();
const draw = async (size, look) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0;background:none}svg{display:block}</style>${icon(size, look)}`);
  return page.screenshot({ omitBackground: true });
};
for (const [name, size, look] of [['favicon', 192, { round: 14 }], ['icon-512', 512, { round: 14 }], ['icon-mask-512', 512, { scale: .8 }]]) writeFileSync(file(`${name}.png`), await draw(size, look));
const small = [];
for (const size of [16, 32, 48]) small.push({ size, png: await draw(size, { round: 14 }) });
writeFileSync(file('favicon.ico'), ico(small));
await browser.close();
