// The icons and the picture shown with a link to each language's page: node tools/share.mjs, after a build. Needs Playwright, the map tiles and Google Fonts.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { icon, ico, SIGN } from './logo.mjs';
import { pageData } from './english.mjs';
import { PAGES } from './pages.mjs';
import { leaflet, paint, pictureHtml } from './picture.mjs';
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
await Promise.all(PAGES.map(async ({ path, lang, tag }) => {
  const [title, route, sums, days, from, ...stops] = WORDS[lang], num = n => Math.round(n).toLocaleString(lang === 'ar' ? 'en' : lang), at = id => [D.POIS[id].lat, D.POIS[id].lon];
  const put = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(pictureHtml({ app, lang, tag, rtl: lang === 'ar', main: `<header><b>RoadTrip Butler</b><h1>${title}</h1></header><section><h2>${route}<small>${put(sums, { d: trip.days.length, mi: num(miles), km: num(miles * 1.609344), n: PARKS.length })}</small></h2>${stops.map(([name, fact], i) => `<div class="stop"><i>${i + 1}</i><h3>${name}</h3><span>${put(days, { a: daysAt(SHOWN[i]).join('–') })}</span><p>${fact}</p></div>`).join('')}</section>` }), { waitUntil: 'networkidle' });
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
