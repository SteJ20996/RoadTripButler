// Drives the built page in Chromium: npm run build && npm run test:e2e  (needs Playwright)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
// Served from a made-up https address, as on the live site: scripts that run before a file:// page cannot see its saved state.
const PAGE = 'https://page.test/', HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// The files with the data that the page brings in, see src/load.js.
const PARTS = new Map(), partOf = path => { if (!PARTS.has(path)) PARTS.set(path, readFileSync(new URL(`..${path}`, import.meta.url))); return PARTS.get(path); };
const FILES = JSON.parse(/id="data-files">(.*?)<\/script>/.exec(HTML)[1]), fileOf = name => `/parts/${Object.keys(FILES[name])[0]}`;
const VERSION = readFileSync(new URL('../version.txt', import.meta.url), 'utf8');
const FAKE = readFileSync(new URL('fake-google.js', import.meta.url), 'utf8');
const D = JSON.parse(readFileSync(new URL('../data/sjrt01_full_geo_data.json', import.meta.url), 'utf8'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const KEY = 'test-key-not-real-0123456789-abcdef';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser.close());

// What the parks' own road layers answer: one closed road, or a failure.
const CLOSED = { features: [{ properties: { road_names: "['Tioga Road']", description: 'Closed for the season.' }, geometry: { type: 'LineString', coordinates: [[-119.7, 37.86], [-119.5, 37.85], [-119.3, 37.9]] } }] };

// Three days of forecast from today on, and one warning.
const WARNING = { features: [{ properties: { event: 'Winter Storm Warning', status: 'Actual', messageType: 'Alert', ends: new Date(Date.now() + 864e5).toISOString() } }] };
const RATES = { result: 'success', time_last_update_unix: Math.floor(Date.now() / 1e3) - 3600, time_next_update_unix: Math.floor(Date.now() / 1e3) + 8e4, rates: { USD: 1, TWD: 32, JPY: 160, EUR: 0.8, CNY: 7 } };
const FORECAST = { properties: { timeseries: Array.from({ length: 96 }, (_, i) => ({ time: new Date(Math.floor(Date.now() / 864e5) * 864e5 + i * 36e5).toISOString(),
  data: { instant: { details: { air_temperature: i % 24 - 5, wind_speed: 14 } }, next_1_hours: { summary: { symbol_code: 'lightsnow' }, details: { precipitation_amount: 0.2 } } } })) } };

const BATCHES = ['world_stops', 'more_stops', 'asia_stops', 'extra_stops'].map(f => Object.values(JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8')).stops));
const NAMES = Object.fromEntries(['asia_stops', 'world_stops'].flatMap(f => Object.entries(JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8')).stops)).map(([id, s]) => [id, s.name.split(' ')[0]]));
// A warning for a whole country (data/travel_warnings.json) takes its stops out of every preset and its routes out of the list.
const WARNED = Object.keys(JSON.parse(readFileSync(new URL('../data/travel_warnings.json', import.meta.url), 'utf8')).countries), warned = p => WARNED.includes(p.state.split('-')[1]);
const ADDED = BATCHES.flat().length, ADVISED = [...Object.values(D.POIS), ...BATCHES.flat()].filter(p => p.advisory?.level === 'essential' || warned(p)).length; // in no preset
// Most tests begin with a trip. `state: null` is a first visit, which has none.
// Without short links, which need the server: a test that is about them brings it.
const TRIP = { hello: true, shortLink: false, lang: 'zh-TW', rangeSet: false, origin: 'la', selected: ['la', 'lv', 'vof', 'zion', 'bryce', 'hb', 'ac', 'mv', 'gc', 'sedona', 'phx', 'hoover'], states: ['CA', 'NV', 'UT', 'AZ'] };
async function open(t, { state = {}, phone, locale = 'en-US', google, roads = CLOSED, weather = true, rates = true, tilesUpTo = 99, hash = '', ...more } = {}) {
  const ctx = await browser.newContext({ locale, serviceWorkers: 'block', ...(more.geo && { geolocation: more.geo, permissions: ['geolocation'] }), ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } }) });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage(), errors = [], urls = [], data = [];
  if (more.now) await page.clock.setFixedTime(more.now);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !((more.report || more.server) && /400|429|ERR_FAILED/.test(m.text())) && !(tilesUpTo < 99 && /404/.test(m.text())) && !((!rates || more.photos) && /ERR_FAILED/.test(m.text()))) errors.push(m.text()); });
  await ctx.route(/^https?:/, r => {
    const u = r.request().url();
    if (u.split('#')[0] === PAGE) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML });
    if (u.startsWith(`${PAGE}parts/`)) data.push(u.split('/').pop());
    if (u.startsWith(`${PAGE}parts/`)) return r.fulfill({ contentType: 'application/json', body: partOf(new URL(u).pathname) });
    urls.push(u);
    if (+u.match(/arcgisonline.*\/tile\/(\d+)/)?.[1] > tilesUpTo) return r.fulfill({ status: 404 });
    if (/^https:\/\/[^/]+\/(photos|anime)\//.test(u) && u.startsWith(PAGE)) return more.photos?.off ? r.abort() : r.fulfill({ contentType: 'image/webp', body: readFileSync(new URL(`..${new URL(u).pathname}`, import.meta.url)) });
    if (u.includes('arcgisonline')) return r.fulfill({ contentType: 'image/png', body: PNG });
    if (google && u.includes('maps.googleapis.com')) return r.fulfill({ contentType: 'text/javascript', body: FAKE });
    if (u.includes('services1.arcgis.com')) return r.fulfill({ json: u.includes('/query') ? roads || {} : { editingInfo: { lastEditDate: Date.now() } }, headers: { 'access-control-allow-origin': '*' } });
    if (weather && u.includes('api.met.no')) return r.fulfill({ json: FORECAST, headers: { 'access-control-allow-origin': '*' } });
    if (rates && u.includes('open.er-api.com')) return r.fulfill({ json: RATES, headers: { 'access-control-allow-origin': '*' } });
    if (more.report && u === PAGE + 'api/report') return more.report(r);
    if (more.server && /^https:\/\/page\.test\/(api|t|review)\b/.test(u)) return more.server(r);
    if (u === `${PAGE}api/routes`) return r.fulfill({ json: [] }); // nobody has offered a route
    if (weather && u.includes('api.weather.gov')) return r.fulfill({ json: WARNING, headers: { 'access-control-allow-origin': '*' } });
    return r.abort();
  });
  if (state) await page.addInitScript(s => { if (!localStorage.sjrt01_state) localStorage.sjrt01_state = JSON.stringify(s); }, { ...TRIP, ...state });
  if (more.quiet) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'geolocation', { get: () => undefined }));
  if ('says' in more) await page.addInitScript(([says, saved]) => {
    for (const [k, v] of [['languages', says], ['language', says?.[0] || '']]) Object.defineProperty(navigator, k, { get: () => v });
    if (saved && !localStorage.sjrt01_state) localStorage.sjrt01_state = saved;
  }, [more.says, more.saved]);
  // These tests are about the page once all has come, also after another language is chosen or the page is opened again.
  const full = () => page.waitForSelector('html[data-full]', { state: 'attached' }), { reload, selectOption } = page;
  page.reload = async (...a) => { const got = await reload.apply(page, a); await full(); return got; };
  page.selectOption = async (q, ...a) => { const got = await selectOption.call(page, q, ...a); if (/lang/i.test(q)) await full(); return got; };
  await page.goto(PAGE + hash);
  await page.waitForSelector('#dayList > *', { state: 'attached' });
  await full();
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  Object.assign(page, { urls, data }); // `data`: the names of the files of its own that it has asked for
  return page;
}
// The days of a trip have no text to be read before they are laid out, which is a moment after their tab is opened.
const text = async (page, sel) => {
  if (/dayList|\.day\b|pane-trip/.test(sel)) await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  return page.locator(sel).first().innerText();
};
// The rows of the place list are drawn only when they come into view, a moment after they are written.
const listed = async p => { await p.waitForFunction(() => document.querySelector('#placeList').innerText); return text(p, '#placeList'); };
// Days in a row at one stop are one block, so a block says how many days it has.
const runs = (page, sel) => page.$$eval(sel, l => l.reduce((s, x) => s + +x.closest('[data-run]').dataset.run, 0));
// A number of days is typed into its box. The plan follows a moment later.
const calm = page => page.waitForSelector('#planSummary:not([aria-busy=true])', { state: 'attached' });
const count = async (page, id, n) => { await page.fill(id, `${n}`); await page.press(id, 'Enter'); await calm(page); };
// The plan button asks for a start first; from there the trip on the map can be taken up again.
const replan = async page => { await page.click('[data-tool=plan]'); await page.click('[data-again]'); };
const fly = async (page, id) => {
  await page.click('#findBtn');
  await page.click(`#findBody [data-city=${id}]`);
  await page.waitForFunction(() => +document.getElementById('zoomLevel').textContent >= 10);
  await page.waitForTimeout(300);
};
async function useGoogle(page) {
  await page.click('#engineBtn');
  await page.check('#engineGoogle');
  await page.fill('#keyInput', KEY);
  await page.click('#keyForm button[type=submit]');
  await page.waitForFunction(() => document.getElementById('engineName').textContent === 'Google');
}
// The page from a server of its own, for what depends on how it arrives and on the worker that keeps it. `on.page` answers for the page.
async function serve(t, page) {
  const on = { page: page || (r => r.end(HTML)), version: r => r.end(VERSION), asked: [], part: (r, path) => {
    r.setHeader('content-type', 'application/json');
    r.setHeader('cache-control', 'public, max-age=31536000, immutable'); // as _headers says
    r.end(partOf(path));
  } }, file = p => readFileSync(new URL(`../${p}`, import.meta.url));
  const srv = createServer((q, r) => {
    const path = q.url.split('?')[0];
    on.asked.push(path);
    r.setHeader('content-type', path === '/' ? 'text/html; charset=utf-8' : path === '/sw.js' ? 'text/javascript' : 'text/plain');
    r.setHeader('cache-control', 'public, max-age=0, must-revalidate'); // as Cloudflare sends it
    if (path === '/') return on.page(r);
    if (path === '/version.txt') return on.version(r);
    if (path.startsWith('/parts/')) return on.part(r, path);
    if (path === '/sw.js') return r.end(file('sw.js'));
    r.statusCode = 404;
    r.end();
  });
  await new Promise(ok => srv.listen(0, ok));
  on.url = `http://localhost:${srv.address().port}/`;
  on.close = () => { srv.closeAllConnections(); srv.close(); };
  t.after(on.close);
  return on;
}
async function visitor(t, state, more = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...more }), errors = [];
  ctx.setDefaultTimeout(8000);
  await ctx.route(/^https:/, r => r.request().url().includes('arcgisonline') ? r.fulfill({ contentType: 'image/png', body: PNG }) : r.abort());
  if (state) await ctx.addInitScript(x => { if (!localStorage.sjrt01_state) localStorage.sjrt01_state = JSON.stringify(x); }, { ...TRIP, ...state });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  return page;
}
const kept = page => page.waitForSelector('#kept:not([hidden])'), allKept = page => page.waitForFunction(() => /本站已存到這台裝置/.test(document.getElementById('kept').textContent));
// Holds back the files that `which` names until `go()`.
function hold(s, which) {
  const give = s.part, waiting = [];
  let open = false;
  s.part = (r, path) => { if (open || !which.test(path)) give(r, path); else waiting.push(() => give(r, path)); };
  return () => { open = true; waiting.splice(0).forEach(f => f()); };
}
const opts = { concurrency: 4 };

test('browser', opts, async s => {
  await Promise.all([
    s.test('add, remove and set start from the card', async t => {
      const p = await open(t);
      const before = +await text(p, '#figStops');
      await p.click('#tab-places');
      await p.click('#placeList [data-open=sf]');
      await p.click('#card [data-card=toggle]');
      assert.equal(+await text(p, '#figStops'), before + 1);
      await p.click('#card [data-card=toggle]');
      assert.equal(+await text(p, '#figStops'), before);
      await p.click('#card [data-card=origin]');
      assert.equal(await text(p, '#originName'), '舊金山');
      assert.equal(await p.locator('#card [data-card=toggle]').count(), 0);
      await p.keyboard.press('Escape');
      assert.ok(await p.locator('#card').isHidden());
    }),
    s.test('a map pin opens its card', async t => {
      const p = await open(t);
      await p.locator('#leafletMap .pin', { hasText: /^12$/ }).click();
      assert.match(await text(p, '#cardTitle'), /鳳凰城/);
    }),
    s.test('every preset applies', async t => {
      const p = await open(t);
      await p.click('#tab-places');
      const res = await p.evaluate(() => {
        const out = {};
        for (const g of [...document.querySelectorAll('[data-group]')].map(b => b.dataset.group)) {
          document.querySelector(`[data-group=${g}]`).click();
          for (const id of [...document.querySelectorAll('[data-preset]')].map(b => b.dataset.preset)) {
            document.querySelector(`[data-preset=${id}]`).click();
            out[id] = +document.getElementById('figStops').textContent;
          }
        }
        return out;
      });
      assert.equal(Object.keys(res).length, 52);
      assert.equal(res.all_global, 317 + 39 + ADDED - ADVISED);
      assert.equal(res.ea_jp, 13, 'a classic loop stays one that can be driven');
      assert.equal(res.all_na, 181 + 39 + BATCHES[3].filter(p => !/^(EA|EU|MEA|SEA|SA|NA|OC)-|^(PR|VI)$/.test(p.state)).length - 1); // and the stops added one by one there, without Ciudad Juárez, Central America and the Caribbean
      assert.equal(res.sa_patagonia, 5);
    }),
    s.test('for a browser that does not say its language, the names take turns on the language menu until it is opened', async t => {
      const p = await open(t, { phone: true, state: null, says: [] }), on = () => p.locator('.names .on').allTextContents(), turned = name => p.waitForFunction(x => document.querySelector('.names .on').textContent === x, name, { timeout: 9000 });
      const says = () => p.evaluate(() => [document.documentElement.lang, document.querySelector('#helloStart').textContent, ...[...document.querySelectorAll('.tongue')].map(x => x.getBoundingClientRect().width)].join());
      const before = await says();
      assert.match(before, /^en,/);
      await turned('한국어'); await turned('日本語');
      assert.equal(await says(), before, 'only the name changes, and nothing moves');
      assert.equal(await p.inputValue('#helloLang'), 'en');
      await p.reload(); // not chosen yet
      await turned('한국어');
      await p.click('#helloDialog [data-close]');
      await turned('日本語'); // closing the card is not a visit to the menu
      await p.locator('#langSelect').focus();
      assert.deepEqual(new Set(await on()), new Set(['English']), 'at the menu, it says what is chosen');
      await p.selectOption('#langSelect', 'fr-FR');
      assert.deepEqual(new Set(await on()), new Set(['Français']));
      await p.waitForTimeout(3600);
      assert.deepEqual(new Set(await on()), new Set(['Français']), 'and it stays so');
      const still = async q => assert.deepEqual(await q.evaluate(() => [document.documentElement.classList.contains('turns'), document.querySelectorAll('.names span').length]), [false, 0]);
      await p.reload(); await still(p); // for good
      await still(await open(t, { state: null, locale: 'de-DE' })); // it says what it speaks
      await still(await open(t, { state: null, says: [], hash: '#go?lang=ja' })); // led here in a language
    }),
    s.test('all nine languages, and label modes leave the interface alone', async t => {
      const p = await open(t, { state: { origin: 'tokyo', selected: ['tokyo', 'kyoto', 'nikko'], states: [], group: 'EA' } });
      const seen = new Set();
      for (const l of ['zh-TW', 'zh-CN', 'en', 'ko', 'ja', 'fr-FR', 'es-MX', 'pt-BR', 'ar']) {
        await p.selectOption('#langSelect', l);
        seen.add(await text(p, '#tab-prefs') + await text(p, '#overviewBtn'));
        assert.equal(await p.evaluate(() => [...document.querySelectorAll('[data-t]')].filter(e => !e.textContent && !['contentNote', 'englishNote'].includes(e.dataset.t)).length), 0);
      }
      assert.equal(seen.size, 9);
      assert.equal(await p.locator('#langSelect option').count(), 9);
      await p.selectOption('#langSelect', 'en');
      const tab = await text(p, '#tab-trip');
      const start = () => p.evaluate(() => [...document.querySelectorAll('#leafletMap .lbl:not(.day)')].map(e => e.textContent));
      assert.ok((await start()).includes('Tokyo'));
      await p.click('[data-label=local]');
      assert.ok((await start()).includes('東京'));
      assert.equal(await text(p, '#tab-trip'), tab);
      await p.click('[data-label=none]');
      assert.equal((await start()).length, 0);
      assert.ok(p.urls.some(u => u.includes('World_Shaded_Relief')));
    }),
    s.test('Simplified Chinese leaves no Traditional characters', async t => {
      const p = await open(t, { state: { lang: 'zh-CN' } });
      await p.click('#tab-places');
      await p.fill('#placeSearch', '乾坤');
      assert.match(await listed(p), /乾坤湾/); // 乾 is written 干 in other words
      for (const id of ['la', 'nyc']) {
        await p.fill('#placeSearch', D.POIS[id].name.split(' ').slice(1).join(' '));
        await p.click(`#placeList [data-open=${id}]`);
        assert.doesNotMatch(await p.locator('#app').innerText(), /[園區國門車點際應時間開館預約話實灣億導覽訊]/);
      }
    }),
    s.test('Simplified Chinese lists Hong Kong, Macau and Taiwan under China; the other languages keep them apart', async t => {
      const heads = p => p.$$eval('#originBody h3', l => l.map(h => h.textContent)), lands = p => p.$$eval('#tourLand option', l => l.map(o => o.value).sort());
      const p = await open(t, { state: { lang: 'zh-CN' } }), east = async (open, back) => { await p.click(open); if (back) await p.click(back); await p.click('#originRegions [data-region=EA]'); };
      const shut = () => p.click('#originDialog [data-close]');
      await east('#originBtn');
      assert.deepEqual(await heads(p), ['中国', '日本', '韩国', '中亚与蒙古']);
      const tiles = await p.$$eval('#originBody .tiles', l => [...l[0].querySelectorAll('b')].map(b => b.textContent));
      assert.deepEqual(tiles.slice(-6), ['香港, 澳门', '台湾北部', '台湾中部', '台湾南部', '台湾东部', '台湾离岛'], 'after the provinces, each with a name that says where it is');
      await p.click('#originBody [data-area=EA-TW-N]');
      assert.equal(await text(p, '#originTitle'), '台湾北部');
      await p.fill('#originSearch', '中国');
      for (const id of ['beijing', 'hongkong', 'macau', 'taipei']) assert.ok(await p.locator(`#originBody [data-origin=${id}]`).count(), id);
      await shut();
      // flights and ferries: the crossings between Fujian and the islands are no longer a pair of countries
      await p.click('#tab-places');
      for (const b of ['#airBtn', '#hopBtn', '#ferryBtn']) {
        await east(b);
        assert.deepEqual([await lands(p), (await heads(p)).filter(h => /台湾|香港|澳门/.test(h))], [['', 'CN', 'JP', 'KR'], []], b);
        await shut();
      }
      await p.selectOption('#langSelect', 'zh-TW');
      await east('#originBtn');
      assert.deepEqual(await heads(p), ['中國', '日本', '南韓', '台灣', '中亞與蒙古']);
      assert.deepEqual(await p.$$eval('#originBody .tiles', l => [...[...l].at(-1).querySelectorAll('b')].map(b => b.textContent).sort()), ['吉爾吉斯', '哈薩克', '烏茲別克', '蒙古'].sort(), 'Hong Kong and Macau are not among them');
      await shut();
      await p.click('#tab-places');
      await east('#ferryBtn');
      assert.deepEqual(await lands(p), ['', 'CN', 'JP', 'KR', 'TW']);
    }),
    s.test('Simplified Chinese names places as the mainland does, and finds them by either name', async t => {
      const p = await open(t, { state: { lang: 'zh-CN' } });
      await p.click('#tab-places');
      for (const typed of ['佛罗伦萨', '佛罗伦斯', '佛羅倫斯', 'Florence']) {
        await p.fill('#placeSearch', typed);
        assert.match(await listed(p), /佛罗伦萨与托斯卡纳/, typed);
      }
      await p.click('#placeList [data-open=florence]');
      const said = await p.locator('#app').innerText();
      assert.doesNotMatch(said, /佛罗伦斯|公尺|公车|义大利/);
      // Sydney: 悉尼 in one Chinese, 雪梨 in the other, though the original card had the mainland's name
      for (const [lang, name, other] of [['zh-CN', /悉尼与蓝山/, /雪梨/], ['zh-TW', /雪梨與藍山/, /悉尼/]]) {
        await p.selectOption('#langSelect', lang);
        await p.click('#tab-places');
        for (const typed of ['悉尼', '雪梨']) {
          await p.fill('#placeSearch', typed);
          assert.match(await listed(p), name, `${lang}: ${typed}`);
        }
        for (const [typed, id] of [['阿德萊德', 'adelaide'], ['阿得雷德', 'adelaide'], ['弗雷澤島', 'kgari'], ['東加里羅', 'tongariro'], ['湯加里羅', 'tongariro'], ['吉羅卡斯特', 'gjirokaster'], ['托斯卡納', 'florence'], ['博卡拉', 'pokhara'], ['波卡拉', 'pokhara'], ['雷克雅未克', 'reykjavik'], ['泰姬陵', 'agra'], ['蒂卡波', 'tekapo'], ['特卡波', 'tekapo']]) {
          await p.fill('#placeSearch', typed);
          assert.ok(await p.locator(`#placeList [data-open=${id}]`).count(), `${lang}: ${typed}`);
        }
        await p.fill('#placeSearch', '悉尼');
        await p.click('#placeList [data-open=sydney]');
        assert.match(await p.locator('#card').innerText(), name);
        assert.doesNotMatch((await p.locator('#card').innerText()).replace(/悉尼(蓝山实拍|与蓝山避雷攻略)/g, ''), other, lang); // the tags are for sites in Simplified Chinese
      }
    }),
    s.test('zooming into a city shows zones and fades the route to 0.34', async t => {
      const p = await open(t);
      const strokes = () => p.evaluate(() => [...document.querySelectorAll('#leafletMap .leaflet-overlay-pane path')].map(e => [e.getAttribute('stroke'), +e.getAttribute('stroke-opacity'), e.getAttribute('stroke-dasharray')]));
      const zones = () => p.locator('#leafletMap .leaflet-zones-pane path').count();
      assert.equal(await zones(), 0);
      const coloured = l => l.filter(x => x[0] !== '#ffffff'), whole = coloured(await strokes()).filter(x => x[1] === 0.94).length;
      assert.ok(whole);
      await fly(p, 'la');
      assert.ok(await zones() >= D.CITY_MICRO.la.zones.length);
      const inCity = (await strokes()).filter(x => x[1] < 0.9); // the roads of a park not far off (Anza-Borrego) keep their own look
      assert.ok(coloured(inCity).every(x => x[1] === 0.34));
      assert.equal(coloured(inCity).length, whole, 'every part of the route is fainter now');
      assert.ok(inCity.every(x => !x[2]), 'roads stay solid; dashes mean water');
      assert.ok(await p.locator('.lbl.zone.t-danger:not(.off)', { hasText: 'Skid Row' }).count(), 'red zone label is visible');
      assert.match(await text(p, '#legend'), /10–39/);
      await p.click('#overviewBtn');
      await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent < 10);
      assert.equal(await zones(), 0);
    }),
    s.test('zone names on a phone: the Chinese half on the Chinese map, all of it on the card', async t => {
      const p = await open(t, { phone: true });
      const names = () => p.$$eval('.lbl.zone', all => all.map(e => [e.textContent.trim(), Math.round(e.getBoundingClientRect().width)]));
      await fly(p, 'krakow');
      const zones = JSON.parse(readFileSync(new URL('../data/big_cities.json', import.meta.url), 'utf8')).cities.krakow.micro.zones, seen = await names();
      for (const z of zones) assert.ok(seen.some(x => x[0] === `${z.name.split(' ')[0]} ${z.score}`), z.name);
      assert.ok(seen.every(x => x[1] < 390), JSON.stringify(seen));
      // several places in one name, some without a Chinese one: nothing may be lost
      await fly(p, 'singapore');
      await p.waitForFunction(() => [...document.querySelectorAll('.lbl.zone')].some(e => /濱海灣.*Clarke Quay/.test(e.textContent)));
      await p.click('#findBtn');
      await p.fill('#findBox', '克拉科夫');
      await p.locator('#findBody [data-group=stop] button').first().click();
      assert.match(await p.locator('#card .zones').innerText(), /集市廣場與周邊街道 Main Market Square and nearby streets/);
    }),
    s.test('hours sliders respect each other and split long drives', async t => {
      const p = await open(t, { state: { origin: 'santiago', selected: ['santiago', 'atacama', 'uyuni', 'patagonia_cl', 'elcalafate'], states: [], group: 'SA' } });
      assert.ok(await p.locator('.stop.night').count() > 0);
      await p.click('#tab-prefs');
      await p.fill('#idealSlider', '10');
      assert.equal(await p.inputValue('#limitSlider'), '10');
      await p.fill('#limitSlider', '5');
      assert.equal(await p.inputValue('#idealSlider'), '5');
    }),
    s.test('driving hours change the route on the map', async t => {
      const shape = p => p.$$eval('#leafletMap .leaflet-overlay-pane path', l => l.map(e => e.getAttribute('d')).join());
      const slide = (p, v) => p.$eval('#idealSlider', (el, v) => { el.value = v; for (const e of ['input', 'change']) el.dispatchEvent(new Event(e, { bubbles: true })); }, v);
      const figures = async p => [+await text(p, '#figDays'), +await text(p, '#figStops')];
      // a trip the planner picked: same days, other stops
      const p = await open(t, { state: null, locale: 'zh-TW' });
      await p.click('#helloStart'); // straight to choosing a start
      await p.fill('#originSearch', '洛杉磯');
      await p.keyboard.press('Enter');
      await p.click('#planApply');
      await p.click('#tab-prefs');
      await slide(p, 4);
      const [days, few] = await figures(p), near = await shape(p);
      await slide(p, 9);
      const [same, more] = await figures(p);
      assert.equal(same, days);
      assert.ok(more > few, `${more} stops at 9 hours, ${few} at 4`);
      assert.notEqual(await shape(p), near);
      assert.match(await text(p, '#toast'), /每天開 9/);
      const tags = await p.locator('#leafletMap .lbl.day').allTextContents();
      assert.equal(tags.length, days);
      assert.match(tags[0], /^第 1 天 [\d.]+/);
      // stops chosen by hand: same stops, other number of days
      const q = await open(t, { state: { origin: 'nyc', selected: ['nyc', 'boston', 'acadia', 'montreal', 'toronto'], tripDays: 5 } });
      await q.click('#tab-prefs');
      await slide(q, 10);
      const [short, stops] = await figures(q);
      await slide(q, 3);
      const [long, still] = await figures(q);
      assert.equal(still, stops);
      assert.ok(long > short, `${long} days at 3 hours, ${short} at 10`);
      assert.equal(await q.locator('#leafletMap .bed').count(), await q.locator('.stop.night').count() / 2, 'nights on the way are on the map');
      // a phone hides the map behind the sheet
      const m = await open(t, { phone: true });
      await m.click('#tab-prefs');
      await m.click('#hoursSee');
      assert.equal(await m.locator('#panel.open').count(), 0);
    }),
    s.test('social links carry a real tag', async t => {
      const p = await open(t);
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'Cancún');
      await p.click('#placeList [data-open=cancun]');
      const hrefs = await p.locator('.social a').evaluateAll(a => a.map(x => x.href));
      assert.equal(hrefs.length, 4);
      assert.ok(hrefs[3].includes('/tags/cancunroadtrip/'), hrefs[3]);
    }),
    s.test('researched cities show zones, sights, sources and the date checked', async t => {
      const p = await open(t);
      await p.click('#findBtn');
      assert.equal(await p.locator('#findBody [data-city]').count(), 363);
      assert.match(await text(p, '#findBody h3'), /363/);
      await p.keyboard.press('Escape');
      await fly(p, 'berlin');
      assert.ok(await p.locator('#leafletMap .leaflet-zones-pane path').count() >= 4);
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'Berlin');
      await p.click('#placeList [data-open=berlin]');
      const card = p.locator('#card');
      assert.match(await card.innerText(), /資料來源/);
      assert.match(await card.innerText(), /2026年12月23日 查證/);
      await card.locator('[data-sight]').first().click();
      assert.match(await card.innerText(), /最後入場與截停/);
      assert.match(await card.innerText(), /資料來源/);
    }),
    s.test('a park shows its guide, its pins, and a switch for campgrounds', async t => {
      const p = await open(t); // seeding state here would overwrite it again on reload
      await p.selectOption('#langSelect', 'en');
      await p.click('#tab-prefs');
      await p.check('#travelRv');
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'Yosemite');
      await p.click('#placeList [data-open=yose]');
      const card = p.locator('#card');
      assert.match(await card.innerText(), /Stay at least 46 m \(50 yd\) away/);
      await card.locator('[data-section=entrances] summary').click();
      const south = card.locator('[data-section=entrances] li', { hasText: 'South Entrance' });
      assert.match(await south.innerText(), /Approximate pin/);
      assert.match(await card.innerText(), /Upper Pines/);
      assert.match(await card.innerText(), /Fits, limit 10\.6 m \(35 ft\)/);
      await card.locator('[data-card=toggle]').click(); // redrawing the card keeps the section open
      assert.ok(await card.locator('[data-section=camps][open]').count());
      await card.locator('[data-card=park]').click();
      await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent >= 10);
      await p.waitForTimeout(400);
      const pins = k => p.locator(`#leafletMap .spot.${k}`).count();
      assert.ok(await pins('gate') >= 3 && await pins('scenic') >= 4 && await pins('camp') >= 5);
      assert.ok(!(await p.locator('#legend').innerText()).includes('80'), 'no zone colours where there are no zones');
      await p.uncheck('#campToggle');
      assert.equal(await pins('camp'), 0);
      assert.ok(await pins('scenic') >= 4);
      await p.reload();
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).camps), false);
    }),
    s.test('a place for the night is found by its stop, drawn when asked for, and says whether one may sleep in the car', async t => {
      const p = await open(t, { state: { lang: 'en' } }), pins = p.locator('#leafletMap .spot.moon'), card = p.locator('#card');
      await p.click('#findBtn');
      await p.fill('#findBox', 'boise rest area');
      const hits = p.locator('#findBody [data-group=night] button[data-hit]');
      assert.match(await hits.first().innerText(), /^Boise/);
      assert.match(await hits.nth(1).innerText(), /(\d+ mi|km)[^]*(You may sleep in the car|Whether you may sleep in it is not said)/);
      assert.equal(await pins.count(), 0); // off until asked for
      await hits.first().click();
      const nights = await card.innerText();
      assert.match(nights, /Overnight parking[^]*Highway rest areas: with limits/);
      assert.match(nights, /signs and staff on the spot come first/);
      assert.ok(await card.locator('[data-night-at]').count() >= 5);
      await card.locator('[data-card=nights]').click();
      await p.waitForFunction(() => document.querySelectorAll('#leafletMap .spot.moon').length >= 5);
      assert.ok(await p.isChecked('#nightToggle'));
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).nights), true);
      await card.locator('[data-night-at]').first().click();
      const pop = p.locator('.zone-pop');
      assert.match(await pop.innerText(), /You may sleep in the car|Whether you may sleep in it is not said/);
      assert.equal(await pop.locator('a[href^="https://"]').count(), 2); // the way there, and the page it was read on
      await p.uncheck('#nightToggle');
      assert.equal(await pins.count(), 0);
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).nights), false);
    }),
    s.test('a real place of an anime: found by the work, the anime on the left and the place on the right, on the map until switched off', async t => {
      const p = await open(t, { state: { lang: 'en', origin: 'tokyo', selected: ['tokyo', 'kamakura'], states: [], group: 'EA' } }), pins = p.locator('#leafletMap .spot.anime'), card = p.locator('#card'), pop = p.locator('.zone-pop.scene');
      const sides = pair => pair.evaluate(e => [...e.querySelectorAll('.side')].map(x => [x.classList[1], x.querySelector('.frame').getBoundingClientRect()]).map(([side, b]) => ({ side, x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height) })));
      await p.click('#findBtn');
      await p.fill('#findBox', 'poppy hill');
      const hits = p.locator('#findBody [data-group=anime] button[data-hit]');
      assert.match(await hits.first().innerText(), /Yamashita Park[^]*From Up on Poppy Hill/);
      await hits.first().click();
      await pop.waitFor();
      assert.match(await pop.innerText(), /From Up on Poppy Hill \(2011\)[^]*Anime ©[^]*Official Studio Ghibli still[^]*Today /);
      const even = ([left, right, more]) => {
        assert.ok(left.side === 'drawn' && right.side === 'real' && !more && right.x > left.x + left.w, JSON.stringify([left, right]));
        assert.ok(left.w === right.w && left.h === right.h && left.w > 120, 'the same size');
      };
      even(await sides(pop.locator('.pair')));
      await p.waitForFunction(() => [...document.querySelectorAll('.zone-pop .pair img')].every(i => i.complete && i.naturalWidth === 640));
      assert.match(await pop.locator('.drawn a.frame').getAttribute('href'), /^https:\/\/www\.ghibli\.jp\/works\//);
      await pop.locator('[data-anime-photo]').click();
      await p.waitForFunction(() => document.querySelector('#photoDialog img')?.naturalWidth >= 1280);
      assert.ok(await p.locator('#photoDialog a[href^="https://"]').count() >= 1, 'who took it, and where it is from');
      await p.keyboard.press('Escape');
      // the same on the card of the stop it belongs to
      await pop.locator('[data-inside]').click();
      even(await sides(card.locator('.anime .pair').first()));
      // on the map from a certain closeness on, and away when switched off
      assert.ok(await p.isChecked('#animeToggle') && await pins.count() >= 2);
      await p.uncheck('#animeToggle');
      assert.equal(await pins.count(), 0);
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).anime), false);
      // asked for again, it is switched on again
      await card.locator('[data-anime]').first().click();
      await pop.waitFor();
      assert.ok(await p.isChecked('#animeToggle'));
      // by what there is in a city, in the words people use
      for (const [lang, words] of [['zh-CN', '东京动漫'], ['ja', '東京 アニメ']]) {
        await p.evaluate(l => { const s = document.getElementById('langSelect') || document.querySelector('select[id*=lang i]'); s.value = l; s.dispatchEvent(new Event('change', { bubbles: true })); }, lang);
        await p.click('#findBtn');
        await p.fill('#findBox', words);
        assert.ok(await hits.count() >= 3, words);
        await p.fill('#findBox', '');
        await p.keyboard.press('Escape');
      }
    }),
    s.test('an anime of a studio that has not given its pictures out: a tile with its title and the way to its site, no still', async t => {
      const p = await open(t, { state: { lang: 'ar', origin: 'tokyo', selected: ['tokyo'], states: [], group: 'EA' } }), pop = p.locator('.zone-pop.scene');
      await p.click('#findBtn');
      await p.fill('#findBox', 'laid-back camp');
      await p.locator('#findBody [data-group=anime] button[data-hit]').first().click();
      await pop.waitFor();
      assert.equal(await pop.locator('.drawn img').count(), 0);
      assert.match(await pop.locator('.drawn a.title').getAttribute('href'), /^https:\/\/yurucamp\.jp\//);
      // Arabic turns the page round, and the two pictures keep their sides: the texts say "left"
      const x = await pop.evaluate(e => ['.drawn', '.real'].map(s => e.querySelector(s)?.getBoundingClientRect().x));
      assert.ok(x[1] === undefined || x[0] < x[1], x.join());
    }),
    s.test('a real place of an anime on small phones: the pictures stay open above their pin, clear of the buttons, the same margin on both sides', async t => {
      const p = await open(t, { phone: true, state: { lang: 'zh-TW' } }), pop = p.locator('.zone-pop.scene');
      for (const [width, height, words] of [[320, 568, '龍貓'], [375, 667, '鎌倉高校前'], [844, 390, '鎌倉高校前']]) {
        await p.setViewportSize({ width, height });
        await p.click('#findBtn');
        await p.fill('#findBox', words); // the second is the name of a sight as well
        await p.locator('#findBody [data-group=anime] button[data-hit]').first().click();
        await pop.filter({ hasText: words }).waitFor();
        await p.waitForFunction(() => { const y = document.querySelector('.zone-pop.scene')?.getBoundingClientRect().y, same = y > 0 && y === window.was; window.was = y; return same; }, null, { polling: 400 }); // the map has come to rest
        const at = await p.evaluate(() => {
          const box = s => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
          return { pop: box('.leaflet-popup-content-wrapper'), pair: box('.zone-pop .pair'), find: box('#findBtn'), side: box('#locateBtn'), map: box('#stage'), pins: document.querySelectorAll('#leafletMap .spot.anime').length };
        }), said = `${width}: ${JSON.stringify(at)}`;
        assert.ok(at.pins && at.pop.top >= at.find.bottom && at.pop.bottom < at.map.bottom - 10 && at.pop.left >= 0 && at.pop.right <= at.side.left + 1, said);
        assert.ok(Math.abs((at.pair.left - at.pop.left) - (at.pop.right - at.pair.right)) < 2, said);
      }
    }),
    s.test('public toilets are shown when asked for, with who may use them, and without the codes of shops', async t => {
      const p = await open(t, { state: { lang: 'en' } }), pins = p.locator('#leafletMap .spot.wc');
      await p.click('#findBtn');
      await p.fill('#findBox', 'new york toilet');
      await p.click('#findBody [data-group=wc] button');
      await p.waitForFunction(() => document.querySelectorAll('#leafletMap .spot.wc').length > 10);
      assert.equal(await p.textContent('#zoomLevel'), '15');
      assert.ok(await p.isChecked('#wcToggle'));
      const [x, y] = await pins.evaluateAll(all => all.map(e => e.getBoundingClientRect()).map(r => [r.x + r.width / 2, r.y + r.height / 2])
        .find(([x, y]) => document.elementFromPoint(x, y)?.classList.contains('wc'))); // one that no sight covers
      await p.mouse.click(x, y);
      const pop = await p.locator('.zone-pop').innerText();
      assert.match(pop, /Open to everyone|Ask at the desk for the key/);
      assert.match(pop, /Directions/);
      assert.match(await p.locator('.zone-pop a').getAttribute('href'), /travelmode=walking&destination=40\.\d+,-7[34]\.\d+/);
      await p.uncheck('#wcToggle');
      assert.equal(await pins.count(), 0);
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).wc), false);
      await p.click('#findBtn');
      await p.fill('#findBox', 'New York City');
      await p.click('#findBody [data-group=stop] button');
      const card = p.locator('#card');
      assert.match(await card.innerText(), /Public toilets \d{3}/);
      assert.match(await card.innerText(), /Codes change often and are meant for customers, so they are not listed here/);
      assert.ok(await card.locator('a[href="https://data.cityofnewyork.us/d/i7jb-7jku"]').count());
      await card.locator('[data-card=wc]').click();
      await p.waitForFunction(() => document.querySelectorAll('#leafletMap .spot.wc').length > 10);
    }),
    s.test('a park added later is found, scored as an estimate, and dates nobody published are marked', async t => {
      const p = await open(t, { state: { lang: 'en' } });
      await p.click('#tab-places');
      assert.match(await p.getAttribute('#placeSearch', 'placeholder'), new RegExp(317 + 39 + ADDED));
      await p.fill('#placeSearch', 'Letchworth');
      await p.click('[data-open=letchworth]');
      const card = await p.locator('#card').textContent();
      assert.match(card, /Safety \(estimate\)/);
      assert.match(card, /estimated: the park only says closed in winter/);
      assert.doesNotMatch(card, /The details below are older/);
      await p.click('[data-card=toggle]');
      assert.match(await p.locator('#dayList').textContent(), /Letchworth/);
    }),
    s.test('a campground that is closed that night is not offered to sleep at', async t => {
      const nights = async startDate => { const p = await open(t, { now: new Date('2027-01-05T12:00:00Z'), state: { origin: 'slc', selected: ['slc', 'yellowstone'], states: [], group: 'NA', travel: 'rv', startDate } }); return (await p.locator('#dayList .sleep').allTextContents()).join('|'); };
      const [winter, summer] = await Promise.all(['2027-01-12', '2027-07-12'].map(nights));
      assert.match(winter, /Mammoth Campground/); assert.match(summer, /Madison Campground/);
      assert.doesNotMatch(winter, /Madison|Lizard Creek|Norris/); assert.doesNotMatch(summer, /Norris|Pebble Creek|Indian Creek/);
    }),
    s.test('hotel or RV changes the overnight advice and checks the vehicle length', async t => {
      const p = await open(t);
      const days = () => p.locator('#dayList .sleep').allTextContents(); // off-screen days have no innerText
      assert.ok((await days()).some(x => /適合過夜的街區/.test(x)) && !(await days()).some(x => /營地/.test(x)));
      await p.click('#tab-prefs');
      await p.check('#travelRv');
      await p.click('#tab-trip');
      assert.ok((await days()).some(x => /過夜營地[\s\S]*(放得下|車長上限)/.test(x)), (await days()).join('|'));
      assert.ok((await days()).some(x => /直線約 \d+/.test(x)), 'a campground outside the stop shows how far it is');
      const fits = async () => { await p.click('#tab-places'); await p.fill('#placeSearch', '優勝美地'); await p.click('#placeList [data-open=yose]'); return p.locator('#card b.fit0').count(); };
      const at25 = await fits();
      await p.keyboard.press('Escape');
      await p.click('#tab-prefs');
      await p.locator('#rvLenSlider').fill('40');
      assert.match(await text(p, '#rvLenOut'), /12\.1 m \(40 ft\)/);
      const at40 = await fits();
      assert.ok(at25 > at40, `${at25} then ${at40}`);
      assert.match(await text(p, '#card'), /放不下/);
      await p.reload();
      await p.click('#tab-prefs');
      assert.ok(await p.isChecked('#travelRv'));
    }),
    s.test('where Esri has no close-up tiles, the last real one is enlarged', async t => {
      const p = await open(t, { tilesUpTo: 13 });
      await fly(p, 'chongqing');
      await p.waitForFunction(() => { const l = [...document.querySelectorAll('#leafletMap .leaflet-tile img')]; return l.length > 4 && l.every(i => i.naturalWidth && i.offsetWidth === 512 && i.src.includes('/tile/13/')); });
      const tiles = await p.locator('#leafletMap .leaflet-tile img').evaluateAll(els => els.map(i => ({ z: +i.src.match(/tile\/(\d+)/)[1], w: i.offsetWidth, ok: i.naturalWidth > 0 })));
      assert.ok(tiles.length > 4 && tiles.every(x => x.ok && x.z === 13 && x.w === 512), JSON.stringify(tiles.slice(0, 5)));
      assert.ok(!(await p.locator('#toast').innerText()).trim());
    }),
    s.test('the start is picked by region, state and place, and a far start offers a nearby trip', async t => {
      const p = await open(t);
      const go = sel => p.click(`#originBody ${sel}`);
      await p.click('#originBtn');
      assert.match(await text(p, '#originBody'), /美國西部[\s\S]*加州[\s\S]*28 站[\s\S]*美國東北部[\s\S]*加拿大[\s\S]*墨西哥/);
      await go('[data-area=CA]');
      assert.equal(await text(p, '#originTitle'), '加州');
      assert.equal(await p.locator('#originBody [data-origin]').count(), 32, 'its 28 stops and 4 cruise ports');
      assert.match(await text(p, '#originBody'), /郵輪港口[\s\S]*Port of Los Angeles|郵輪港口[\s\S]*洛杉磯/);
      await p.click('#originBack');
      await p.click('#originRegions [data-region=EA]');
      await go('[data-area=EA-KR-S]');
      await go('[data-origin=seoul]');
      assert.match(await text(p, '#originBody'), /公里|英里/);
      await p.click('[data-far=near]');
      assert.equal(await text(p, '#originName'), '首爾');
      const stops = await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).selected);
      assert.ok(stops.length >= 5 && !stops.includes('la') && !stops.includes('lv'), stops.join());
      await p.click('#originBtn');
      assert.match(await text(p, '#originBody'), /最近用過\s*洛杉磯/);
      await p.fill('#originSearch', '德國');
      // every stop in Germany, and the odd one that names Germany in its own text
      const ports = Object.values(JSON.parse(readFileSync(new URL('../data/cruise.json', import.meta.url), 'utf8')).ports).filter(x => x.country === 'DE').length;
      const germany = [...Object.values(D.POIS), ...BATCHES.flat()].filter(x => x.state === 'EU-DE').length + ports, found = await p.locator('#originBody [data-origin]:not([data-origin*="~"])').count(); // the sights named for Germany follow them
      assert.ok(found >= germany && found <= germany + 3, `${found} for ${germany} in Germany`);
      await p.click('#originDialog [data-close]');
      assert.ok(await p.locator('#originDialog').isHidden());
      assert.equal(await text(p, '#originName'), '首爾');
    }),
    s.test('a city card lists food from other cuisines too, with what to eat and its sources', async t => {
      const p = await open(t, { state: { origin: 'nyc', selected: ['nyc'], started: true, group: 'NA', states: [] } });
      await p.click('[data-tab=places]');
      await p.click('#placeList [data-open=nyc]');
      const food = await text(p, '#card .foods');
      assert.match(food, /法拉盛/);
      assert.match(food, /Katz's Delicatessen[\s\S]*1888年創立的猶太熟食店/);
      assert.match(await text(p, '#card .body'), /美食：在地與各國菜系/);
      assert.ok(await p.locator('#card .foods + .src a[href^="https://katzsdelicatessen.com"]').count());
    }),

    s.test('a card gives the emergency numbers, and what the city, the state and the country say about a motorway breakdown', async t => {
      const p = await open(t, { state: { origin: 'nyc', selected: ['nyc', 'philadelphia'], started: true, group: 'NA', states: [] } });
      await p.click('[data-tab=places]');
      await p.click('#placeList [data-open=nyc]');
      const box = p.locator('#card .guide.sos');
      assert.match(await box.locator('summary').first().innerText(), /緊急電話與道路救援\s*911/);
      await box.locator('summary').first().click();
      const all = await box.innerText();
      assert.match(all, /911\s*警察、救護、消防/);
      assert.equal(await box.locator('.sos-nums').evaluate(x => getComputedStyle(x).display), 'flex', 'several numbers stand side by side, not one under the other');
      assert.match(all, /紐約市：高速公路上出事[^]*DARP[^]*\$125[^]*紐約州：高速公路上出事[^]*Thruway[^]*美國：高速公路上出事/);
      assert.ok(await box.locator('a[href="tel:18008422233"]').count(), 'the Thruway line can be dialled');
      assert.ok(await box.locator('.src a[href^="https://www.nyc.gov/"]').count());
      await box.locator('details.home summary').click();
      assert.match(await box.locator('details.home li').first().innerText(), /臺灣外交部/, 'the consular line of the language comes first');
      await p.click('[data-card=close]');
      await p.click('[data-tab=trip]');
      await p.click('#tripTools [data-tool=export]');
      const full = await p.inputValue('#exportText');
      assert.match(full, /美國\n[^]*- 高速公路上出事：緊急撥 911/);
      assert.match(full, /紐約市：高速公路上出事：紐約市高速公路事故由市府指定/);
      assert.match(full, /各國駐外急難專線：臺灣外交部/);
      const [, abroad] = await (async () => { const q = await open(t, { state: { lang: 'pt-BR' } }); await q.click('#tripTools [data-tool=export]'); return (await q.inputValue('#exportText')).match(/Plantões consulares por nacionalidade: (.*)/); })();
      assert.match(abroad, /^Portugal .*\+351 96 170 64 72$/, 'the country is named in the language of the reader, and no other country follows');
    }),

    s.test('China and Japan are listed by region, and a country saved earlier still shows its places', async t => {
      const p = await open(t, { state: { origin: 'shanghai', selected: ['shanghai', 'hangzhou'], states: ['EA-JP'], group: 'EA' } });
      await p.click('#originBtn');
      assert.match(await text(p, '#originBody'), /中國\s*北京[\s\S]*上海[\s\S]*雲南[\s\S]*日本\s*北海道[\s\S]*關西/);
      // a province with one stop opens too, where its city has places to start from
      assert.match(await text(p, '#originBody [data-area=EA-CN-SH][aria-current=true]'), /上海/);
      await p.click('#originBody [data-area=EA-CN-SH]');
      assert.ok(await p.locator('#originBody [data-origin=shanghai][aria-current=true]').isVisible());
      assert.match(await text(p, '#originBody [data-into=shanghai]'), /裡面 \d+ 處/);
      await p.click('#originBack');
      await p.click('#originBody [data-area=EA-CN-YN]');
      assert.equal(await text(p, '#originTitle'), '雲南');
      assert.ok(await p.locator('#originBody [data-origin=kunming]').isVisible());
      assert.equal(await p.locator('#originBody [data-origin=guangzhou]').count(), 0);
      await p.click('#originDialog [data-close]');
      await p.click('[data-tab=places]');
      const on = await p.locator('#stateList [aria-pressed=true]').evaluateAll(l => l.map(b => b.dataset.state));
      assert.ok(on.length === 11 && on.every(s => s.startsWith('EA-JP-')), on.join());
      assert.match(await text(p, '#stateList [data-state=EA-JP-H]'), /日本 北海道/);
      await p.click('#clearFilter');
      const north = readFileSync(new URL('../data/areas.txt', import.meta.url), 'utf8').match(/^EA-CN-HL\|.*\|(.+)$/m)[1].split(',');
      await p.click('#stateList [data-state=EA-CN-HL]');
      assert.equal(await p.locator('#placeList [data-open]').count(), north.length);
      // the rows have no text to read until the browser has drawn them once
      assert.match(await listed(p), /哈爾濱\s*中國 黑龍江/);
      await p.click('#placeList [data-open=harbin]');
      assert.match(await text(p, '#card .body'), /外國駕照\s*中國大陸不能直接用境外駕照開車/);
      await p.click('#card [data-card=close]');
    }),
    s.test('park and ride: where to leave the car, on the card, on the map and in the day list', async t => {
      const lots = JSON.parse(readFileSync(new URL('../data/transit.json', import.meta.url), 'utf8')).cities;
      const p = await open(t, { state: { origin: 'lyon', end: 'paris', selected: ['lyon', 'paris'], states: [], group: 'EU' } });
      const tips = p.locator('#dayList .tip [data-open=paris]'), tip = tips.filter({ hasText: '停車換乘' });
      assert.deepEqual(await tips.allTextContents(), ['巴黎限制車輛，點這裡看時段和範圍', `停車換乘：${lots.paris.park[0].name}`]); // why not to drive in, then where to leave the car
      await tip.click();
      assert.equal(await p.locator('#card .lots:not(.sleeps) > li').count(), lots.paris.park.length);
      assert.match(await text(p, '#card .body'), /停車換乘/);
      const ride = p.locator('#card .lots:not(.sleeps) a[href*="travelmode=transit"]').first();
      assert.match(await ride.getAttribute('href'), new RegExp(`origin=${lots.paris.park[0].lat},${lots.paris.park[0].lon}&destination=48`));
      await p.click('#card [data-card=lots]');
      await p.waitForFunction(n => document.querySelectorAll('#leafletMap .spot.lot').length >= n, lots.paris.park.length);
      assert.match(await text(p, '#legend'), /停車換乘/);
    }),
    s.test('limits for cars: in the day list, sharper when the trip arrives in those hours, and first thing on the card', async t => {
      const { stops } = JSON.parse(readFileSync(new URL('../data/city_limits.json', import.meta.url), 'utf8')), trip = { origin: 'tianjin', selected: ['tianjin', 'beijing'], states: [], group: 'EA' };
      const p = await open(t, { state: trip }), tip = p.locator('#dayList .tip [data-open=beijing]').first();
      assert.equal(await tip.textContent(), '北京限制車輛，點這裡看時段和範圍');
      await tip.click();
      const card = await text(p, '#card .body');
      assert.ok(card.includes(stops.beijing.text), card.slice(0, 400));
      assert.ok(card.indexOf('車輛限制') < card.indexOf('建議停留'));
      await p.click('[data-card=close]');
      await p.click('#tripTools [data-tool=export]');
      assert.ok((await p.inputValue('#exportText')).includes(stops.beijing.text.slice(0, 20)));
      // with a date: hours on a working day, not at the weekend, and a road shut for a season only in that season
      const note = async (id, state) => { const q = await open(t, { state: { ...trip, ...state } }); return (await q.locator(`#dayList .tip [data-open=${id}]`).allTextContents()).join(); };
      assert.match(await note('beijing', { startDate: '2027-03-15', departHour: 6 }), /到北京時正是限行時段（07:00–09:00）/);
      assert.match(await note('beijing', { startDate: '2027-03-13', departHour: 6 }), /北京限制車輛/);
      const japan = { origin: 'shizuoka', selected: ['shizuoka', 'mtfuji'] };
      assert.match(await note('mtfuji', { ...japan, startDate: '2027-08-03' }), /限制車輛/);
      assert.doesNotMatch(await note('mtfuji', { ...japan, startDate: '2027-11-03' }), /限制車輛/);
    }),
    s.test('by the sea: the water in the month of the visit, the lifeguards, the flags and the number to call, with where each comes from', async t => {
      const sea = JSON.parse(readFileSync(new URL('../data/sea.json', import.meta.url), 'utf8')).stops, trip = { origin: 'sydney', selected: ['sydney', 'byronbay'], states: [], group: 'OC', startDate: '2027-02-10' };
      const card = async (state, id, more) => { const q = await open(t, { state: { ...trip, ...state }, ...more }); await q.locator(`#dayList [data-open=${id}]`).first().click(); return q; };
      const p = await card({}, 'byronbay'), said = await text(p, '#card .body');
      assert.match(said, /2月海面水溫平均 \d\d°C[^]*救生員全年值勤/);
      assert.ok(said.includes(sea.byronbay.text) && !said.includes('1月1日到12月31日'), 'guarded all year, not from a day to a day');
      assert.equal(await p.locator('#card details.year thead th').count(), 5, 'the sea has a column of its own');
      for (const s of sea.byronbay.sources) assert.ok(await p.locator(`#card .body a[href="${s.url}"]`).count(), s.url);
      // a season, and the number of the coast guard, in English
      const q = await card({ lang: 'en', origin: 'rome', selected: ['rome', 'bari'], group: 'EU' }, 'bari'), en = await text(q, '#card .body');
      assert.match(en, /By the sea[^]*Lifeguards on duty: [A-Z][a-z]+ \d+ to [A-Z][a-z]+ \d+/);
      assert.ok(await q.locator(`#card .body a[href="tel:${sea.bari.number.tel.replace(/[^+\d]/g, '')}"]`).count());
      // where nothing was found about the place itself, the general warning stands
      const bare = await text(await card({ selected: ['sydney', 'brisbane'] }, 'brisbane'), '#card .body');
      assert.ok(!sea.brisbane && /海邊[^]*選有救生員的海灘下水/.test(bare) && !bare.includes('救生員全年值勤'), bare.slice(0, 300));
    }),
    s.test('Oceania: whose licence is good, and road works that are told until their last day', async t => {
      const { countries, licences } = JSON.parse(readFileSync(new URL('../data/drive_tips.json', import.meta.url), 'utf8')), { stops } = JSON.parse(readFileSync(new URL('../data/city_limits.json', import.meta.url), 'utf8'));
      const works = stops.auckland, trip = { origin: 'rotorua', selected: ['rotorua', 'auckland'], states: [], group: 'OC' }, note = async p => (await p.locator('#dayList .tip [data-open=auckland]').allTextContents()).join();
      const day = n => new Date(Date.parse(works.ends) + n * 864e5), at = (now, state) => open(t, { state: { ...trip, ...state }, now });
      const before = await at(day(-5), {});
      assert.match(await note(before), /奧克蘭限制車輛/);
      await before.locator('#dayList [data-open=auckland]').first().click();
      const card = await text(before, '#card .body');
      assert.ok(card.includes(works.text) && card.includes(licences.NZ.text), card.slice(0, 300));
      assert.doesNotMatch(await note(await at(day(-5), { startDate: day(20).toISOString().slice(0, 10) })), /限制車輛/); // the trip begins when the works are over
      const after = await at(day(2), {});
      assert.doesNotMatch(await note(after), /限制車輛/);
      await after.locator('#dayList [data-open=auckland]').first().click();
      assert.ok(!(await text(after, '#card .body')).includes(works.text));
      await after.evaluate(() => { document.querySelector('#lands').open = true; for (const d of document.querySelectorAll('#lands [data-land=NZ], #lands [data-land=NZ] details')) d.open = true; });
      const land = await text(after, '#lands [data-land=NZ]');
      for (const x of Object.values(countries.NZ).flat()) assert.ok(land.includes(x.text), x.text);
    }),
    s.test('North America: the rule on licenses of each state on the way, and a road washed out by a flood', async t => {
      const { licences } = JSON.parse(readFileSync(new URL('../data/drive_tips.json', import.meta.url), 'utf8')), { stops } = JSON.parse(readFileSync(new URL('../data/city_limits.json', import.meta.url), 'utf8')), { US } = licences;
      const trip = { origin: 'lv', selected: ['lv', 'flag', 'sedona', 'mv'], states: [], group: 'NA', startDate: '2027-03-04' }, now = new Date('2027-01-05T12:00:00Z');
      const p = await open(t, { state: trip, now }), days = await text(p, '#dayList');
      assert.match(days, /橡樹溪峽谷 89A 公路.*：封閉中，預計到 2027年12月31日。已改走別的路，多 \d+ 英里/);
      assert.doesNotMatch(days, /通常 1月1日/);
      assert.match(days, /紀念碑谷限制車輛/);
      await p.click('#dayList [data-open=mv]');
      const card = await text(p, '#card .body');
      for (const x of [stops.mv.text, US.text, `亞利桑那州 ${US.states.AZ.text}`]) assert.ok(card.includes(x), x);
      assert.ok(!card.includes(US.states.NV.text));
      await p.evaluate(() => { document.querySelector('#lands').open = true; document.querySelector('#lands [data-land=US]').open = true; });
      const land = await text(p, '#lands [data-land=US]');
      for (const x of [`內華達州 ${US.states.NV.text}`, `亞利桑那州 ${US.states.AZ.text}`]) assert.ok(land.includes(x), x);
      assert.ok(!land.includes(US.states.TX.text)); // no stop in Texas
      await p.click('#tripTools [data-tool=export]');
      const file = await p.inputValue('#exportText');
      assert.ok(file.includes(US.states.NV.text) && file.includes(US.states.AZ.text) && !file.includes(US.states.TX.text));
      const en = await open(t, { state: { ...trip, lang: 'en' }, now });
      assert.match(await text(en, '#dayList'), /AZ-89A, Oak Creek Canyon is closed, probably until Dec 31, 2027\. This drive goes another way: \d+ mi/);
    }),
    s.test('practical tips: folded away in the rules of the country, all of them in the text to take along', async t => {
      const { countries } = JSON.parse(readFileSync(new URL('../data/drive_tips.json', import.meta.url), 'utf8')), all = Object.values(countries.JP).flat();
      const p = await open(t, { state: { origin: 'tokyo', selected: ['tokyo', 'nagoya'], states: [], group: 'EA' } });
      await p.evaluate(() => { document.querySelector('#lands').open = true; document.querySelector('#lands [data-land=JP]').open = true; });
      const box = p.locator('#lands [data-land=JP] .tips');
      assert.equal(await box.locator('li').first().isVisible(), false);
      await box.locator('summary').click();
      assert.equal(await box.locator('li').count(), all.length);
      assert.ok(await box.locator('li').first().isVisible());
      await p.click('#tripTools [data-tool=export]');
      const file = await p.inputValue('#exportText');
      for (const x of all) assert.ok(file.includes(x.text.slice(0, 12)), x.text);
    }),
    s.test('South and Southeast Asia: whose licence is good, the tips of the region, and the rules of each stop, in Chinese and English', async t => {
      const { countries, licences } = JSON.parse(readFileSync(new URL('../data/drive_tips.json', import.meta.url), 'utf8')), { stops: lots } = JSON.parse(readFileSync(new URL('../data/parking.json', import.meta.url), 'utf8'));
      const trip = { origin: 'hanoi', selected: ['hanoi', 'hoian'], states: [], group: 'SEA', startDate: '2027-02-02' };
      const p = await open(t, { state: trip });
      await p.evaluate(() => { document.querySelector('#lands').open = true; for (const d of document.querySelectorAll('#lands [data-land=VN], #lands [data-land=VN] details')) d.open = true; });
      const land = await text(p, '#lands [data-land=VN]');
      for (const x of [licences.VN.text, countries.VN.scooter[0].text, '租機車', '晚上開車', '雨季、淹水和霾害']) assert.ok(land.includes(x), x);
      await p.locator('#dayList [data-open=hoian]').first().click();
      const card = await text(p, '#card .body');
      for (const x of ['車輛限制', '車停哪裡', lots.hoian.text, licences.VN.text]) assert.ok(card.includes(x), x);
      await p.click('[data-card=close]');
      await p.click('#tripTools [data-tool=export]');
      const file = await p.inputValue('#exportText');
      assert.ok(file.includes(licences.VN.text) && file.includes(countries.VN.rain[0].text.slice(0, 12)));
      const q = await open(t, { state: { ...trip, lang: 'en' } });
      await q.locator('#dayList [data-open=hoian]').first().click();
      const en = await text(q, '#card .body');
      assert.match(en, /Foreign licenses/);
      assert.match(en, /issued by.*1968/);
      assert.match(en, /Limits for cars/);
    }),
    s.test('Europe: whose licence is good, a closed old town in the hours it is closed, and rules that need no warning', async t => {
      const { countries, licences } = JSON.parse(readFileSync(new URL('../data/drive_tips.json', import.meta.url), 'utf8')), { stops } = JSON.parse(readFileSync(new URL('../data/city_limits.json', import.meta.url), 'utf8'));
      const trip = { origin: 'salzburg', selected: ['salzburg', 'vienna', 'florence'], states: [], group: 'EU' };
      const p = await open(t, { state: { ...trip, startDate: '2027-11-02' } });
      await p.evaluate(() => { document.querySelector('#lands').open = true; for (const d of document.querySelectorAll('#lands [data-land=AT], #lands [data-land=AT] details, #lands [data-land=IT]')) d.open = true; });
      const land = await text(p, '#lands [data-land=AT]');
      for (const x of [licences.AT.text, ...Object.values(countries.AT).flat().map(x => x.text)]) assert.ok(land.includes(x), x);
      assert.ok((await text(p, '#lands [data-land=IT]')).includes(licences.IT.text));
      const notes = (await p.locator('#dayList .tip').allTextContents()).join('|');
      assert.match(notes, /佛羅倫斯/);
      assert.doesNotMatch(notes, /維也納限制車輛|薩爾斯堡限制車輛/); // nothing to fear in Vienna yet, and Salzburg shuts out cars only in summer
      await p.locator('#dayList [data-open=vienna]').first().click();
      const card = await text(p, '#card .body');
      assert.ok(card.includes(stops.vienna.text) && card.includes(licences.AT.text), card.slice(0, 300));
      const summer = await open(t, { state: { ...trip, startDate: '2027-07-06' } });
      assert.match((await summer.locator('#dayList .tip').allTextContents()).join('|'), /薩爾斯堡限制車輛/);
      const q = await open(t, { state: { ...trip, lang: 'en' } });
      await q.locator('#dayList [data-open=florence]').first().click();
      const en = await text(q, '#card .body');
      assert.match(en, /Limits for cars/);
      assert.match(en, /Foreign licenses/);
      assert.match(en, /€83/);
    }),
    s.test('Europe: where to leave the car and where to camp, for a trip in a camper', async t => {
      const { stops: lots } = JSON.parse(readFileSync(new URL('../data/parking.json', import.meta.url), 'utf8')), { cities } = JSON.parse(readFileSync(new URL('../data/rv_cities.json', import.meta.url), 'utf8'));
      const trip = { origin: 'zagreb', selected: ['zagreb', 'plitvice', 'split'], states: [], group: 'EU', travel: 'rv', camps: true };
      const p = await open(t, { state: trip });
      assert.match(await text(p, '#dayList'), new RegExp(cities.split.camps[0].name));
      await p.locator('#dayList [data-open=plitvice]').first().click();
      assert.ok((await text(p, '#card .body')).includes(lots.plitvice.text));
      const box = p.locator('#card details[data-section=camps]');
      if (!await box.evaluate(d => d.open)) await box.locator('summary').click();
      const list = await box.innerText();
      for (const c of cities.plitvice.camps) assert.ok(list.includes(c.name), c.name);
      const q = await open(t, { state: { ...trip, lang: 'en' } });
      await q.locator('#dayList [data-open=plitvice]').first().click();
      assert.match(await text(q, '#card .body'), /Where to leave the car[^]*€1\.50/);
    }),
    s.test('campsites nobody gives a position for: told by name, looked up on the map used there, never pinned', async t => {
      const { cities } = JSON.parse(readFileSync(new URL('../data/rv_cities.json', import.meta.url), 'utf8')), camp = cities.dali.camps.find(c => c.find);
      const p = await open(t, { state: { origin: 'yunnan', selected: ['yunnan', 'dali', 'xichang'], states: [], group: 'EA', travel: 'rv', camps: true } });
      const night = p.locator('#dayList .sleep [data-open=dali]', { hasText: camp.name.split(' ')[0] }).first();
      await night.click();
      const box = p.locator('#card details[data-section=camps]');
      if (!await box.evaluate(d => d.open)) await box.locator('summary').click();
      const row = box.locator('li', { hasText: camp.name.split(' ')[0] }), href = await row.locator('a', { hasText: '在地圖上搜尋名稱' }).getAttribute('href');
      assert.equal(href, `https://uri.amap.com/search?keyword=${encodeURIComponent(camp.find)}`);
      assert.match(await row.innerText(), /地圖上沒有標/);
      assert.equal(await row.locator('[data-go]').count(), 0);
      await p.click('#tripTools [data-tool=export]');
      assert.ok((await p.inputValue('#exportText')).includes(camp.find), 'the name to search for goes along');
    }),
    s.test('where to leave the car: on the card, with a word when only travellers say so, and in the text to take along', async t => {
      const { stops } = JSON.parse(readFileSync(new URL('../data/parking.json', import.meta.url), 'utf8'));
      const p = await open(t, { state: { origin: 'zigong', selected: ['zigong', 'jianmenguan', 'zhangjiajie'], states: [], group: 'EA' } });
      const card = async id => { await p.locator(`#dayList [data-open=${id}]`).first().click(); const s = await text(p, '#card .body'); await p.click('[data-card=close]'); return s; };
      const official = await card('jianmenguan'), told = await card('zhangjiajie');
      assert.ok(!stops.jianmenguan.hearsay && official.includes('車停哪裡') && official.includes(stops.jianmenguan.text));
      assert.doesNotMatch(official, /不是官方公布的/);
      assert.ok(stops.zhangjiajie.hearsay && told.includes(stops.zhangjiajie.text));
      assert.match(told, /不是官方公布的/);
      // the page behind this one was taken down: its name stays, without a link, and the card says so
      const q = await open(t, { state: { origin: 'baotou', selected: ['baotou', 'hohhot'], states: [], group: 'EA' } });
      await q.locator('#dayList [data-open=baotou]').first().click();
      const gone = await text(q, '#card .body');
      assert.ok(stops.baotou.gone && gone.includes(stops.baotou.text) && gone.includes(stops.baotou.title));
      assert.match(gone, /原來的網頁已經撤下/);
      assert.equal(await q.locator('#card a', { hasText: stops.baotou.title }).count(), 0);
      assert.equal(await q.locator('#card a[href="undefined"], #card a[href=""]').count(), 0);
      // and a page that opens only to members says that
      const r = await open(t, { state: { origin: 'uyuni', selected: ['uyuni', 'sucre'], states: [], group: 'SA', travel: 'rv' } });
      await r.locator('#dayList [data-open=uyuni]').first().click();
      const locked = await r.locator('#card a[href*="ioverlander.com"]').allTextContents();
      assert.ok(locked.length && locked.every(x => x.includes('(要登入)')), locked.join(' | '));
      await p.click('#tripTools [data-tool=export]');
      assert.ok((await p.inputValue('#exportText')).includes(`車停哪裡：${stops.jianmenguan.text.slice(0, 12)}`));
    }),
    s.test('a night in a camper is never put across the water', async t => {
      const p = await open(t, { state: { origin: 'okayama', selected: ['okayama', 'takamatsu', 'tokushima'], states: [], group: 'EA', travel: 'rv' } });
      const nights = await p.locator('#dayList .sleep').allTextContents();
      assert.ok(nights.some(x => x.includes('RVパーク')), 'camps on this side are offered');
      assert.ok(nights.every(x => !x.includes('小豆島')), nights.join(' | '));
      const q = await open(t, { state: { origin: 'asahikawa', selected: ['asahikawa', 'wakkanai', 'rishiri'], states: [], group: 'EA', travel: 'rv' } });
      const ask = q.locator('#dayList .sleep', { hasText: '或要搭船才到' }).first();
      await ask.locator('[data-open=rishiri]').click(); // the list is on the card, so the night does not say there is nothing
      assert.match(await q.locator('#card').innerText(), /利尻北麓野営場/);
      await q.click('#tripTools [data-tool=export]');
      assert.match(await q.inputValue('#exportText'), /或要搭船才到.*利尻北麓野営場.*0163-82-2394/, 'names and telephone numbers for a reader without a signal');
    }),
    s.test('public transport in mainland China opens Amap, elsewhere Google Maps, also for cities without a car park', async t => {
      const p = await open(t, { state: { origin: 'shanghai', selected: ['shanghai'], states: [], group: 'EA' } });
      const link = async id => {
        await p.click('[data-tab=places]');
        await p.fill('#placeSearch', D.POIS[id].name.split(' ').slice(1).join(' '));
        await p.locator(`#placeList [data-open=${id}]`).first().click();
        return p.locator('#card a', { hasText: '查搭車路線' }).first().getAttribute('href');
      };
      const [lon, lat] = (await link('shanghai')).match(/^https:\/\/uri\.amap\.com\/navigation\?.*to=([\d.]+),([\d.]+)&mode=bus$/).slice(1).map(Number);
      assert.ok(Math.abs(lon - D.POIS.shanghai.lon - 0.0045) < 0.002 && Math.abs(lat - D.POIS.shanghai.lat + 0.0019) < 0.002, 'shifted for Chinese maps');
      assert.equal(await link('phx'), `https://www.google.com/maps/dir/?api=1&destination=${D.POIS.phx.lat},${D.POIS.phx.lon}&travelmode=transit`);
    }),
    s.test('the end is set from the header or a card, swapped, and turned back into a loop', async t => {
      const p = await open(t);
      const last = () => p.locator('#dayList .stop .nm').last().textContent(); // off-screen days have no innerText
      assert.equal(await last(), '洛杉磯');
      await p.click('#endBtn');
      await p.fill('#originSearch', 'san francisco');
      await p.keyboard.press('Enter');
      assert.equal(await text(p, '#endName'), '舊金山');
      assert.equal(await last(), '舊金山');
      assert.equal(await p.locator('#leafletMap .pin.end').count(), 1);
      await p.click('#tripTools [data-tool=swap]');
      assert.equal(await text(p, '#originName'), '舊金山');
      assert.equal(await last(), '洛杉磯');
      await p.reload();
      assert.equal(await text(p, '#endName'), '洛杉磯');
      await p.click('#dayList [data-open=zion]');
      await p.click('#card [data-card=end]');
      assert.equal(await text(p, '#endName'), '錫安國家公園');
      await p.click('#card [data-card=loop]');
      assert.equal(await last(), '舊金山');
      // an end across the ocean asks first
      await p.click('#endBtn');
      await p.fill('#originSearch', 'paris');
      await p.keyboard.press('Enter');
      assert.match(await text(p, '#originBody'), /只換終點/);
      await p.keyboard.press('Escape');
      assert.equal(await last(), '舊金山');
    }),

    s.test('the days without driving are our advice or a number of one’s own', async t => {
      const west = ['la', 'seq', 'yose', 'sf', 'redwood', 'craterlake', 'portland', 'olympic', 'glacier', 'yellowstone', 'slc', 'arches', 'zion', 'gc'];
      const p = await open(t, { state: { origin: 'la', selected: west, group: 'NA', states: [] } });
      const slide = (id, v) => p.$eval(id, (el, v) => { el.value = v; for (const e of ['input', 'change']) el.dispatchEvent(new Event(e, { bubbles: true })); }, v);
      const now = async () => [+await p.textContent('#figDays'), await runs(p, '#dayList .leg.none'), +await p.textContent('#figStops')];
      // Stops picked by hand all stay, and the trip grows by the days off.
      await p.click('#tab-prefs');
      const [days, off, stops] = await now();
      assert.ok(off >= 2, `${off}`);
      assert.equal(stops, west.length);
      assert.ok(await p.locator('#restBox').isHidden());
      assert.match(await text(p, '#figDistance'), new RegExp(`休息 ${off} 天`));
      await p.click('#restWho [data-rest=own]');
      assert.deepEqual(await now(), [days, off, stops], 'the own number begins with the days off there are');
      await count(p, '#restBox', off + 3);
      assert.deepEqual(await now(), [days + 3, off + 3, stops]);
      assert.equal(await p.inputValue('#restBox'), `${off + 3}`);
      assert.match(await text(p, '#restNote'), /站不會變/);
      // however many are asked for, the trip stays within the days its miles are good for: 45 from 3,000 miles
      assert.ok(+(await p.textContent('#figDistance')).match(/([\d,]+) 英里/)[1].replace(',', '') >= 3000);
      await count(p, '#restBox', 300);
      assert.deepEqual([(await now())[0], (await now())[2]], [45, stops]);
      await count(p, '#restBox', off + 3);
      // The plan screen keeps the days and gives up stops instead.
      await p.click('#tab-trip');
      await replan(p);
      await p.click('#planMoreBtn');
      await count(p, '#planDaysBox', 14);
      await p.click('#planRestWho [data-rest="-1"]');
      const rests = () => p.$$eval('#planPreview li', l => [l, l.filter(x => /不開長途/.test(x.textContent))].map(l => l.reduce((s, x) => s + +x.dataset.run, 0)));
      const size = async () => +(await text(p, '#planSummary')).match(/(\d+) 站/)[1];
      assert.deepEqual(await rests(), [14, 2]);
      assert.equal(await text(p, '#planRestOut'), '2 天');
      const many = await size();
      await p.click('#planRestWho [data-rest=own]');
      await count(p, '#planRestBox', 6);
      assert.deepEqual(await rests(), [14, 6]);
      assert.ok(await size() < many);
      assert.match(await text(p, '#planMoreNow'), /休息 6 天/);
      await count(p, '#planDaysBox', 4);
      assert.equal(await p.inputValue('#planRestBox'), '3', 'a day is left to drive');
      await count(p, '#planDaysBox', 14);
      assert.deepEqual(await rests(), [14, 6], 'the number asked for comes back with the days');
      // A ready-made route keeps every stop and gets longer.
      await p.click('#planTour button');
      await p.fill('#originSearch', '山西');
      await p.click('[data-tour=cn_shanxi]');
      const long = +await p.inputValue('#planDaysBox'), all = await size();
      await count(p, '#planRestBox', 1);
      assert.ok(+await p.inputValue('#planDaysBox') < long);
      assert.equal(await size(), all);
      // The wish goes onto the map, through a reload and into a link.
      await p.click('#planTour button');
      await p.click('#originBody [data-tour=""]');
      await count(p, '#planDaysBox', 10);
      await count(p, '#planRestBox', 3);
      await p.click('#planApply');
      assert.deepEqual((await now()).slice(0, 2), [10, 3]);
      await p.reload();
      await p.waitForSelector('#dayList .leg.none', { state: 'attached' });
      assert.deepEqual((await now()).slice(0, 2), [10, 3]);
      const link = await open(t, { state: {}, hash: '#trip?o=la&s=la.lv.zion&restDays=2' });
      assert.equal(await runs(link, '#dayList .leg.none'), 2);
      const wrong = await open(t, { state: {}, hash: '#trip?o=la&s=la.lv.zion&restDays=999' });
      assert.equal(await wrong.locator('#dayList .leg.none').count(), 0);
    }),
    s.test('the days at one stop are set in the list, and the other stops keep theirs', async t => {
      const WEST = '#trip?o=la&s=la.seq.yose.sf.redwood.craterlake.portland.olympic.glacier.yellowstone.grandteton.slc.arches.capitolreef.bryce.zion.gc.lv&limitHours=7&tripDays=36&startDate=2099-09-13';
      const p = await open(t, { state: {}, phone: true, hash: WEST }), press = (id, by) => p.$eval(`#dayList [data-stay="${id}"]${by ? `[data-step="${by}"]` : ''}`, b => b.click());
      const days = page => page.$$eval('#dayList .day:has(.whole)', l => Object.fromEntries(l.map(d => [d.querySelector('[data-stay]').dataset.stay, +d.dataset.run])));
      const all = page => page.$$eval('#dayList .day', l => l.reduce((s, d) => s + +d.dataset.run, 0)), until = n => p.waitForFunction(n => [...document.querySelectorAll('#dayList .day')].reduce((s, d) => s + +d.dataset.run, 0) === n, n);
      const plain = await days(p);
      assert.equal(await all(p), 36);
      await p.tap('#tab-trip');
      await press('glacier', 1);
      await until(37);
      assert.match(await text(p, '#toast'), /冰川國家公園 整天停留：2 天。全程 37 天/);
      await press('slc', -1);
      await until(36);
      assert.deepEqual(await days(p), { ...plain, glacier: plain.glacier + 1, slc: plain.slc - 1 });
      assert.equal(await p.evaluate(() => document.activeElement.dataset.stay), 'slc');
      // The first day at a stop, in sight at once with its own buttons, and gone again with the last.
      await press('gc');
      await until(37);
      assert.equal((await days(p)).gc, 1);
      await p.waitForFunction(() => { const r = document.querySelector('#dayList [data-stay=gc][data-step]').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; });
      await press('gc', -1);
      await until(36);
      assert.equal(await p.locator('#dayList .tip [data-stay=gc]').count(), 1);
      // Pressed quickly each press counts for more, and the number is there before the trip is laid out again.
      const quick = await p.evaluate(() => { const b = document.querySelector('#dayList [data-stay=glacier][data-step="1"]'); for (let i = 0; i < 5; i++) b.click(); return [b.closest('.whole').firstChild.textContent, document.querySelectorAll('#dayList .day').length]; });
      assert.match(quick[0], /玩 10 天/);
      await until(44);
      // No longer than the miles are good for, and it says why.
      await press('glacier', 1);
      await until(45);
      assert.equal(await p.getAttribute('#dayList [data-stay=glacier][data-step="1"]', 'aria-disabled'), 'true');
      await press('gc');
      await p.waitForFunction(() => /最多可排 45 天/.test(document.querySelector('#toast').textContent));
      assert.equal(await all(p), 45);
      // They last through a reload, go along with a link, and one press takes them back.
      const kept = await days(p);
      await p.reload();
      await p.waitForSelector('#dayList .whole', { state: 'attached' });
      assert.deepEqual(await days(p), kept);
      const q = await open(t, { state: {}, hash: `${WEST}&stays=glacier-2.slc-0.nowhere-3.gc-x.zion-99` });
      assert.deepEqual(await days(q), Object.fromEntries(Object.entries({ ...plain, glacier: 2 }).filter(([id]) => id !== 'slc')));
      assert.match(await text(q, '#tripTools'), /你自己調過天數的站：2 站/);
      await q.click('[data-tool=stays]');
      assert.deepEqual(await days(q), plain);
      assert.equal(await q.locator('[data-tool=stays]').count(), 0);
      // Another number of days off shares all of them out again.
      await press('glacier', -1);
      await until(44);
      await p.$eval('#restWho [data-rest=own]', b => b.click());
      assert.match(await text(p, '#toast'), /重新分配/);
      assert.equal(await p.locator('[data-tool=stays]').count(), 0);
    }),
    s.test('a trip is planned from days, a must-visit and a radius', async t => {
      const p = await open(t);
      await replan(p);
      assert.ok(await p.locator('#planMore').isHidden());
      await p.click('#planMoreBtn');
      await p.click('[data-field=planVia]');
      await p.fill('#originSearch', 'las vegas');
      await p.keyboard.press('Enter');
      const slide = (id, v) => p.$eval(id, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      await count(p, '#planDaysBox', 4);
      await slide('#planRadiusSlider', 275);
      const wide = await text(p, '#planPreview');
      assert.match(wide, /拉斯維加斯/);
      assert.equal(await runs(p, '#planPreview li'), 4);
      await slide('#planRadiusSlider', 700);
      assert.notEqual(await text(p, '#planPreview'), wide, 'the radius changes the stops');
      await count(p, '#planDaysBox', 1);
      assert.ok(await p.isDisabled('#planApply'), 'Las Vegas and back does not fit in a day');
      assert.match(await text(p, '#planSummary'), /光是開這段路/);
      await p.click('#planSummary [data-days]');
      await p.click('#planApply');
      assert.equal(await text(p, '#originName'), '洛杉磯');
      assert.ok(await p.locator('#dayList [data-open=lv]').count());
      // one way: an end is needed first
      await replan(p);
      await p.click('[data-shape=oneway]');
      assert.ok(await p.isDisabled('#planApply'));
      await p.click('[data-field=planEnd]');
      await p.fill('#originSearch', 'san francisco');
      await p.keyboard.press('Enter');
      await count(p, '#planDaysBox', 5);
      await p.click('#planApply');
      assert.equal(await text(p, '#endName'), '舊金山');
    }),

    s.test('ready-made trips: the best first, then by continent, country and state; one fills in the plan, which can still be changed', async t => {
      const p = await open(t, { state: { hello: true, started: false, lang: 'zh-TW', origin: '', selected: [], states: [] } });
      const rows = () => p.$$eval('#originBody [data-tour]:not(.none)', l => l.map(b => b.dataset.tour)), value = f => text(p, `[data-field=${f}] b`), saved = () => p.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      const days = n => count(p, '#planDaysBox', n);
      const { top, trips } = JSON.parse(readFileSync(new URL('../data/tours.json', import.meta.url), 'utf8'));
      // someone without an idea finds them from the start picker too
      await p.click('[data-field=planOrigin]');
      await p.click('[data-ideas]');
      assert.deepEqual(await rows(), top);
      assert.match(await text(p, '#originBody'), /頂尖推薦[\s\S]*加西與洛磯山[\s\S]*約 \d+ 天[\s\S]*班夫[\s\S]*11 站[\s\S]*公里[\s\S]*開車約 \d+ 小時[\s\S]*渡輪 2 段/);
      // every route is on exactly one continent, only countries and states with a route are offered
      let all = [];
      for (const g of ['NA', 'EU', 'EA', 'OC', 'SEA', 'MEA', 'SA']) { await p.click(`#originRegions [data-region=${g}]`); const list = await rows(); assert.ok(list.length, g); all = all.concat(list); }
      // the route through Jordan is not among them while the warning for the country holds
      assert.deepEqual([...all].sort(), Object.keys(trips).filter(id => id !== 'jo_south' || !WARNED.includes('JO')).sort());
      await p.click('#originRegions [data-region=NA]');
      assert.deepEqual(await p.$$eval('#originBody h3', l => l.map(h => h.textContent)), ['跨國路線', '美國', '加拿大', '墨西哥', '多明尼加共和國', '哥斯大黎加']);
      assert.equal(await p.locator('#tourArea').count(), 0);
      await p.selectOption('#tourLand', 'US');
      await p.selectOption('#tourArea', 'UT');
      assert.deepEqual(await rows(), ['us_ut5', 'us_byway12', 'us_dinosaur', 'rockies', 'us_circle', 'sw4', 'us_ancients', 'na_year'], 'the one that keeps most to Utah first');
      assert.ok(await p.$eval('#tourArea', el => el === document.activeElement));
      await p.click('#originRegions [data-region=EU]');
      assert.match(await text(p, '#originBody h3'), /跨國路線/);
      assert.ok(await p.$$eval('#originBody h3', l => l.length) >= 18, 'and a heading for each country');
      await p.selectOption('#tourLand', 'FR');
      assert.deepEqual(await rows(), ['fr_normandy', 'fr_alsace', 'fr_burgundy', 'fr_provence', 'fr_southwest', 'fr_atlantic', 'fr_sea2sea', 'eu_pyrenees', 'eu_upperrhine', 'eu_northsea', 'eu_west', 'eu_riviera']);
      assert.deepEqual(await p.$$eval('#originBody h3', l => l.map(h => h.textContent)), ['法國', '跨國路線']);
      await p.fill('#originSearch', '青海湖');
      assert.deepEqual(await rows(), ['cn_qinggan']);
      // a route says when to go, why and where that comes from, and tells when the dates chosen are outside those months
      await p.fill('#originSearch', '冰島環島');
      const season = m => [...new Intl.DateTimeFormat('zh-TW', { month: 'short' }).format(new Date(2027, m - 1, 15))].join('');
      const ring = trips.is_ring, off = [1, 2, 12].find(m => !ring.months.includes(m));
      assert.match(await text(p, '[data-tour=is_ring]'), new RegExp(`約 5 天[\\s\\S]*適合 ${season(ring.months[0])}`));
      await p.click('[data-tour=is_ring]');
      assert.match(await text(p, '.tour-note'), /^適合 [\s\S]*路線與季節參考：/);
      assert.deepEqual(await p.$$eval('.tour-note a', l => l.map(a => a.href)), ring.sources.map(([, url]) => new URL(url).href));
      assert.equal(await p.locator('.tour-note .off').count(), 0, 'no dates yet');
      await p.click('#planMoreBtn');
      const date = (y, m) => p.fill('#planDate', `${y}-${String(m).padStart(2, '0')}-10`), year = new Date().getFullYear() + 1;
      await date(year, off);
      assert.match(await text(p, '.tour-note .off'), new RegExp(`有一段在 ${season(off)}`));
      await date(year, ring.months[Math.floor(ring.months.length / 2)]);
      assert.equal(await p.locator('.tour-note .off').count(), 0);
      await p.fill('#planDate', '');
      await p.click('#planMoreBtn');
      // and what a driver has to know before setting out
      await p.click('[data-field=planTour]');
      await p.fill('#originSearch', '青海湖');
      await p.click('[data-tour=cn_qinggan]');
      for (const [lang, words] of [['en', /G227 .* is closed/], ['zh-TW', /G227 .*封閉/]]) {
        await p.selectOption('#planLang', lang);
        assert.match(await text(p, '.tour-note p:nth-of-type(2)'), words);
        assert.equal(await p.getAttribute('.tour-note p:nth-of-type(2) a', 'href'), trips.cn_qinggan.note[3]);
      }
      await p.click('[data-field=planTour]');
      await p.fill('#originSearch', '紐西蘭南北島');
      await p.keyboard.press('Enter');
      // one way, with its own start, end and days
      assert.deepEqual([await value('planTour'), await value('planOrigin'), await value('planEnd')], ['紐西蘭南北島自駕', '奧克蘭', '皇后鎮與瓦納卡']);
      assert.equal(await p.getAttribute('[data-shape=oneway]', 'aria-pressed'), 'true');
      assert.match(await text(p, '#planSummary'), /^\d+ 天，10 站/);
      // a start already chosen brings the routes near it to the top, and stays when the route calls there
      await p.click('[data-shape=loop]');
      await p.click('[data-field=planOrigin]');
      await p.fill('#originSearch', '大同');
      await p.keyboard.press('Enter');
      assert.equal(await value('planTour'), '挑一條', 'a start on another continent drops the route');
      await p.click('[data-field=planTour]');
      assert.match(await text(p, '#originBody'), /^大同雲岡石窟附近[\s\S]*山西與陝北古蹟[\s\S]*頂尖推薦/);
      await p.click('[data-tour=cn_shanxi]');
      assert.equal(await value('planOrigin'), '大同雲岡石窟');
      const whole = +(await text(p, '#planSummary')).match(/^(\d+) 天，10 站/)[1];
      await p.click('#planMoreBtn');
      assert.ok(await p.locator('#planRadiusSlider').isHidden(), 'no range to set: the stops are the route’s');
      await days(whole - 3);
      assert.match(await text(p, '#planPreview'), new RegExp(`${whole - 3} 天排得下其中 \\d 站。全部 10 站至少要 ${whole} 天。`));
      await p.click(`#planPreview [data-days="${whole}"]`);
      assert.match(await text(p, '#planSummary'), new RegExp(`^${whole} 天，10 站`));
      // a start near the route keeps it
      await p.click('[data-field=planOrigin]');
      await p.fill('#originSearch', '北京');
      await p.locator('#originBody [data-origin=beijing]').click();
      assert.equal(await value('planTour'), '山西與陝北古蹟');
      await days(9); // enough at 6.5 hours a day, not at 3
      await p.click('#planApply');
      let s = await saved();
      assert.deepEqual([s.origin, s.tour, s.planned, s.tripDays, s.selected.length], ['beijing', 'cn_shanxi', true, 9, 11]);
      // fewer hours a day pick again from the route alone; the link and a new plan still know it
      await p.click('#tab-prefs');
      await p.$eval('#idealSlider', el => { el.value = 3; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
      const stops = ['taiyuan', 'yanmenguan', 'wutaishan', 'datong', 'laoniuwan', 'qikou', 'yanan', 'hukou', 'hancheng', 'pingyao', 'beijing'];
      s = await saved();
      assert.ok(s.selected.length < 11 && s.selected.every(id => stops.includes(id)), s.selected.join());
      await p.click('#tab-trip');
      await replan(p);
      assert.equal(await value('planTour'), '山西與陝北古蹟');
      await p.click('[data-field=planTour]');
      await p.click('#originBody [data-tour=""]');
      assert.equal(await value('planTour'), '挑一條');
      assert.equal(await value('planOrigin'), '北京');
      await p.click('[data-field=planTour]');
      const near = await rows();
      assert.ok(near.includes('cn_shanxi') && !near.includes('kr_loop') && !near.includes('ea_kr'), `only what can be driven to: ${near}`);
      await p.click('#originDialog [data-close]');
      const q = await open(t, { state: {}, hash: '#trip?o=taiyuan&s=taiyuan.pingyao&planned=true&tripDays=4&tour=cn_shanxi' });
      assert.equal(await q.evaluate(() => JSON.parse(localStorage.sjrt01_state).tour), 'cn_shanxi');
      const bad = await open(t, { state: {}, hash: '#trip?o=taiyuan&s=taiyuan.pingyao&planned=true&tour=constructor' });
      assert.equal(await bad.evaluate(() => JSON.parse(localStorage.sjrt01_state).tour), '');
    }),
    s.test('more than a month opens up once the drive is long enough, and the days come down with it', async t => {
      const p = await open(t);
      await replan(p);
      await p.click('#planMoreBtn');
      const slide = (id, v) => p.$eval(id, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      const days = async () => +await p.inputValue('#planDaysBox');
      const cap = async () => { const [, mi, most] = (await text(p, '#planDaysCap')).match(/^總里程 ([\d,]+) 英里，最多可排 (\d+) 天/); return [+mi.replace(/,/g, ''), +most]; };
      const tier = mi => mi >= 20000 ? 365 : mi >= 12000 ? 180 : mi >= 7000 ? 90 : mi >= 5000 ? 60 : mi >= 3000 ? 45 : 30;
      await count(p, '#planDaysBox', 5);
      assert.match(await text(p, '#planDaysCap'), /最多可排 30 天；總里程滿 3,000 英里可排到 45 天$/);
      // while a hand holds a slider only its number follows; letting go plans
      const held = await p.$eval('#planRadiusSlider', el => {
        const now = document.querySelector('#planPreview').firstElementChild;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        el.value = 3000;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return [document.querySelector('#planRadiusOut').textContent, document.querySelector('#planPreview').firstElementChild === now];
      });
      assert.match(held[0], /3,000 英里/);
      assert.ok(held[1]);
      assert.ok(await p.evaluate(() => { const box = document.querySelector('#planPreview'), was = box.firstElementChild; dispatchEvent(new PointerEvent('pointerup')); return !!was && box.firstElementChild !== was; }));
      await count(p, '#planDaysBox', 30);
      let [mi, most] = await cap();
      assert.ok(mi >= 3000, 'a month across the West is a long drive');
      assert.equal(most, tier(mi));
      assert.match(await text(p, '#planSummary'), new RegExp(`^30 天.*，${mi.toLocaleString('en')} 英里$`), 'the total is the one in the summary');
      // any length can be asked for at once; what the drive cannot fill comes down, and the page says so
      await p.click('[data-pick="365"]');
      await calm(p);
      const long = await days();
      [mi, most] = await cap();
      assert.ok(long > 45 && long <= tier(mi), `${long} days for ${mi} miles`);
      assert.equal(await p.isVisible('#planDaysCut'), long < 365);
      // a small range cannot fill those days with driving, so they come down to what its miles allow
      await slide('#planRadiusSlider', 150);
      [mi, most] = await cap();
      assert.ok(mi < 3000);
      assert.deepEqual([await days(), most], [30, 30]);
      assert.match(await text(p, '#planDaysCut'), new RegExp(`^這趟排不滿 ${long < 365 ? 365 : long} 天，先排 30 天。想玩更久，打開「進階偏好」把範圍加大。$`));
      await p.click('[data-pick="7"]');
      await calm(p);
      assert.ok(await p.isHidden('#planDaysCut'));
      await count(p, '#planDaysBox', 30);
      await p.click('#planApply');
      assert.ok(await runs(p, '#dayList .day') <= 30);
    }),

    s.test('a long trip has a bar to jump through it, and days in a row at one stop are one block', async t => {
      for (const phone of [true, false]) {
        const p = await open(t, { phone, state: {}, hash: '#go?lang=zh-TW&tour=na_year' });
        await p.waitForFunction(() => document.querySelectorAll('#dayJump option').length === 12, null, { timeout: 20000 });
        if (phone && !await p.locator('#panel.open').count()) await p.tap('#tab-trip');
        await p.waitForTimeout(400);
        assert.equal(await runs(p, '#dayList .day'), 365);
        assert.ok(await p.locator('#dayList .day').count() < 300);
        const names = await p.$$eval('#dayJump option', l => l.map(o => o.textContent));
        assert.deepEqual([names[0], names[1], names.at(-1)], ['12月 · 第 1–31 天', '1月 · 第 32–62 天', '11月 · 第 337–365 天']);
        // each jump leaves the day right under the bar, near or far, and the bar says where the list is
        const now = () => p.evaluate(() => {
          const bar = document.querySelector('#dayJump'), pick = bar.querySelector('select'), day = [...document.querySelectorAll('#dayList .day')].findLast(d => +d.dataset.first <= +pick.value);
          return [pick.selectedIndex, Math.round(day.getBoundingClientRect().top - bar.getBoundingClientRect().bottom), +day.dataset.first <= +pick.value && +pick.value < +day.dataset.first + +day.dataset.run];
        });
        for (const k of [7, 2, 11, 1]) {
          await p.selectOption('#dayJump select', { index: k });
          await p.waitForTimeout(250);
          const [at, gap, holds] = await now();
          assert.ok(at === k && Math.abs(gap) <= 2 && holds, `${k}: ${at}, ${gap} px`);
        }
        await p.click('#dayJump [data-jump="1"]');
        await p.waitForTimeout(250);
        assert.deepEqual([(await now())[0], Math.abs((await now())[1]) <= 2], [2, true]);
        await p.click('#dayJump [data-jump="-1"]');
        await p.waitForTimeout(250);
        assert.equal((await now())[0], 1);
        // scrolled by hand, the bar follows
        await p.evaluate(() => { document.querySelector('.panes').scrollTop = 0; });
        await p.waitForTimeout(250);
        assert.equal((await now())[0], 0);
        assert.equal(await p.getAttribute('#dayJump [data-jump="-1"]', 'aria-disabled'), 'true');
        const two = await p.evaluate(() => { const d = [...document.querySelectorAll('#dayList .day')].find(d => +d.dataset.run > 1); return [+d.dataset.first + 1, +d.dataset.run, d.querySelector('.day-head').textContent, d.querySelector('.leg.none').textContent]; });
        assert.ok(two[2].startsWith(`第 ${two[0]}–${two[0] + two[1] - 1} 天`), two[2]);
        assert.match(two[3], new RegExp(`玩 ${two[1]} 天，不開長途`));
        // without a date it goes by every thirtieth day; a month or less has no bar
        await p.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); localStorage.sjrt01_state = JSON.stringify({ ...s, startDate: '' }); location.hash = ''; });
        await p.reload();
        await p.waitForSelector('#dayJump option', { state: 'attached', timeout: 20000 });
        assert.deepEqual((await p.$$eval('#dayJump option', l => l.map(o => o.textContent))).slice(0, 2), ['第 1–30 天', '第 31–60 天']);
      }
      const p = await open(t, { state: { tripDays: 9, planned: true } });
      assert.equal(await p.locator('#dayJump').count(), 0);
    }),
    s.test('Back on Android closes what lies over the map, one after another, before it leaves the site', async t => {
      const p = await open(t, { phone: true });
      const as = ua => p.addInitScript(x => Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => x }), ua).then(() => p.reload());
      // Chromium asks the same of a page for Back on a phone and for Esc here. The page itself must not see the key, as its own rules for Esc would answer.
      await p.addInitScript(() => addEventListener('keydown', e => e.stopImmediatePropagation(), true));
      const open_ = () => p.evaluate(() => [['dialog[open]', 'window'], ['#card:not([hidden])', 'card'], ['#labelDock.open', 'layers'], ['#pickPlace:not([hidden])', 'pick'], ['#panel.open', 'sheet']].filter(([q]) => document.querySelector(q)).map(x => x[1]));
      const back = () => p.keyboard.press('Escape');
      await as('Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36');
      await p.tap('#sheetHandle');
      await p.locator('#dayList [data-open=zion]').first().tap();
      assert.deepEqual(await open_(), ['card', 'sheet']);
      await p.tap('#card .photo button');
      assert.deepEqual(await open_(), ['window', 'card', 'sheet']);
      for (const left of [['card', 'sheet'], ['sheet'], []]) { await back(); assert.deepEqual(await open_(), left); }
      await p.tap('#layersBtn');
      assert.deepEqual(await open_(), ['layers']);
      await back();
      assert.deepEqual(await open_(), []);
      // closed by its own button, a card leaves nothing behind for Back to close
      await p.tap('#sheetHandle');
      await p.locator('#dayList [data-open=zion]').first().tap();
      await p.tap('#card .x');
      await back();
      assert.deepEqual(await open_(), []);
      // the point picked on the map leads back to the planner
      await p.evaluate(() => document.querySelector('[data-tool=plan]').click());
      await p.click('[data-again]');
      await p.click('[data-field=planOrigin]');
      await p.click('#originDialog [data-from=map]');
      assert.deepEqual(await open_(), ['pick']);
      await back();
      assert.deepEqual(await open_(), ['window']);
      // on a computer Back means nothing of the sort, and Esc keeps its own rules
      await as('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36');
      await p.tap('#sheetHandle');
      await back();
      assert.deepEqual(await open_(), ['sheet']);
    }),
    s.test('the days of a trip are typed, picked or moved by one', async t => {
      const p = await open(t, { phone: true });
      await p.evaluate(() => document.querySelector('[data-tool=plan]').click());
      await p.click('[data-again]');
      const box = () => p.inputValue('#planDaysBox'), on = () => p.$$eval('#planDaysPick [aria-pressed=true]', l => l.map(b => b.textContent)), planned = async () => (await text(p, '#planSummary')).match(/^\d+/)[0];
      assert.deepEqual(await p.$$eval('#planDaysPick button', l => l.map(b => +b.textContent)), [3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 180, 365]);
      await p.tap('[data-pick="14"]');
      await calm(p);
      assert.deepEqual([await box(), await on(), await planned()], ['14', ['14'], '14']);
      // what comes of it stands right above the button, in sight without scrolling
      const [sum, go, end] = await p.evaluate(() => ['#planSummary', '#planApply', '#planDialog'].map(q => document.querySelector(q).getBoundingClientRect().bottom));
      assert.ok(sum < go && go < end && end <= 844, `${sum} ${go} ${end}`);
      assert.ok(await p.evaluate(() => { const r = document.querySelector('#planSummary').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('#planSummary'); }));
      // several presses in a row plan once
      const step = by => p.tap(`#planDialog .count:has(#planDaysBox) [data-step="${by}"]`);
      await step(1);
      await step(1);
      assert.deepEqual([await box(), await on()], ['16', []]);
      await calm(p);
      assert.equal(await planned(), '16');
      await step(-1);
      await calm(p);
      assert.equal(await planned(), '15');
      // the quicker the presses, the more days each one is; a pause begins at one day again
      const quick = (by, n) => p.evaluate(([by, n]) => {
        const b = document.querySelector(`#planDialog .count:has(#planDaysBox) [data-step="${by}"]`), out = [];
        for (let i = 0; i < n; i++) { b.click(); out.push(+document.querySelector('#planDaysBox').value); }
        return out;
      }, [by, n]);
      await count(p, '#planDaysBox', 5);
      await p.waitForTimeout(320);
      assert.deepEqual(await quick(1, 16), [6, 7, 8, 10, 12, 14, 20, 25, 30, 40, 50, 60, 70, 80, 120, 150]);
      assert.deepEqual(await quick(-1, 4), [149, 148, 147, 144], 'the other button begins anew');
      // by now the days may have been cut to what the miles allow, so the press is measured from the number it found
      await p.waitForTimeout(320);
      assert.equal(await p.evaluate(() => {
        const box = document.querySelector('#planDaysBox'), was = +box.value;
        document.querySelector('#planDialog .count:has(#planDaysBox) [data-step="-1"]').click();
        return was - box.value;
      }), 1);
      await calm(p);
      await count(p, '#planDaysBox', 15);
      // a tap marks the number, so what is typed takes its place, and Enter puts the keyboard away
      await p.tap('#planDaysBox');
      await p.keyboard.type('8');
      await p.keyboard.press('Enter');
      await calm(p);
      assert.deepEqual([await box(), await planned(), await p.evaluate(() => document.activeElement.id)], ['8', '8', '']);
      // an emptied box gets its number back; nothing goes below one day
      await p.fill('#planDaysBox', '');
      await p.locator('#planDaysBox').blur();
      assert.equal(await box(), '8');
      await count(p, '#planDaysBox', 0);
      assert.equal(await box(), '1');
      assert.equal(await p.getAttribute('#planDialog .count:has(#planDaysBox) [data-step="-1"]', 'aria-disabled'), 'true');
      await p.tap('#planDialog .count:has(#planDaysBox) [data-step="-1"]', { force: true });
      assert.equal(await box(), '1');
      // sixteen pixels, or an iPhone zooms the page in; and both margins stay equal
      assert.ok(await p.$eval('#planDaysBox', el => parseFloat(getComputedStyle(el).fontSize)) >= 16);
      const [l, r, w] = await p.evaluate(() => { const a = document.querySelector('#planDaysPick').getBoundingClientRect(); return [a.left, innerWidth - a.right, document.querySelector('.count:has(#planDaysBox) .step').getBoundingClientRect().right - a.right]; });
      assert.ok(Math.abs(l - r) < 1 && Math.abs(w) < 1, `${l} ${r} ${w}`);
    }),
    s.test('the year round North America brings its day to set off and its ferries, and takes them away again', async t => {
      const p = await open(t, { state: { hello: true, started: false, lang: 'zh-TW', origin: '', selected: [], states: [] } });
      const saved = () => p.evaluate(() => JSON.parse(localStorage.sjrt01_state)), pick = async (name, id) => { await p.click('[data-field=planTour]'); await p.fill('#originSearch', name); await p.click(`[data-tour=${id}]`); };
      await p.click('[data-field=planOrigin]');
      await p.click('[data-ideas]');
      await p.fill('#originSearch', '北美大通車');
      assert.match(await text(p, '[data-tour=na_year]'), /365 天[\s\S]*建議 ?12月/);
      await p.click('[data-tour=na_year]');
      assert.match(await p.inputValue('#planDate'), /^20\d\d-12-01$/);
      assert.equal(await p.inputValue('#planDaysBox'), '365');
      assert.match(await text(p, '#planDaysCap'), /最多可排 365 天$/);
      assert.match(await text(p, '.tour-note'), /免簽（ESTA）一次最多待 90 天/);
      assert.equal(await p.locator('.tour-note .off').count(), 0, 'a year has every month in it: only the first one counts');
      // another route does not keep them
      await pick('冰島環島', 'is_ring');
      assert.equal(await p.inputValue('#planDate'), '');
      await pick('北美大通車', 'na_year');
      await p.click('#planApply');
      const s = await saved();
      assert.deepEqual([s.origin, s.tour, s.tripDays, s.keepCar, s.startDate.slice(5)], ['la', 'na_year', 365, true, '12-01']);
      assert.equal(await runs(p, '#dayList .day'), 365);
      assert.equal(await p.locator('#tripTools [data-dir]').count(), 0, 'the other way round would reach Alaska in the winter');
      assert.match((await p.locator('#dayList').textContent()).split('第 365 天')[1], /洛杉磯/);
    }),

    s.test('a first visit opens on a card that says what the site does, once, and the question mark brings it back', async t => {
      const p = await open(t, { state: null }), saved = q => q.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      assert.ok(await p.locator('#helloDialog').isVisible());
      assert.ok(await p.locator('#planDialog').isHidden(), 'the questions wait behind the card');
      assert.equal(await p.locator('#helloDialog .hello-list li').count(), 4);
      assert.match(await text(p, '#helloPrefs'), /“Advanced preferences”/, 'the button is named as the planner labels it');
      assert.match(await text(p, '#helloFree'), /no sign-up.*send yourself the link from “Share this trip”/);
      assert.equal(await text(p, '#helloLook'), 'Look at the map first');
      // its own language switch changes the whole page
      await p.selectOption('#helloLang', 'ja');
      assert.equal(await text(p, '#helloStart'), '計画を始める');
      assert.match(await text(p, '#helloPrefs'), /「詳しい条件」/);
      assert.deepEqual([await p.evaluate(() => document.documentElement.lang), await p.inputValue('#langSelect')], ['ja', 'ja']);
      await p.selectOption('#helloLang', 'en');
      // starting goes straight on to choosing a start, with the questions behind
      await p.click('#helloStart');
      assert.ok(await p.locator('#helloDialog').isHidden());
      assert.ok(await p.locator('#originDialog').isVisible());
      assert.equal(await text(p, '#planTitle'), 'Set up your trip');
      assert.ok(await p.locator('#planMoreTip').isHidden(), 'no hint before there is a route');
      await p.fill('#originSearch', 'los angeles');
      await p.keyboard.press('Enter');
      // once a route shows, a hint points at the advanced preferences, and opens them
      assert.match(await text(p, '#planMoreTip'), /^Your route is ready\..*“Advanced preferences”/);
      await p.click('#planMoreTip');
      assert.ok(await p.locator('#planMore').isVisible());
      assert.ok(await p.locator('#planMoreTip').isHidden());
      assert.equal(await p.evaluate(() => document.activeElement.id), 'planMoreBtn', 'the focus is not lost with the hint');
      await p.click('#planApply');
      const s = await saved(p);
      assert.deepEqual([s.hello, s.moreTip, s.started], [true, true, true]);
      // a returning visitor sees neither again
      await p.reload();
      await p.waitForSelector('#dayList > *', { state: 'attached' });
      assert.ok(await p.locator('#helloDialog').isHidden());
      assert.ok(await p.locator('#planDialog').isHidden());
      await replan(p);
      assert.ok(await p.locator('#planMoreTip').isHidden(), 'the hint is shown once');
      await p.click('#planDialog [data-close]');
      // the question mark on the sign brings the card back, worded for someone who has been here
      assert.equal(await p.getAttribute('#helloBtn', 'aria-label'), 'What this site is and how to use it');
      await p.click('#helloBtn');
      assert.ok(await p.locator('#helloDialog').isVisible());
      assert.equal(await text(p, '#helloLook'), 'Back to the map');
      await p.click('#helloStart');
      assert.ok(await p.locator('#planDialog').isVisible());
      assert.ok(await p.locator('#originDialog').isVisible(), 'a new trip asks for its start, also when there is a trip already');
      assert.equal(await text(p, '#planTitle'), 'Plan a new trip');
      await p.click('[data-again]');
      assert.equal(await text(p, '#planTitle'), 'Change the current trip');
      await p.keyboard.press('Escape');
      await p.click('#helloBtn');
      await p.keyboard.press('Escape');
      assert.ok(await p.locator('#helloDialog').isHidden());
      assert.equal(await text(p, '#originName'), 'Los Angeles', 'looking at the card changed nothing');

      // a shared trip opens without it; the card waits for the next visit
      const q = await open(t, { state: null, hash: '#trip?o=la&s=la.lv' });
      await q.waitForFunction(() => /Los Angeles/.test(document.getElementById('originName').textContent));
      assert.ok(await q.locator('#helloDialog').isHidden());
      assert.ok(await q.locator('#planDialog').isHidden());
      await q.reload();
      await q.waitForSelector('#dayList > *', { state: 'attached' });
      assert.ok(await q.locator('#helloDialog').isVisible());
      assert.equal(await text(q, '#helloLook'), 'Back to the map', 'whoever came by a link already has a trip');
      // whoever used the site before the card existed sees it once too, worded for someone who has been here
      const r = await open(t, { state: { lang: 'en', started: true, hello: undefined } });
      assert.ok(await r.locator('#helloDialog').isVisible());
      assert.equal(await text(r, '#helloLook'), 'Back to the map');
      assert.equal(await text(r, '#originName'), 'Los Angeles', 'with the trip they had');
      await r.click('#helloLook');
      await r.waitForFunction(() => JSON.parse(localStorage.sjrt01_state).hello === true); // kept once the browser has told the card it is closed
      await r.reload();
      await r.waitForSelector('#dayList > *', { state: 'attached' });
      assert.ok(await r.locator('#helloDialog').isHidden(), 'and only once');
      // on a short phone screen the card scrolls, and starting stays in sight
      const m = await open(t, { state: null, phone: true });
      await m.setViewportSize({ width: 390, height: 560 });
      const card = await m.locator('#helloDialog').boundingBox(), start = await m.locator('#helloStart').boundingBox();
      assert.ok(card.y >= 0 && card.y + card.height <= 560 && start.y + start.height <= card.y + card.height, JSON.stringify({ card, start }));
      assert.ok(await m.$eval('.hello', el => el.scrollHeight > el.clientHeight), 'the words scroll above the button');
    }),
    s.test('the first visit asks for start, end and days, with the rest behind one button', async t => {
      const p = await open(t, { state: null });
      await p.click('#helloStart');
      await p.click('#originDialog [data-close]'); // a look at the questions before choosing
      assert.ok(await p.locator('#planDialog').isVisible());
      assert.ok(await p.locator('#planMore').isHidden());
      assert.equal(await p.locator('#planDialog .field:visible').count(), 3, 'a ready-made route, the start and the end');
      assert.equal(await p.locator('#planDialog .field.unset').count(), 1, 'no city is suggested as the start');
      assert.ok(await p.isDisabled('#planApply'));
      assert.equal(await p.locator('#leafletMap .pin').count() + await p.locator('.day').count(), 0, 'and no route is shown behind the questions');
      for (const [locale, lang] of [['zh-CN', 'zh-CN'], ['zh-HK', 'zh-TW'], ['es-ES', 'es-MX'], ['de-DE', 'en']]) assert.equal(await (await open(t, { state: null, locale })).inputValue('#helloLang'), lang);
      // a browser that does not say what it speaks gets English, and so does one whose saved settings cannot be read
      for (const [says, saved] of [[[]], [undefined], [['und']], [['C']], [[], '{broken'], [[], '{"lang":"xx"}']]) {
        const q = await open(t, { state: null, says, saved });
        assert.equal(await q.evaluate(() => document.documentElement.lang), 'en', `${says} ${saved}`);
      }
      assert.equal(await text(p, '#planTitle'), 'Set up your trip');
      await p.reload();
      assert.ok(await p.locator('#planDialog').isVisible(), 'nothing chosen yet, so it asks again');
      await p.selectOption('#planLang', 'en');
      await p.click('[data-field=planOrigin]');
      await p.fill('#originSearch', 'los angeles');
      await p.keyboard.press('Enter');
      assert.ok(await p.isEnabled('#planApply'));
      await p.click('[data-field=planEnd]');
      await p.fill('#originSearch', 'san francisco');
      await p.keyboard.press('Enter');
      assert.equal(await p.getAttribute('[data-shape=oneway]', 'aria-pressed'), 'true');
      await p.click('#planMoreBtn');
      const slide = (key, v) => p.$eval(`[data-pref=${key}]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      const before = await text(p, '#planPreview');
      await slide('mixPct', 100);
      assert.notEqual(await text(p, '#planPreview'), before, 'cities only');
      await slide('idealHours', 4);
      await p.click('[data-travel=rv]');
      await p.click('#planApply');
      assert.equal(await text(p, '#endName'), 'San Francisco');
      await p.click('#tab-prefs');
      assert.equal(await p.inputValue('#idealSlider'), '4');
      assert.ok(await p.isChecked('#travelRv'));
      await p.reload();
      assert.ok(await p.locator('#planDialog').isHidden(), 'a returning visitor goes straight to the trip');
    }),

    s.test('a map without a start: look around, then begin from any place', async t => {
      const p = await open(t, { state: null });
      await p.click('#helloLook');
      assert.ok(await p.locator('#planDialog').isHidden());
      assert.equal(await text(p, '#originName'), 'Choose');
      assert.match(await text(p, '#dayList'), /No start yet/);
      for (const tab of ['places', 'prefs', 'trip']) await p.click(`#tab-${tab}`);
      await p.click('#overviewBtn');
      await p.click('#resetBtn');
      // an end alone opens the questions with that end filled in
      await p.click('#endBtn');
      await p.fill('#originSearch', 'kyoto');
      await p.keyboard.press('Enter');
      assert.equal(await p.locator('#planDialog .field.unset').count(), 1);
      assert.match(await text(p, '#planPlaces'), /Kyoto/);
      await p.click('#planDialog [data-close]');
      await p.reload();
      assert.equal(await text(p, '#originName'), 'Choose', 'still nothing chosen for the traveller');
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'nikko');
      await p.click('#placeList [data-pick=nikko]');
      assert.equal(await text(p, '#originName'), 'Nikko');
      await p.fill('#placeSearch', 'kamakura');
      await p.click('#placeList [data-pick=kamakura]');
      assert.equal(await text(p, '#figStops'), '2');
      // whoever only ever saw the old example from Los Angeles did not choose it
      const { rangeSet, ...old } = TRIP;
      const back = await open(t, { state: { ...old, rangeSet: undefined, started: true, lang: 'en' } });
      assert.equal(await text(back, '#originName'), 'Choose');
      const kept = await open(t, { state: { ...old, rangeSet: undefined, started: true, lang: 'en', selected: ['la', 'lv'] } });
      assert.equal(await text(kept, '#originName'), 'Los Angeles');
    }),
    s.test('a planned trip lasts as long as was asked for, and says when nothing changed', async t => {
      const p = await open(t, { state: { origin: 'beijing', selected: ['beijing', 'xian', 'shanghai'], end: 'shanghai', started: true, group: 'EA', states: [], mixPct: 20, idealHours: 8.5 } });
      const days = v => count(p, '#planDaysBox', v);
      await replan(p);
      await days(8);
      assert.match(await text(p, '#planReplaces'), /會取代/);
      await p.click('#planApply');
      assert.equal(await text(p, '#figDays'), '8');
      assert.equal(await runs(p, '#dayList .day'), 8);
      await replan(p);
      assert.match(await text(p, '#planReplaces'), /和目前的行程一樣/);
      await p.click('#planApply');
      assert.match(await p.locator('#toast').textContent(), /和剛才一樣/);
      // a range set by hand is kept, with a way back
      await replan(p);
      await p.click('#planMoreBtn');
      await p.$eval('#planRadiusSlider', el => { el.value = el.min; el.dispatchEvent(new Event('input', { bubbles: true })); });
      const narrow = await text(p, '#planPreview');
      assert.doesNotMatch(narrow, /已加大/);
      if (await p.locator('#planDialog [data-auto]').count()) {
        await p.click('#planDialog [data-auto]');
        assert.notEqual(await text(p, '#planPreview'), narrow);
      }
    }),

    s.test('where there is little to add, a planned trip gives whole days to its stops', async t => {
      // Uluru: Kings Canyon, Alice Springs and Coober Pedy are all that is in reach, so a five-day loop has days to spare.
      const p = await open(t, { state: { origin: 'uluru', selected: ['uluru'], started: true, group: 'OC', states: [] } });
      await replan(p);
      await count(p, '#planDaysBox', 5);
      await p.click('#planApply');
      assert.match(await text(p, '#dayList'), /玩(一天| \d 天)，不開長途/);
    }),

    s.test('weather and time to allow: averages, forecast, warnings, and a fallback', async t => {
      const soon = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
      const p = await open(t, { state: { origin: 'lv', selected: ['lv', 'zion'], startDate: soon } });
      await p.waitForFunction(() => /雪/.test(document.querySelector('#dayList .wx')?.textContent));
      await p.click('#dayList [data-open=zion]');
      const card = await text(p, '#card .body');
      assert.match(card, /建議停留\s+2–3\s*天/);
      assert.match(card, /行程只排了 4/);
      assert.match(card, /Winter Storm Warning/);
      assert.match(card, /往年平均：白天 -?\d+°C/);
      assert.ok(await p.locator('#card .forecast li').count() >= 2);
      await p.click('#card .year summary');
      assert.equal(await p.locator('#card .year tbody tr').count(), 12);
      // only the place itself is sent
      assert.ok(p.urls.filter(u => /met\.no|weather\.gov/.test(u)).every(u => /(lat=[\d.-]+&lon=[\d.-]+|point=[\d.-]+,[\d.-]+)$/.test(u)));
      const far = await open(t, { state: { origin: 'lv', selected: ['lv', 'zion'], startDate: '2099-07-02' } });
      assert.match(await far.locator('#dayList .wx').first().textContent(), /^4\d°C/);
      assert.ok(!far.urls.some(u => /met\.no|weather\.gov/.test(u)), 'a trip far ahead asks for no forecast');
    }),

    s.test('park roads: the drive, closures for the travel day, and a warning on the way', async t => {
      const p = await open(t, { state: { origin: 'bozeman', selected: ['bozeman', 'yellowstone'], startDate: '2027-02-10' } });
      assert.match(await p.locator('#dayList').textContent(), /West Entrance Road \/ Grand Loop：通常 .*封閉。已改走別的路.*這段時間開車只能到猛獁溫泉/);
      assert.match(await p.locator('#dayList').textContent(), /這天通常封閉：.*South Entrance Road/);
      await p.click('#dayList [data-open=yellowstone]');
      const roads = () => p.locator('#card [data-section=roads]').textContent();
      assert.match(await roads(), /走不完全程/);
      assert.match(await roads(), /建議入口/);
      await p.click('#card [data-card=drive]');
      await p.waitForSelector('#leafletMap .mk.shut, #leafletMap path[stroke="#15181d"]', { state: 'attached' });
      const dark = () => p.locator('#leafletMap path[stroke="#15181d"]').count();
      assert.ok(await dark() > 3);
      assert.ok(await p.locator('#leafletMap path[stroke="#4f46e5"]').count() > 0, 'the drive is drawn');
      const summer = await open(t, { state: { origin: 'bozeman', selected: ['bozeman', 'yellowstone'], startDate: '2027-07-10' } });
      assert.doesNotMatch(await summer.locator('#dayList').textContent(), /通常封閉/);
      await summer.click('#dayList [data-open=yellowstone]');
      assert.doesNotMatch(await summer.locator('#card [data-section=roads]').textContent(), /走不完全程/);
      await summer.click('#card [data-card=drive]');
      await summer.waitForSelector('#leafletMap path[stroke="#4f46e5"]', { state: 'attached' });
      assert.equal(await summer.locator('#leafletMap path[stroke="#15181d"]').count(), 0);
    }),

    s.test('East Asia: road numbers in the words of each language, the source of the roads, and mountain roads shut in winter', async t => {
      const state = { origin: 'kusatsu', selected: ['kusatsu', 'nagano'], startDate: '2027-01-20', states: ['EA-JP-K'] }, days = p => p.locator('#dayList').textContent();
      const p = await open(t, { state });
      assert.match(await days(p), /國道 292 號志賀草津道路.*通常 11月11日 至 4月21日 封閉。已改走別的路，多 \d+ 公里/);
      assert.match(await text(p, '#tripNotes'), /部分路段的道路與行車時間取自.*OpenStreetMap/);
      await p.click('#tripTools [data-tool=export]');
      const out = await p.inputValue('#exportText');
      assert.match(out, /部分路段的道路與行車時間取自 © OpenStreetMap contributors https/);
      assert.match(out, /↓ .*\n +! 國道 292 號志賀草津道路.*已改走別的路.* https:/);
      const en = await open(t, { state: { ...state, lang: 'en' } });
      assert.match(await days(en), /Route 292, Shiga-Kusatsu Highway is usually closed Nov 11 to Apr 21\. This drive goes another way: \d+ (mi|km)/);
      assert.match(await days(en), /Route \d+/);
      assert.doesNotMatch(await days(en), /JP:/);
      const summer = await open(t, { state: { ...state, startDate: '2027-07-20' } });
      assert.doesNotMatch(await days(summer), /這天通常封閉|通常 11月11日/);
      // without a date it says when; with one the road is left out, or said to be the only one
      const any = await open(t, { state: { ...state, startDate: '' } }), miles = async p => +(await text(p, '#dayList .leg span')).match(/\d+/)[0];
      assert.match(await days(any), /國道 292 號志賀草津道路.*通常 11月11日 至 4月21日 封閉。選好出發日期/);
      assert.ok(await miles(p) > await miles(summer) + 20 && await miles(any) === await miles(summer));
      const leh = await open(t, { state: { origin: 'delhi', selected: ['delhi', 'leh'], startDate: '2027-01-15', states: ['SEA-IN'] } });
      assert.match(await days(leh), /封閉，我們查不到其他開車的路/);
      const us = await open(t);
      assert.match(await text(us, '#tripNotes'), /OpenStreetMap/, 'its driving times come from there too');
    }),
    s.test('a link to a news report or a ticket seller is not called the official site', async t => {
      const p = await open(t, { state: { lang: 'zh-TW' } });
      await p.click('#tab-places');
      const linkOf = async id => {
        await p.fill('#placeSearch', NAMES[id]);
        await p.click(`#placeList [data-open=${id}]`);
        return p.locator('#card').innerText();
      };
      const media = await linkOf('wugongshan'), own = await linkOf('kusatsu');
      assert.match(media, /參考網頁（非官方）/);
      assert.doesNotMatch(media, /官方網站/);
      assert.match(own, /官方網站/);
      assert.doesNotMatch(own, /非官方/);
    }),
    s.test('the park’s own road status replaces the usual dates', async t => {
      const p = await open(t, { state: { selected: ['la', 'yose'] } });
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'yosemite');
      await p.click('#placeList [data-open=yose]');
      await p.waitForFunction(() => /即時路況/.test(document.querySelector('#card [data-section=roads]')?.textContent));
      const row = p.locator('#card [data-section=roads] li', { hasText: 'Tioga Road' }).first();
      assert.match(await row.textContent(), /封閉/);
      assert.match(await row.textContent(), /Closed for the season/);
      const none = await open(t, { state: { selected: ['la', 'yose'] }, roads: null });
      await none.click('#tab-places');
      await none.fill('#placeSearch', 'yosemite');
      await none.click('#placeList [data-open=yose]');
      await none.waitForFunction(() => /讀不到公園的即時路況/.test(document.querySelector('#card [data-section=roads]')?.textContent));
    }),

    s.test('phone: typing in the search does not push the page up', async t => {
      const p = await open(t, { phone: true });
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'banff');
      assert.deepEqual(await p.evaluate(() => [scrollY, document.scrollingElement.scrollHeight - innerHeight]), [0, 0]);
    }),

    s.test('at every stop of a day the name, the weather, the time and the score keep clear of one another', async t => {
      for (const [lang, startDate] of [['en', ''], ['es-MX', '2099-01-20'], ['ar', '']]) {
        const p = await open(t, { state: { lang, startDate, origin: 'zhengzhou', selected: ['zhengzhou', 'songshan', 'luoyang', 'anyang'], tripDays: 6 } });
        await p.addStyleTag({ content: '.day { content-visibility: visible !important }' });
        for (const width of [320, 390, 1100, 1360]) {
          await p.setViewportSize({ width, height: 900 });
          const [rows, bad] = await p.evaluate(() => {
            const rows = [...document.querySelectorAll('#dayList .stop button')], bad = [];
            for (const b of rows) {
              const edge = b.getBoundingClientRect(), ink = [...b.querySelectorAll('.nm, .wx, small, .score')].flatMap(e => {
                const r = document.createRange();
                r.selectNodeContents(e);
                return (e.matches('.score') ? [e.getBoundingClientRect()] : [...r.getClientRects()]).map(q => [e, q]); // the dot belongs to the score
              });
              for (const [i, [e, x]] of ink.entries()) {
                if (x.left < edge.left - 1 || x.right > edge.right + 1) bad.push(`${b.innerText} leaves the row`);
                for (const [f, y] of ink.slice(i + 1)) if (e !== f && Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 5) bad.push(`${e.textContent} runs into ${f.textContent}`);
              }
            }
            return [rows.length, bad];
          });
          assert.ok(rows > 8, `${lang} ${width}`);
          assert.deepEqual(bad, [], `${lang} ${width}`);
        }
      }
    }),

    s.test('a loop runs either way, with the timing problems of each', async t => {
      const p = await open(t, { state: { startDate: '2099-12-07', departHour: 8 } });
      const names = () => p.locator('#dayList .stop .nm').allTextContents();
      const first = [...new Set(await names())];
      assert.match(await text(p, '#tripTools .dir'), /時間不順[\s\S]*時間不順/);
      await p.click('#tripTools [data-dir="1"]');
      const second = [...new Set(await names())];
      assert.equal(second[1], first.at(-1));
      assert.ok(await p.locator('#dayList .tip.bad').count());
      // set out at ten without a day off, and another order of the stops fits the clock better
      const late = await open(t, { state: { startDate: '2099-12-07', departHour: 10, restDays: 0 } });
      const problems = async () => +(await text(late, '#tripTools .dir [aria-pressed=true]')).match(/(\d+) 處/)?.[1] || 0;
      const before = await problems();
      await late.click('#tripTools [data-tool=timed]');
      assert.ok(await problems() < before);
      assert.match(await text(late, '#tripTools'), /已依開放時間/);
      assert.match(await text(late, '#dayList .day-head'), /12月7日/);
    }),

    s.test('trip and language survive a reload', async t => {
      const p = await open(t);
      await p.selectOption('#langSelect', 'ko');
      await p.click('#originBtn');
      await p.fill('#originSearch', '부산');
      await p.keyboard.press('Enter');
      await p.click('[data-far=keep]');
      await p.reload();
      assert.equal(await p.inputValue('#langSelect'), 'ko');
      assert.equal(await text(p, '#originName'), '부산');
    }),
    s.test('the last twenty routes can be brought back, and small edits are not listed', async t => {
      const p = await open(t, { state: { lang: 'en' } }), stops = () => p.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); return [s.origin, s.end, ...s.selected].join(); });
      const rows = () => p.locator('#recentSelect option:not([value=""]):not([disabled])').allInnerTexts();
      assert.deepEqual(await rows(), []);
      assert.match(await p.locator('#recentSelect option[disabled]').innerText(), /kept here/);
      await p.click('#dayList [data-open=zion]');
      await p.click('#card [data-card=toggle]');
      assert.deepEqual(await rows(), [], 'one stop less is still the same route');
      const mine = await stops(), days = await text(p, '#figDays');
      await p.click('#tab-places');
      const presets = await p.locator('#presetList [data-preset]').evaluateAll(l => l.map(b => b.dataset.preset));
      await p.click(`[data-preset="${presets[0]}"]`);
      assert.equal((await rows()).length, 1);
      assert.match((await rows())[0], new RegExp(`^Los Angeles → .+ → Los Angeles \\(${days} days, 11 stops\\)$`));
      await p.selectOption('#recentSelect', '0');
      assert.equal(await stops(), mine);
      assert.equal(await text(p, '#figDays'), days);
      assert.equal(await p.inputValue('#recentSelect'), '', 'ready to choose again');
      await p.click('#tab-places');
      for (const id of presets) await p.click(`[data-preset="${id}"]`);
      await p.click('[data-group=EU]');
      for (const id of await p.locator('#presetList [data-preset]').evaluateAll(l => l.map(b => b.dataset.preset))) await p.click(`[data-preset="${id}"]`);
      assert.equal((await rows()).length, 20);
      const before = await rows();
      assert.equal(new Set(before).size, 20);
      await p.reload();
      assert.deepEqual(await rows(), before, 'kept in the browser');
      // a preference slider picks new stops at every step, but leaves one entry behind
      const now = await stops();
      await p.click('#tab-prefs');
      for (const v of [40, 60, 80]) await p.$eval('#mixSlider', (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      assert.deepEqual((await rows()).slice(1), before.slice(0, 19));
      await p.selectOption('#recentSelect', '0');
      assert.equal(await stops(), now);
    }),
    s.test('reset clears the route and the map settings, keeps start and preferences, and can be undone', async t => {
      const p = await open(t, { state: { lang: 'en', origin: 'denver', selected: ['denver', 'arches', 'slc'], end: 'slc', idealHours: 5, limitHours: 8, uniQs: true } });
      await p.click('#labelDock [data-label=none]');
      await p.click('#basemap [data-base=satellite]');
      await p.click('#dayList [data-open=arches]');
      await p.click('#resetBtn');
      assert.match(await p.locator('#toast').textContent(), /Recent routes/);
      assert.ok(await p.locator('#card').isHidden());
      assert.match(await text(p, '#dayList'), /No stops yet/);
      assert.equal(await text(p, '#originName'), 'Denver');
      assert.equal(await text(p, '#endName'), 'Back to start');
      assert.deepEqual(await p.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); return [s.labelMode, s.base, s.idealHours, s.limitHours, s.uniQs]; }), ['sys', 'roadmap', 5, 8, true]);
      await p.waitForFunction(() => document.getElementById('zoomLevel').textContent === '6');
      await p.click('#resetBtn');
      assert.equal(await p.locator('#recentSelect option').count(), 2, 'an empty map is not a route');
      await replan(p);
      assert.equal(await p.inputValue('#planDaysBox'), '5');
      await p.click('#planDialog [data-close]');
      await p.selectOption('#recentSelect', '0');
      assert.equal(await text(p, '#endName'), 'Salt Lake City');
      assert.match(await p.locator('#toast').textContent(), /^Back to Denver → Salt Lake City/);
    }),
    s.test('stops stay on the map when it is dragged west across the Pacific and round the world', async t => {
      const p = await open(t, { state: { lang: 'en' } });
      const box = await p.locator('#stage').boundingBox(), y = box.y + 380;
      const drag = async (from, to) => {
        await p.mouse.move(box.x + from, y); await p.mouse.down(); await p.mouse.move(box.x + to, y, { steps: 5 }); await p.waitForTimeout(200); await p.mouse.up(); await p.waitForTimeout(250);
      };
      // what a visitor could tap: small pins inside the map, not under a button
      const inView = () => p.evaluate(() => [...document.querySelectorAll('#leafletMap .item.dot')].filter(e => {
        const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = x > 0 && y > 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y);
        return hit && (hit === e || e.contains(hit) || hit.contains(e) && hit.id !== 'leafletMap');
      }).length);
      while (+await text(p, '#zoomLevel') > 4) { await p.click('#zoomOut'); await p.waitForTimeout(350); }
      const seen = [];
      for (let i = 0; i < 12; i++) { await drag(250, 750); seen.push(await inView()); }
      assert.ok(seen.filter(n => n >= 15).length >= 7, `pins on the way round: ${seen}`);
      assert.ok(seen.slice(3, 6).every(n => n > 10), `East Asia to Europe: ${seen}`);
      // a city opens where the map is now, with its zones
      await fly(p, 'tokyo');
      await p.waitForTimeout(700);
      assert.ok(await p.locator('#leafletMap .leaflet-zones-pane path').count() > 0);
      assert.ok(await p.evaluate(() => [...document.querySelectorAll('#leafletMap .leaflet-zones-pane path')].some(e => { const r = e.getBoundingClientRect(); return r.right > 420 && r.left < innerWidth && r.width > 5; })), 'zones are on the screen');
    }),
    s.test('zoomed right out on a wide screen, both sides carry pins; a Pacific trip fits on one screen', async t => {
      const p = await open(t, { state: { lang: 'en', origin: 'la', selected: ['la', 'tokyo'], end: 'tokyo' } });
      const pin = c => p.locator(`#leafletMap .pin${c}`).first().boundingBox();
      await p.setViewportSize({ width: 1900, height: 900 });
      await p.click('#overviewBtn');
      await p.waitForTimeout(500);
      const [la, tokyo] = [await pin('.start'), await pin('.end')];
      assert.ok(tokyo.x > 400 && tokyo.x < la.x && la.x < 1900, 'Tokyo lies to the west');
      assert.equal(await p.locator('#leafletMap .leaflet-overlay-pane path[stroke-dasharray]').count(), 2, 'one flight: a line and its casing');
      while (+await text(p, '#zoomLevel') > 2) { await p.click('#zoomOut'); await p.waitForTimeout(350); }
      const xs = await p.evaluate(() => [...document.querySelectorAll('#leafletMap .item.dot')].map(e => e.getBoundingClientRect().left).filter(x => x > 400 && x < innerWidth));
      assert.ok(xs.length > 380, `${xs.length} pins`);
      for (let x = 400; x < 1900; x += 375) assert.ok(xs.some(v => v >= x && v < x + 375), `pins from ${x}`);
    }),
    s.test('phone: no name on the route is cut off at an edge or hidden behind the buttons', async t => {
      for (const [lang, size, ids] of [['zh-TW', [375, 600], 'chengdu.siguniang.ruoergai.jiuzhaigou.jianmenguan.langzhong'], ['zh-TW', [375, 600], 'oslo.jotunheimen.geiranger.alesund.bergen.preikestolen'], ['en', [390, 664], 'chongqing.wulong.enshi.wushan.yichang']]) {
        const p = await open(t, { state: { lang }, phone: true, hash: `#trip?o=${ids.split('.')[0]}&s=${ids}` });
        await p.setViewportSize({ width: size[0], height: size[1] });
        await p.waitForTimeout(400);
        await p.tap('#overviewBtn');
        await p.waitForTimeout(700);
        const names = await p.evaluate(() => {
          const box = e => e.getBoundingClientRect(), all = box(document.querySelector('#stage')), bars = [...document.querySelectorAll('.map-top > *')].map(box);
          return [...document.querySelectorAll('#leafletMap .lbl.poi:not(.off)')].map(e => [e.textContent, box(e), box(e.parentElement.querySelector('.item'))]).filter(([, b]) => b.right > all.left && b.left < all.right && b.bottom > all.top && b.top < all.bottom)
            .map(([name, b]) => [name, b.left >= all.left && b.right <= all.right && !bars.some(k => b.left < k.right && b.right > k.left && b.top < k.bottom)]);
        });
        assert.ok(names.length, ids);
        assert.deepEqual(names.filter(x => !x[1]), [], ids);
      }
    }),
    s.test('small and crowded stops wait until the map is zoomed in; a card or the trip brings one out', async t => {
      const p = await open(t, { google: true, state: { lang: 'en', origin: 'tokyo', selected: ['tokyo'], states: [] } });
      const to = async z => { for (let now; (now = +await text(p, '#zoomLevel')) !== z;) { await p.click(now > z ? '#zoomOut' : '#zoomIn'); await p.waitForTimeout(350); } };
      const out = map => p.evaluate(map => [4, 5, 6, 7, 8].map(z => { const l = [...document.querySelectorAll(`${map} .dot.from${z}`)].map(d => getComputedStyle(d).display !== 'none'); return l.length && (l.every(x => x) || l.some(x => x) && 'some'); }), map);
      const waiting = async () => +((await text(p, '#legHint')).match(/^Zoom in to see (\d+) more stops here\. Zoom in on a city/)?.[1] || 0);
      await to(5);
      assert.deepEqual(await out('#leafletMap'), [true, true, false, false, false]);
      const far = await waiting();
      assert.ok(far > 20, `${far} more around Japan`);
      const otaru = p.locator('#leafletMap .dot[data-stop=otaru]');
      assert.equal(await otaru.isVisible(), false);
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'Otaru');
      await p.click('#placeList [data-open=otaru]');
      assert.equal(await otaru.isVisible(), true, 'on the map while its card is open');
      await p.click('#card [data-card=close]');
      assert.equal(await otaru.isVisible(), false);
      await p.click('#placeList [data-open=otaru]');
      await p.click('#card [data-card=toggle]');
      assert.equal(await otaru.count(), 0, 'a stop of the trip is a pin, whatever the zoom');
      // sights that stand clear of every stop fill the gaps on the way in, and open their card
      const sights = p.locator('#leafletMap .spot.clear');
      assert.equal(await sights.count(), 0, 'none yet at zoom 5');
      await to(7);
      const some = await sights.count();
      assert.ok(some > 20, `${some} sights`);
      assert.match(await text(p, '#legend'), /Sights/);
      await p.locator('#card [data-card=close]').click();
      await p.evaluate(() => [...document.querySelectorAll('#leafletMap .spot.clear')].find(e => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y); return hit && e.contains(hit); }).click());
      assert.match(await text(p, '#card'), /City sight in |Sight near /);
      await p.click('#card [data-card=close]');
      await to(5);
      assert.equal(await sights.count(), 0);
      await useGoogle(p);
      const { latLngBounds: edge, strictBounds } = await p.evaluate(() => window.__g.maps.at(-1).opts.restriction);
      assert.deepEqual([edge.west, edge.east, strictBounds], [-180, 180, true], 'a top and a bottom, and free sideways');
      assert.ok(edge.north > 85 && edge.south < -85);
      assert.deepEqual(await out('#googleMap'), [true, true, false, false, false]);
      assert.ok(await waiting() > 20);
      await to(7);
      assert.deepEqual(await out('#googleMap'), [true, true, true, true, false]);
      assert.ok(await p.locator('#googleMap .spot.clear').count() > 20);
      assert.ok(await waiting() < far);
    }),
    s.test('every arrow is ours, as far from the edge as the words, and words stand in the middle of a button', async t => {
      for (const phone of [false, true]) {
        const p = await open(t, { phone, state: { lang: 'zh-CN' } });
        const bar = await p.$$eval('.map-top button, .map-top select', all => all.map(e => e.getBoundingClientRect().height));
        assert.deepEqual([...new Set(bar)], [phone ? 36 : 44]);
        await p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
        await p.waitForSelector('.cost-form select', { state: 'attached' });
        const menus = await p.$$eval('select', all => all.map(e => { const c = getComputedStyle(e); return { id: e.id || e.closest('[id]').id, own: c.appearance === 'none' && c.backgroundImage.includes('svg'), left: parseFloat(c.paddingLeft), right: Math.abs(parseFloat(c.backgroundPositionX.split('-').pop())), room: parseFloat(c.paddingRight) }; }));
        assert.ok(menus.length >= 7);
        for (const m of menus) assert.ok(m.own && m.left > 0 && m.right === m.left && m.room >= m.right + 16, JSON.stringify(m));
        assert.deepEqual(await p.$$eval('summary', all => all.filter(e => getComputedStyle(e).listStyleType !== 'none' || getComputedStyle(e, '::after').borderBottomWidth !== '2px').map(e => e.textContent)), []);
        assert.deepEqual(await p.$$eval('input[type=number]', all => all.filter(e => getComputedStyle(e).appearance !== 'textfield').length), 0);
        // the middle of the line is the middle of a character, 0.35 to 0.38 em above the baseline
        const middle = await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '600 100px Overpass'; const m = c.measureText('A'); return (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 200; });
        assert.ok(middle > 0.34 && middle < 0.39, `${middle}`);
      }
    }),
    s.test('nothing in a card sticks out sideways on a narrow phone, in long words or from right to left', async t => {
      for (const lang of ['zh-TW', 'pt-BR', 'ar']) {
        const p = await open(t, { phone: true, state: { lang } });
        await p.setViewportSize({ width: 360, height: 780 });
        await p.click('.tabbar [data-tab=places], #tab-places');
        for (const [id, find] of [['florence', '佛羅倫斯'], ['port_keelung', '基隆'], ['port_miami', '邁阿密']]) {
          await p.fill('#placeSearch', find);
          await p.locator(`#placeList [data-open=${id}]`).first().click();
          const wide = await p.evaluate(() => { const b = document.querySelector('#card .body'); b.querySelectorAll('details').forEach(d => { d.open = true; }); return b.scrollWidth - b.clientWidth; });
          assert.ok(wide <= 1, `${id} in ${lang}: ${wide} px`);
          await p.click('#card .x');
        }
      }
    }),
    s.test('Arabic runs from right to left: the page turns round, the map does not, and other scripts keep their own order', async t => {
      const box = (p, s) => p.locator(s).first().evaluate(e => { const { left, right } = e.getBoundingClientRect(); return { left, right }; });
      const p = await open(t, { state: { lang: 'ar', origin: 'paris', selected: ['paris', 'chamonix', 'lucerne'], states: [] } });
      assert.deepEqual(await p.evaluate(() => [document.documentElement.dir, document.documentElement.lang, getComputedStyle(document.querySelector('.leaflet-container')).direction]), ['rtl', 'ar', 'ltr']);
      assert.ok((await box(p, '#panel')).left >= (await box(p, '#stage')).right - 1, 'the panel stands on the right');
      // the arrow of a menu stands on the left, as far from the edge as the words on the right
      const menus = await p.$$eval('select', all => all.filter(e => e.offsetWidth).map(e => { const c = getComputedStyle(e); return { id: e.id, x: c.backgroundPositionX, right: c.paddingRight, room: parseFloat(c.paddingLeft) }; }));
      assert.ok(menus.length >= 4);
      for (const m of menus) assert.ok(m.x === m.right && m.room >= parseFloat(m.right) + 16, JSON.stringify(m));
      // the next tab is the one to the left
      await p.focus('#tab-trip');
      await p.keyboard.press('ArrowLeft');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'tab-places');
      // the card lies over the right of the map, and the city is shown in what is left of it
      await p.fill('#placeSearch', 'روما');
      await p.click('#placeList [data-open=rome]');
      const card = await box(p, '#card'), stage = await box(p, '#stage');
      assert.ok(card.left > (stage.left + stage.right) / 2 - 60 && stage.right - card.right < 20);
      await p.click('#card [data-card=fly]');
      await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent >= 10);
      await p.waitForTimeout(1200);
      const pins = await p.$$eval('#leafletMap .spot', all => all.map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => r.left)), left = (await box(p, '#card')).left;
      assert.ok(pins.filter(x => x < left).length > pins.length / 2, 'most sights are beside the card, not under it');
      // western figures, English texts and telephone numbers in one piece, the way with an arrow to the left
      await p.click('#card .x');
      await p.click('#tab-trip');
      assert.match(await text(p, '.figures'), /\d/);
      assert.doesNotMatch(await p.locator('#app').innerText(), /[٠-٩]/);
      await p.click('#tripTools [data-tool=export]');
      const out = await p.inputValue('#exportText');
      assert.match(out, /باريس ← شاموني/);
      assert.ok(!out.includes('→') && /\u2068[^\u2069]*[a-z]{4} [a-z]{2}[^\u2069]*\u2069/.test(out) && !/[\u4e00-\u9fff]/.test(out) && /\u2066\+971 80024\u2069/.test(out));
      for (const line of out.split('\n')) assert.equal((line.match(/[\u2066-\u2068]/g) || []).length, (line.match(/\u2069/g) || []).length, line);
      assert.doesNotMatch(out, /undefined|null|NaN|\{\w+\}/);
      // back in another language everything stands where it was
      await p.keyboard.press('Escape');
      await p.selectOption('#langSelect', 'pt-BR');
      assert.equal(await p.evaluate(() => document.documentElement.dir), 'ltr');
      assert.ok((await box(p, '#panel')).right <= (await box(p, '#stage')).left + 1);
      assert.match(await text(p, '#tab-trip'), /Viagem/);
      for (const [locale, lang] of [['ar-EG', 'ar'], ['pt-PT', 'pt-BR']]) {
        const q = await open(t, { state: null, locale });
        assert.equal(await q.inputValue('#helloLang'), lang);
      }
    }),
    s.test('left and right margins are the same width on every screen', async t => {
      // each box, and what must stand as far from its left edge as from its right; a cross is 13 px inside its button
      const even = (p, box, inner) => p.evaluate(([box, inner]) => {
        const b = document.querySelector(box).getBoundingClientRect(), bad = [];
        const insets = inner.map(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(), c = getComputedStyle(e), pad = e.matches('ul, .hello-sign') ? [parseFloat(c.paddingLeft), parseFloat(c.paddingRight)] : [0, 0]; return { s, l: r.left + pad[0] - b.left, r: b.right - r.right + pad[1] }; });
        for (const x of insets) if (Math.abs(x.l - x.r) > 1 || Math.abs(x.l - insets[0].l) > 1) bad.push(x);
        const cross = document.querySelector(`${box} .x`)?.getBoundingClientRect();
        const edge = cross && (document.dir === 'rtl' ? cross.left - b.left : b.right - cross.right) + 13;
        if (cross && Math.abs(edge - insets[0].l) > 1) bad.push({ s: 'cross', edge });
        for (const e of document.querySelectorAll('.panes, #card .body, .hello, #originBody, #planDialog .scroll')) if (e.scrollWidth > e.clientWidth) bad.push({ s: e.id || e.className, wide: e.scrollWidth - e.clientWidth });
        return bad;
      }, [box, inner]);
      for (const [phone, lang] of [[false, 'zh-TW'], [true, 'zh-TW'], [false, 'ar'], [true, 'ar'], [true, 'pt-BR']]) {
        const n = await open(t, { phone, state: null, ...(lang !== 'zh-TW' && { locale: lang }) });
        assert.deepEqual(await even(n, '#helloDialog', ['.hello-sign', '.hello-list', '#helloFree', '#helloStart']), []);
        await n.click('#helloStart');
        await n.waitForSelector('#originDialog .tiles');
        assert.deepEqual(await even(n, '#originDialog', ['#originRegions', '#originDialog .tiles', '#originSearch']), []);
        await n.keyboard.press('Escape');
        await n.waitForSelector('#planShape', { state: 'visible' });
        await n.click('[data-field=planTour]');
        await n.click('[data-region=NA]');
        assert.deepEqual(await even(n, '#originDialog', ['#originSearch', '#originRegions', '.tour-by', '.tours', '.tours button']), []);
        await n.keyboard.press('Escape');
        assert.deepEqual(await even(n, '#planDialog', ['#planTour', '#planShape', '#planPlaces', '#planMoreBtn', '#planApply']), []);
        const p = await open(t, { phone, state: { lang } });
        await p.click('#tab-trip');
        await p.waitForTimeout(350);
        assert.deepEqual(await even(p, '#panel', ['#tripTools', '#dayList .day']), []);
        await p.click('#tab-prefs');
        assert.deepEqual(await even(p, '#panel', ['#pane-prefs fieldset']), []);
        await p.click('#tab-places');
        assert.deepEqual(await even(p, '#panel', ['#placeSearch', '#regionTabs', '#presetList', '#typeFilter']), []);
        await p.locator('#placeList [data-open=lv]').click();
        await p.waitForSelector('#card footer button');
        assert.deepEqual(await even(p, '#card', ['#card .body > p', '#card .body > h3', '#card footer button']), []);
      }
    }),
    s.test('several routes for the same days: chosen while planning, and changed on the itinerary', async t => {
      const p = await open(t, { state: { lang: 'zh-CN', origin: 'beijing', selected: ['beijing'], states: [] } });
      const saved = () => p.evaluate(() => JSON.parse(localStorage.sjrt01_state)), rows = box => p.locator(`${box} [data-way]`);
      const pressed = box => p.locator(`${box} [aria-pressed=true]`).evaluateAll(els => els.map(e => e.dataset.way));
      await replan(p);
      await rows('#planWays').first().waitFor();
      const n = await rows('#planWays').count();
      assert.ok(n >= 6, `${n} routes`);
      assert.match(await text(p, '#planWays'), new RegExp(`5天，${n} 条路线可选[\\s\\S]*往北[\\s\\S]*公里[\\s\\S]*开车约[\\s\\S]*最长一天`));
      assert.equal(await p.locator('#planWays svg').count(), n);
      assert.deepEqual(await pressed('#planWays'), ['0']);
      const first = await text(p, '#planPreview');
      await p.click('#planWays [data-way="270"]');
      await p.waitForFunction(was => document.getElementById('planPreview').innerText !== was, first);
      assert.deepEqual(await pressed('#planWays'), ['270']);
      assert.match(await text(p, '#planPreview'), /大同|呼和浩特/);
      await p.click('#planApply');
      const west = await saved();
      assert.equal(west.way, 270);
      assert.ok(west.planned && west.tripDays === 5);
      // the same choice beside the itinerary goes straight onto the map
      await p.click('[data-tool=ways]');
      await rows('#tripWays').first().waitFor();
      assert.deepEqual(await pressed('#tripWays'), ['270']);
      await p.click('#tripWays [data-way="90"]');
      await p.waitForFunction(() => JSON.parse(localStorage.sjrt01_state).way === 90);
      const east = await saved();
      assert.notDeepEqual([...east.selected].sort(), [...west.selected].sort());
      assert.equal(await text(p, '#figDays'), '5');
      assert.match(await text(p, '#toast'), /往东/);
      assert.deepEqual(await pressed('#tripWays'), ['90']);
      // shorter days are planned anew on the same side, and a link opens the same route
      await p.click('#tab-prefs');
      await p.locator('#idealSlider').fill('5');
      await p.locator('#idealSlider').dispatchEvent('change');
      assert.equal((await saved()).way, 90);
      await p.click('#tab-trip');
      await p.click('[data-tool=export]');
      assert.match(await p.locator('#exportText').inputValue(), /way=90/);
    }),
    s.test('the start date stands in the plan window and changes the route there', async t => {
      const p = await open(t, { state: { origin: 'denver', selected: ['denver'], states: [] } }), shown = () => text(p, '#planPreview ol'), day = '2099-12-27';
      await replan(p);
      assert.ok(await p.isVisible('#planDate') && await p.isHidden('#planMore'), 'without opening the advanced preferences');
      assert.match(await text(p, '#planDateNote'), /可以不填。填了才能避開當季封閉的路/);
      const any = await shown();
      // typed on a keyboard, where the year is in the past until its last digit
      await p.focus('#planDate');
      await p.keyboard.type('12272099');
      assert.equal(await p.inputValue('#planDate'), day);
      assert.notEqual(await shown(), any, 'the pass between Aspen and Denver is shut at the end of December');
      assert.ok(await p.isHidden('#planDateNote'));
      const winter = await shown();
      await p.fill('#planDate', '');
      assert.equal(await shown(), any);
      await p.fill('#planDate', '2020-01-01');
      await p.focus('#planDaysBox');
      assert.equal(await p.inputValue('#planDate'), '', 'a day gone by does not stay in the box');
      await p.fill('#planDate', day);
      assert.equal(await shown(), winter);
      await p.click('#planApply');
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).startDate), day);
      assert.match(await text(p, '#dayList .day-head'), /第 1 天[\s\S]*12月27日/);
      assert.doesNotMatch(await text(p, '#dayList'), /選好出發日期/);
      // the same box among the preferences takes a typed date too
      assert.equal(await p.locator('#tripTools [data-tool=clock]').count(), 0, 'nothing left to remind of');
      await p.click('#tripNotes [data-tool=clock]');
      assert.equal(await p.inputValue('#startDate'), day);
      await p.keyboard.type('07042099');
      assert.equal(await p.inputValue('#startDate'), '2099-07-04');
    }),
    s.test('a trip under way keeps its date to its last day, and another trip does not take it over', async t => {
      const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), trip = { origin: 'slc', selected: ['slc', 'grandteton', 'yellowstone', 'bozeman'], states: [], tripDays: 7 };
      const saved = p => p.evaluate(() => JSON.parse(localStorage.sjrt01_state).startDate), dates = async p => (await p.locator('#dayList .day-head').allTextContents()).filter(x => /\d+月\d+日/.test(x)).length;
      const long = await runs(await open(t, { state: { ...trip, startDate: day(1) } }), '#dayList .day');
      assert.ok(long >= 4, `${long} days`);
      // its second morning, its last day, and the day after
      const p = await open(t, { state: { ...trip, startDate: day(-1) } });
      await p.waitForFunction(() => document.getElementById('news').hidden);
      const first = d => new Intl.DateTimeFormat('zh-TW', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(Date.parse(d));
      assert.ok((await text(p, '#dayList .day-head')).includes(first(day(-1))));
      assert.equal(await saved(p), day(-1));
      for (const [begun, kept] of [[1 - long, true], [-long, false], [-300, false]]) {
        const q = await open(t, { state: { ...trip, startDate: day(begun) } });
        await q.waitForFunction(() => document.getElementById('news').hidden);
        assert.deepEqual([await saved(q), await dates(q) > 0], kept ? [day(begun), true] : ['', false], `begun ${begun} days ago`);
      }
      // a date lost or never given can still be filled in, as far back as the trip has days
      await p.click('#tripNotes [data-tool=clock]');
      assert.deepEqual([await p.inputValue('#startDate'), await p.getAttribute('#startDate', 'min')], [day(-1), day(1 - long)]);
      await p.fill('#startDate', '');
      assert.equal(await dates(p), 0);
      await p.fill('#startDate', day(-2));
      assert.equal(await saved(p), day(-2));
      await p.fill('#startDate', day(-60));
      assert.equal(await saved(p), '');
      await p.fill('#startDate', day(-1));
      // the trip itself can be planned anew from the day it began
      await p.click('#tab-trip');
      await replan(p);
      assert.equal(await p.inputValue('#planDate'), day(-1));
      await p.click('#planApply');
      assert.equal(await saved(p), day(-1));
      // a link to it, opened by someone who comes along
      const q = await open(t, { state: {}, hash: `#trip?o=slc&s=slc.grandteton.yellowstone.bozeman&tripDays=7&startDate=${day(-1)}` });
      assert.equal(await saved(q), day(-1));
      // a new trip begins without it, and the one under way is found again with it
      await p.click('[data-tool=plan]');
      await p.keyboard.press('Escape');
      assert.equal(await p.inputValue('#planDate'), '');
      await p.click('#planDialog [data-close]');
      assert.equal(await saved(p), day(-1));
      await p.click('#resetBtn');
      assert.equal(await saved(p), '');
      await p.selectOption('#recentSelect', '0');
      assert.equal(await saved(p), day(-1));
      await p.evaluate(() => document.querySelector('#originBtn').click());
      await p.fill('#originSearch', '丹佛');
      await p.click('#originBody [data-origin=denver]');
      assert.equal(await saved(p), '', 'from another start it is another trip');
    }),
    s.test('on the road the list opens at today and stays where it was put', async t => {
      const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), trip = { origin: 'slc', selected: ['slc', 'grandteton', 'yellowstone', 'bozeman', 'glacier'], states: [], tripDays: 14 };
      const ready = p => p.waitForFunction(() => document.getElementById('news').hidden);
      // how far the block of today is under the top of the list, and which days it has
      const now = p => p.evaluate(() => {
        const el = document.querySelector('.now')?.closest('.day'), box = document.querySelector('.panes'), n = document.querySelectorAll('.now').length;
        return { n, gap: el && Math.round(el.getBoundingClientRect().top - box.getBoundingClientRect().top), first: el && +el.dataset.first, run: el && +el.dataset.run, down: box.scrollTop };
      });
      for (const phone of [true, false]) {
        const p = await open(t, { phone, state: { ...trip, startDate: day(-5) } });
        await ready(p);
        if (phone) await p.tap('#tab-trip');
        await p.waitForTimeout(500);
        const at = await now(p);
        assert.ok(at.n === 1 && Math.abs(at.gap) <= 2 && at.first <= 5 && 5 < at.first + at.run && at.down > 200, JSON.stringify(at));
        assert.match(await text(p, '.day-head:has(.now)'), /今天/);
        // another tab and back
        await p.click('#tab-prefs');
        assert.equal((await now(p)).down, 0);
        await p.click('#tab-trip');
        await p.waitForTimeout(500);
        assert.ok(Math.abs((await now(p)).gap) <= 2);
      }
      // nothing to pass over on the first day, before the trip and without a date
      for (const [startDate, marks] of [[day(0), 1], [day(3), 0], ['', 0]]) {
        const p = await open(t, { state: { ...trip, startDate } });
        await ready(p);
        await p.waitForTimeout(300);
        const at = await now(p);
        assert.deepEqual([at.n, at.down], [marks, 0], startDate);
      }
      // once someone has moved the list, drawing it anew leaves it there, and the weather does not draw it at all
      const p = await open(t, { state: { ...trip, startDate: day(-5) } });
      await ready(p);
      await p.waitForFunction(() => /雪|°/.test(document.querySelector('.day:has(.now) .wx')?.textContent));
      await p.hover('#dayList');
      await p.mouse.wheel(0, 700);
      await p.waitForTimeout(400);
      const place = () => p.evaluate(() => { const top = document.querySelector('.panes').getBoundingClientRect().top, el = [...document.querySelectorAll('#dayList .day')].find(x => x.getBoundingClientRect().bottom > top); return [+el.dataset.first, Math.round(el.getBoundingClientRect().top - top)]; });
      const was = await place();
      assert.ok(was[0] > (await now(p)).first, `${was}`);
      await p.selectOption('#langSelect', 'fr-FR');
      await p.waitForTimeout(400);
      const is = await place();
      assert.ok(is[0] === was[0] && Math.abs(is[1] - was[1]) <= 2, `${was} -> ${is}`);
      // left open overnight, the page is at the new day when it is looked at again
      const q = await open(t, { state: { ...trip, startDate: day(-2) } });
      await ready(q);
      await q.waitForTimeout(400);
      const before = await now(q);
      await q.hover('#dayList');
      await q.mouse.wheel(0, -5000);
      await q.waitForFunction(() => document.querySelector('.panes').scrollTop === 0); // the turn of the wheel is over
      await q.clock.setFixedTime(new Date(Date.now() + 3 * 864e5));
      await q.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await q.waitForTimeout(500);
      const after = await now(q);
      assert.ok(after.n === 1 && after.first > before.first && Math.abs(after.gap) <= 2, JSON.stringify([before, after]));
    }),
    s.test('far into a long trip the forecast is asked for the stops ahead', async t => {
      const p = await open(t, { state: {}, hash: '#go?lang=zh-TW&tour=na_year' }), begun = new Date(Date.now() - 250 * 864e5).toISOString().slice(0, 10);
      await p.waitForFunction(() => document.querySelectorAll('#dayJump option').length > 11, null, { timeout: 20000 });
      await p.evaluate(startDate => { localStorage.sjrt01_state = JSON.stringify({ ...JSON.parse(localStorage.sjrt01_state), startDate }); }, begun);
      p.urls.length = 0;
      await p.reload();
      await p.waitForFunction(() => document.querySelectorAll('#dayList .wx').length, null, { timeout: 20000 });
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).startDate), begun);
      for (let i = 0; i < 40 && !p.urls.some(u => u.includes('api.met.no')); i++) await p.waitForTimeout(100);
      assert.ok(p.urls.some(u => u.includes('api.met.no')), 'the first 25 stops are long gone');
    }),
    s.test('the days of the trip start on the first screen; driving rules and costs open when asked for', async t => {
      for (const [phone, lang] of [[true, 'zh-TW'], [true, 'fr-FR'], [true, 'ar'], [false, 'es-MX']]) {
        const p = await open(t, { phone, state: { lang, tripDays: 9, planned: true } });
        if (phone) await p.tap('#tab-trip');
        await p.waitForTimeout(400);
        const { top, end } = await p.evaluate(() => ({ top: document.querySelector('.day').getBoundingClientRect().top, end: innerHeight }));
        assert.ok(top < end - 200, `${lang}: day one at ${Math.round(top)} of ${end}`);
        assert.doesNotMatch(await p.locator('#dayList').textContent(), /➔/, 'one kind of arrow');
      }
      const p = await open(t, { phone: true, state: { origin: 'phx', selected: ['phx', 'tucson'], states: [] } }), wide = id => p.locator(id).evaluate(e => e.offsetWidth);
      await p.tap('#tab-trip');
      const half = await wide('#lands');
      assert.ok(half < 200 && await wide('#costs') === half);
      await p.tap('#lands > summary');
      assert.ok(await wide('#lands') > half * 1.9 && await p.locator('#lands [data-land]').first().isVisible());
      await p.tap('#tab-prefs');
      await p.check('#startTourist');
      await p.tap('#tab-trip');
      assert.ok(await p.locator('#lands').evaluate(e => e.open), 'it stays open when the trip is worked out again');
      const warned = await open(t, { state: { origin: 'delhi', selected: ['delhi', 'jaipur'], states: [] } });
      assert.match(await text(warned, '#lands > summary'), /旅遊警示/, 'a travel warning shows while the list is closed');
    }),
    s.test('sharing the trip: the link goes to the app of choice on a phone and is copied elsewhere', async t => {
      const state = { origin: 'slc', selected: ['slc', 'grandteton', 'yellowstone'], states: [], startDate: '2099-07-10' };
      const p = await open(t, { state });
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(PAGE).origin });
      await p.click('#tripTools [data-tool=share]');
      const url = await p.inputValue('#shareLink');
      assert.ok(url.startsWith(`${PAGE}#trip?`), url);
      await p.click('#shareDo');
      await p.waitForFunction(() => document.getElementById('toast').textContent.startsWith('連結已複製'));
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), url);
      assert.ok(await p.locator('#shareSend').isHidden(), 'nothing to hand it to on a computer');
      const q = await open(t, { state: { lang: 'en' }, hash: new URL(url).hash }), got = await q.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      assert.deepEqual([got.origin, got.selected, got.startDate], [state.origin, state.selected, state.startDate]);
      // a phone: what it hands over, and closing its sheet without choosing
      const m = await open(t, { phone: true, state });
      await m.evaluate(() => { window.sent = []; navigator.share = async x => { sent.push(x); if (sent.length > 1) throw new DOMException('closed', 'AbortError'); }; });
      await m.tap('#tab-trip');
      await m.tap('#tripTools [data-tool=share]');
      assert.ok(await m.locator('#shareSend.primary').isVisible());
      await m.tap('#shareSend');
      await m.tap('#shareSend');
      const sent = await m.evaluate(() => window.sent);
      assert.equal(sent.length, 2);
      assert.equal(sent[0].url, url);
      assert.match(sent[0].text, /^鹽湖城 → .+ → 鹽湖城.*3 站/);
      assert.doesNotMatch(await m.locator('#toast').textContent(), /已複製/);
      // no clipboard: the link stands in its field, chosen and ready to be copied by hand
      await m.tap('#shareDialog [data-close]');
      await m.evaluate(() => { navigator.share = undefined; Object.defineProperty(navigator, 'clipboard', { value: undefined }); });
      await m.tap('#tripTools [data-tool=share]');
      await m.tap('#shareDo');
      assert.equal(await m.evaluate(() => { const box = document.querySelector('#shareLink'); return box.value.slice(box.selectionStart, box.selectionEnd); }), url);
    }),
    s.test('a trip goes out as a picture with words to it and as a PDF, both made in the browser', async t => {
      const state = { origin: 'la', selected: ['zion', 'bryce', 'arches', 'lv'], states: [], planned: true, startDate: '2099-05-10' };
      const p = await open(t, { state }), asked = [];
      p.on('request', r => { if (r.method() !== 'GET') asked.push(r.url()); });
      const saved = async () => { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#shareDo')]); return [d.suggestedFilename(), readFileSync(await d.path())]; };
      const drawn = () => p.waitForSelector('#shareView img');
      const size = () => p.$eval('#shareView img', async i => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; });
      await p.click('#tripTools [data-tool=share]');
      const url = await p.inputValue('#shareLink');
      await p.click('#shareAs [data-as=picture]');
      await drawn();
      assert.deepEqual(await size(), [1080, 1440]);
      const words = await p.inputValue('#shareText');
      assert.match(words, /^洛杉磯 → 拱門國家公園 → 洛杉磯\n\d+ 天 · 5 站[\s\S]*第 1 天：洛杉磯 → 拉斯維加斯/);
      assert.ok(words.endsWith(url), words);
      const [name, jpg] = await saved();
      assert.match(name, /^roadtrip-la-\d+d\.jpg$/);
      assert.deepEqual([...jpg.subarray(0, 2)], [255, 216]);
      // without the code the picture is another one
      const before = await p.getAttribute('#shareView img', 'src');
      await p.uncheck('#shareCode');
      await p.waitForFunction(old => { const i = document.querySelector('#shareView img'); return i && i.src !== old; }, before);
      assert.notDeepEqual((await saved())[1], jpg);
      await p.click('#shareAs [data-as=pdf]');
      await drawn();
      assert.match(await text(p, '#shareView'), /\d+ 頁，[\d.]+ MB/);
      const [file, pdf] = await saved(), inside = pdf.toString('latin1'), pages = +inside.match(/\/Count (\d+)/)[1];
      assert.match(file, /^roadtrip-la-\d+d\.pdf$/);
      assert.ok(inside.startsWith('%PDF-1.4') && inside.trimEnd().endsWith('%%EOF') && pages >= 1);
      assert.equal((inside.match(/\/DCTDecode/g) || []).length, pages);
      assert.ok(inside.includes(`/URI (${url})`), 'the way back to the map');
      assert.ok(await p.locator('#shareText').isHidden());
      assert.deepEqual(asked, [], 'nothing of it is sent anywhere');
      // photos whose license would hold for the whole picture, and our own, are left to the cards
      const used = await p.evaluate(() => performance.getEntriesByType('resource').map(r => r.name.match(/photos\/(.+)-l\.webp/)?.[1]).filter(Boolean)), photos = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8'));
      assert.ok(used.length && used.every(id => { const x = Object.values(photos).map(g => g[id]).find(x => x?.terms); return x && x.terms !== 'own' && !photos.terms[x.terms].alike; }), used.join());
      // every language, on a phone too: the window as wide as the screen, with the same margin on both sides
      for (const lang of ['zh-CN', 'en', 'ko', 'ja', 'fr-FR', 'es-MX', 'pt-BR', 'ar']) {
        const m = await open(t, { phone: true, state: { ...state, lang } });
        await m.tap('#tab-trip');
        await m.tap('#tripTools [data-tool=share]');
        await m.tap('#shareAs [data-as=picture]');
        await m.waitForSelector('#shareView img');
        const at = await m.evaluate(() => { const d = document.querySelector('#shareDialog').getBoundingClientRect(), b = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left - d.left, d.right - r.right].map(Math.round); }; return { as: b('#shareAs'), words: b('#shareText'), foot: b('#shareDialog footer .wide'), over: document.querySelector('#shareDialog .scroll').scrollWidth - document.querySelector('#shareDialog .scroll').clientWidth }; });
        for (const k of ['as', 'words', 'foot']) assert.ok(Math.abs(at[k][0] - at[k][1]) <= 1, `${lang} ${k} ${at[k]}`);
        assert.ok(at.over <= 0, lang);
        assert.doesNotMatch(await m.locator('#shareDialog').innerText(), /\{\w+\}|undefined/, lang);
      }
    }),
    s.test('the link to a picture or a PDF shows it to whoever opens it, in their language, to read and to keep', async t => {
      const state = { origin: 'la', selected: ['zion', 'bryce', 'arches', 'lv'], states: [], planned: true, startDate: '2099-05-10' };
      const p = await open(t, { state });
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(PAGE).origin });
      await p.click('#tripTools [data-tool=share]');
      const trip = await p.inputValue('#shareLink'), linkTo = async as => { await p.click(`#shareAs [data-as=${as}]`); await p.waitForSelector('#shareView img'); return p.inputValue('#shareLink'); };
      assert.equal(await linkTo('picture'), `${trip}&view=picture`);
      await p.uncheck('#shareCode');
      assert.equal(await p.inputValue('#shareLink'), `${trip}&view=plain`);
      const url = await linkTo('pdf');
      assert.equal(url, `${trip}&view=pdf`);
      await p.click('#shareCopyLink');
      await p.waitForFunction(() => document.getElementById('toast').textContent.startsWith('連結已複製'));
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), url);
      // the other end, on a phone that reads English and has a route of its own
      const m = await open(t, { phone: true, state: { lang: 'en', origin: 'slc', selected: ['slc', 'yellowstone'] }, hash: new URL(url).hash });
      await m.waitForSelector('#readView img');
      const pages = await m.locator('#readView img').count();
      assert.match(await text(m, '#readTitle'), /^Los Angeles → Arches → Los Angeles$/);
      assert.match(await text(m, '#readFacts'), /^\d+ days/);
      const [d] = await Promise.all([m.waitForEvent('download'), m.tap('#readSave')]), pdf = readFileSync(await d.path()).toString('latin1');
      assert.match(d.suggestedFilename(), /^roadtrip-la-\d+d\.pdf$/);
      assert.equal(+pdf.match(/\/Count (\d+)/)[1], pages, 'every page can be leafed through');
      const at = await m.evaluate(() => { const v = document.querySelector('#readView'), a = v.getBoundingClientRect(), i = v.querySelector('img').getBoundingClientRect(); return [i.left - a.left, a.right - i.right, v.scrollWidth - v.clientWidth]; });
      assert.ok(Math.abs(at[0] - at[1]) <= 1 && at[2] <= 0, at.join());
      // loaded again it is still there; once closed there is the trip, and the reader's own one is among the recent routes
      await m.reload();
      await m.waitForSelector('#readView img');
      await m.tap('#readDialog footer [data-close]');
      await m.waitForFunction(() => !location.hash);
      assert.equal(await m.locator('#readView img').count(), 0);
      const saved = await m.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      assert.deepEqual([saved.origin, saved.startDate, saved.lang], ['la', state.startDate, 'en']);
      assert.ok(saved.trips.some(x => x.origin === 'slc'), 'kept');
      // a picture without the code, and a word that means nothing
      const q = await open(t, { state: { lang: 'ar' }, hash: `${new URL(trip).hash}&view=plain` });
      await q.waitForSelector('#readView img');
      assert.deepEqual(await q.$eval('#readView img', async i => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; }), [1080, 1440]);
      const n = await open(t, { state: { lang: 'en' }, hash: `${new URL(trip).hash}&view=<b>` });
      await n.waitForSelector('#dayList .day');
      assert.ok(await n.locator('#readDialog').isHidden());
      assert.equal(new URL(n.url()).hash, '');
    }),
    s.test('a short link: made by the server, shown, on the picture, and opened by someone else', async t => {
      // the program of the server itself, with SQLite for its database
      const { makeD1 } = await import('./d1.mjs'), { default: worker } = await import('../src/worker.js'), { db, DB } = makeD1();
      let sent = [], down = false;
      const server = async r => {
        const q = r.request();
        if (q.method() === 'POST') { sent.push(q.postDataJSON()); if (down) return r.abort(); }
        const got = await worker.fetch(new Request(q.url(), { method: q.method(), headers: { ...q.headers(), origin: new URL(PAGE).origin }, ...(q.postData() && { body: q.postData() }) }), { DB }, { waitUntil() {} });
        return r.fulfill({ status: got.status, headers: Object.fromEntries(got.headers), body: Buffer.from(await got.arrayBuffer()) });
      };
      const state = { shortLink: true, origin: 'la', selected: ['zion', 'bryce', 'arches', 'lv'], states: [], planned: true, startDate: '2099-05-10' };
      const p = await open(t, { state, server }), link = () => p.inputValue('#shareLink'), short = q => q.waitForFunction(() => /\/t\/\w{8}(\?\w+)?$/.test(document.querySelector('#shareLink').value));
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(PAGE).origin });
      await p.click('#tripTools [data-tool=share]');
      await short(p);
      const url = await link();
      assert.ok(url.startsWith(`${PAGE}t/`), url);
      await p.click('#shareDo');
      await p.waitForFunction(() => document.getElementById('toast').textContent.startsWith('連結已複製'));
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), url);
      await p.click('#shareAs [data-as=picture]');
      await p.waitForSelector('#shareView img');
      assert.equal(await link(), `${url}?picture`);
      assert.ok((await p.inputValue('#shareText')).endsWith(url));
      await p.click('#shareAs [data-as=pdf]');
      await p.waitForSelector('#shareView img');
      assert.equal(await link(), `${url}?pdf`);
      assert.equal(sent.length, 1, 'asked for once');
      assert.deepEqual(Object.keys(sent[0]).sort(), ['days', 'dist', 'lang', 'tour', 'trip', 'way']);
      assert.match(sent[0].way, /^la\.[a-z.]+\.la$/);
      // turned off: the long link, nothing is sent, and it stays off
      await p.click('#shareAs [data-as=link]');
      await p.uncheck('#shareShort');
      assert.ok((await link()).startsWith(`${PAGE}#trip?`));
      await p.click('#shareDialog [data-close]');
      await p.reload();
      await p.click('#tripTools [data-tool=share]');
      assert.ok(!await p.isChecked('#shareShort') && (await link()).startsWith(`${PAGE}#trip?`));
      assert.equal(sent.length, 1);
      // whoever opens it: the same trip, or the PDF at once; to pass it on, nothing has to be kept again
      const m = await open(t, { phone: true, state: { shortLink: true, lang: 'en', origin: 'slc', selected: ['slc', 'yellowstone'] }, server });
      await m.goto(url);
      await m.waitForFunction(() => location.pathname === '/' && !location.hash && JSON.parse(localStorage.sjrt01_state).startDate === '2099-05-10');
      assert.deepEqual(await m.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); return [s.origin, [...s.selected].sort(), s.lang]; }), ['la', ['arches', 'bryce', 'la', 'lv', 'zion'], 'en']);
      await m.tap('#tab-trip');
      await m.tap('#tripTools [data-tool=share]');
      assert.equal(await m.inputValue('#shareLink'), url);
      assert.equal(sent.length, 1);
      const w = await m.evaluate(() => { const d = document.querySelector('#shareDialog').getBoundingClientRect(), r = document.querySelector('#shareShortBox').getBoundingClientRect(); return [r.left - d.left, d.right - r.right]; });
      assert.ok(Math.abs(w[0] - w[1]) <= 1, w.join());
      await m.goto(`${url}?pdf`);
      await m.waitForSelector('#readView img');
      // the server does not answer: the long link, and a word about it
      down = true;
      const n = await open(t, { state: { ...state, selected: ['zion', 'lv'], lang: 'en' }, server });
      await n.click('#tripTools [data-tool=share]');
      await n.waitForFunction(() => /cannot be made/.test(document.querySelector('#shareShortHint').textContent));
      assert.ok((await n.inputValue('#shareLink')).startsWith(`${PAGE}#trip?`));
      assert.equal(sent.length, 2);
      // whatever the app can plan the server takes in: ships, a cruise, an island by plane, places within a city, kilometers, own stays, one city
      down = false;
      const cities = db.prepare('SELECT COUNT(*) n FROM trips');
      for (const x of [{ origin: 'tokyo', selected: ['tokyo', 'kyoto', 'hiroshima', 'fukuoka', 'seoul', 'busan'], stays: { kyoto: 3 }, distUnit: 'km' }, { origin: 'hcmc', end: 'hanoi', selected: ['hcmc', 'danang', 'hanoi'], lang: 'fr-FR', reverse: true }, { origin: 'tokyo', selected: ['tokyo', 'tokyo~att_tyo_tnm', 'tokyo~z1fuvk78'], lang: 'ja' },
        { origin: 'portland', selected: ['portland', 'seattle'], tripDays: 12, startDate: '2027-06-10', voyage: { port: 'port_seattle', trip: '阿拉斯加內灣航線（來回）', nights: 7 }, lang: 'ar' }]) {
        const had = cities.get().n, c = await open(t, { state: { shortLink: true, states: [], planned: true, ...x }, server });
        await c.click('#tripTools [data-tool=share]');
        await short(c);
        assert.equal(cities.get().n, had + 1, JSON.stringify(x));
        const page = await (await worker.fetch(new Request(await c.inputValue('#shareLink')), { DB })).text();
        const [title, about] = ['title', 'description'].map(k => page.match(new RegExp(`og:${k}" content="(.*?)"`))[1]);
        assert.ok(title.length > 6 && about.length > 3 && !/undefined|null|>0</.test(title + about), title + about);
        if (x.origin === 'tokyo' && x.stays) assert.match(about, /^[\d,]+ 公里 · /);
      }
    }),
    s.test('a route offered to everybody: sent, read by the owner, found in the list, opened by someone else', async t => {
      const { makeD1 } = await import('./d1.mjs'), { default: worker } = await import('../src/worker.js'), { db, DB } = makeD1(), KEY = 'a key long enough', env = { DB }, sent = [];
      let down = 0;
      const server = async r => {
        const q = r.request();
        if (q.method() === 'POST') { sent.push([new URL(q.url()).pathname, q.postDataJSON()]); if (down) return down === 1 ? r.abort() : r.fulfill({ status: down }); }
        const got = await worker.fetch(new Request(q.url(), { method: q.method(), headers: { ...q.headers(), origin: new URL(PAGE).origin }, ...(q.postData() && { body: q.postData() }) }), env, { waitUntil() {} });
        return r.fulfill({ status: got.status, headers: Object.fromEntries(got.headers), body: Buffer.from(await got.arrayBuffer()) });
      };
      const p = await open(t, { phone: true, state: { selected: ['zion', 'bryce', 'arches', 'lv'], states: [], planned: true, startDate: '2099-05-10' }, server });
      const says = (q, x) => q.waitForFunction(x => document.querySelector('#offerSays').textContent.includes(x), x), field = n => `#offerForm [name=${n}]`;
      await p.tap('#tab-trip');
      await p.tap('#tripTools [data-tool=share]');
      await p.tap('#shareAs [data-as=offer]');
      assert.deepEqual([await p.isVisible('#shareLink'), await p.isVisible('#shareSend'), await text(p, '#shareDo'), await p.inputValue(field('month'))], [false, false, '送出投稿', '5']);
      assert.deepEqual(await p.$$eval('#offerForm label > :last-child', l => l.map(x => parseFloat(getComputedStyle(x).fontSize))), [16, 16, 16, 16], 'an iPhone does not zoom in');
      // not without a name and a reason, and with nobody's address in it
      await p.tap('#shareDo');
      await says(p, '請寫路線名稱');
      await p.fill(field('title'), '慢慢走 <i>');
      await p.fill(field('note'), '寫信到 me@mail.example');
      await p.tap('#shareDo');
      await says(p, '請拿掉網址');
      assert.equal(sent.length, 0);
      // whatever goes wrong, the words stay
      await p.fill(field('note'), '錫安留兩天才夠。\n第二天早點出門 <b>');
      await p.fill(field('nick'), '小明');
      for (const [code, word] of [[1, '沒有送出'], [429, '投稿太多'], [400, '收不下']]) { down = code; await p.tap('#shareDo'); await says(p, word); }
      assert.equal(await p.inputValue(field('nick')), '小明');
      down = 0;
      await p.tap('#shareDo');
      await says(p, '我們看過以後才會公開');
      assert.ok(!await p.isVisible('#offerForm') && !await p.isVisible('#shareDo'));
      const [path, body] = sent.at(-1);
      assert.equal(path, '/api/routes');
      assert.deepEqual(Object.keys(body).sort(), ['days', 'dist', 'lang', 'month', 'nick', 'note', 'title', 'trip', 'website']);
      assert.ok(!JSON.stringify(body).includes('2099') && /^o=la&s=/.test(body.trip) && body.month === 5, JSON.stringify(body));
      await p.tap('#shareAs [data-as=link]');
      assert.ok(await p.isVisible('#shareLink') && await p.isVisible('#shareDo') && (await text(p, '#shareDo')).startsWith('複製'));
      // the same again; a route of the site itself; one through a place governments warn of
      const offer = async (state, word) => { const q = await open(t, { state: { states: [], planned: true, ...state }, server }); await q.click('#tripTools [data-tool=share]'); await q.click('#shareAs [data-as=offer]'); if (word) { await says(q, word); assert.ok(!await q.isVisible('#offerForm') && !await q.isVisible('#shareDo')); } return q; };
      await offer({ origin: 'elpaso', end: 'ciudadjuarez', selected: ['elpaso', 'ciudadjuarez'] }, '不要前往');
      const same = await offer({ selected: ['zion', 'bryce', 'arches', 'lv'] });
      assert.equal(await same.inputValue(field('month')), '');
      await same.fill(field('title'), 'x');
      await same.fill(field('note'), 'y');
      await same.click('#shareDo');
      await says(same, '已經有人投過');
      const own = await open(t, { state: null, hash: '#go?lang=zh-TW&tour=is_ring', server });
      await own.waitForSelector('#dayList .day');
      await own.click('#tripTools [data-tool=share]');
      await own.click('#shareAs [data-as=offer]');
      await says(own, '網站原本就有');
      // nobody sees it yet
      const first = { hello: true, started: false, origin: '', selected: [], states: [] }, list = async (q, tap) => { const come = q.waitForResponse(`${PAGE}api/routes`); await q[tap]('[data-field=planTour]'); await come; };
      const none = await open(t, { state: first, server });
      await list(none, 'click');
      assert.equal(await none.locator('[data-region=OFFERED]').count(), 0);
      // the owner's page: how to set the key, then the key, then the route, corrected and shown
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), o = await ctx.newPage(), wrong = [];
      t.after(async () => { await ctx.close(); assert.deepEqual(wrong, []); });
      o.on('pageerror', e => wrong.push(e.message));
      o.on('console', m => { if (m.type() === 'error' && !/status of (401|501)/.test(m.text())) wrong.push(m.text()); }); // whatever its policy blocks would be told here
      await ctx.route(/^https?:/, server);
      await o.goto(`${PAGE}review`);
      await o.waitForSelector('#setup:not([hidden])');
      env.REVIEW_KEY = KEY;
      await o.reload();
      await o.fill('#key', 'something else');
      await o.click('#enter button');
      await o.waitForFunction(() => document.querySelector('#news').textContent === '密碼不對。');
      await o.fill('#key', KEY);
      await o.click('#enter button');
      await o.waitForSelector('article');
      assert.match(await o.innerText('article'), /洛杉磯 → .* → 洛杉磯 \| \d+ 天[\s\S]*英里 · [\s\S]*5 月 · 繁體中文/);
      assert.deepEqual(await o.$$eval('article :is(input, textarea)', l => l.map(x => x.value)), ['慢慢走 <i>', '錫安留兩天才夠。\n第二天早點出門 <b>', '小明']);
      assert.ok((await o.getAttribute('article a', 'href')).startsWith('/#trip?o=la&s='));
      assert.ok(!(await o.evaluate(() => location.href + JSON.stringify({ ...sessionStorage, ...localStorage }))).includes(KEY), 'the key is kept nowhere');
      await o.fill('article input', '錫安慢慢走 <i>');
      await o.click('article button.go');
      await o.waitForFunction(() => document.querySelector('#news').textContent.startsWith('已公開'));
      // everybody finds it: in the list, by its words and by its stops; what was written is shown as it is, the rest in the reader's language
      const m = await open(t, { phone: true, state: { ...first, lang: 'en' }, server, report: server });
      await list(m, 'tap');
      await m.tap('[data-region=OFFERED]');
      assert.match(await text(m, '.offered li'), /^錫安慢慢走 <i>[\s\S]*\d+ days[\s\S]*Los Angeles → [\s\S]*set off in May[\s\S]*mi[\s\S]*錫安留兩天才夠。\n第二天早點出門 <b>[\s\S]*Sent by 小明[\s\S]*Report an error$/);
      const edge = await m.evaluate(() => { const d = document.querySelector('#originDialog').getBoundingClientRect(), r = document.querySelector('.offered li').getBoundingClientRect(); return [r.left - d.left, d.right - r.right]; });
      assert.ok(Math.abs(edge[0] - edge[1]) <= 1, edge.join());
      for (const [q, n] of [['慢慢走', 1], ['bryce', 1], ['kyoto', 0]]) { await m.fill('#originSearch', q); assert.equal(await m.locator('.offered li').count(), n, q); }
      await m.fill('#originSearch', '');
      // something is wrong with it, or its author wants it gone
      await m.tap('[data-wrong]');
      await m.selectOption('.offered .report select', { index: 1 });
      await m.fill('.offered .report textarea', 'please take it down');
      await m.tap('.offered .report button');
      await m.waitForFunction(() => /Thank you/.test(document.querySelector('.offered .report').textContent));
      assert.deepEqual({ ...db.prepare('SELECT card, key FROM reports').get() }, { card: '旅人投稿 #1：錫安慢慢走 <i>', key: 'offered/1' });
      await m.tap('[data-offered]');
      await m.waitForFunction(() => /Opened the route from a traveler/.test(document.querySelector('#toast').textContent));
      assert.deepEqual(await m.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); return [s.origin, [...s.selected].sort(), s.startDate || '', document.querySelectorAll('dialog[open]').length]; }), ['la', ['arches', 'bryce', 'la', 'lv', 'zion'], '', 0]);
      // taken down again, and deleted only at the second press
      await o.click('text=撤下');
      await o.waitForFunction(() => document.querySelector('#news').textContent.startsWith('已撤下'));
      await o.click('text=不採用並刪除');
      assert.equal(db.prepare('SELECT COUNT(*) n FROM routes').get().n, 1);
      await o.click('text=再按一次就刪除');
      await o.waitForFunction(() => document.querySelector('#news').textContent.startsWith('已刪除'));
      assert.equal(db.prepare('SELECT COUNT(*) n FROM routes').get().n, 0);
      await o.click('#out');
      await o.reload();
      assert.ok(await o.isVisible('#key') && !await o.locator('article').count());
    }),
    s.test('a suggested route left as it is goes out by its own page, which hands on to the map', async t => {
      const linkOf = async p => { await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(PAGE).origin }); await p.evaluate(() => navigator.clipboard.writeText('')); await p.click('#tripTools [data-tool=share]'); await p.uncheck('#shareShort'); await p.click('#shareDo'); await p.waitForFunction(async () => !!await navigator.clipboard.readText()); await p.click('#shareDialog [data-close]'); return p.evaluate(() => navigator.clipboard.readText()); };
      const p = await open(t, { state: null, hash: '#go?lang=zh-TW&tour=is_ring', server: r => r.fulfill({ status: 429 }) }); // a first visit has short links turned on
      await p.waitForSelector('#dayList .day');
      const url = await linkOf(p);
      assert.ok(url.startsWith(`${PAGE}zh-hant/is-ring#trip?o=reykjavik`), url);
      // in a language without pages of the routes: the English one
      await p.selectOption('#langSelect', 'ja');
      assert.ok((await linkOf(p)).startsWith(`${PAGE}en/is-ring#trip?`));
      // the page, as a friend opens it: straight to the same trip, and Back does not lead to the page again
      const q = await open(t, { state: { lang: 'en' } });
      await q.route(`${PAGE}zh-hant/is-ring`, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync(new URL('../zh-hant/is-ring.html', import.meta.url), 'utf8') }));
      await q.goto(url);
      await q.waitForURL(u => u.pathname === '/');
      await q.waitForFunction(() => JSON.parse(localStorage.sjrt01_state).origin === 'reykjavik');
      assert.deepEqual(await q.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); return [s.tour, [...s.selected].sort()]; }), ['is_ring', ['jokulsarlon', 'myvatn', 'reykjavik', 'snaefellsnes', 'vik']]);
      await q.goto(`${PAGE}zh-hant/is-ring`); // without a trip behind it, the page stays
      assert.match(await q.locator('h1').textContent(), /冰島環島/);
      // more days than the picture says: the address of the app, as for any trip of one's own
      await q.goto(`${PAGE}#go?lang=zh-TW&tour=is_ring`);
      await q.waitForSelector('#dayList .day');
      await q.evaluate(() => { const s = JSON.parse(localStorage.sjrt01_state); localStorage.sjrt01_state = JSON.stringify({ ...s, tripDays: s.tripDays + 2 }); });
      await q.reload();
      assert.ok((await linkOf(q)).startsWith(`${PAGE}#trip?`));
    }),
    s.test('the scale follows the zoom, the latitude and the unit, on both maps', async t => {
      const p = await open(t, { google: true });
      // the length the bar claims against the true length of its pixels at the middle of the map
      const right = async (name, lat) => {
        // Once the map has come to rest: a flight between two cities zooms far out on its way, and near its end the bar still
        // grows while its number stays. Counted in frames, which are what moves the map, not in time: a busy machine draws few.
        await p.waitForFunction(() => {
          const b = document.getElementById('scale'), s = [b.innerText, b.querySelector('i').style.width, document.getElementById('zoomLevel').textContent].join();
          [window.__n, window.__s] = [s === window.__s ? window.__n + 1 : 0, s];
          return window.__n >= 30;
        }, null, { polling: 'raf' });
        const [said, px, zoom] = await p.evaluate(() => { const s = document.getElementById('scale'); return [s.innerText.trim(), s.querySelector('i').offsetWidth, +document.getElementById('zoomLevel').textContent]; });
        const [, n, unit] = said.replace(/,/g, '').match(/([\d.]+)\s*(公里|公尺|英里|英尺)/), metres = n * { 公里: 1000, 公尺: 1, 英里: 1609.344, 英尺: 0.3048 }[unit];
        const true_ = 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** zoom) * px;
        assert.ok(Math.abs(metres / true_ - 1) < 0.06, `${name}: ${said} for ${Math.round(true_)} m`);
        assert.ok(px >= 36 && px <= 106, `${name}: ${px} px`);
        return unit;
      };
      const cities = Object.keys(D.CITY_MICRO).filter(id => D.POIS[id]).sort((a, b) => Math.abs(D.POIS[a].lat) - Math.abs(D.POIS[b].lat)), low = D.POIS[cities[0]], high = D.POIS[cities.at(-1)];
      assert.ok(Math.cos(high.lat * Math.PI / 180) < 0.7 * Math.cos(low.lat * Math.PI / 180), 'far enough apart to tell');
      await fly(p, high.id);
      await right(high.id, high.lat);
      await fly(p, low.id);
      await right(low.id, low.lat);
      await p.click('#tab-prefs');
      await p.click('#distUnit [data-dist=km]');
      assert.match(await right('kilometres', low.lat), /公/);
      await p.click('#distUnit [data-dist=mi]');
      assert.match(await right('miles', low.lat), /英/);
      for (let i = 0; i < 5; i++) { await p.click('#zoomIn'); await p.waitForTimeout(350); }
      assert.equal(await right('close up', low.lat), '英尺');
      assert.match(await p.locator('#scale').getAttribute('aria-label'), /比例尺：.+畫面中央/);
      await useGoogle(p);
      await right('Google', low.lat);
    }),
    s.test('phone: nothing overflows, sheet opens, controls do not overlap', async t => {
      const PARTS = ['#findBtn', '.recent', '#overviewBtn', '#resetBtn', '#layersBtn', '#legend', '#scale', '.sign'];
      const boxesOf = p => p.evaluate(all => all.map(s => { const b = document.querySelector(s).getBoundingClientRect(); return { s, l: b.left, r: b.right, t: b.top, b: b.bottom }; }), PARTS);
      const apart = (boxes, w, h, who) => { for (const a of boxes) {
        assert.ok(a.r > a.l && a.l >= 9 && a.r <= w - 9 && a.t >= 0 && a.b <= h, `${who} ${a.s} ${a.l}-${a.r}`);
        for (const b of boxes) if (a.s < b.s) assert.ok(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${who} ${a.s} over ${b.s}`);
      } };
      const narrow = await open(t, { phone: true });
      await narrow.setViewportSize({ width: 360, height: 640 });
      for (const lang of await narrow.$$eval('#langSelect option', all => all.map(e => e.value))) { // the longest words of nine languages on a small phone
        await narrow.selectOption('#langSelect', lang);
        await narrow.waitForFunction(() => Math.abs(document.querySelector('.tabs').getBoundingClientRect().bottom - innerHeight) < 1.5, null, { timeout: 3000 }); // all of the sheet's head shows, however many lines it takes
        const boxes = await boxesOf(narrow), row = boxes.slice(0, 4);
        apart(boxes, 360, 640, lang);
        assert.ok(row.every(x => x.t === row[0].t && x.b - x.t <= 36), `${lang}: one low row`);
        assert.ok(boxes.at(-1).t - boxes[4].b > 300, `${lang}: the map is free between the buttons and the sheet, but for the legend`);
      }
      for (const lang of ['ar', 'pt-BR', 'zh-TW']) {
        const p = await open(t, { phone: true, state: { lang } });
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
        apart(await boxesOf(p), 390, 844, lang);
        await p.tap('#tab-places');
        assert.ok(await p.locator('#panel').evaluate(e => e.classList.contains('open')));
        assert.equal(await p.locator('#layersBtn').isVisible(), false, 'or the sheet cuts it in half');
        await p.locator('#placeList [data-open=lv]').scrollIntoViewIfNeeded();
        await p.waitForTimeout(350);
        await p.tap('#placeList [data-open=lv]');
        await p.tap('#card [data-card=fly]');
        await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent >= 10);
        assert.ok(await p.locator('#card').isHidden());
      }
    }),
    s.test('phone: one button holds the kind of map and the four ways to name places, and the legend unfolds', async t => {
      const p = await open(t, { phone: true }), dock = p.locator('#labelDock'), names = () => p.locator('#leafletMap .lbl:not(.day):visible').count();
      assert.equal(await dock.isVisible(), false);
      await p.tap('#layersBtn');
      assert.equal(await p.getAttribute('#layersBtn', 'aria-expanded'), 'true');
      assert.equal(await p.locator('#labelDock [data-label]:visible').count(), 4);
      const box = await dock.boundingBox();
      assert.ok(box.x >= 9 && box.x + box.width <= 381, 'inside the screen');
      assert.ok(await names() > 0);
      await p.tap('#labelDock [data-label=none]');
      assert.equal(await names(), 0);
      assert.ok(await dock.isVisible(), 'stays, so that one can compare');
      await p.tap('#labelDock [data-base=satellite]');
      assert.equal(await p.getAttribute('[data-base=satellite]', 'aria-pressed'), 'true');
      const [x, y] = await p.evaluate(() => { // a finger also hits what is near it
        const taken = [...document.querySelectorAll('.float, #panel, #leafletMap .leaflet-marker-icon *')].map(e => e.getBoundingClientRect()).filter(r => r.width);
        for (let y = 200; y < 700; y += 9) for (let x = 20; x < 370; x += 9) if (!taken.some(r => x > r.left - 24 && x < r.right + 24 && y > r.top - 24 && y < r.bottom + 24)) return [x, y];
      });
      await p.touchscreen.tap(x, y); // open country
      assert.equal(await dock.isVisible(), false, 'a tap on the map puts it away');
      await p.tap('#layersBtn');
      await p.tap('#engineBtn');
      assert.ok(await p.locator('dialog[open] #keyForm, dialog[open] [name=engine]').first().isVisible() || await p.locator('dialog[open]').count());
      await p.keyboard.press('Escape');
      assert.equal(await dock.isVisible(), false);
      // the legend: one list, the rest when pressed
      assert.equal(await p.locator('#legHint').isVisible(), false);
      const low = (await p.locator('#legend').boundingBox()).height;
      await p.tap('.leg-more');
      assert.ok(await p.locator('#legHint').isVisible());
      assert.ok((await p.locator('#legend').boundingBox()).height > low && low <= 46, `${low} px`);
      await p.tap('.leg-more');
      assert.equal(await p.locator('#legHint').isVisible(), false);
      // the buttons of the trip stand two by two, the first alone when their number is odd
      await p.tap('#tab-trip');
      await p.waitForTimeout(350);
      const rows = async page => { const all = await page.$$eval('#tripTools > .wide', l => l.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), Math.round(r.width)]; })); return [...new Set(all.map(r => r[0]))].map(y => all.filter(r => r[0] === y)); };
      for (const [page, shape, high] of [[p, [2, 2], 50], [await open(t, { phone: true, state: { tripDays: 9, planned: true } }), [2, 3], 60]]) {
        if (page !== p) await page.tap('#tab-trip');
        const all = await rows(page);
        assert.deepEqual(all.map(r => r.length), shape);
        for (const row of all) assert.ok(row.every(([, h, w]) => h === row[0][1] && h < high && Math.abs(w - row[0][2]) < 2), JSON.stringify(row));
      }
      // a wide screen has everything in sight again
      await p.setViewportSize({ width: 1200, height: 800 });
      assert.ok(await dock.isVisible() && await p.locator('.map-bottom .base').isVisible());
      assert.equal(await p.locator('#layersBtn').isVisible(), false);
      assert.match(await p.innerText('#overviewBtn'), /路線全覽/, 'in words where there is room');
    }),
    s.test('a language page opens its route on the map in its own language', async t => {
      const p = await open(t, { phone: true, state: { lang: 'en' }, hash: '#go?lang=ja&tour=jp_hokkaido' });
      assert.equal(await p.evaluate(() => document.documentElement.lang), 'ja');
      assert.match(await p.title(), /^RoadTrip Butler 世界/);
      assert.equal(new URL(p.url()).hash, '');
      const row = readFileSync(new URL('../ja.html', import.meta.url), 'utf8').split('tour=jp_hokkaido">')[1].split('</li>')[0];
      assert.equal(await text(p, '#figDays'), row.match(/約 (\d+) 日/)[1]);
      assert.equal(await text(p, '#figStops'), row.match(/(\d+) か所/)[1]);
      await p.waitForTimeout(500);
      const off = await p.$$eval('#leafletMap .pin', all => all.map(e => e.getBoundingClientRect()).filter(r => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > document.getElementById('panel').getBoundingClientRect().top).length);
      assert.equal(off, 0, 'the whole route is in view');
      assert.equal(await p.locator('#panel').evaluate(e => e.classList.contains('open')), false);
      await p.waitForFunction(() => JSON.parse(localStorage.sjrt01_state).trips.some(x => x.origin === 'la')); // the route from before is among the recent ones
      // The nights on the page and on the map: a route that was in another order, one with a day of rest, one with a night on the way.
      for (const id of ['jp_hokkaido', 'eu_alps', 'ca_west']) {
        const own = readFileSync(new URL(`../en/${id.replaceAll('_', '-')}.html`, import.meta.url), 'utf8'), m = await open(t, { state: {}, hash: `#go?lang=en&tour=${id}` });
        const rows = [...own.slice(own.indexOf('<ol class="days">')).split('</ol>')[0].matchAll(/<li><b>[^<]*<\/b><p>(.*?)<span>/g)].map(x => x[1]);
        const nights = rows.map(r => { const part = r.match(/\((\d+)\/(\d+)\)$/); return part && part[1] < part[2] ? '' : [...r.matchAll(/href="#(\w+)"/g)].at(-1)[1]; });
        assert.deepEqual(await m.$$eval('#dayList .day', all => all.map(d => [...d.querySelectorAll('.strip > li')].filter(e => !e.matches('.leg, .tip')).at(-1).querySelector('[data-open]')?.dataset.open || '')), nights, id);
      }
      const q = await open(t, { state: null, hash: '#go?lang=ar' }); // no route: a first visit as always, in the language of the page
      assert.equal(await q.evaluate(() => document.documentElement.dir), 'rtl');
      assert.ok(await q.locator('#helloDialog').isVisible());
      const bad = await open(t, { state: {}, hash: '#go?lang=xx&tour=constructor' });
      assert.equal(await text(bad, '#originName'), '洛杉磯');
      const shared = await open(t, { state: { selected: ['la'] }, hash: '#trip?o=sapporo&s=sapporo.hakodate' });
      await shared.waitForTimeout(500);
      assert.ok((await shared.$$eval('#leafletMap .pin', all => all.map(e => e.getBoundingClientRect()).filter(r => r.left > 400 && r.right < innerWidth && r.top > 0 && r.bottom < innerHeight).length)) >= 2, 'a shared route too');
    }),
    s.test('the language pages fit a phone, and show what the list of suggested routes shows', async t => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 700 } }), page = await ctx.newPage();
      t.after(() => ctx.close());
      await ctx.route(/^https?:/, r => { const f = new URL(r.request().url()).pathname.slice(1); return /^[a-z-]+$/.test(f) ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync(new URL(`../${f}.html`, import.meta.url)) }) : r.fulfill({ contentType: 'image/png', body: PNG }); });
      for (const path of ['zh-hant', 'zh-hans', 'en', 'ko', 'ja', 'fr', 'es', 'pt', 'ar']) {
        await page.goto(PAGE + path);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360, path);
        const [l, r] = await page.evaluate(() => { const b = document.querySelector('.sign').getBoundingClientRect(); return [b.left, innerWidth - b.right]; });
        assert.equal(l, r, path);
        assert.equal(await page.locator('.go').getAttribute('href').then(h => h.startsWith('/#go?lang=')), true);
        assert.equal(await page.locator('.langs a').count(), 8);
      }
      const p = await open(t, { state: { lang: 'fr-FR' } });
      await replan(p);
      await p.click('[data-field=planTour]');
      await p.click('#originRegions [data-region=EU]');
      const rows = await p.$$eval('#originBody [data-tour]', all => all.map(e => [e.dataset.tour, e.querySelector('b').textContent, ...[...e.querySelectorAll('small')].at(-1).innerText.match(/[\d\s\u202f]+km|\d+ lieux/g) || []]));
      assert.ok(rows.length > 30, `${rows.length}`);
      const fr = readFileSync(new URL('../fr.html', import.meta.url), 'utf8').replace(/&amp;/g, '&');
      for (const [id, name, ...facts] of rows) {
        const row = fr.split(`tour=${id}">`)[1].split('</li>')[0];
        assert.ok(row.startsWith(name), `${id}: ${name}`);
        for (const f of facts) assert.ok(row.replace(/\s/g, ' ').includes(f.trim().replace(/\s/g, ' ')), `${id}: ${f}`);
      }
    }),
    s.test('while the app loads its name and purpose stand on the page, in the visitor\u2019s language, and in all without scripts', async t => {
      const ctx = await browser.newContext({ locale: 'ko-KR' }), page = await ctx.newPage(), bare = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
      t.after(async () => { await ctx.close(); await bare.context().close(); });
      const early = HTML.slice(0, HTML.indexOf('<div id="app">')); // as far as a slow connection has come
      for (const x of [page, bare]) { await x.route(/^https?:/, r => r.request().url() === PAGE ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: early }) : r.abort()); await x.goto(PAGE); }
      assert.deepEqual(await page.$$eval('#intro p', all => all.filter(e => e.offsetHeight).map(e => e.lang)), ['ko']);
      assert.equal(await page.getAttribute('html', 'lang'), 'ko');
      assert.equal(await bare.locator('#intro p:visible').count(), 9);
      assert.equal(await bare.locator('#intro a').count(), 9);
    }),
    s.test('Google: China shifts on road maps only, Korea never, routes fade', async t => {
      const p = await open(t, { google: true });
      await useGoogle(p);
      const poly = () => p.evaluate(() => [...window.__g.polys].map(x => x.o.paths[0]));
      const near = (list, [lat, lon], tol) => list.some(c => Math.abs(c.lat - lat) < tol && Math.abs(c.lng - lon) < tol);
      const seoul = D.CITY_MICRO.seoul.zones[0].coords[0], shanghai = D.CITY_MICRO.shanghai.zones[0].coords[0];

      await fly(p, 'seoul');
      assert.ok(near(await poly(), seoul, 1e-9), 'Seoul must stay on WGS-84');
      await fly(p, 'shanghai');
      assert.ok(!near(await poly(), shanghai, 1e-3) && near(await poly(), shanghai, 1e-2), 'Shanghai must shift');
      await p.click('[data-base=satellite]');
      assert.ok(near(await poly(), shanghai, 1e-9), 'satellite must not shift');
      await p.click('[data-base=terrain]');
      assert.ok(!near(await poly(), shanghai, 1e-3), 'terrain must shift again');

      const opacity = () => p.evaluate(() => [...new Set([...window.__g.lines].filter(l => l.o.strokeColor && l.o.strokeColor !== '#ffffff').map(l => l.o.strokeOpacity))]);
      assert.deepEqual(await opacity(), [0.34]);
      await p.click('#overviewBtn');
      assert.deepEqual(await opacity(), [0.94]);
      assert.equal((await poly()).length, 0);
      await p.locator('#googleMap .pin.start').click();
      assert.match(await text(p, '#cardTitle'), /洛杉磯/);
    }),
    s.test('universities: hidden until switched on, then on the map, in search and in the trip', async t => {
      const p = await open(t, { state: { lang: 'en', started: true } });
      const pins = () => p.locator('#leafletMap .campus').count(), stops = () => text(p, '#figStops');
      assert.equal(await pins(), 0);
      await p.click('#tab-places');
      assert.equal(await p.locator('[data-type=campus]').count(), 0);
      await p.fill('#placeSearch', 'Stanford');
      assert.equal(await p.locator('#placeList [data-pick]').count(), 0);
      await p.click('#tab-prefs');
      assert.ok(!await p.isChecked('#uniQs') && !await p.isChecked('#uniUs'));
      await p.check('#uniQs');
      assert.equal(await pins(), 199, 'the QS 200 but Moscow: no route goes to Russia');
      await p.check('#uniUs');
      assert.equal(await pins(), 270);
      await p.click('#tab-places');
      const before = await stops();
      await p.locator('#placeList [data-open]', { hasText: 'Stanford University' }).click();
      assert.match(await text(p, '#card'), /QS World University Rankings 2027: no\. \d+/);
      assert.doesNotMatch(await text(p, '#card'), /Safety score/);
      await p.click('#card [data-card=toggle]');
      assert.equal(+await stops(), +before + 1);
      assert.match(await p.locator('#dayList').textContent(), /Stanford University/);
      await p.click('#tab-prefs');
      await p.uncheck('#uniQs');
      await p.uncheck('#uniUs');
      assert.equal(await pins(), 1, 'the one on the trip stays');
      await p.reload();
      await p.waitForSelector('.day', { state: 'attached' });
      assert.match(await p.locator('#dayList').textContent(), /Stanford University/);
    }),
    s.test('cruise ports: on the map, near the trip, with cruises, lines, emergency numbers and records that keep their limits', async t => {
      const p = await open(t, { state: { lang: 'en', started: true } });
      const pins = () => p.locator('#leafletMap :is(.dot.port, .pin.port)').count();
      assert.ok(await pins() >= 45);
      await p.locator('#dayList details.unis summary', { hasText: 'cruise ports' }).click();
      await p.click('#dayList [data-open=port_losangeles]');
      assert.match(await text(p, '#card'), /Typical cruises/);
      assert.doesNotMatch(await text(p, '#card'), /Safety score/);
      assert.ok(await p.locator('#card .cruises > li').count() >= 1);
      assert.equal(await p.locator('#card [data-card=toggle]').count(), 0, 'a port is a start or an end, never a stop on the way');
      assert.ok(await p.locator('#card details.more-lines [data-line]').count() >= 1, 'every other line opens from here too');
      await p.locator('#card .chips [data-line]').first().click();
      assert.ok(await p.locator('#card a[href^="tel:"]').count() >= 1);
      for (const k of ['vsp', 'cvssa', 'incidents', 'actions']) assert.equal(await p.locator(`#card details[data-section=${k}]`).count(), 1, k);
      assert.match(await text(p, '#card'), /not combined into one score/);
      assert.equal(await p.locator('#card .score').count(), 0, 'no red, yellow or green for a cruise line');
      await p.click('#card [data-card=back]');
      await p.click('#card [data-card=end]');
      await p.waitForFunction(() => JSON.parse(localStorage.sjrt01_state).end === 'port_losangeles');
      assert.equal(await p.locator('#dayList .stop [data-open]').last().getAttribute('data-open'), 'port_losangeles');
      await p.click('#tab-prefs');
      assert.ok(await p.isChecked('#cruise'));
      await p.uncheck('#cruise');
      assert.equal(await pins(), 1, 'the port the trip ends at stays');
      await p.check('#cruise');
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'cruise');
      assert.ok(await p.locator('#placeList [data-open^=port_]').count() >= 10);
      assert.equal(await p.locator('#placeList li:has([data-open^=port_]) [data-pick]').count(), 0);
      await p.click('#tab-trip');
      await p.click('#tripTools [data-tool=export]');
      assert.match(await p.inputValue('#exportText'), /Departure months: .*\n.*Typical cruises: /);
    }),
    s.test('Antarctica: its places and the ways there, on the list, the map and in search, and a voyage put into a trip', async t => {
      const p = await open(t, { state: { lang: 'zh-TW', started: true, origin: 'ushuaia', selected: ['ushuaia'], states: [] } }), title = () => text(p, '#card h2');
      const lines = () => p.$$eval('#leafletMap path', l => l.filter(x => x.getAttribute('stroke-dasharray') && +x.getAttribute('stroke-opacity') > 0 && x.getAttribute('stroke') !== '#ffffff').length);
      const names = () => p.$$eval('#leafletMap .lbl[data-way]', l => l.filter(x => x.offsetParent).map(x => x.dataset.way));
      const dots = () => p.$$eval('#leafletMap .dot.ice', l => l.filter(x => x.offsetParent).length);
      // Around Ushuaia all the ways are there; far from the ice none is.
      await p.waitForFunction(() => document.querySelectorAll('#leafletMap .lbl[data-way]').length === 9);
      assert.equal((await names()).length, 9);
      assert.match(await text(p, '#legend'), /南極洲的地點/);
      await p.click('#tab-places');
      await p.click('#regionTabs [data-group=AN]');
      assert.equal(await p.locator('#placeList [data-ice^=way]').count(), 9);
      assert.ok(await p.locator('#placeList [data-ice^=site]').count() >= 40);
      // The card of a way: its line alone is left, and all of it stands clear of the card.
      await p.click('#placeList [data-ice="way:peninsula"]');
      assert.match(await title(), /南極半島經典航線/);
      assert.match(await text(p, '#card .body'), /可能停的地方[\s\S]*不保證每個點都到[\s\S]*US\$9,200/);
      await p.waitForFunction(() => [...document.querySelectorAll('#leafletMap .lbl[data-way]')].filter(x => x.offsetParent).length === 1);
      assert.deepEqual(await names(), ['peninsula']);
      await p.waitForTimeout(700);
      const [edge, west] = await p.evaluate(() => [document.getElementById('card').getBoundingClientRect().right, Math.min(...[...document.querySelectorAll('#leafletMap path')].filter(x => x.getAttribute('stroke-dasharray') && +x.getAttribute('stroke-opacity') > 0).map(x => x.getBoundingClientRect().left))]);
      assert.ok(west > edge, `${west} is under the card, which ends at ${edge}`);
      const one = await lines();
      assert.ok(one >= 1 && await dots() >= 5);
      // From the way to a place, and to the page of rules.
      await p.locator('#card [data-ice^=site]', { hasText: '欺騙島捕鯨灣' }).click();
      assert.match(await title(), /欺騙島捕鯨灣 Whalers Bay/);
      assert.match(await text(p, '#card .body'), /看得到什麼[\s\S]*這裡的規定[\s\S]*不能開車到/);
      await p.click('#card footer [data-ice=guide]');
      for (const x of await p.$$('#card details:not([open]) > summary')) await x.click();
      const rules = await text(p, '#card .body');
      assert.match(rules, /誰要申請許可[\s\S]*5 公尺[\s\S]*緊急求助/);
      assert.ok(await p.locator('#card [data-section=iceR_rescue] a[href^="tel:+"]').count() >= 4);
      await p.click('#card [data-card=close]');
      await p.waitForFunction(() => [...document.querySelectorAll('#leafletMap .lbl[data-way]')].every(x => !x.hidden));
      assert.ok(await lines() > one);
      // The South Pole is off the map, and its card says so instead of offering to show it.
      await p.click('#placeList [data-ice="site:southpole"]');
      assert.match(await text(p, '#card .body'), /南緯 85 度/);
      assert.equal(await p.locator('#card footer [data-ice-map]').count(), 0);
      await p.click('#card [data-card=close]');
      // Search, also under another usual name and in English.
      for (const [q, want] of [['迪塞普申', 'site:whalersbay'], ['whalers bay', 'site:whalersbay'], ['南極洲', 'guide']]) {
        await p.fill('#placeSearch', q);
        await p.waitForSelector(`#placeList [data-ice="${want}"]`);
      }
      // Into the trip: the ship leaves from Ushuaia, by the line of that way.
      await p.fill('#placeSearch', '');
      await p.click('#regionTabs [data-group=AN]');
      await p.click('#placeList [data-ice="way:southgeorgia"]');
      await p.click('#card [data-card=voyage]');
      await p.waitForSelector('#dayList [data-ship]');
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).voyage.port), 'port_ushuaia');
      assert.ok(+await p.textContent('#figDays') >= 18);
      await p.click('#card [data-card=close]');
      await p.waitForFunction(() => [...document.querySelectorAll('#leafletMap .lbl[data-way]')].every(x => x.hidden)); // the trip has a line of its own
      // Away from the south there is no trace of it.
      await fly(p, 'tokyo');
      await p.waitForTimeout(500);
      assert.equal(await p.locator('#leafletMap .lbl[data-way]').count(), 0);
      assert.doesNotMatch(await text(p, '#legend'), /南極洲的地點/);
      // The window for a new trip has it too, on a phone as well.
      const q = await open(t, { phone: true, state: { lang: 'en' } });
      await q.evaluate(() => document.querySelector('[data-tool=plan]').click());
      await q.click('[data-again]');
      await q.click('#planTour');
      await q.click('#originRegions [data-region=AN]');
      assert.equal(await q.locator('#originBody [data-ice^=way]').count(), 9);
      await q.click('#originBody [data-ice="way:rosssea"]');
      assert.match(await text(q, '#card h2'), /Ross Sea/);
      await q.click('#card [data-ice-map="way:rosssea"]');
      assert.equal(await q.isVisible('#card'), false, 'the map, not the card, is what was asked for');
      // Google's map draws the same, and hides the same.
      const g = await open(t, { google: true, state: { lang: 'en', started: true, origin: 'ushuaia', selected: ['ushuaia'], states: [] } });
      await useGoogle(g);
      const seen = () => g.evaluate(() => [...window.__g.lines].filter(l => l.o.icons && l.o.visible !== false).length), all = await seen();
      await g.click('#tab-places');
      await g.click('#regionTabs [data-group=AN]');
      await g.click('#placeList [data-ice="way:overflight"]');
      await g.waitForTimeout(300);
      const few = await seen();
      assert.ok(few >= 1 && few < all, `${few} of ${all}`);
      await g.click('#card [data-card=close]');
      assert.equal(await seen(), 0, 'the map now looks at Australia');
    }),
    s.test('a cruise in the trip: added from its port, its nights in one block, a dashed line, and kept by links and recent routes', async t => {
      const p = await open(t, { state: { lang: 'en', started: true, origin: 'la', selected: ['la', 'sd'] } });
      const days = async () => +await p.textContent('#figDays'), saved = () => p.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      const before = await days();
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'Long Beach');
      await p.locator('#placeList [data-open=port_longbeach]').first().click();
      await p.locator('#card [data-card=voyage]').first().click();
      await p.waitForSelector('#dayList [data-ship]');
      assert.match(await p.locator('#toast').textContent(), /3 nights on board/);
      assert.match(await text(p, '#card .cruises li.mine'), /In your trip/);
      // the nights are one block of days; the morning after, the drive goes on from the port
      const block = await text(p, '#dayList .day:has([data-ship])');
      assert.match(block, /^Days 1–3/);
      assert.match(block, /Possible calls \(they vary by line and sailing\)/);
      assert.match(block, /not the course the ship sails/);
      assert.equal(await days(), before + 3);
      assert.match(await text(p, '#dayList .day:has([data-ship]) + .day'), /^Day 4[\s\S]*You leave after getting off in the morning/);
      assert.match(await text(p, '#figDistance'), /3 nights on board/);
      assert.equal(await p.locator('#tripTools [data-dir], #tripTools [data-tool=swap]').count(), 0, 'no other way round for a trip with a cruise');
      // the map: a dashed line through the calls, named by its nights
      assert.ok(await p.locator('#leafletMap path[stroke-dasharray]').count() >= 2);
      assert.equal(await p.locator('#leafletMap .lbl.day', { hasText: 'Cruise · 3 nights' }).count(), 1);
      assert.match(await text(p, '#legend'), /Cruise \(sketch\)/);
      await p.selectOption('#dayList [data-voyage-nights]', '4');
      assert.equal(await days(), before + 4);
      assert.equal((await saved()).voyage.nights, 4);
      // the text to take along, and the link to share
      await p.click('#tripTools [data-tool=export]');
      const out = await p.inputValue('#exportText');
      assert.match(out, /Cruise: .*\(4 nights on board\)/);
      assert.match(out, /On board \(night 2\)/);
      assert.match(out, /the cruise fare and port parking/);
      assert.match(new URLSearchParams(out.match(/#trip\?(\S+)/)[1]).get('cruise'), /^port_longbeach~4~/);
      await p.click('#exportDialog [data-close]');
      await p.reload();
      await p.waitForSelector('#dayList [data-ship]');
      assert.equal(await days(), before + 4, 'kept on this device');
      await p.click('#resetBtn');
      assert.equal(await p.locator('#dayList [data-ship]').count(), 0);
      await p.selectOption('#recentSelect', { index: 1 });
      await p.waitForSelector('#dayList [data-ship]');
      await p.click('#dayList [data-voyage=remove]');
      assert.equal(await p.locator('#dayList [data-ship]').count(), 0);
      assert.equal(await days(), before);
      // a one-way cruise with no trip yet: from the city by the port to the one where the ship comes in
      await p.evaluate(() => { localStorage.sjrt01_state = JSON.stringify({ lang: 'en', started: true, hello: true }); });
      await p.reload();
      await p.waitForSelector('#dayList > *', { state: 'attached' });
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'Canada Place');
      await p.locator('#placeList [data-open=port_vancouver]').first().click();
      await p.locator('#card .cruises li', { hasText: 'One way: ends at' }).locator('[data-card=voyage]').first().click();
      await p.waitForSelector('#dayList [data-ship]');
      const now = await saved();
      assert.equal(now.voyage.port, 'port_vancouver');
      assert.equal(now.origin, 'vancouver');
      assert.equal(now.end, 'kenaifjords');
      assert.match(await text(p, '#dayList .day:has([data-ship])'), /The car cannot sail with you/);
    }),
    s.test('city sights: found by name, listed in the city and marked on the map', async t => {
      const p = await open(t, { state: { lang: 'en', started: true } });
      await p.click('#tab-places');
      await p.fill('#placeSearch', 'bay aquarium');
      await p.locator('[data-see]', { hasText: 'Monterey Bay Aquarium' }).click();
      assert.match(await text(p, '#cardTitle'), /^Monterey Bay Aquarium$/);
      await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent >= 10 && document.querySelectorAll('#leafletMap .spot.sight').length);
      assert.ok(await p.locator('#leafletMap .spot.sight').count() >= 3);
      await p.click('#card [data-card=back]');
      assert.ok(await p.locator('#card [data-sight]').count() >= 8);
      await p.locator('#card [data-section=sights] summary').click();
      await p.locator('#card [data-section=sights] [data-sight]').first().click();
      assert.match(await text(p, '#card'), /City sight in Monterey/);
    }),
    s.test('a sight or a quarter of a city can be the start, a stop or the end, from every place where stops are chosen', async t => {
      const p = await open(t, { state: { lang: 'zh-TW', origin: '', selected: [] } }), kept = () => p.evaluate(() => { const x = JSON.parse(localStorage.sjrt01_state); return [x.origin, x.selected, x.end]; });
      // choosing a start: region, prefecture, city, and the places inside it
      await p.click('#originBtn');
      await p.click('[data-region=EA]');
      await p.locator('#originBody [data-area]', { hasText: '關東' }).click();
      assert.match(await text(p, '#originBody [data-into=tokyo]'), /^裡面 \d+ 處$/);
      await p.click('#originBody [data-into=tokyo]');
      assert.equal(await text(p, '#originTitle'), '東京');
      assert.equal(await p.locator('#originBody [data-origin=tokyo]').count(), 1, 'the city as a whole');
      assert.ok(await p.locator('#originBody [data-origin^="tokyo~z"]').count() >= 3 && await p.locator('#originBody [data-origin^="tokyo~"]').count() >= 25);
      const [left, right] = await p.evaluate(() => { const box = document.getElementById('originDialog').getBoundingClientRect(), r = document.querySelector('#originBody [data-origin^="tokyo~z"]').getBoundingClientRect(); return [r.left - box.left, box.right - r.right]; });
      assert.ok(Math.abs(left - right) < 1.5 || right - left < 16, `margins ${left} ${right}`);
      await p.click('#originBack');
      assert.equal(await p.locator('#originBody [data-into=tokyo]').count(), 1);
      await p.fill('#originSearch', '淺草');
      await p.locator('#originBody [data-origin^="tokyo~z"]', { hasText: '淺草' }).click();
      const [start] = await kept();
      assert.match(start, /^tokyo~z\w+$/);
      assert.match(await text(p, '#originName'), /淺草.*（東京）/);
      // a stop from the list of places, an end from a quarter on the card of the city
      await p.click('#tab-places');
      await p.fill('#placeSearch', '東京國立博物館');
      await p.locator('#placeList [data-pick^="tokyo~"]').first().click();
      assert.deepEqual((await kept())[1], [start, 'tokyo~att_tyo_tnm']);
      await p.locator('#placeList [data-see^="tokyo~"]').first().click();
      assert.equal(await text(p, '#card [data-card=toggle]'), '從行程移除');
      await p.click('#card [data-card=back]');
      assert.match(await text(p, '#cardTitle'), /^東京/);
      await p.locator('#card .zones button', { hasText: '銀座' }).click();
      assert.match(await text(p, '#card'), /東京的區域[\s\S]*97[\s\S]*這一區裡的景點/);
      await p.click('#card [data-card=end]');
      await p.waitForFunction(() => /^tokyo~z/.test(JSON.parse(localStorage.sjrt01_state).end));
      await p.click('#tab-trip');
      const days = await text(p, '#dayList');
      assert.match(days, /淺草[\s\S]*市區內開車（估算）[\s\S]*\d(\.\d)? 公里[\s\S]*\d+ 分鐘[\s\S]*東京國立博物館[\s\S]*銀座/);
      assert.equal(await p.locator('#leafletMap .pin.inner').count(), 3);
      await p.click('#overviewBtn');
      await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent >= 11); // a trip inside a city is looked at from close by
      // the small window of a quarter on the map leads to its card
      await p.click('#card .close, #card [data-card=close]').catch(() => {});
      await p.locator('#leafletMap .leaflet-zones-pane path').first().click({ position: { x: 15, y: 15 } });
      await p.locator('.leaflet-popup [data-inside]').click();
      await p.waitForFunction(() => !document.querySelector('.leaflet-popup'));
      assert.match(await text(p, '#card'), /的區域/);
      // a point on the map: the stops close to it, and the places inside the city
      await p.click('[data-card=close]');
      await p.click('#originBtn');
      await p.click('#originBody [data-from=map]');
      const pin = await p.locator('#leafletMap .pin.inner').first().boundingBox();
      await p.mouse.click(pin.x + 60, pin.y + 50);
      await p.waitForSelector('#pickPlace [data-origin^="tokyo~"]');
      assert.ok(await p.locator('#pickPlace [data-origin^="tokyo~"]').count() <= 3);
      assert.match(await text(p, '#pickPlace'), /這附近的景點與區域[\s\S]*直線/);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#pickPlace', { state: 'hidden' });
      await p.locator('#dayList [data-open^="tokyo~"]').first().click();
      // the whole city instead of the place in it
      await p.click('#card [data-card=back]');
      await p.click('#card [data-card=origin]');
      const [origin, selected] = await kept();
      assert.equal(origin, 'tokyo');
      assert.ok(!selected.includes(start), 'the start before it does not stay as a stop');
    }),
    s.test('a link to a trip with places inside cities: opened as it was, and what is no longer known gives way to its city', async t => {
      const p = await open(t, { state: null, phone: true, hash: '#trip?o=tokyo~att_tyo_tnm&s=tokyo~att_tyo_tnm.nikko.kyoto~gone&e=yokohama&planned=true&stays=tokyo~att_tyo_tnm-1' });
      await p.waitForFunction(() => { const x = JSON.parse(localStorage.sjrt01_state || '{}'); return x.selected?.includes('kyoto'); });
      const x = await p.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      assert.deepEqual([x.origin, x.end, x.selected.toSorted(), x.stays], ['tokyo~att_tyo_tnm', 'yokohama', ['kyoto', 'nikko', 'tokyo~att_tyo_tnm'], { 'tokyo~att_tyo_tnm': 1 }]);
      assert.match(await text(p, '#originName'), /Tokyo National Museum/);
      // and still there after the page is opened again
      await p.reload();
      await p.waitForFunction(() => /National Museum/.test(document.getElementById('originName').textContent));
      assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).selected.toSorted()), ['kyoto', 'nikko', 'tokyo~att_tyo_tnm']);
    }),
    s.test('light or dark and the colour of the sign: chosen in the preferences, kept, and never on the map', async t => {
      const p = await open(t, { state: { lang: 'zh-TW' } }), root = () => p.evaluate(() => { const s = getComputedStyle(document.documentElement); return { look: s.colorScheme, bg: getComputedStyle(document.body).backgroundColor, arrow: getComputedStyle(document.querySelector('#currency')).backgroundImage, sign: getComputedStyle(document.querySelector('.sign')).backgroundColor, logo: s.getPropertyValue('--logo') }; });
      const map = () => p.evaluate(() => ['.pin.start', '.pin:not(.start)', '.spot.sight'].map(q => { const e = document.querySelector(`#leafletMap ${q}`); return e && getComputedStyle(e, q.startsWith('.spot') ? '::before' : null).backgroundColor; }));
      const LIGHT = 'rgb(255, 255, 255)', DARK = 'rgb(20, 23, 28)', BLUE = 'rgb(23, 63, 138)';
      await p.click('#tab-prefs');
      const first = await root(), marks = await map();
      assert.equal(first.bg, LIGHT);
      assert.equal(first.sign, BLUE);
      assert.ok(marks[0] === BLUE && marks[1] === BLUE);
      assert.equal(await p.getAttribute('#look [data-look=""]', 'aria-pressed'), 'true');
      // as the device says, until one is chosen
      await p.emulateMedia({ colorScheme: 'dark' });
      const night = await root();
      assert.ok(night.bg === DARK && night.arrow !== first.arrow);
      await p.click('#look [data-look=light]');
      assert.deepEqual(await root(), { ...first, look: 'light' }, 'light on a dark device, with the arrows that go with it');
      await p.emulateMedia({ colorScheme: 'light' });
      await p.click('#look [data-look=dark]');
      assert.deepEqual(await root(), { ...night, look: 'dark' });
      for (const [hue, sign] of [['lake', 'rgb(12, 86, 99)'], ['stone', 'rgb(44, 51, 61)']]) {
        await p.click(`#hue [data-hue=${hue}]`);
        assert.equal(await p.getAttribute(`#hue [data-hue=${hue}]`, 'aria-pressed'), 'true');
        const now = await root();
        assert.equal(now.sign, sign);
        assert.ok(now.logo !== first.logo && now.logo.includes(hue === 'lake' ? '%230c5663' : '%232c333d'), 'the bow tie goes with the sign');
        assert.deepEqual(await map(), marks, 'what is on the map keeps its colour');
        // what is written on a colour can be read, light and dark
        for (const look of ['light', 'dark']) {
          await p.click(`#look [data-look=${look}]`);
          const low = await p.evaluate(() => {
            const probe = document.body.appendChild(document.createElement('i')), rgb = c => { probe.style.color = `var(${c})`; return getComputedStyle(probe).color.match(/[\d.]+/g).slice(0, 3).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); };
            const light = c => { const [r, g, b] = rgb(c); return .2126 * r + .7152 * g + .0722 * b; }, all = [['--act', '--bg'], ['--act', '--sunk'], ['--act', '--tint'], ['--act-ink', '--act'], ['--sign-soft', '--sign']];
            const out = all.map(([a, b]) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return [a, b, (x + .05) / (y + .05)]; }).filter(x => x[2] < 4.5);
            probe.remove();
            return out;
          });
          assert.deepEqual(low, [], `${hue} ${look}`);
        }
      }
      // the next visit begins with them, before the app has come; a new trip and a reset leave them
      await p.click('#resetBtn');
      await p.reload();
      assert.deepEqual(await p.evaluate(() => ({ ...document.documentElement.dataset })).then(d => [d.look, d.hue]), ['dark', 'stone']);
      await p.waitForSelector('#dayList > *', { state: 'attached' });
      assert.equal((await root()).bg, DARK);
      await p.click('#tab-prefs');
      await p.click('#look [data-look=""]');
      await p.click('#hue [data-hue=""]');
      assert.deepEqual(await root(), first);
    }),
    s.test('search: one box finds routes, regions, places, sights, entrances and campgrounds, each in its group', async t => {
      const p = await open(t, { state: { selected: [], origin: '' } });
      const find = async q => { await p.fill('#findBox', q); await p.waitForFunction(() => !document.querySelector('#findBody [data-days]') && !/載入中/.test(document.querySelector('#findBody').innerText)); return p.$$eval('#findBody section', all => Object.fromEntries(all.map(g => [g.dataset.group, [...g.querySelectorAll('li button')].map(b => b.innerText.replace(/\n+/g, '｜'))]))); };
      await p.click('#findBtn');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'findBox', 'ready to type');
      const arch = await find('拱門');
      assert.deepEqual(Object.keys(arch).slice(0, 4), ['stop', 'tour', 'sight', 'gate']);
      assert.match(arch.tour[0], /五大國家公園｜經過拱門國家公園.*約 \d+ 天/);
      assert.match(arch.stop[0], /^拱門國家公園｜美國 猶他州/);
      assert.ok(arch.sight.some(x => /^精緻拱門.*｜拱門國家公園$/.test(x)) && /^拱門入口/.test(arch.gate[0]), 'the sights and entrances say where they are');
      // what bears the name stands before the routes that pass it, and a route before what is only like it
      for (const [typed, first] of [['巨石陣', 'stop'], ['以弗所', 'stop'], ['京都', 'stop'], ['冰島', 'region'], ['五大國家公園', 'tour']]) assert.equal(Object.keys(await find(typed))[0], first, typed);
      const iceland = await find('冰島');
      assert.match(iceland.region[0], /^冰島｜\d+ 站$/);
      assert.ok(!iceland.text, 'a country found by name needs no search of the cards');
      assert.match((await find('老忠實')).sight[0], /黃石/);
      assert.ok((await find('營地')).camp.length >= 3);
      assert.match((await find('南極')).ice[0], /南極洲怎麼去/);
      // names with or without a space, a hyphen or an accent, and the mainland's
      for (const [typed, name] of [['台北101', /台北 ?101/], ['sensoji', /淺草寺/], ['mont saint michel', /聖米歇爾山/], ['sagrada familia', /聖家/], ['佛罗伦萨', /佛羅倫斯/]]) assert.match(JSON.stringify(await find(typed)), name, typed);
      // a sight without a pin is found on the card that tells about it
      assert.match((await find('達文西')).text[0], /^米蘭.*｜.*達文西/);
      assert.match((await find('天安門')).sight[0], /天安門廣場.*北京/, 'a quarter by its name');
      assert.ok(p.data.length > 25 && !p.data.some(f => f.includes('-en')), 'none of this needs the English texts');
      // too much is cut short, and shown when asked for
      const japan = await find('日本'), more = p.locator('#findBody [data-more=stop]');
      assert.equal(japan.stop.length, 5);
      await more.click();
      assert.ok(await p.locator('#findBody [data-group=stop] li').count() > 30);
      await find('qqqq');
      assert.match(await text(p, '#findBody'), /找不到|沒有/);
      // the first press on × empties the box, the second puts it away
      await p.click('#findClear');
      assert.equal(await p.inputValue('#findBox'), '');
      assert.equal(await p.locator('#findBody [data-city]').count(), 363);
      await p.click('#findClear');
      assert.equal(await p.locator('#findDialog').isVisible(), false);
    }),
    s.test('search: a result opens what it names', async t => {
      const p = await open(t, { state: { selected: [], origin: '' } });
      const go = async (q, group, name) => { await p.click('#findBtn'); await p.fill('#findBox', q); await p.locator(`#findBody [data-group=${group}] li button`, name && { hasText: name }).first().click(); assert.equal(await p.locator('#findDialog').isVisible(), false, q); };
      const popup = name => p.waitForFunction(n => document.querySelector('.leaflet-popup')?.innerText.includes(n), name);
      await go('大峽谷', 'stop', '大峽谷');
      assert.match(await text(p, '#cardTitle'), /^大峽谷/);
      await go('精緻拱門', 'sight', 'Delicate Arch');
      await popup('精緻拱門');
      assert.equal(await p.locator('#card').isVisible(), false, 'the card before makes room');
      assert.ok(await p.evaluate(() => +document.getElementById('zoomLevel').textContent >= 10));
      await go('拱門入口', 'gate');
      await popup('拱門入口');
      assert.equal(await p.locator('#leafletMap .spot.camp').count(), 0);
      await go('Boulder Beach', 'camp');
      await popup('Boulder Beach');
      assert.ok(await p.locator('#leafletMap .spot.camp').count() > 0, 'a campground switches the campgrounds on');
      await go('達文西', 'text');
      assert.match(await text(p, '#cardTitle'), /^米蘭/);
      await go('倫敦塔', 'sight', '倫敦塔 ');
      assert.match(await text(p, '#cardTitle'), /倫敦塔/);
      // a university is off the map until it is looked for, and off it again after the next search
      const campus = () => p.locator('#leafletMap .dot.campus').count();
      assert.equal(await campus(), 0);
      await go('哈佛大學', 'stop');
      assert.match(await text(p, '#cardTitle'), /^哈佛大學/);
      await p.waitForFunction(() => document.querySelectorAll('#leafletMap .dot.campus').length === 1);
      await go('波士頓', 'stop', '波士頓');
      await p.waitForFunction(() => !document.querySelector('#leafletMap .dot.campus'));
      // a region is shown whole
      await go('冰島', 'region');
      await p.waitForFunction(() => +document.getElementById('zoomLevel').textContent < 8);
      await p.waitForTimeout(300);
      assert.equal(await p.locator('#card').isVisible(), false);
      assert.ok(await p.evaluate(() => { const r = document.querySelector('#leafletMap [data-stop=reykjavik]')?.getBoundingClientRect(); return r && r.left > 0 && r.right < innerWidth && r.top > 0 && r.bottom < innerHeight; }), 'its stops are in sight');
      // a route waits in the planner, and the trip on the map stays until it is used
      await go('北海道環島', 'tour');
      assert.match(await text(p, '#planDialog'), /北海道環島[\s\S]*札幌/);
      assert.equal(await p.evaluate(() => document.querySelector('#figStops').textContent), '0');
      await p.click('#planApply');
      assert.ok(+await text(p, '#figStops') >= 5);
    }),
    s.test('search: every other name in the list leads somewhere, in Chinese and in English', async t => {
      const typed = readFileSync(new URL('../data/find_words.txt', import.meta.url), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split(' = ')).filter(([, used]) => !/^(mt|mount|st|saint)$/.test(used)).flatMap(([a, used]) => [...a.split(', '), used]);
      assert.ok(typed.length > 100);
      for (const lang of ['zh-TW', 'en']) {
        const p = await open(t, { state: { lang, selected: [], origin: '' } });
        await p.click('#findBtn');
        await p.fill('#findBox', lang === 'en' ? 'chopin' : '達文西');
        await p.waitForSelector('#findBody [data-group=text]'); // the cards have been read
        const lost = await p.evaluate(all => all.filter(q => { const box = document.querySelector('#findBox'); box.value = q; box.dispatchEvent(new Event('input')); return !document.querySelector('#findBody li'); }), typed.filter(q => lang !== 'en' || !/[\u3400-\u9fff]/.test(q)));
        assert.deepEqual(lost, [], lang);
      }
    }),
    s.test('search: from the keyboard, and on a phone where its button was, in nine languages', async t => {
      const p = await open(t, { state: { selected: [], origin: '' } });
      await p.focus('#findBtn');
      await p.keyboard.press('Enter');
      await p.fill('#findBox', '大峽谷');
      await p.keyboard.press('ArrowDown');
      await p.keyboard.press('ArrowDown');
      assert.equal(await p.evaluate(() => document.activeElement.dataset.hit), '1');
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'findBtn', 'the focus goes back');
      await p.keyboard.press('Enter');
      await p.fill('#findBox', '拱門國家公園');
      await p.locator('#findBody [data-group=stop]').waitFor();
      await p.keyboard.press('Enter');
      assert.equal(await p.evaluate(() => document.activeElement.dataset.hit), '0', 'Enter goes to the first find, so that a phone puts its keyboard away');
      const first = (await text(p, '#findBody li b')).trim();
      await p.keyboard.press('Enter');
      await p.waitForSelector('#card:not([hidden])');
      assert.match(first, /^拱門國家公園/, 'what bears the very name comes first');
      assert.ok((await text(p, '#cardTitle')).includes(first));

      const m = await open(t, { phone: true });
      await m.setViewportSize({ width: 360, height: 640 });
      for (const lang of await m.$$eval('#langSelect option', all => all.map(e => e.value))) {
        await m.selectOption('#langSelect', lang);
        const bar = await m.locator('#findBtn').boundingBox();
        await m.tap('#findBtn');
        await m.fill('#findBox', 'grand canyon');
        await m.waitForSelector('#findBody section');
        const at = await m.evaluate(() => {
          const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom].map(Math.round); };
          const body = document.querySelector('#findBody'), row = body.querySelector('li button');
          return { bar: box(document.querySelector('.find-bar')), body: box(body), row: box(row), wide: body.scrollWidth - body.clientWidth, cut: [...body.querySelectorAll('b, small, h3')].filter(e => e.scrollWidth > e.clientWidth + 1).length };
        });
        assert.ok(Math.abs(at.bar[2] - bar.y) <= 1 && at.bar[0] === 360 - at.bar[1] && at.body[0] === at.bar[0] && at.body[1] === at.bar[1], `${lang}: where the button was, as far from the left as from the right ${JSON.stringify([at, bar])}`);
        assert.ok(at.row[0] - at.body[0] === at.body[1] - at.row[1] && at.body[3] <= 640 && !at.wide && !at.cut, `${lang} ${JSON.stringify(at)}`);
        await m.tap('#findClear');
        await m.tap('#findClear');
      }
    }),
    s.test('on a phone the pin of an open card stands between the buttons and the card, on both maps', async t => {
      for (const [width, height] of [[390, 760], [360, 640], [760, 390]]) {
        const p = await open(t, { phone: true, state: { origin: '', selected: [], started: true } });
        await p.setViewportSize({ width, height });
        const stands = async (sel, why) => {
          const at = () => p.evaluate(q => { const box = x => document.querySelector(x)?.getBoundingClientRect(), r = box(q); return [box('.map-top').bottom, r?.top, r?.bottom, box('#card').top, r && (r.left + r.right) / 2].map(Math.round); }, sel);
          await p.waitForFunction(([q, w]) => { const r = document.querySelector(q)?.getBoundingClientRect(), c = document.querySelector('#card').getBoundingClientRect(); return r && c.height && r.top >= document.querySelector('.map-top').getBoundingClientRect().bottom - 1 && r.bottom <= c.top && Math.abs((r.left + r.right) / 2 - w / 2) < 3; }, [sel, width])
            .catch(async () => assert.fail(`${why} ${width} x ${height}: ${await at()}`));
        };
        const find = async (q, group, name) => {
          await p.tap('#findBtn');
          await p.fill('#findBox', q);
          await p.locator(`#findBody [data-group=${group}] li button`, { hasText: name }).first().tap();
        };
        await find('巨石陣', 'stop', '巨石陣');
        await stands('#leafletMap .dot[data-stop=stonehenge]', 'a stop that was looked for');
        const rest = () => p.evaluate(async () => { const y = () => document.querySelector('#leafletMap .dot[data-stop=stonehenge]').getBoundingClientRect().top; for (let was = NaN; was !== y();) { was = y(); await new Promise(ok => setTimeout(ok, 250)); } return y(); }), seen = await rest(); // the flight is over
        await p.tap('#card .x');
        await p.locator('#leafletMap .dot[data-stop=stonehenge]').tap();
        await p.waitForSelector('#card:not([hidden])');
        assert.equal(await rest(), seen, 'the map stays when the card leaves the pin free');
        await find('倫敦塔', 'sight', '倫敦塔 ');
        await p.waitForFunction(() => {
          const bar = document.querySelector('.map-top').getBoundingClientRect().bottom, card = document.querySelector('#card').getBoundingClientRect();
          return card.height && [...document.querySelectorAll('#leafletMap .spot.sight')].some(e => { const r = e.getBoundingClientRect(); return e.nextSibling?.textContent.includes('倫敦塔') && r.top >= bar - 1 && r.bottom <= card.top && Math.abs((r.left + r.right) / 2 - innerWidth / 2) < 3; });
        }).catch(() => assert.fail(`a sight ${width} x ${height}`));
        if (height < 600) continue;
        // a pin far down on the map: its own card would lie on it
        await p.tap('#card .x');
        await p.tap('#resetBtn');
        await p.waitForTimeout(600);
        const low = await p.evaluate(() => { const end = document.querySelector('#stage').getBoundingClientRect().bottom - 90, top = innerHeight * .4; return [...document.querySelectorAll('#leafletMap .dot[data-stop]')].find(e => { const r = e.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; return r.width && x > 40 && x < innerWidth - 60 && y > top && y < end && document.elementFromPoint(x, y) === e; })?.dataset.stop; });
        assert.ok(low, 'a dot in the lower half');
        await p.locator(`#leafletMap .dot[data-stop=${low}]`).tap();
        await stands(`#leafletMap .dot[data-stop=${low}]`, `a pin that was pressed (${low})`);
      }
      const g = await open(t, { google: true, phone: true, state: { origin: '', selected: [] } });
      await g.tap('#layersBtn');
      await useGoogle(g);
      await g.tap('#findBtn');
      await g.fill('#findBox', '巨石陣');
      await g.locator('#findBody [data-group=stop] li button').first().tap();
      await g.waitForSelector('#card:not([hidden])');
      const y = await g.evaluate(() => { const map = __g.maps.at(-1), c = map.getCenter(), flat = lat => 128 - 128 * Math.atanh(Math.sin(lat * Math.PI / 180)) / Math.PI, box = q => document.querySelector(q).getBoundingClientRect(); return [box('.map-top').bottom, box('#stage').height / 2 + (flat(51.18316) - flat(c.lat())) * 2 ** map.getZoom(), box('#card').top]; });
      assert.ok(y[0] + 11 <= y[1] && y[1] + 11 <= y[2], `Google ${y.map(Math.round)}`);
    }),
    s.test('the ferry or flight of an open card is drawn from end to end, clear of the card, on both maps', async t => {
      const PURPLE = '#7c3aed', empty = { origin: '', selected: [], started: true };
      const pick = async (p, list, q) => {
        await p.evaluate(id => document.getElementById(id).click(), list);
        await p.fill('#originSearch', q);
        const row = p.locator('#originBody :is([data-ferry], [data-flight])').first();
        await p.waitForFunction(() => document.querySelectorAll('#originBody :is([data-ferry], [data-flight])').length < 40);
        await row.click();
        await p.waitForSelector('#card:not([hidden])');
      };
      // Both ends are where nothing covers them, with their names, and the dashes between.
      const drawn = (p, why, phone, count = 1) => p.waitForFunction(([color, phone, count]) => {
        const box = e => e.getBoundingClientRect(), card = box(document.querySelector('#card')), bar = box(document.querySelector('.map-top')).bottom, stage = box(document.querySelector('#stage'));
        const free = r => r.top >= bar && (phone ? r.bottom <= card.top && r.left >= 0 && r.right <= innerWidth : r.left >= card.right && r.right <= stage.right && r.bottom <= stage.bottom);
        const dots = [...document.querySelectorAll('#leafletMap .dot.quay')], lines = [...document.querySelectorAll('#leafletMap .leaflet-overlay-pane path')].filter(e => e.getAttribute('stroke') === color && e.getAttribute('stroke-dasharray'));
        return dots.length === 2 && lines.length === count && dots.every(e => free(box(e)) && e.nextSibling.textContent && !e.nextSibling.classList.contains('off') && free(box(e.nextSibling)));
      }, [PURPLE, phone, count]).catch(() => assert.fail(why));
      const gone = async p => {
        await p.locator('#card .x').click();
        assert.equal(await p.locator('#leafletMap .dot.quay').count(), 0);
        assert.equal(await p.locator(`#leafletMap path[stroke="${PURPLE}"]`).count(), 0);
      };
      for (const [width, height] of [[390, 760], [360, 640]]) {
        const p = await open(t, { phone: true, state: empty });
        await p.setViewportSize({ width, height });
        await pick(p, 'ferryBtn', 'Lewes');
        await drawn(p, `a ferry on ${width} x ${height}`, true);
        await gone(p);
        await pick(p, 'hopBtn', 'HNL');
        await drawn(p, `a flight on ${width} x ${height}`, true);
        // back on the card of the stop its pin is in sight
        const stop = await p.evaluate(() => document.querySelector('#card').dataset.key.split('/')[0]);
        await p.locator('#card [data-card=back]').tap();
        assert.equal(await p.locator('#leafletMap .dot.quay').count(), 0);
        await p.waitForFunction(id => { const r = document.querySelector(`#leafletMap .dot[data-stop=${id}]`)?.getBoundingClientRect(); return r && r.top >= document.querySelector('.map-top').getBoundingClientRect().bottom - 1 && r.bottom <= document.querySelector('#card').getBoundingClientRect().top; }, stop);
      }
      const w = await open(t, { state: empty });
      await pick(w, 'ferryBtn', 'Bellagio');
      await drawn(w, 'a short ferry beside the card', false);
      assert.ok(await w.evaluate(() => { const [a, b] = [...document.querySelectorAll('.dot.quay')].map(e => e.getBoundingClientRect()); return Math.hypot(a.x - b.x, a.y - b.y) > 80; }), 'near enough to see a crossing of two miles');
      await gone(w);
      // a trip that takes the ferry has its line there already
      const trip = await open(t, { state: { origin: 'valletta', end: 'athens', selected: ['valletta', 'athens'], states: [] } });
      const before = await trip.locator('#leafletMap .leaflet-overlay-pane path').count();
      await trip.locator('#dayList .leg.way [data-hop]').first().click();
      await trip.waitForFunction(() => document.querySelectorAll('#leafletMap .dot.quay').length === 2);
      assert.equal(await trip.locator('#leafletMap .leaflet-overlay-pane path').count(), before);
      const g = await open(t, { google: true, state: empty });
      await useGoogle(g);
      const dashes = () => g.evaluate(color => [...__g.lines].filter(l => l.o.icons?.[0].icon.strokeColor === color).length, PURPLE), others = await dashes(); // the voyages to Antarctica, not on the map now
      await pick(g, 'ferryBtn', 'Lewes');
      assert.deepEqual([await dashes(), await g.locator('#googleMap .dot.quay').count()], [others + 1, 2]);
      await g.locator('#card .x').click();
      assert.deepEqual([await dashes(), await g.locator('#googleMap .dot.quay').count()], [others, 0]);
    }),
    s.test('search: on Google a sight is flown to and tells what it knows', async t => {
      const p = await open(t, { google: true, state: { selected: [], origin: '' } });
      await useGoogle(p);
      await p.click('#findBtn');
      await p.fill('#findBox', '精緻拱門');
      await p.locator('#findBody [data-group=sight] li button', { hasText: 'Delicate Arch' }).first().click();
      await p.waitForFunction(() => /精緻拱門/.test(String(window.__g.info || '')));
    }),
    s.test('prices in the traveller’s own money: asked for only when chosen, original kept, remembered', async t => {
      const trip = { origin: 'osaka', selected: ['osaka', 'kyoto'], states: [] }, card = p => p.locator('#dayList [data-open=kyoto]').first().click(), asked = p => p.urls.filter(u => u.includes('er-api')).length;
      const p = await open(t, { state: trip });
      await card(p);
      const before = await p.locator('#card .body').innerText();
      assert.equal(asked(p), 0, 'no rates before a currency is chosen');
      assert.equal(await p.locator('#card .fx').count(), 0);
      const original = before.match(/([\d,]+) 日圓/);
      await p.focus('#card [data-currency]');
      await p.selectOption('#card [data-currency]', 'TWD');
      await p.waitForSelector('#card .fx', { state: 'attached' });
      const after = await p.locator('#card .body').innerText(), own = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 }).format(original[1].replace(',', '') / 160 * 32);
      assert.ok(after.includes(`${original[0]} ≈ NT$${own}`), 'the price as published, then the amount');
      assert.ok(await p.evaluate(() => document.activeElement.matches('#card [data-currency]')), 'the list keeps the focus');
      assert.equal(await p.locator('#card .fx-row a[href="https://www.exchangerate-api.com"]').count(), 1);
      await p.reload();
      await p.waitForSelector('#dayList > *', { state: 'attached' });
      await card(p);
      assert.ok(await p.locator('#card .fx').count() > 0);
      assert.equal(asked(p), 1, 'today’s rates are kept');
      await p.selectOption('#card [data-currency]', 'JPY');
      assert.equal(await p.locator('#card .fx').count(), 0, 'yen need no conversion into yen');
      await p.click('#tab-prefs');
      assert.equal(await p.inputValue('#currency'), 'JPY');
      await p.selectOption('#currency', '');
      assert.equal(await p.locator('.fx').count(), 0);

      const us = await open(t, { state: { currency: 'EUR', origin: 'la', selected: ['la', 'zion', 'bryce'], states: [] } });
      assert.match(await text(us, '.deal'), /US\$70 ≈ €56/);
    }),
    s.test('prices in the small windows on the map follow the chosen currency, on both engines', async t => {
      const p = await open(t, { google: true, state: { currency: 'TWD', origin: 'osaka', selected: ['osaka', 'kyoto'], states: [] } });
      await p.waitForFunction(() => localStorage.sjrt01_rates);
      await fly(p, 'kyoto');
      await p.waitForSelector('#leafletMap .item.spot.lot', { state: 'attached' });
      await p.locator('#leafletMap .item.spot.lot').first().dispatchEvent('click');
      assert.match(await text(p, '.leaflet-popup'), /日圓 ≈ NT\$\d/);
      await useGoogle(p);
      await p.waitForSelector('#googleMap .item.spot.lot', { state: 'attached' });
      await p.locator('#googleMap .item.spot.lot').first().dispatchEvent('click');
      assert.match(await p.evaluate(() => window.__g.info), /日圓<span class="fx"> ≈ NT\$\d/);
    }),
    s.test('prices: without a connection the original stays and the reader is told', async t => {
      const p = await open(t, { rates: false, state: { lang: 'en', currency: 'TWD', origin: 'osaka', selected: ['osaka', 'kyoto'], states: [] } });
      await p.locator('#dayList [data-open=kyoto]').first().click();
      await p.waitForFunction(() => /can’t be reached/.test(document.querySelector('#card .fx-row').textContent));
      assert.equal(await p.locator('#card .fx').count(), 0);
      assert.match(await p.locator('#card .body').innerText(), /¥\d/);
    }),
    s.test('the trip as text: complete for a reader without a signal and for another AI', async t => {
      const p = await open(t, { state: { origin: 'phx', selected: ['phx', 'sedona', 'gc', 'mv', 'fourcorners'], states: [], startDate: '2099-01-06' } });
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(PAGE).origin });
      await p.click('#tripTools [data-tool=export]');
      const full = await p.inputValue('#exportText'), days = +await text(p, '#figDays');
      for (const name of ['鳳凰城', '塞多納', '大峽谷', '紀念碑谷', '四角紀念碑']) assert.ok(full.includes(name), name);
      assert.equal(full.match(/^== 第 \d+ 天/gm).length, days);
      assert.match(full, /座標：36\.0544, -112\.1401/);
      assert.match(full, /每人 US\$10/);
      assert.match(full, /至少保持 100 英尺/, 'how far to stay from wildlife');
      assert.match(full, /這站不是城市/, 'a night at a park says that rooms may be few');
      assert.ok(full.trim().split('== 給 AI 的說明 ==')[1].includes('不要編造'), 'the instructions come last');
      assert.doesNotMatch(full, /undefined|null|NaN|\{\w+\}|<\w/);
      const links = full.match(/https:\/\/www\.google\.com\/maps\/dir\/\S+/g);
      assert.ok(links.length >= days);
      for (const u of links) assert.ok((new URL(u).searchParams.get('waypoints') || '').split('|').length <= 3, 'phones take three stops on the way');
      await p.click('#exportCopy');
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), full);
      const [file] = await Promise.all([p.waitForEvent('download'), p.click('#exportSave')]);
      assert.equal(file.suggestedFilename(), `roadtrip-phx-${days}d.txt`);
      await p.click('#exportSize [data-size=short]');
      const short = await p.inputValue('#exportText');
      assert.ok(short.length < full.length * 0.85 && short.includes('座標') && short.includes('給 AI 的說明'));

      // The link inside opens the same trip for someone else, and keeps what they had.
      const link = full.match(/https?:\/\/\S+#trip\S+/)[0], q = await open(t, { state: { origin: 'paris', selected: ['paris', 'brussels'], states: [] } });
      await q.evaluate(u => { location.hash = new URL(u).hash; }, link);
      await q.waitForFunction(() => /鳳凰城/.test(document.getElementById('originName').textContent));
      const names = x => x.locator('#dayList .stop .nm').allTextContents();
      assert.deepEqual(await names(q), await names(p));
      assert.equal(await q.evaluate(() => location.hash), '');
      assert.match(await q.locator('#recentSelect option').nth(1).innerText(), /巴黎/);
      // Nonsense in a link changes nothing, and numbers out of range fall back.
      await q.evaluate(() => { location.hash = '#trip?o=nowhere&s=la'; });
      await q.evaluate(() => { location.hash = '#trip?o=la&s=la.lv.constructor&tripDays=99999&idealHours=-3&startDate=2099-99-99&lang=xx'; });
      await q.waitForFunction(() => /洛杉磯/.test(document.getElementById('originName').textContent));
      const s = await q.evaluate(() => JSON.parse(localStorage.sjrt01_state));
      assert.deepEqual([s.selected, s.tripDays, s.idealHours, s.startDate, s.lang], [['la', 'lv'], 0, 6.5, '', 'zh-TW']);
    }),
    s.test('the trip as a file for map apps: every stop to steer to, every day as a line', async t => {
      const p = await open(t, { state: { origin: 'phx', selected: ['phx', 'sedona', 'gc', 'mv', 'fourcorners'], states: [], startDate: '2099-01-06' } });
      await p.click('#tripTools [data-tool=export]');
      const take = async (as, size) => {
        await p.click(`#exportAs [data-as=${as}]`);
        await p.click(`#exportSize [data-size=${size}]`);
        const [file] = await Promise.all([p.waitForEvent('download'), p.click('#exportSave')]), text = readFileSync(await file.path(), 'utf8');
        assert.doesNotMatch(text, /undefined|null|NaN|\{\w+\}/);
        return { name: file.suggestedFilename(), text, ...await p.evaluate(text => {
          const d = new DOMParser().parseFromString(text, 'text/xml'), all = (e, n) => [...e.getElementsByTagNameNS('*', n)], one = (e, n) => all(e, n)[0]?.textContent;
          return {
            broken: all(d, 'parsererror').length, folders: all(d, 'Folder').map(f => one(f, 'name')),
            places: all(d, 'wpt').map(w => ({ name: one(w, 'name'), at: [+w.getAttribute('lat'), +w.getAttribute('lon')], text: one(w, 'desc'), type: one(w, 'type') }))
              .concat(all(d, 'Placemark').filter(x => all(x, 'Point').length).map(x => ({ name: one(x, 'name'), at: one(x, 'coordinates').split(',').map(Number).reverse(), text: one(x, 'description'), type: one(x.parentNode, 'name') }))),
            lines: all(d, 'trk').map(w => ({ name: one(w, 'name'), at: all(w, 'trkseg').map(s => all(s, 'trkpt').map(q => [+q.getAttribute('lat'), +q.getAttribute('lon')])) }))
              .concat(all(d, 'LineString').map(x => ({ name: one(x.parentNode, 'name'), at: [one(x, 'coordinates').split(' ').map(c => c.split(',').map(Number).reverse())] })))
          };
        }, text) };
      };
      const days = +await text(p, '#figDays'), gpx = await take('gpx', 'full'), kml = await take('kml', 'full'), short = await take('gpx', 'short');
      assert.deepEqual([gpx.name, kml.name, gpx.broken, kml.broken], [`roadtrip-phx-${days}d.gpx`, `roadtrip-phx-${days}d.kml`, 0, 0]);
      const plain = x => [x.places.map(a => `${a.type} ${a.name} ${a.at}`).sort(), x.lines.map(l => [l.name, l.at])];
      assert.deepEqual(plain(gpx), plain(kml), 'both files hold the same trip');
      const stops = gpx.places.filter(x => x.type === '站點');
      assert.deepEqual(stops.map(x => x.name), ['01 鳳凰城', '02 塞多納', '03 大峽谷', '04 紀念碑谷', '05 四角紀念碑'], 'numbered as the pins are');
      assert.match(stops[2].text, /^第 1 天 1月6日.*[\s\S]*座標：36\.0544, -112\.1401/);
      const gate = gpx.places.find(x => x.type === '入口' && x.at.every((v, i) => Math.abs(v - stops[2].at[i]) < 1e-4));
      assert.ok(gate, 'a park is steered to by its entrance, as in the text');
      assert.equal(gpx.lines.length, days);
      assert.match(gpx.lines[0].name, /^第 1 天 .*鳳凰城 → 塞多納/);
      for (const l of gpx.lines) { assert.equal(l.at.length, 1, 'a day of driving is one line'); assert.ok(l.at[0].length > 20, 'along the roads'); }
      assert.ok(gpx.places.length > stops.length && short.places.length === stops.length, 'the short one holds the stops alone');
      assert.deepEqual(await p.$$eval('#exportMap b', l => l.map(b => +b.textContent)), [days, 5]);
      assert.ok(await p.isHidden('#exportText') && await p.isHidden('#exportCopy'));

      // over the date line, and sailing: lines are cut at 180 degrees, and the ferry is no drive
      const q = await open(t, { state: { lang: 'en', origin: 'auckland', end: 'honolulu', selected: ['auckland', 'honolulu'], states: [] } });
      await q.click('#tripTools [data-tool=export]');
      await q.click('#exportAs [data-as=gpx]');
      const [file] = await Promise.all([q.waitForEvent('download'), q.click('#exportSave')]), far = readFileSync(await file.path(), 'utf8');
      const cut = [...far.matchAll(/<trkseg>(.*?)<\/trkseg>/g)].map(m => [...m[1].matchAll(/lon="([^"]+)"/g)].map(x => +x[1]));
      assert.equal(cut.length, 2);
      for (const lons of cut) assert.ok(lons.every((x, i) => x >= -180 && x < 180 && (!i || Math.abs(x - lons[i - 1]) < 30)), `${lons}`);
      assert.match(far, /<name>Day 1 Auckland → Honolulu \(Flight\)<\/name>/);
    }),
    s.test('a map file too large for Google My Maps says so, and a phone that will not share one saves it', async t => {
      const p = await open(t, { phone: true, state: { travel: 'rv', camps: true }, hash: '#go?lang=en&tour=na_year' });
      await p.waitForFunction(() => document.querySelectorAll('#dayJump option').length === 12, null, { timeout: 20000 });
      await p.evaluate(() => { navigator.canShare = () => true; navigator.share = async x => { window.asked = x.files?.[0].name; throw new DOMException('', 'NotAllowedError'); }; });
      await p.click('#sheetHandle');
      await p.click('#tripTools [data-tool=export]');
      await p.click('#exportAs [data-as=kml]');
      assert.match(await text(p, '#exportCount'), /at most 2,000 entries and 5 MB at once; this file has \d,\d+ entries/);
      const [file] = await Promise.all([p.waitForEvent('download'), p.click('#exportShare')]);
      assert.deepEqual([file.suggestedFilename(), await p.evaluate(() => window.asked)], ['roadtrip-la-365d.kml', 'roadtrip-la-365d.kml']);
      await p.click('#exportSize [data-size=short]');
      assert.doesNotMatch(await text(p, '#exportCount'), /2,000/);
      await p.selectOption('#exportPart', { index: 2 });
      const [part] = await Promise.all([p.waitForEvent('download'), p.click('#exportSave')]);
      assert.equal(part.suggestedFilename(), 'roadtrip-la-365d-day32-62.kml');
      const a = await p.locator('#exportShare').boundingBox(), b = await p.locator('#exportSave').boundingBox();
      assert.ok(Math.abs(a.width - b.width) < 1 && a.y === b.y, 'side by side');
      await p.click('#exportAs [data-as=text]');
      assert.ok((await p.inputValue('#exportText')).includes('RoadTrip Butler') && await p.isVisible('#exportCopy'));
    }),
    s.test('of a long trip one month can be taken as text, with all that month needs', async t => {
      const p = await open(t, { state: {}, hash: '#go?lang=zh-TW&tour=na_year' });
      await p.waitForFunction(() => document.querySelectorAll('#dayJump option').length === 12, null, { timeout: 20000 });
      await p.click('#tripTools [data-tool=export]');
      const read = () => p.inputValue('#exportText'), heads = x => x.match(/^== 第 \d+ 天.*$/gm), whole = await read();
      const names = await p.$$eval('#exportPart option', l => l.map(o => o.textContent));
      assert.deepEqual([names.length, names[0], names[2]], [13, '整趟，365 天', '1月 · 第 32–62 天']);
      assert.equal(await p.inputValue('#exportPart'), '-1', 'all of the trip unless a part is asked for');
      const parts = [];
      for (let k = 1; k < names.length; k++) { await p.selectOption('#exportPart', { index: k }); parts.push(await read()); }
      assert.deepEqual(parts.flatMap(heads), heads(whole), 'no day is lost between two parts or told twice');
      for (const [k, x] of parts.entries()) {
        assert.ok([...x].length < 40000, `${names[k + 1]}: ${[...x].length}`);
        assert.ok(x.split('\n')[1].includes(`這份只是行程的一部分：${names[k + 1]}。整趟共 365 天`));
        assert.match(x, /#trip\?[\s\S]*緊急電話[\s\S]*== 旅費估算 ==\n整趟 365 天合計 [\s\S]*== 給 AI 的說明 ==/);
        assert.doesNotMatch(x, /undefined|null|NaN|\{\w+\}|<\w/);
      }
      // January begins in the middle of a stay: the place is told there, and only the countries that month goes to
      await p.selectOption('#exportPart', { index: 2 });
      const jan = await read(), rules = jan.slice(jan.indexOf('== 開車須知 =='), jan.indexOf('== 第 32 天'));
      assert.match(jan.slice(jan.indexOf('== 第 32 天')), /^== 第 32 天 1月1日.*\n.*玩一天，不開長途\n {2}- /);
      assert.match(rules, /\n美國\n/);
      assert.doesNotMatch(rules, /\n(加拿大|墨西哥)/);
      const [file] = await Promise.all([p.waitForEvent('download'), p.click('#exportSave')]);
      assert.equal(file.suggestedFilename(), 'roadtrip-la-365d-day32-62.txt');
      await p.click('#exportSize [data-size=short]');
      assert.ok((await read()).length < jan.length * 0.85 && heads(await read()).length === 31, 'the size keeps the part');
      await p.click('#exportDialog [data-close]');
      await p.click('#tripTools [data-tool=export]');
      assert.deepEqual([await p.inputValue('#exportPart'), heads(await read()).length], ['-1', 365], 'opened again it is the whole trip');
      // a short trip has nothing to choose
      const q = await open(t);
      await q.click('#tripTools [data-tool=export]');
      assert.ok(await q.isHidden('#exportDays'));
    }),
    s.test('a part of the text that begins at sea tells the cruise and where it ends', async t => {
      const voyage = { port: 'port_miami', trip: '巴哈馬短程（3–5 晚）', nights: 3 };
      const p = await open(t, { state: { origin: 'miami', selected: ['miami', 'orlando', 'savannah', 'charleston', 'asheville', 'atlanta', 'nashville', 'neworleans', 'dallas', 'austin', 'okc', 'kansascity', 'stlouis', 'chicago'], states: [], tripDays: 40, planned: true, startDate: '2027-02-28', voyage } });
      await p.waitForSelector('#dayJump option', { state: 'attached' });
      await p.click('#tripTools [data-tool=export]');
      await p.selectOption('#exportPart', { label: '3月 · 第 2–32 天' });
      const out = await p.inputValue('#exportText'), day = out.slice(out.indexOf('== 第 2 天'), out.indexOf('== 第 3 天'));
      assert.match(day, /在船上（第 2 晚）\n郵輪：巴哈馬短程[\s\S]*第 4 天早上在邁阿密港郵輪碼頭[^\n]*下船\n邁阿密港郵輪碼頭[^\n]*\n[\s\S]*座標：25\.\d+, -80\.\d+/);
      assert.equal(out.match(/^郵輪：/gm).length, 1);
    }),
    s.test('trip cost: nights by room, class of hotel, own price and season', async t => {
      const p = await open(t, { state: { origin: 'slc', selected: ['slc', 'grandteton', 'yellowstone'], states: [], startDate: '2027-07-10' } });
      const num = s => Number(s.replace(/[^\d.]/g, '')), out = p.locator('#costOut'), sum = async () => num(await p.locator('#costSum').innerText());
      await p.click('#costs > summary');
      const beds = async () => num(await out.locator('h3 b').first().innerText()), usual = await beds(), all = await sum(), nights = +(await out.locator('.costs small').first().innerText()).match(/^(\d+) 晚$/)[1];
      assert.match(await out.locator('h3').first().innerText(), /住宿/);
      assert.equal(nights, await runs(p, '#dayList .day') - 1);
      const line = p.locator('[data-room]').first(), room = num(await line.innerText());
      assert.match(await line.innerText(), /^一間房約 US\$\d+$/);
      const until = f => p.waitForFunction(([was]) => +document.querySelector('#costOut h3 b').textContent.replace(/[^\d.]/g, '') !== was, [f]);
      await p.click('[data-level="2"]');
      await until(usual);
      const comfort = await beds();
      assert.ok(comfort > usual * 1.2 && num(await line.innerText()) > room * 1.2, 'the line under each day changes with it');
      assert.equal(await p.locator('[data-level="2"]').getAttribute('aria-pressed'), 'true');
      // five people take three rooms, or as many as they say
      await p.fill('[data-cost=people]', '5');
      await p.keyboard.press('Tab');
      await until(comfort);
      assert.ok(Math.abs(await beds() - comfort * 3) <= 3 && await p.locator('[data-cost=rooms]').getAttribute('placeholder') === '3');
      const three = await beds();
      await p.fill('[data-cost=rooms]', '2');
      await p.keyboard.press('Tab');
      await until(three);
      const two = await beds();
      // their own price for a night counts for every night there; Tab goes on although the list is drawn anew
      await p.fill('[data-price=bed][data-key=US]', '100');
      await p.keyboard.press('Tab');
      await until(two);
      assert.equal(await beds(), 200 * nights);
      assert.equal(num(await line.innerText()), 100);
      await p.reload();
      await p.waitForSelector('.day', { state: 'attached' });
      assert.deepEqual([await p.locator('[data-price=bed][data-key=US]').inputValue(), await p.locator('[data-cost=rooms]').inputValue()], ['100', '2']);
      await p.click('#costs > summary');
      await p.uncheck('[data-cost=costBeds]');
      await p.waitForFunction(() => /油錢/.test(document.querySelector('#costOut h3').textContent));
      assert.ok(await sum() < all && await p.locator('#bedForm').isHidden());
      assert.match(await out.innerText(), /沒有算進去[^]*住宿/);
      // a motorhome pays for a pitch, and no class of hotel is asked for
      const q = await open(t, { state: { origin: 'la', selected: ['la', 'sf'], states: [], travel: 'rv', lang: 'en' } });
      await q.click('#costs > summary');
      assert.match(await q.locator('#costOut h3').first().innerText(), /RV sites/);
      assert.equal(await q.locator('[data-level], [data-cost=rooms]').count(), 0);
      assert.equal(await q.locator('[data-price=bed]').getAttribute('data-key'), 'rv_US');
    }),
    s.test('trip cost: fuel, tolls and tickets follow the traveller\'s own figures', async t => {
      const p = await open(t, { state: { origin: 'lv', selected: ['lv', 'zion', 'bryce', 'gc', 'mv'], states: [], costs: { noBeds: true } } });
      const sum = async () => Number((await p.locator('#costSum').innerText()).replace(/[^\d.]/g, ''));
      const first = await sum();
      assert.ok(first > 250, 'the total shows before the panel is opened');
      await p.click('#costs > summary');
      assert.match(await p.locator('#costOut').innerText(), /America the Beautiful[^]*3 處用年票比分開買便宜，分開買共 US\$705[^]*US\$250/);
      await p.check('[data-cost=costUsHome]');
      await p.waitForFunction(() => /US\$105/.test(document.getElementById('costOut').textContent));
      const home = await sum();
      assert.ok(Math.abs(first - home - 170) <= 2);
      // a price from the pump, typed per gallon; Tab goes on to the next field although the list is drawn anew
      await p.fill('[data-price=pump][data-key=US]', '10');
      await p.keyboard.press('Tab');
      await p.waitForFunction(() => document.querySelector('#costOut .costs b').textContent.includes('US$33'));
      assert.ok(await sum() > home);
      await p.fill('[data-cost=use]', '14.7');
      await p.keyboard.press('Tab');
      await p.waitForFunction(() => document.querySelector('#costOut .costs b').textContent.includes('US$67'));
      await p.click('[data-kind=diesel]');
      assert.equal(await p.locator('[data-kind=diesel]').getAttribute('aria-pressed'), 'true');
      await p.click('#tripTools [data-tool=export]');
      assert.match(await p.inputValue('#exportText'), /== 旅費估算 ==\n合計：US\$[^]*柴油[^]*沒有算進去：\n {2}- 住宿\n {2}- 餐飲/);
      await p.keyboard.press('Escape');
      // kept for the next visit, and never part of a shared link
      await p.reload();
      await p.waitForSelector('.day', { state: 'attached' });
      assert.equal(await p.locator('[data-cost=use]').inputValue(), '14.7');
      assert.equal(await p.locator('[data-price=pump][data-key=US]').inputValue(), '10');

      // several currencies stay apart until one is chosen
      const q = await open(t, { state: { origin: 'munich', selected: ['munich', 'zurich', 'innsbruck'], states: [], costs: { noBeds: true } } });
      assert.match(await q.locator('#costSum').innerText(), /€[\d,.]+ \+ CHF|CHF [\d,.]+ \+ €/);
      await q.click('#costs > summary');
      const tolls = q.locator('#costOut .costs').nth(1);
      assert.match(await tolls.innerText(), /瑞士\s*年票\s*CHF\s40/);
      await q.uncheck('[data-cost=costTollRoads]');
      await q.waitForFunction(() => !/CHF\s40/.test(document.getElementById('costOut').textContent));
      // units: usual ones first, then whatever the traveller picks, in the panel or under Preferences
      const use = q.locator('[data-cost=use]');
      assert.equal(await q.locator('[data-unit=useUnit]').inputValue(), 'kml');
      assert.equal(await use.inputValue(), '12.5');
      const before = await q.locator('#costSum').innerText();
      await q.selectOption('[data-unit=useUnit]', 'l100');
      assert.equal(await use.inputValue(), '8');
      await q.selectOption('[data-unit=useUnit]', 'mpg');
      assert.equal(await use.inputValue(), '29.4');
      assert.equal(await q.locator('#costSum').innerText(), before, 'another unit is not another price');
      await q.selectOption('[data-unit=distUnit]', 'mi');
      // the text itself: a day below the fold is not drawn yet, and innerText would come back empty
      assert.match(await q.locator('#dayList .day-head').first().textContent(), /英里|mi/);
      await q.click('#tab-prefs');
      assert.deepEqual(await q.locator('#pane-prefs [aria-pressed=true][data-dist], #pane-prefs [aria-pressed=true][data-use]').evaluateAll(l => l.map(b => b.dataset.dist || b.dataset.use)), ['mi', 'mpg']);
      await q.click('[data-dist=km]');
      assert.match(await q.locator('#dayList .day-head').first().textContent(), /公里/);
      const rv = await open(t, { state: { origin: 'munich', selected: ['munich', 'zurich'], states: [], travel: 'rv', lang: 'en' } });
      assert.equal(await rv.locator('[data-kind=diesel]').getAttribute('aria-pressed'), 'true', 'European motorhomes run on diesel');
      assert.match(await rv.locator('#costOut').textContent(), /3\.5 tonnes/);
    }),
    s.test('driving rules: every country of the trip, also one that is only passed', async t => {
      const p = await open(t, { state: { origin: 'munich', selected: ['munich', 'venice'], states: [] } });
      const rows = p.locator('#lands [data-land]');
      await p.click('#lands > summary');
      assert.deepEqual(await rows.evaluateAll(l => l.map(x => x.dataset.land)), ['DE', 'AT', 'IT']);
      assert.match(await rows.nth(1).locator('summary').first().innerText(), /奧地利[^]*只路過[^]*靠右行駛[^]*112[^]*要通行證/);
      const tip = p.locator('.strip [data-rules=AT]');
      assert.match(await tip.innerText(), /途中經過奧地利：.*先買通行證/);
      assert.equal(await tip.count(), 1, 'told once, not again on the way back');
      await tip.click();
      assert.equal(await rows.nth(1).evaluate(x => x.open), true);
      assert.match(await rows.nth(1).innerText(), /酒駕標準[^]*0\.05%[^]*一般速限[^]*130 km\/h/);
      await p.click('#tripTools [data-tool=export]');
      const full = await p.inputValue('#exportText');
      assert.ok(full.indexOf('== 開車須知 ==') < full.indexOf('== 第 1 天'), 'before the days, where it is found fast');
      assert.match(full, /奧地利 \(只路過\)\n {2}- 緊急電話：112/);
      await p.click('#exportSize [data-size=short]');
      const short = await p.inputValue('#exportText');
      assert.ok(short.includes('緊急電話') && !short.includes('一般速限'));

      // Belgium's vignette is announced for May 2027, so only a trip after that hears of it.
      const belgium = async startDate => { const q = await open(t, { state: { origin: 'paris', selected: ['paris', 'brussels'], states: [], startDate } }); return (await q.locator('.strip [data-rules=BE]').allInnerTexts()).join(); };
      assert.match(await belgium('2099-06-01'), /預定 2027年5月1日 起：高速公路要先買通行證/);
      const far = await open(t, { state: { origin: 'vienna', selected: ['vienna', 'budapest', 'sofia', 'thessaloniki'], states: [] } });
      assert.equal(await far.locator('#lands').evaluate(x => x.open), false, 'closed at first');
      await far.locator('.strip [data-rules=RS]').click();
      assert.equal(await far.locator('#lands').evaluate(x => x.open), true);

      const uk = await open(t, { state: { origin: 'london', selected: ['london', 'paris'], states: [], lang: 'en' } });
      assert.match(await uk.locator('.strip [data-rules=FR]').first().innerText(), /drive on the right/);
      assert.match(await uk.locator('.strip [data-rules=GB]').innerText(), /drive on the left/, 'the side is told at every change');
      const la = await open(t, { state: { origin: 'la', selected: ['la', 'lv'], states: [] } });
      assert.equal(await la.locator('#lands [data-land]').count(), 1);
      assert.equal(await la.locator('.strip [data-rules]').count(), 0, 'no border, no note');
      await la.locator('#dayList [data-open=lv]').first().click();
      assert.match(await la.locator('#card').innerText(), /在美國開車[^]*911/);
    }),
    s.test('sightseeing flights: on the stop card, on the map, and on one list by continent and kind', async t => {
      const p = await open(t, { state: { origin: 'lv', selected: ['lv', 'gc', 'zion'], states: [] } });
      await p.locator('#dayList [data-open=lv]').first().click();
      assert.match(await p.locator('#card .links.air').innerText(), /直升機/);
      await p.locator('#card [data-ride="0"]').click();
      const card = await p.locator('#card').innerText();
      for (const s of ['時間', '起飛點', '業者', '安全紀錄']) assert.ok(card.includes(s), s);
      assert.ok(await p.locator('#card .src a').count() > 0, 'with its source');
      assert.ok(!/安全分 \d/.test(card), 'no score for an operator');
      await p.locator('#card [data-card=back]').click();
      await p.locator('#card [data-card=air]').click();
      const kind = k => p.locator(`#originBody [data-kind="${k}"]`).click(), rows = () => p.locator('#originBody [data-fly]').count(), all = await rows();
      assert.ok(all > 0);
      await kind('helicopter');
      assert.ok(await rows() <= all && (await p.locator('#originBody [data-fly] small').allInnerTexts()).every(x => x.startsWith('直升機')));
      await p.fill('#originSearch', '拉斯維加斯');
      await p.locator('#originBody [data-fly^="lv/"]').first().click();
      assert.equal(await p.locator('#originDialog').evaluate(d => d.open), false);
      assert.match(await p.locator('#card').innerText(), /拉斯維加斯/);
      await p.locator('#stage .spot.air').first().waitFor({ timeout: 5000 }); // marked where it takes off
      const nz = await open(t, { state: { origin: 'queenstown', selected: ['queenstown'], states: [] } }); // several from one airport: one marker, which opens the list
      await nz.locator('#tab-places').click();
      await nz.locator('#airBtn').click();
      await nz.fill('#originSearch', '皇后鎮');
      await nz.locator('#originBody [data-fly^="queenstown/"]').first().click();
      const shared = nz.locator('#stage .leaflet-marker-icon', { has: nz.locator('.spot.air') }).filter({ hasText: /^空中觀光 2$/ }).first();
      await shared.locator('.spot.air').click();
      await nz.locator('#card .links.air [data-ride]').nth(1).waitFor({ timeout: 5000 });
      const far = await open(t, { state: { origin: 'anchorage', selected: ['anchorage', 'denali'], states: [] } });
      await far.locator('#dayList [data-open=denali]').first().click();
      await far.locator('#card [data-ride="0"]').click();
      assert.match(await far.locator('#card dl.ride').innerText(), /離.+直線約 \d+ 英里/); // Talkeetna is a long way from the park entrance
      const stopped = await open(t, { state: { origin: 'danang', selected: ['danang', 'hanoi'], states: [] } });
      await stopped.locator('#dayList [data-open=hanoi]').first().click();
      assert.match(await stopped.locator('#card').innerText(), /空中觀光[\s\S]*下龍灣/);
      assert.equal(await stopped.locator('#card [data-ride]').count(), 0);
    }),
    s.test('flights between islands: in the day list, on the stop card, on one list, and in the text', async t => {
      const p = await open(t, { state: { origin: 'honolulu', selected: ['honolulu', 'maui', 'kauai', 'hawaiivolcanoes'], states: [] } });
      const legs = p.locator('#dayList .leg.sea'), n = await legs.count();
      assert.ok(n >= 4);
      for (let i = 0; i < n; i++) assert.ok(await legs.nth(i).locator('[data-hop]').count(), 'every leg names its flight');
      assert.match(await legs.first().innerText(), /檀香山 HNL → .+ [A-Z]{3} · [\s\S]*起飛前還車/);
      await legs.locator('[data-hop]').first().click();
      const card = p.locator('#card');
      assert.match(await card.innerText(), /定期班機[\s\S]*想帶車過去[\s\S]*班次[\s\S]*價格/);
      const more = card.locator('details.record').first();
      assert.equal(await more.getAttribute('open'), null);
      await more.locator('summary').click();
      assert.match(await more.innerText(), /安全紀錄[\s\S]*歐盟禁飛名單/);
      await card.locator('[data-card=back]').click();
      assert.match(await card.innerText(), /跨島班機 \d/);
      await card.locator('.links.air [data-hop]').first().click();
      await card.locator('[data-card=back]').click();
      await card.locator('[data-card=hops]').click();
      const list = p.locator('#originBody [data-flight]');
      assert.ok(await list.count() >= 6);
      await p.fill('#originSearch', 'santorini');
      await p.waitForFunction(() => document.querySelectorAll('#originBody [data-flight*=JTR]').length);
      assert.equal(await list.count(), await p.locator('#originBody [data-flight*=JTR]').count());
      await list.first().click();
      assert.match(await card.locator('h2').innerText(), /JTR/);
      await p.locator('[data-tool=export]').first().click();
      assert.match(await p.inputValue('#exportText'), /搭機[\s\S]*起飛前還車[\s\S]*HNL → [\s\S]*https:/);
      // beside a ferry, a flight only if it is non-stop
      for (const [origin, to, flies] of [['goto', 'nagasaki', true], ['amakusa', 'nagasaki', false]]) {
        const q = await open(t, { state: { origin, selected: [origin, to], states: [] } }), text = await q.locator('#dayList .leg.sea').first().innerText();
        assert.match(text, /渡輪/);
        assert.equal(/也能飛/.test(text), flies, `${origin} to ${to}`);
      }
      const road = await open(t, { state: { origin: 'kaohsiung', selected: ['kaohsiung', 'liuqiu'], states: [] } });
      assert.equal(await road.locator('#dayList .leg.sea').count(), 0, 'Donggang is on the main island');
    }),
    s.test('ferries: the drive to the quay, the ship, its card, the whole list and the text', async t => {
      const p = await open(t, { state: { origin: 'valletta', end: 'athens', selected: ['valletta', 'athens'], states: [] } }), legs = p.locator('#dayList .leg.way');
      const all = (await legs.allInnerTexts()).join('\n');
      assert.match(all, /瓦勒他 → 波札洛[\s\S]*Virtu Ferries[\s\S]*2 人和一輛車單程約 €[\s\S]*開到布林迪西碼頭[\s\S]*布林迪西 → 伊古邁尼察[\s\S]*先問租車公司/);
      await p.click('#lands > summary');
      assert.match(await text(p, '#lands'), /馬爾他[\s\S]*義大利[\s\S]*希臘/, 'the country between two ships has its rules too');
      // the sea is dashed, the land is not
      const dashes = await p.evaluate(() => [...document.querySelectorAll('#leafletMap .leaflet-overlay-pane path')].map(e => !!e.getAttribute('stroke-dasharray')));
      assert.ok(dashes.includes(true) && dashes.includes(false));
      const card = p.locator('#card');
      await legs.first().locator('[data-hop]').click();
      assert.match(await card.innerText(), /瓦勒他 → 波札洛[\s\S]*渡輪[\s\S]*105 分鐘[\s\S]*可以開上船[\s\S]*Virtu Ferries[\s\S]*大人 €[\s\S]*車 €[\s\S]*查證/);
      assert.ok(await card.locator('a[href^="https://"]').count() >= 3 && await card.locator('a[href^="tel:"]').count() >= 1);
      await card.locator('[data-card=back]').click();
      await p.locator('#dayList .leg.way [data-hop]').last().click();
      await card.locator('[data-card=back]').click();
      await card.locator('[data-card=ferries]').click();
      const rows = p.locator('#originBody [data-ferry]');
      assert.ok(await rows.count() >= 60, 'Europe');
      await p.selectOption('#tourLand', 'NO');
      const norway = await rows.count();
      assert.ok(norway >= 4 && norway < 12, String(norway));
      await p.click('#originRegions [data-region=EA]');
      assert.ok(await rows.count() >= 50, 'East Asia');
      await p.fill('#originSearch', '津輕');
      await p.waitForFunction(() => { const l = document.querySelectorAll('#originBody [data-ferry]').length; return l > 0 && l < 6; });
      await rows.first().click();
      assert.match(await card.innerText(), /青森|大間/);
      await p.locator('[data-tool=export]').first().click();
      assert.match(await p.inputValue('#exportText'), /渡輪 瓦勒他 → 波札洛，105 分鐘[\s\S]*Virtu Ferries[\s\S]*https:\/\/[\s\S]*開到布林迪西碼頭/);
      // people only
      const q = await open(t, { state: { origin: 'xiamen', selected: ['xiamen', 'kinmen'], states: [] } }), leg = q.locator('#dayList .leg.sea').first();
      assert.match(await leg.innerText(), /渡輪[\s\S]*只載人/);
      await leg.locator('[data-hop]').first().click();
      assert.match(await text(q, '#card'), /車子\s*不能上船/);
    }),
    s.test('ferries: the fare in the costs can be typed over, and the car goes along where the traveller asks for it', async t => {
      const p = await open(t, { state: { origin: 'london', end: 'paris', selected: ['london', 'paris'], states: [] } }), sea = p.locator('#dayList .leg.sea');
      assert.match(await sea.innerText(), /搭機/);
      await sea.locator('[data-keepcar]').click();
      await p.waitForSelector('#dayList .leg.way');
      assert.match(await sea.innerText(), /載車火車[\s\S]*下船後再開|載車火車[\s\S]*LeShuttle/);
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).keepCar), true);
      await p.locator('#costs > summary').click();
      const own = p.locator('#costs [data-price=ferry]');
      assert.equal(await own.getAttribute('placeholder'), '59');
      assert.match(await text(p, '#costOut'), /渡輪[\s\S]*£59[\s\S]*最低單程票價/);
      await own.fill('120');
      await own.press('Tab');
      await p.waitForFunction(() => /£120/.test(document.getElementById('costOut').innerText));
      await p.reload();
      await p.waitForSelector('#dayList .leg.way');
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).costs.ferries['folkestone-coquelles']), 120);
      // a company that carries no motorhomes, or a fare nobody could tell us, is not in the sum and says so
      const q = await open(t, { state: { origin: 'ushuaia', end: 'patagonia_cl', selected: ['ushuaia', 'patagonia_cl'], states: [] } });
      await q.locator('#costs > summary').click();
      assert.match(await text(q, '#costOut'), /查不到價格[\s\S]*1 段渡輪或航班/);
      // a motorhome is not sent on a ship whose rules we could not find without a word about it
      for (const [travel, told] of [['rv', true], ['car', false]]) {
        const r = await open(t, { state: { origin: 'dalian', end: 'yantai', selected: ['dalian', 'yantai'], states: [], travel } });
        assert.equal(/沒有查到露營車的規定/.test(await r.locator('#dayList .leg.way').first().innerText()), told, travel);
      }
    }),
    s.test('a car ferry on the road is named in the day list and in the text, and its fare is said to be missing', async t => {
      const p = await open(t, { state: { lang: 'zh-TW', origin: 'cliffsofmoher', end: 'kerry', selected: ['cliffsofmoher', 'kerry'], states: [] } });
      const leg = p.locator('#dayList .leg:has(.boats)');
      assert.equal(await leg.count(), 1);
      assert.match(await leg.locator('.boats').innerText(), /Killimer/);
      assert.ok(!(await leg.getAttribute('class')).includes('sea'), 'driven, not flown or shipped');
      assert.ok(await p.evaluate(() => [...document.querySelectorAll('#leafletMap .leaflet-overlay-pane path')].every(e => !e.getAttribute('stroke-dasharray'))), 'a solid line');
      await p.click('#tripTools [data-tool=export]');
      assert.match(await p.inputValue('#exportText'), /Killimer/);
    }),
    s.test('the ferry from Long Island: taken to Boston, offered beside the drive from Hartford, each with its card', async t => {
      const p = await open(t, { state: { lang: 'en', origin: 'montauk', end: 'boston', selected: ['montauk', 'boston'], states: [] } }), leg = p.locator('#dayList .leg:has(.boats)');
      assert.match(await leg.innerText(), /Orient Point → New London[\s\S]*2 people and a car: about \$[\s\S]*by road without the ferry/);
      const dashes = await p.evaluate(() => [...document.querySelectorAll('#leafletMap .leaflet-overlay-pane path')].map(e => !!e.getAttribute('stroke-dasharray')));
      assert.ok(dashes.includes(true) && dashes.includes(false), 'dashed on the water, solid on the road');
      await p.click('#tripTools [data-tool=export]');
      assert.match(await p.inputValue('#exportText'), /Ferry Orient Point → New London[\s\S]*Cross Sound Ferry/);
      const q = await open(t, { state: { lang: 'zh-TW', origin: 'hartford', end: 'stonybrook', selected: ['hartford', 'stonybrook'], states: [] } });
      assert.match(await q.locator('#dayList .leg').innerText(), /也可以搭汽車渡輪[\s\S]*布里奇波特[\s\S]*傑佛遜港/);
      assert.ok(await q.evaluate(() => [...document.querySelectorAll('#leafletMap .leaflet-overlay-pane path')].every(e => !e.getAttribute('stroke-dasharray'))), 'the trip itself is driven');
      await q.click('#dayList .leg [data-hop]');
      assert.match(await q.locator('#card').innerText(), /Bridgeport & Port Jefferson Ferry[\s\S]*US\$80/);
    }),
    s.test('a day opens in the map service that can drive there', async t => {
      const links = async (origin, selected) => { const p = await open(t, { state: { origin, selected, states: [] } }); return p.locator('#dayList .nav a').evaluateAll(l => l.map(a => a.href)); };
      const [us, kr, cn] = [await links('la', ['la', 'lv', 'zion']), await links('seoul', ['seoul', 'jeonju', 'busan']), await links('beijing', ['beijing', 'pingyao', 'xian'])];
      assert.ok(us.length && us.every(u => u.startsWith('https://www.google.com/maps/dir/')));
      assert.ok(kr.length && kr.every(u => u.startsWith('https://map.kakao.com/link/')), 'Google has no driving directions in South Korea');
      assert.ok(cn.length && cn.every(u => u.startsWith('https://uri.amap.com/navigation?')));
    }),
    s.test('Google: switching keeps the view, and a refused key falls back to Esri', async t => {
      const p = await open(t, { google: true });
      await fly(p, 'paris');
      await useGoogle(p);
      const c = await p.evaluate(() => { const m = window.__g.maps.at(-1); return [m.c.lat, m.c.lng, m.z]; });
      assert.ok(Math.abs(c[0] - 48.86) < 0.1 && Math.abs(c[1] - 2.34) < 0.1 && c[2] >= 10, String(c));
      await p.evaluate(() => window.gm_authFailure());
      assert.equal(await text(p, '#engineName'), 'Esri');
      assert.equal(await p.evaluate(() => localStorage.sjrt01_gmaps_key), undefined);
      assert.ok(await p.locator('#leafletMap .leaflet-zones-pane path').count() > 0);
      await useGoogle(p); // a second key can be tried
    }),
    s.test('the map and the plan can be used while the rest of the page is on its way', async t => {
      const s = await serve(t), go = [/\/(roads|routes)(-\d+)?\./, /\/(?!(roads|routes)(-\d+)?\.)[^/]+$/].map(x => hold(s, x));
      const p = await visitor(t, { origin: '', selected: [], states: [] }, { serviceWorkers: 'block' });
      await p.goto(s.url, { waitUntil: 'commit' });
      await p.waitForSelector('#news:not([hidden])');
      assert.equal(await text(p, '#news'), '其餘資料載入中…');
      // A plan waits for the roads instead of giving figures without them.
      await p.click('[data-tool="plan"]');
      await p.fill('#originSearch', '西雅圖');
      await p.locator('#originBody [data-origin="seattle"]').first().click();
      assert.match(await text(p, '#planSummary'), /資料載入中/);
      assert.ok(await p.isDisabled('#planApply'));
      go[0]();
      await p.waitForSelector('#planApply:enabled');
      assert.match(await text(p, '#planSummary'), /天.*站/);
      await p.click('#planApply');
      await p.waitForSelector('#dayList .day');
      // A card says that its text is still to come, and fills in by itself.
      await p.locator('#dayList [data-open]').first().click();
      assert.match(await text(p, '#card'), /資料載入中/);
      assert.ok(await p.locator('#news').isVisible());
      go[1]();
      await p.waitForSelector('#news', { state: 'hidden' });
      assert.doesNotMatch(await text(p, '#card'), /資料載入中/);
      assert.ok((await text(p, '#card')).length > 500);
      assert.ok(await p.locator('#lands').count(), 'the driving rules of the trip have come too');
    }),
    s.test('the cards are in English for everyone who does not read Chinese, and say who translated them', async t => {
      const han = /[\u3400-\u9fff]/, state = { origin: 'denver', selected: ['denver', 'yellowstone', 'zion'], states: [] };
      const shown = async (p, id) => {
        await p.evaluate(() => document.querySelector('#card .x')?.click());
        await p.locator(`#dayList [data-open=${id}]`).first().click();
        await p.evaluate(() => document.querySelectorAll('#card details').forEach(d => { d.open = true; }));
        return text(p, '#card');
      };
      for (const [lang, own] of [['en', /AI translated these texts/], ['fr-FR', /sans relecture/], ['ar', /بالذكاء الاصطناعي/]]) {
        const p = await open(t, { state: { ...state, lang } });
        await p.click('#tab-trip');
        const card = await shown(p, 'yellowstone');
        assert.match(card, own);
        assert.match(card, /Old Faithful/);
        assert.match(card, /do not|Do not/); // the warnings about animals
        // what visitors tag on Chinese sites stays as it is, and so do names of sources
        const left = card.split('\n').filter(l => han.test(l) && !/^#|: .*(Checked|vérifié|\d{4})/i.test(l) && !l.startsWith('\u2068#'));
        assert.deepEqual(left, [], lang);
        // the sights too, both the full cards and the short ones
        await shown(p, 'denver');
        for (const i of [0, 7]) {
          await p.evaluate(i => document.querySelectorAll('#card [data-sight]')[i].click(), i);
          const sight = await text(p, '#card');
          assert.match(sight, own);
          assert.match(sight, /[a-z]{3,} [a-z]+ [^\n]*\./, 'a sentence of English');
          assert.deepEqual(sight.split('\n').filter(l => han.test(l) && !/^#|: .*(Checked|vérifié|\d{4})/i.test(l) && !l.startsWith('\u2068#')), [], `${lang}, sight ${i}`);
          await p.click('#card [data-card=back]');
        }
      }
      const p = await open(t, { state: { ...state, lang: 'zh-TW' } });
      await p.click('#tab-trip');
      const card = await shown(p, 'yellowstone');
      assert.ok(han.test(card) && !/translated/.test(card));
      // from one language to the other and back, the card that is open changes with it
      await p.selectOption('#langSelect', 'en');
      assert.match(await text(p, '#card'), /AI translated these texts/);
      await p.selectOption('#langSelect', 'zh-CN');
      assert.doesNotMatch(await text(p, '#card'), /AI translated/);
    }),
    s.test('rides, island flights, cruise ports and cruise lines are in English too, on their cards and in the text', async t => {
      const han = /[\u3400-\u9fff]/, quoted = /[“"][^”"]*[”"]/g; // a sign to look for keeps its own script, in quotes
      const left = s => s.split('\n').filter(l => han.test(l.replace(quoted, '')));
      for (const [lang, own] of [['en', /AI translated these texts/], ['ar', /بالذكاء الاصطناعي/]]) {
        const sentence = /[a-z]{3,} [a-z]+ [^\n]*\./;
        const check = async (p, what) => {
          await p.evaluate(() => document.querySelectorAll('#card details').forEach(d => { d.open = true; }));
          const card = await text(p, '#card');
          assert.deepEqual(left(card), [], `${lang}, ${what}`);
          assert.match(card, own, `${lang}, ${what}`);
          assert.match(card, sentence, `${lang}, ${what}`);
        };
        const written = async p => {
          await p.click('#tripTools [data-tool=export]');
          const out = await p.inputValue('#exportText');
          assert.deepEqual(left(out).filter(l => !l.includes('#')), [], `${lang}, text`);
          return out;
        };
        const p = await open(t, { state: { lang, started: true, origin: 'honolulu', selected: ['honolulu', 'maui'], states: [] } });
        await p.locator('#dayList [data-hop]').first().click();
        await check(p, 'island flight');
        await p.click('#card [data-card=back]');
        await p.locator('#card [data-ride="0"]').click();
        await check(p, 'ride');
        assert.match(await written(p), /HNL [→←] [\s\S]*Hawaiian Airlines/);
        const q = await open(t, { state: { lang, started: true, origin: 'la', selected: ['la', 'sd'], states: [] } });
        await q.click('#tab-places');
        await q.fill('#placeSearch', 'Long Beach');
        await q.locator('#placeList [data-open=port_longbeach]').first().click();
        await check(q, 'port');
        await q.locator('#card [data-line]').first().click();
        await check(q, 'cruise line');
        await q.click('#card [data-card=back]');
        await q.locator('#card [data-card=voyage]').first().click();
        await q.waitForSelector('#dayList [data-ship]');
        assert.deepEqual(left(await text(q, '#dayList')), [], `${lang}, days`);
        assert.match(await written(q), /Carnival/);
      }
    }),
    s.test('opening the page leaves out what nobody sees yet: the list of places, the pins of small stops, the English', async t => {
      const p = await open(t, { state: { lang: 'zh-TW', origin: '', selected: [], states: [], group: 'EA' } });
      const to = async z => { for (let now; (now = +await text(p, '#zoomLevel')) !== z;) { await p.click(now > z ? '#zoomOut' : '#zoomIn'); await p.waitForTimeout(350); } };
      const small = () => p.locator('#leafletMap .dot:is(.from7, .from8, .from9)').count(), seen = () => p.evaluate(() => [...document.querySelectorAll('#leafletMap .dot.from7')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.left > 400 && r.right < innerWidth && r.top > 0 && r.bottom < innerHeight; }).length);
      assert.equal(await p.locator('#placeList > *').count(), 0);
      await to(6);
      assert.equal(await small(), 0);
      await to(7);
      const some = await seen();
      assert.ok(some > 10, `${some} small stops around Tokyo`);
      assert.ok(await small() < 200, 'not those of the other side of the world');
      // a map moved elsewhere brings those that are there
      await p.evaluate(() => { document.querySelector('#leafletMap .dot[data-stop=osaka], #leafletMap .dot[data-stop=kyoto]').kept = true; });
      const box = await p.locator('#stage').boundingBox();
      for (let i = 0; i < 2; i++) { await p.mouse.move(box.x + 200, box.y + 400); await p.mouse.down(); await p.mouse.move(box.x + 750, box.y + 400, { steps: 5 }); await p.waitForTimeout(150); await p.mouse.up(); await p.waitForTimeout(350); }
      assert.ok(await seen() > 3, 'west of Japan');
      // a stop that looks the same keeps its pin when the trip changes
      await p.click('#tab-places');
      assert.ok(await p.locator('#placeList > li').count() > 50);
      await p.fill('#placeSearch', '奈良');
      await p.click('#placeList [data-pick=nara]');
      assert.ok(await p.evaluate(() => [...document.querySelectorAll('#leafletMap .dot')].some(e => e.kept)));
      assert.equal(await p.locator('#leafletMap .pin').count(), 1, 'the first stop on an empty map is the start');
      // the English is not fetched until it is read
      assert.ok(!p.data.some(f => f.includes('-en')));
      await p.selectOption('#langSelect', 'en');
      await p.fill('#placeSearch', 'Nara');
      await p.click('#placeList [data-open=nara]');
      assert.ok(p.data.includes('japan-middle-en.json'));
      assert.match(await text(p, '#card'), /A thousand wild deer wander/);
    }),
    s.test('an RV trip near a border is not exported before the campgrounds on the other side are known', async t => {
      const s = await serve(t), go = hold(s, /\/canada[^/]*\.json/);
      const p = await visitor(t, { origin: 'seattle', selected: ['seattle', 'olympic'], states: [], travel: 'rv' }, { serviceWorkers: 'block' });
      await p.goto(s.url, { waitUntil: 'commit' });
      await p.click('#tab-trip');
      await p.waitForSelector('#dayList .day');
      await p.click('#tripTools [data-tool=export]');
      await p.waitForTimeout(600);
      assert.doesNotMatch(await p.inputValue('#exportText'), /露營/);
      go();
      await p.waitForFunction(() => /露營/.test(document.getElementById('exportText').value));
    }),
    s.test('choosing a start: the first tiles keep clear of the buttons above them, in every part of the world', async t => {
      for (const phone of [false, true]) {
        const p = await open(t, { phone, state: { origin: '', selected: [], states: [] } });
        await p.evaluate(() => document.querySelector('#originBtn').click());
        for (const b of await p.locator('#originRegions button').all()) {
          await b.click();
          const gaps = await p.evaluate(() => { const all = [...document.querySelector('#originBody').children].map(e => e.getBoundingClientRect()).filter(r => r.height); return all.slice(1).map((r, i) => Math.round(r.top - all[i].bottom)); });
          assert.ok(gaps.length && Math.min(...gaps) >= 8, `${await b.innerText()}: ${gaps}`);
        }
      }
    }),
    s.test('a reader of English waits for the English of the cards, a reader of Chinese does not even fetch it', async t => {
      for (const [lang, wait] of [['zh-TW', null], ['en', /still loading|Loading/]]) {
        const s = await serve(t), go = hold(s, /-en\.json/);
        const p = await visitor(t, { lang, origin: 'denver', selected: ['denver', 'yellowstone'], states: [], travel: 'rv' }, { serviceWorkers: 'block' });
        await p.goto(s.url, { waitUntil: 'commit' });
        await p.click('#tab-trip');
        await p.locator('#dayList [data-open=yellowstone]').first().click();
        if (!wait) {
          await p.waitForFunction(() => document.getElementById('card').innerText.length > 1500);
          await p.waitForSelector('html[data-full]', { state: 'attached' });
          assert.ok(!s.asked.some(x => x.includes('-en.')));
          continue;
        }
        await p.waitForTimeout(600);
        assert.match(await text(p, '#card'), wait);
        for (const at of ['#card', '#pane-trip', '.leaflet-marker-pane']) assert.doesNotMatch(await text(p, at), /[\u3400-\u9fff]/, at);
        go();
        await p.waitForFunction(() => /Old Faithful/.test(document.getElementById('card').innerText));
        await p.waitForSelector('#lands');
        await p.click('#card .x');
        await p.click('#tripTools [data-tool=export]');
        const out = await p.inputValue('#exportText');
        assert.match(out, /AI translated these texts/);
        assert.doesNotMatch(out, /[\u3400-\u9fff]|still in Chinese/);
        await p.keyboard.press('Escape');
        await p.waitForSelector('#news', { state: 'hidden' });
      }
    }),
    s.test('a connection that breaks off leaves a usable trip, says what may be missing, and tries again when asked', async t => {
      const s = await serve(t), give = s.part;
      let last = 0;
      s.part = (r, path) => {
        if (/\/(us-west|mexico)\./.test(path)) last = Date.now(); // the places of this trip and of the map beside it
        return /\/(roads|routes)(-\d+)?\./.test(path) ? give(r, path) : r.destroy();
      };
      const p = await visitor(t, {}, { serviceWorkers: 'block' });
      await p.goto(s.url);
      await p.waitForSelector('#dayList .day'); // as soon as the roads are there
      assert.ok(await p.locator('#dayList .day').count() > 2);
      await p.waitForFunction(() => /封閉與安全資訊可能不齊/.test(document.getElementById('news').innerText));
      await p.locator('#dayList [data-open=zion]').first().click();
      await p.waitForFunction(() => /可能不齊/.test(document.getElementById('card').innerText));
      // The open card has asked for them again. A last try, four seconds after the one before, would bring them without the button.
      while (Date.now() - last < 5000) await p.waitForTimeout(200);
      s.part = give;
      await p.click('#news button');
      await p.waitForSelector('#news', { state: 'hidden' });
      assert.ok((await text(p, '#card')).length > 500);
      assert.ok(await p.locator('#dayList .day').count() > 2);
    }),
    s.test('a page that is older than the site says so, and opens again as the new one', async t => {
      const s = await serve(t), give = s.part;
      s.part = (r, path) => { if (/\/(roads|routes)(-\d+)?\./.test(path)) return give(r, path); r.statusCode = 404; r.end(); };
      const p = await visitor(t, {}, { serviceWorkers: 'block' });
      await p.goto(s.url);
      await p.waitForFunction(() => /網站剛更新/.test(document.getElementById('news').innerText));
      // The button stays the same one while the other parts fail one after the other, or a press in that moment would be lost.
      const button = await p.$('#news button');
      await p.waitForTimeout(3000);
      assert.ok(await button.evaluate(x => x.isConnected));
      s.part = give;
      await Promise.all([p.waitForNavigation(), p.click('#news button')]);
      await p.waitForSelector('#dayList .day');
      await p.waitForSelector('#news', { state: 'hidden' });
    }),
    s.test('over a mobile network only what is looked at is fetched, and the rest of the world when asked for', async t => {
      const s = await serve(t), p = await visitor(t, {}), asked = () => [...new Set(s.asked.filter(x => x.startsWith('/parts/')).map(x => x.split('/').pop().replace(/(-\d+)?\.json$/, '')))].sort(); // a large part comes in pieces
      await p.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { type: 'cellular', saveData: false } }));
      await p.goto(s.url);
      await kept(p);
      const base = ['common', 'mexico', 'roads', 'routes', 'us-west']; // Tijuana lies on the screen beside San Diego
      assert.deepEqual(asked(), base);
      assert.match(await text(p, '#kept'), /這趟行程和看過的地區已存到這台裝置/);
      // Another part of the world: its card brings it.
      await p.click('#tab-places');
      await p.fill('#placeSearch', '巴黎');
      await p.click('#placeList [data-open=paris]');
      await p.waitForFunction(() => document.getElementById('card').innerText.length > 1500);
      assert.deepEqual(asked(), [...base, 'france'].sort());
      // A start is found by its name without the rest of the world, and the places inside a city come when they are looked at.
      await p.click('#card .x');
      await p.click('#tab-trip');
      await p.click('#originBtn');
      await p.fill('#originSearch', '東京');
      await p.click('#originBody [data-into=tokyo]');
      await p.waitForFunction(() => /淺草/.test(document.getElementById('originBody').innerText));
      assert.deepEqual(asked(), [...base, 'france', 'japan-east'].sort());
      await p.keyboard.press('Escape');
      await p.click('#tab-places');
      // Without a signal it says what is not on the device, and what is there still reads.
      await p.context().setOffline(true);
      await p.waitForFunction(() => /看過的地區/.test(document.getElementById('news').innerText));
      await p.fill('#placeSearch', '開普敦');
      await p.click('#placeList [data-open=capetown]');
      await p.waitForFunction(() => /還沒存到這台裝置/.test(document.getElementById('card').innerText));
      await p.context().setOffline(false);
      await p.waitForFunction(() => document.getElementById('card').innerText.length > 1500);
      await p.click('#card .x');
      // All of it, when asked for, and how much that is.
      await p.click('#tab-trip');
      const button = p.locator('#kept button');
      assert.match(await button.innerText(), /^存下全部地區（約 \d(\.\d)? MB）$/);
      await button.click();
      await allKept(p);
      assert.equal(await button.count(), 0);
      assert.deepEqual(asked(), Object.keys(FILES).filter(x => !x.endsWith('-en')).sort());
      // Opened again without a signal it says that all of it is there, though it has not read the rest of the world yet.
      await p.context().setOffline(true);
      await p.reload();
      await p.waitForFunction(() => /目前沒有網路。行程、卡片/.test(document.getElementById('news').textContent));
    }),
    s.test('after one visit the site opens without a signal, and a new version shows at once', async t => {
      const s = await serve(t), p = await visitor(t, {}), days = () => p.locator('#dayList .day').count(), give = s.part;
      const stored = () => p.evaluate(async () => (await (await caches.open('page')).match(`${location.origin}/`)).headers.get('x-version')), parts = () => p.evaluate(async () => (await (await caches.open('parts')).keys()).map(r => new URL(r.url).pathname));
      // A new version in which some files are not the same as before.
      const newer = (version, ...names) => names.reduce((html, name) => html.replaceAll(fileOf(name).slice(7), `${version.slice(0, 10)}/${name}.json`), HTML).replace(VERSION.trim(), version).replace('</head>', '<meta name="fresh"></head>');
      s.part = (r, path) => give(r, path.includes('abcdef1234') ? fileOf(path.split('/').pop().replace('.json', '')) : path);
      await p.goto(s.url);
      await allKept(p);
      const before = await days(), had = await parts();
      assert.equal(had.length, Object.entries(FILES).filter(([x]) => !x.endsWith('-en')).flatMap(([, x]) => Object.keys(x)).length);
      // The next opening only asks which version is current.
      s.asked.length = 0;
      await p.reload();
      await allKept(p);
      assert.deepEqual(s.asked.filter(x => x !== '/sw.js'), ['/version.txt']);
      // A new version is there on the very next opening, and brings only what is not the same.
      s.page = r => r.end(newer('abcdef123456', 'france', 'us-west'));
      s.version = r => r.end('abcdef123456\n');
      s.asked.length = 0;
      await p.reload();
      assert.equal(await p.locator('meta[name=fresh]').count(), 1);
      await allKept(p);
      assert.deepEqual([...new Set(s.asked)].filter(x => x !== '/sw.js').sort(), ['/', '/parts/abcdef1234/france.json', '/parts/abcdef1234/us-west.json', '/version.txt']);
      assert.equal(await stored(), 'abcdef123456');
      assert.deepEqual((await parts()).sort(), [...had.filter(x => !/\/(france|us-west)\./.test(x)), '/parts/abcdef1234/france.json', '/parts/abcdef1234/us-west.json'].sort(), 'what is no longer needed is gone');
      // No answer in time: the kept page opens, and the newer one the time after.
      s.page = r => r.end(HTML);
      s.version = r => setTimeout(() => r.end(VERSION), 2500);
      const start = Date.now();
      await p.reload({ waitUntil: 'domcontentloaded' });
      assert.ok(Date.now() - start < 12e3);
      assert.equal(await p.locator('meta[name=fresh]').count(), 1);
      for (let i = 0; i < 80 && await stored() !== VERSION.trim(); i++) await p.waitForTimeout(100);
      assert.equal(await stored(), VERSION.trim());
      // Nobody answers at all.
      s.close();
      await p.context().setOffline(true);
      await p.reload();
      await p.waitForSelector('html[data-full]', { state: 'attached' });
      assert.equal(await p.locator('meta[name=fresh]').count(), 0);
      assert.equal(await days(), before);
      assert.match(await text(p, '#news'), /目前沒有網路/);
      await p.locator('#dayList [data-open]').first().click();
      assert.ok((await text(p, '#card')).length > 500);
      await p.click('#lands > summary');
      assert.match(await text(p, '#lands'), /911/);
      // A language page leads to the app as well.
      await p.goto(`${s.url}en`);
      assert.equal(p.url(), s.url);
      await p.waitForSelector('#dayList .day');
      assert.equal(await days(), before);
    }),
    s.test('a new version whose files do not come leaves what was kept as it is', async t => {
      const s = await serve(t), p = await visitor(t, {}), give = s.part;
      const stored = () => p.evaluate(async () => (await (await caches.open('page')).match(`${location.origin}/`)).headers.get('x-version'));
      await p.goto(s.url);
      await allKept(p);
      s.page = r => r.end(HTML.replaceAll(fileOf('us-west').slice(7), 'abcdef1234/us-west.json').replace(VERSION.trim(), 'abcdef123456'));
      s.version = r => r.end('abcdef123456\n');
      s.part = (r, path) => path.includes('abcdef1234') ? r.destroy() : give(r, path);
      await p.reload();
      await p.waitForFunction(() => /可能不齊/.test(document.getElementById('news').innerText));
      await p.waitForTimeout(500);
      assert.equal(await stored(), VERSION.trim());
      await p.context().setOffline(true);
      await p.reload();
      await p.waitForSelector('html[data-full]', { state: 'attached' });
      await p.locator('#dayList [data-open=zion]').first().click();
      assert.ok((await text(p, '#card')).length > 500, 'the version before, with all it had');
      // and once they come, the new one takes its place
      s.part = (r, path) => give(r, path.includes('abcdef1234') ? fileOf('us-west') : path);
      await p.context().setOffline(false);
      await p.reload();
      await allKept(p);
      assert.equal(await stored(), 'abcdef123456');
    }),
    s.test('a page kept by the script of the time before the files gives way without a gap', async t => {
      const s = await serve(t), p = await visitor(t, {});
      await p.goto(`${s.url}version.txt`);
      await p.evaluate(async () => (await caches.open('page')).put(`${location.origin}/`, new Response('<title>old</title>', { headers: { 'content-type': 'text/html', 'x-version': '0123456789ab' } })));
      await p.goto(s.url);
      await allKept(p);
      const now = await p.evaluate(async () => [(await (await caches.open('page')).match(`${location.origin}/`)).headers.get('x-version'), (await (await caches.open('parts')).keys()).length]);
      assert.deepEqual(now, [VERSION.trim(), Object.values(FILES).flatMap(Object.keys).length], 'it had everything, and so does this one');
    }),
    s.test('an error on a card can be reported, and nothing written is lost when it does not go through', async t => {
      const sent = [];
      let answer = r => r.abort();
      const p = await open(t, { report: r => { sent.push(r.request().postDataJSON()); return answer(r); }, phone: true, state: { lang: 'en' } });
      await p.evaluate(() => { document.querySelector('#tab-places').click(); document.querySelector('#placeList [data-open=zion]').click(); });
      const box = p.locator('#card .report'), news = box.locator('[role=status]'), send = box.getByRole('button', { name: 'Send' });
      assert.equal(await box.locator('form').isVisible(), false);
      await box.locator('summary').click();
      await send.click();
      assert.match(await news.innerText(), /Choose what is wrong/);
      assert.equal(sent.length, 0);
      await box.locator('select').selectOption('price');
      await box.locator('textarea').fill('It is $35 per car');
      // Escape ends the choice of a Chinese character, so here it does not close the card; and the card may be drawn again meanwhile
      await box.locator('textarea').press('Escape');
      await p.evaluate(() => { const c = document.getElementById('cruise'); c.checked = !c.checked; c.dispatchEvent(new Event('change', { bubbles: true })); });
      assert.deepEqual(await p.evaluate(() => [document.activeElement.name, document.activeElement.value]), ['message', 'It is $35 per car']);
      const edges = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), b = r('#card .body'); return ['select', 'textarea', 'input', 'button'].map(q => r(`#card .report ${q}`)).map(x => Math.round(x.left - b.left) - Math.round(b.right - x.right)); });
      assert.deepEqual(edges, [0, 0, 0, 0], 'as wide on the left as on the right');
      await send.click();
      await p.waitForFunction(() => /not sent/.test(document.querySelector('#card .report [role=status]').textContent));
      assert.equal(await box.locator('textarea').inputValue(), 'It is $35 per car');
      answer = r => r.fulfill({ status: 429 });
      await send.click();
      await p.waitForFunction(() => /Too many/.test(document.querySelector('#card .report [role=status]').textContent));
      answer = r => r.fulfill({ status: 201 });
      await send.click();
      await p.waitForFunction(() => /Thank you/.test(document.querySelector('#card .report [role=status]').textContent));
      assert.equal(await box.locator('textarea').count(), 0);
      const { version, ...rest } = sent.at(-1);
      assert.equal(version, VERSION.trim());
      assert.deepEqual(rest, { about: 'price', message: 'It is $35 per car', source: '', website: '', card: '錫安國家公園 Zion', key: 'zion/', lang: 'en' });
      // another card starts with an empty box
      await p.evaluate(() => { document.querySelector('#tab-places').click(); document.querySelector('#placeList [data-open=bryce]').click(); });
      assert.equal(await box.locator('textarea').inputValue(), '');
    }),
    s.test('a start can be chosen on the map, and the stops nearest to that point are offered', async t => {
      const p = await open(t, { state: { origin: '', selected: [], started: true } });
      const at = id => p.locator(`#leafletMap .dot[data-stop=${id}]`).evaluate(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      const rows = () => p.$$eval('#pickPlace [data-origin]', l => l.map(b => b.dataset.origin));
      await p.click('#originBtn');
      await p.click('[data-from=map]');
      assert.equal(await p.isVisible('#originDialog'), false);
      assert.deepEqual(await rows(), []);
      // The dot of a stop is that stop, and its card stays shut.
      await p.mouse.click(...await at('denver'));
      assert.equal((await rows())[0], 'denver');
      assert.equal((await rows()).length, 3);
      assert.equal(await p.isHidden('#card'), true);
      const lines = () => p.$$eval('#pickPlace [data-origin] small', l => l.map(x => /直線 [\d,.]+ 英里/.test(x.textContent)));
      assert.deepEqual(await lines(), [false, true, true]);
      assert.equal(await p.locator('.tapped').count(), 1);
      assert.equal(await p.locator('#leafletMap .dot.near').count(), 3);
      // Moving the map chooses nothing; a point between the stops says how far each of them is.
      const [x, y] = await at('denver'), before = await p.innerHTML('#pickPlace');
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x - 90, y + 40, { steps: 5 });
      await p.mouse.up();
      assert.equal(await p.innerHTML('#pickPlace'), before);
      const [x2, y2] = await at('denver');
      assert.ok(Math.abs(x2 - x) > 40, 'the map has moved');
      await p.mouse.click(x2 + 60, y2 + 25);
      assert.deepEqual(await lines(), [true, true, true]);
      // Escape leaves everything as it was.
      await p.keyboard.press('Escape');
      assert.equal(await p.isHidden('#pickPlace'), true);
      assert.equal(await p.locator('.tapped, .dot.near').count(), 0);
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).origin), '');
      await p.click('#originBtn');
      await p.click('[data-from=map]');
      await p.mouse.click(...await at('denver'));
      await p.click('#pickPlace [data-origin=denver]');
      assert.equal(await p.isHidden('#pickPlace'), true);
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.sjrt01_state).origin), 'denver');
      // The end is chosen the same way, and cannot be the start.
      await p.click('#endBtn');
      assert.equal(await p.locator('[data-from=me]').count(), 0);
      await p.click('[data-from=map]');
      await p.mouse.click(...await p.locator('#leafletMap .pin.start').first().evaluate(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
      assert.equal((await rows()).includes('denver'), false);
    }),
    s.test('a place chosen on the map goes back into the planner it was asked for by', async t => {
      const p = await open(t, { phone: true, state: { origin: '', selected: [], started: false } });
      await p.click('#planDialog [data-field=planOrigin]');
      await p.click('[data-from=map]');
      assert.equal(await p.isVisible('#planDialog'), false);
      await p.click('#pickPlace .x');
      assert.equal(await p.isVisible('#planDialog'), true);
      await p.click('#planDialog [data-field=planOrigin]');
      await p.click('[data-from=map]');
      await p.waitForTimeout(300);
      await p.touchscreen.tap(190, 330);
      const [id, name] = await p.locator('#pickPlace [data-origin]').first().evaluate(b => [b.dataset.origin, b.querySelector('b').textContent]);
      // Left and right margins are the same, and the point is not under the sheet.
      const box = await p.evaluate(() => { const r = e => document.querySelector(e).getBoundingClientRect(), s = r('#pickPlace'), l = r('#pickPlace ul'); return [l.left - s.left, s.right - l.right, r('.tapped').bottom < s.top]; });
      assert.equal(Math.round(box[0]), Math.round(box[1]));
      assert.equal(box[2], true);
      await p.click(`#pickPlace [data-origin="${id}"]`);
      assert.equal(await p.isVisible('#planDialog'), true);
      assert.equal(await text(p, '[data-field=planOrigin] b'), name);
    }),
    s.test('the place of the visitor is asked for on a press only, shown live, and kept nowhere', async t => {
      const p = await open(t, { state: { origin: '', selected: [], started: true }, geo: { latitude: 39.9312, longitude: -105.1034, accuracy: 900 } });
      const mid = () => p.evaluate(() => { const r = e => { const b = document.querySelector(e).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, a = r('.me'), b = r('#stage'); return Math.hypot(a[0] - b[0], a[1] - b[1]); });
      assert.equal(await p.locator('.me').count(), 0);
      await p.click('#originBtn');
      await p.click('[data-from=me]');
      await p.waitForSelector('#pickPlace [data-origin]');
      assert.equal(await p.locator('#pickPlace [data-origin]').first().getAttribute('data-origin'), 'denver');
      assert.equal(await p.locator('.me').count(), 1);
      await p.click('#pickPlace [data-origin=denver]');
      assert.equal(await p.locator('.me').count(), 0, 'gone with the question');
      const live = p.locator('#locateBtn');
      await live.click();
      await p.waitForSelector('.me');
      assert.equal(await live.getAttribute('aria-pressed'), 'true');
      assert.ok(await mid() < 3);
      assert.ok(+await text(p, '#zoomLevel') >= 13);
      await p.waitForTimeout(400);
      await p.context().setGeolocation({ latitude: 39.99, longitude: -105.2, accuracy: 15 });
      await p.waitForFunction(() => !document.querySelector('#leafletMap path.leaflet-interactive[stroke="#1a73e8"], #leafletMap path[stroke="#1a73e8"]')); // so sure that no ring is needed
      assert.ok(await mid() < 3, 'the map goes along');
      // Whoever moves the map is left alone until the next press.
      await p.mouse.move(800, 400);
      await p.mouse.down();
      await p.mouse.move(650, 300, { steps: 6 });
      await p.mouse.up();
      await p.waitForFunction(() => !document.getElementById('locateBtn').classList.contains('follow'));
      let away = await mid(); // the map glides on for a moment after the hand lets go
      for (let last = -1; last !== away;) { last = away; await p.waitForTimeout(150); away = await mid(); }
      assert.ok(away > 100);
      await p.context().setGeolocation({ latitude: 39.991, longitude: -105.2, accuracy: 15 });
      await p.waitForTimeout(500);
      assert.ok(Math.abs(await mid() - away) < 60);
      await live.click();
      assert.ok(await mid() < 3);
      await live.click();
      assert.equal(await live.getAttribute('aria-pressed'), 'false');
      assert.equal(await p.locator('.me').count(), 0);
      const kept = await p.evaluate(() => JSON.stringify({ ...localStorage }) + location.href);
      assert.equal(/39\.9[39]|105\.[12]0/.test(kept + p.urls.join()), false);
    }),
    s.test('a refused or missing place is explained, and nothing asks for it by itself', async t => {
      const p = await open(t, { state: { origin: '', selected: [], started: true, lang: 'en' } });
      await p.click('#originBtn');
      assert.equal(await p.isHidden('#meNews'), true);
      await p.click('[data-from=me]');
      await p.waitForFunction(() => /does not allow/.test(document.getElementById('meNews').textContent));
      assert.equal(await p.isVisible('#originDialog'), true);
      await p.keyboard.press('Escape');
      await p.click('#locateBtn');
      await p.waitForFunction(() => /does not allow/.test(document.getElementById('toast').textContent));
      assert.equal(await p.getAttribute('#locateBtn', 'aria-pressed'), 'false');
      const none = await open(t, { state: { origin: '', selected: [], started: true }, quiet: true });
      await none.click('#originBtn');
      assert.equal(await none.locator('[data-from]').count(), 1);
      assert.equal(await none.isHidden('#locateBtn'), true);
    }),
    s.test('on Google in China the place of the visitor and a tap on the map take the offset into account', async t => {
      const p = await open(t, { google: true, state: { origin: '', selected: [], started: true }, geo: { latitude: 39.9087, longitude: 116.3975, accuracy: 300 } });
      await useGoogle(p);
      await p.click('#locateBtn');
      await p.waitForSelector('#googleMap .me');
      const ring = () => p.evaluate(() => [...__g.rings].map(r => [r.o.center.lat, r.o.center.lng, r.o.radius]));
      const [[lat, lng, radius], ...more] = await ring();
      assert.equal(more.length, 0);
      assert.equal(radius, 300);
      assert.ok(Math.abs(lat - 39.9101) < 0.0005 && Math.abs(lng - 116.4037) < 0.0005, `${lat}, ${lng}`);
      await p.click('#basemap [data-base=satellite]');
      assert.deepEqual((await ring())[0].slice(0, 2), [39.9087, 116.3975]);
      await p.click('#basemap [data-base=roadmap]');
      // The point tapped lies on the dot, so both are the same place on earth.
      const same = async () => {
        await p.click('#originBtn');
        await p.click('[data-from=map]');
        const c = await p.locator('#googleMap .me').evaluate(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
        await p.mouse.click(...c);
        const d = await p.locator('#googleMap .tapped').evaluate(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
        assert.ok(Math.hypot(c[0] - d[0], c[1] - d[1]) < 2, `${c} ${d}`);
        assert.equal(await p.locator('#pickPlace [data-origin]').first().getAttribute('data-origin'), 'beijing');
      };
      await same();
    }),
    s.test('a new trip asks for its start again, and the trip on the map stays until the new one is taken', async t => {
      const p = await open(t, { state: { end: 'hoover', recent: ['la', 'seattle'] }, geo: { latitude: 48.8584, longitude: 2.2945, accuracy: 60 } });
      const value = f => text(p, `[data-field=${f}] b`), saved = () => p.evaluate(() => { const { origin, end, selected } = JSON.parse(localStorage.sjrt01_state); return [origin, end, selected.length]; }), was = await saved();
      await p.click('[data-tool=plan]');
      assert.equal(await p.isVisible('#originDialog'), true);
      assert.equal(await p.locator('[data-from]').count(), 2);
      assert.match(await text(p, '[data-again]'), /^調整目前的行程\s*洛杉磯 \/ \d+ 天$/);
      // Put aside, nothing of the last trip is in the plan, and it is still on the map.
      await p.keyboard.press('Escape');
      assert.deepEqual([await value('planOrigin'), await value('planEnd')], ['請選擇', '回到起點']);
      assert.ok(await p.isDisabled('#planApply'));
      await p.click('#planDialog [data-close]');
      assert.deepEqual(await saved(), was);
      // Where the visitor is becomes the start, with nothing else carried over.
      await p.click('[data-tool=plan]');
      await p.click('[data-from=me]');
      await p.click('#pickPlace [data-origin=paris]');
      assert.deepEqual([await value('planOrigin'), await value('planEnd'), await value('planTour')], ['巴黎', '回到起點', '挑一條']);
      assert.deepEqual(await saved(), was);
      await p.click('#planApply');
      assert.deepEqual((await saved()).slice(0, 2), ['paris', '']);
      // The trip on the map can be changed instead: all of it is there.
      await p.selectOption('#recentSelect', '0');
      await p.click('[data-tool=plan]');
      await p.click('[data-again]');
      assert.equal(await p.isVisible('#originDialog'), false);
      assert.deepEqual([await value('planOrigin'), await value('planEnd')], ['洛杉磯', '胡佛水壩']);
    }),
    s.test('the map stops at its top and its bottom, however it is moved, and still goes round sideways', async t => {
      // How far the world reaches over the top and the bottom of the box; less than nothing is a blank.
      // One picture says it: its row, and how high it is.
      const over = p => p.evaluate(() => {
        const box = document.getElementById('leafletMap').getBoundingClientRect(), tile = document.querySelector('#leafletMap .leaflet-tile-container:last-child .leaflet-tile');
        const at = tile.getBoundingClientRect(), [, z, y] = tile.firstChild.src.match(/tile\/(\d+)\/(\d+)/).map(Number), top = at.top - y * at.height;
        return [box.top - top, top + 2 ** z * at.height - box.bottom].map(Math.round);
      });
      const inside = async (p, what) => { const o = await over(p); assert.ok(Math.min(...o) >= -1, `${what}: ${o}`); };
      const p = await open(t, { phone: true }), cdp = await p.context().newCDPSession(p);
      const touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
      for (const by of [430, -430]) {
        for (let i = 0; i < 9; i++) {
          const y = 330 - by / 2;
          await touch('touchStart', [60, y]);
          for (let k = 1; k <= 6; k++) await touch('touchMove', [60, y + by * k / 6]);
          await inside(p, `finger down, ${by}`);
          await touch('touchEnd');
          await p.waitForTimeout(120);
        }
        await p.waitForTimeout(700);
        await inside(p, `dragged ${by}`);
        // Two fingers draw the map together right at the edge.
        await touch('touchStart', [195, 180], [195, 480]);
        for (let k = 1; k <= 8; k++) { await touch('touchMove', [195, 180 + 16 * k], [195, 480 - 16 * k]); await p.waitForTimeout(16); await inside(p, `pinched after ${by}, ${k}`); }
        await touch('touchEnd');
        await p.waitForTimeout(700);
        await inside(p, `after the pinch, ${by}`);
      }
      // The southernmost stop can still stand in the middle.
      await p.evaluate(() => { location.hash = '#trip?o=ushuaia&e=ushuaia&s=ushuaia'; });
      await p.reload();
      await p.waitForTimeout(900);
      const [y, half] = await p.evaluate(() => { const r = e => e.getBoundingClientRect(), box = r(document.getElementById('leafletMap')), dot = r(document.querySelector('#leafletMap .pin.start')); return [dot.y + dot.height / 2 - box.y, box.height / 2]; });
      assert.ok(Math.abs(y - half) < 40, `${y} ${half}`);
      // On a tall screen the whole world would be lower than the screen: it cannot be made that small.
      const wide = await open(t);
      await wide.setViewportSize({ width: 1700, height: 1300 });
      for (let i = 0; i < 6; i++) { await wide.click('#zoomOut'); await wide.waitForTimeout(300); }
      await inside(wide, 'zoomed out');
      assert.equal(await text(wide, '#zoomLevel'), '3');
      // Sideways it is free: at this size half a world is 1,024 pixels.
      const dots = () => wide.$$eval('#leafletMap .dot', all => all.map(e => Math.round(e.getBoundingClientRect().x)).join());
      const before = await dots();
      await wide.mouse.move(1500, 700);
      await wide.mouse.down();
      await wide.mouse.move(900, 700, { steps: 6 });
      await wide.mouse.up();
      await wide.waitForTimeout(900);
      assert.notEqual(await dots(), before);
      await inside(wide, 'moved sideways');
    }),
    s.test('on a phone a tap and a second touch zoom the map with one finger, and a tap on a dot still opens its card', async t => {
      const p = await open(t, { phone: true, state: { origin: '', selected: [], started: true } }), cdp = await p.context().newCDPSession(p);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
      const zoom = () => text(p, '#zoomLevel').then(Number);
      // a touch while the map still moves from the last one is left alone, and on a busy computer that takes longer
      const rest = async () => { await p.waitForTimeout(450); await p.waitForFunction(() => !document.querySelector('#leafletMap .leaflet-zoom-anim')); };
      const dot = id => p.locator(`#leafletMap .dot[data-stop=${id}]`).evaluate(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      // Sent in one go: waiting for each answer, the 17 MB of a page another test opens may come in between, and then the second touch is too late.
      const quick = (x, y, ...types) => Promise.all(types.map(type => type === 'touchEnd' ? touch(type) : touch(type, x, y)));
      const pull = async (x, y, by) => {
        await quick(x, y, 'touchStart', 'touchEnd', 'touchStart');
        for (let i = 1; i <= 8; i++) { await touch('touchMove', x, y + by * i / 8); await p.waitForTimeout(16); }
        await touch('touchEnd');
        await rest();
      };
      const z = await zoom(), [x, y] = await dot('denver');
      // Down brings the map nearer, and the place under the finger stays under it.
      await pull(x, y, 170);
      assert.equal(await zoom(), z + 2);
      assert.equal(await p.isHidden('#card'), true, 'the first tap opened no card');
      const now = await dot('denver');
      assert.ok(Math.hypot(now[0] - x, now[1] - y) < 4, `${now} ${x},${y}`);
      await pull(x, y, -90);
      assert.equal(await zoom(), z + 1);
      await pull(x, y, -35); // a short pull is one step
      assert.equal(await zoom(), z);
      // Two short taps are one step nearer.
      await quick(x, y, 'touchStart', 'touchEnd', 'touchStart', 'touchEnd');
      await rest();
      assert.equal(await zoom(), z + 1);
      // Slow taps are two taps, and a finger that only moves the map does not zoom it.
      const free = await p.evaluate(() => { // where no pin is near: its card would move the map
        const pins = [...document.querySelectorAll('#leafletMap .item')].map(e => e.getBoundingClientRect()).filter(r => r.width);
        for (let y = 480; y > 180; y -= 10) for (let x = 40; x < 330; x += 10) if (pins.every(r => Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y) > 45)) return [x, y];
      });
      await p.touchscreen.tap(...free);
      await p.waitForTimeout(500);
      await p.touchscreen.tap(...free);
      await rest();
      assert.equal(await p.isHidden('#card'), true);
      await touch('touchStart', 150, 300);
      for (let i = 1; i <= 6; i++) await touch('touchMove', 150 + 15 * i, 300);
      await touch('touchEnd');
      await rest();
      assert.equal(await zoom(), z + 1);
      const [a, b] = await dot('denver');
      assert.ok(a - x > 50, 'the map was moved');
      await p.touchscreen.tap(a, b);
      await p.waitForSelector('#card:not([hidden])');
      assert.match(await text(p, '#cardTitle'), /丹佛/);
    }),
    s.test('the address without https leads on, with the trips saved there and without a key', async t => {
      const p = await visitor(t, null, { serviceWorkers: 'block' }), old = 'http://roadtripbutler.com/', now = 'https://roadtripbutler.com/';
      await p.context().route(/^https?:\/\/roadtripbutler\.com\/((plain)?$|parts\/)/, r => r.request().url().includes('/parts/') ? r.fulfill({ contentType: 'application/json', body: partOf(new URL(r.request().url()).pathname) }) : r.fulfill({ contentType: 'text/html; charset=utf-8', body: r.request().url().endsWith('plain') ? '<p>' : HTML }));
      const trips = [{ origin: 'seattle', end: '', selected: ['seattle', 'rainier'], days: 2 }];
      await p.goto(`${old}plain`);
      await p.evaluate(x => { localStorage.sjrt01_state = JSON.stringify(x); localStorage.sjrt01_gmaps_key = 'secret'; }, { ...TRIP, trips });
      await p.goto(old).catch(() => { /* sent on before it was done */ });
      await p.waitForURL(now);
      await p.waitForSelector('#dayList .day');
      const saved = await p.evaluate(() => ({ state: JSON.parse(localStorage.sjrt01_state), key: localStorage.sjrt01_gmaps_key }));
      assert.deepEqual([saved.state.origin, saved.state.selected.length, saved.state.trips[0]?.origin, saved.key], ['la', TRIP.selected.length, 'seattle', undefined]);
      // Anyone can write such a link: it changes nothing for who has trips here, and brings nothing that could be read as markup.
      const link = x => `${now}#moved=${encodeURIComponent(JSON.stringify(x))}`, state = () => p.evaluate(() => localStorage.sjrt01_state);
      await p.goto(`${now}plain`);
      await p.goto(link({ ...TRIP, origin: 'nyc' }));
      await p.waitForSelector('#dayList .day');
      assert.equal(JSON.parse(await state()).origin, 'la');
      for (const bad of [{ ...TRIP, preset: '<img src=x onerror=alert(1)>' }, { ...TRIP, 'a"b': 1 }]) {
        await p.goto(`${now}plain`);
        await p.evaluate(() => localStorage.clear());
        await p.goto(link(bad));
        await p.waitForSelector('#dayList > *');
        assert.equal(JSON.parse(await state()).origin, '');
        assert.equal(p.url(), now);
      }
    }),
    s.test('the trip before the trip: every stop once in the order of the drive, no photo twice, each with whose it is', async t => {
      const { photos, more } = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8')), box = '#journalBody';
      const p = await open(t, { locale: 'zh-TW', state: { origin: 'lv', selected: ['lv', 'zion', 'bryce', 'ac', 'mv', 'gc'], states: [], tripDays: 9, planned: true, startDate: '2027-05-04' } });
      const fetched = () => p.urls.filter(u => u.includes('/photos/')).length;
      await p.waitForSelector('#tripTools [data-tool=journal]');
      assert.equal(fetched(), 0, 'nothing is fetched for it before it opens');
      await p.click('#tripTools [data-tool=journal]');
      const seen = await p.$$eval(`${box} .shot`, l => l.map(f => ({ src: f.querySelector('img').getAttribute('src'), lazy: f.querySelector('img').loading === 'lazy', told: f.querySelector('small:last-child').innerText, from: f.querySelector('small a')?.href, cover: !!f.closest('.cover') })));
      assert.ok(seen.length > 9 && new Set(seen.map(x => x.src)).size === seen.length, 'no photo twice');
      assert.deepEqual(seen.map(x => x.cover), seen.map((_, i) => !i), 'one on the cover, before all others');
      assert.deepEqual(seen.map(x => x.lazy), seen.map((_, i) => !!i), 'only that one is fetched at once');
      for (const x of seen) {
        const [, id, n] = x.src.match(/^photos\/(\w+?)-(l|\d)\.webp\?v=\w{8}$/), from = n === 'l' ? photos[id] : more[id][n - 2];
        assert.ok(x.told.includes(`照片：${from.by}`) && x.from === from.page, x.src);
      }
      assert.match(await text(p, `${box} .cover`), new RegExp(`照片 ${seen.length} 張`));
      const stops = await p.$$eval(`${box} h4`, l => l.map(e => e.innerText));
      assert.deepEqual([...stops].sort(), [...new Set(stops)].sort());
      assert.equal(stops.length, 6);
      assert.equal(stops[0], '拉斯維加斯');
      assert.match(await text(p, `${box} .leaf`), /5月往年平均/);
      // What the drive needs to know, parking and the size of a van, is for the cards.
      assert.doesNotMatch(await text(p, box), /露營車|停車場|接駁車/);
      // Where the rules keep our photos off, the official pages. Our own photo names us and links to no page.
      const canyon = p.locator(`${box} article`, { has: p.locator('[data-stop=ac]') });
      assert.deepEqual(await canyon.locator('.official a').evaluateAll(l => l.map(a => a.href)), JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8')).elsewhere.ac.map(x => x.url));
      assert.equal(await p.locator(`${box} .official`).count(), 1);
      assert.equal(photos.mv.terms, 'own');
      assert.deepEqual(seen.filter(x => x.src.startsWith('photos/mv-l.webp')).map(x => [x.told, x.from ?? null]), [['照片：RoadTrip Butler', null]]);
      // The menu leads to a day and names the one in view; a photo opens large over the journal and says its terms.
      const days = await p.$$eval('#journalJump option', l => l.map(o => o.value)), last = days.at(-1);
      assert.equal(days.length, await p.locator(`${box} .leaf`).count());
      await p.selectOption('#journalJump', last);
      assert.ok(await p.evaluate(i => { const r = document.querySelector(`#journalBody [data-leaf="${i}"]`).getBoundingClientRect(), b = document.querySelector('#journalBody').getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom + 1 || r.top - b.top < 40; }, last));
      const one = p.locator(`${box} .shots [data-shot=zion]`).first(), [id, n, at] = await one.evaluate(b => [b.dataset.shot, +b.dataset.n, b.closest('.leaf').dataset.leaf]);
      await one.scrollIntoViewIfNeeded();
      await p.waitForFunction(x => document.querySelector('#journalJump').value === x, at);
      await one.click();
      await p.waitForFunction(() => document.querySelector('#photoDialog img')?.naturalWidth);
      assert.equal((await p.getAttribute('#photoDialog img', 'src')).split('?')[0], `photos/${id}-${n + 1}.webp`);
      assert.match(await text(p, '#photoDialog .told'), /照片：NPS.*美國政府作品，公有領域/s);
      await p.keyboard.press('Escape');
      assert.ok(await p.isHidden('#photoDialog') && await p.isVisible('#journalDialog'), 'only the photo closes');
      assert.equal(await p.evaluate(() => document.activeElement.dataset.shot), id);
      // Closed and opened again it goes on where it was left; the link of a stop leads to its card.
      await p.click('#journalDialog [data-close]');
      await p.click('#tripTools [data-tool=journal]');
      assert.equal(await p.inputValue('#journalJump'), at);
      await p.locator(`${box} [data-stop=bryce]`).click();
      assert.ok(await p.isHidden('#journalDialog'));
      assert.match(await text(p, '#card h2'), /布萊斯/);
    }),
    s.test('the journal on a phone fills the screen, with equal margins; a saver gets one small photo a stop, and without a network the words stay', async t => {
      const state = { lang: 'en', origin: 'lv', selected: ['lv', 'zion', 'bryce', 'gc'], states: [], tripDays: 7, planned: true }, box = '#journalBody';
      const opened = async more => { const p = await open(t, { phone: true, state, ...more }); await p.evaluate(() => document.querySelector('[data-tool=journal]').click()); await p.waitForSelector(`${box} .leaf`); return p; };
      for (const lang of ['zh-TW', 'ar']) {
        const p = await opened({ state: { ...state, lang } });
        assert.deepEqual(await p.locator('#journalDialog').boundingBox(), { x: 0, y: 0, width: 390, height: 844 });
        const sides = await p.$$eval(`${box} .cover, ${box} .shot, ${box} .leaf`, l => l.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right)]; }));
        assert.ok(sides.every(([a, b]) => Math.abs(a - b) <= 1 && a === sides[0][0]), JSON.stringify(sides));
        assert.ok(await p.evaluate(() => { const b = document.querySelector('#journalBody'); return b.scrollWidth <= b.clientWidth; }), lang);
      }
      const saver = await open(t, { phone: true, state });
      await saver.evaluate(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
      await saver.evaluate(() => document.querySelector('[data-tool=journal]').click());
      assert.deepEqual((await saver.$$eval(`${box} .shot img`, l => l.map(e => e.getAttribute('src').split('?')[0]))).sort(), ['bryce', 'gc', 'lv', 'zion'].map(x => `photos/${x}.webp`));
      assert.match(await text(saver, `${box} .cover`), /data saver is on/);
      const p = await opened({ photos: { off: true } });
      await p.waitForSelector(`${box} .cover .shot.lost`, { state: 'attached' });
      assert.match(await text(p, `${box} .cover`), /Some photos did not load/);
      assert.ok(await p.isHidden(`${box} .cover .shot`), 'no empty frame, and no credit for what is not there');
      assert.match(await text(p, `${box} .leaf`), /Las Vegas/);
    }),
    s.test('the journal of a trip with a cruise names the calls, and tells the days on board as one', async t => {
      const p = await open(t, { state: { lang: 'en', origin: 'portland', selected: ['portland', 'seattle'], states: [], tripDays: 12, planned: true, startDate: '2027-06-10', voyage: { port: 'port_seattle', trip: '阿拉斯加內灣航線（來回）', nights: 7 } } });
      await p.click('#tripTools [data-tool=journal]');
      const sea = p.locator('#journalBody .leaf', { hasText: 'Ports of call' });
      assert.equal(await sea.count(), 1);
      assert.match(await sea.innerText(), /Days? \d+[–-]\d+[\s\S]*Juneau → Skagway → Sitka/);
      assert.equal(await p.locator('#journalBody h4').count(), 2, 'the pier is no stop of its own');
    }),
    s.test('a photo comes with the card and opens large', async t => {
      const seen = p => p.urls.filter(u => u.includes('/photos/')).map(u => u.split('/').pop().split('?')[0]), box = '#card .photo', big = '#photoDialog img';
      const show = async (p, id, typed) => { await p.click('#tab-places'); await p.fill('#placeSearch', typed); await p.click(`#placeList [data-open=${id}]`); };
      const loaded = (p, sel) => p.waitForFunction(x => document.querySelector(x)?.naturalWidth, sel);
      const { photos, elsewhere } = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8'));
      const p = await open(t);
      await show(p, 'fourcorners', '四角紀念碑');
      assert.equal(await p.locator(box).count(), 0, 'no photo, no empty space');
      // A place whose rules keep our photos off: the card says why and links the official ones.
      assert.match(await text(p, '#card .official'), /^在這裡拍的照片要有當地許可才能公開。官方照片：/);
      assert.deepEqual(await p.$$eval('#card .official a', l => l.map(a => [a.href, a.target, a.rel])), elsewhere.fourcorners.map(x => [x.url, '_blank', 'noopener']));
      assert.deepEqual(seen(p), [], 'nothing is fetched before a card with a photo opens');
      await show(p, 'arches', '拱門國家公園');
      await loaded(p, `${box} img`);
      assert.deepEqual(seen(p), ['arches.webp']);
      assert.equal(await p.locator('#card .official').count(), 0);
      assert.ok(await p.evaluate(() => document.querySelector('#card .body').firstElementChild.matches('.photo')));
      assert.match((await text(p, `${box} figcaption`)).replace(/\s+/g, ' '), /^精緻拱門 照片：NPS ?來源：nps\.gov$/);
      const source = p.locator(`${box} figcaption a`);
      assert.deepEqual([await source.getAttribute('href'), await source.getAttribute('target'), await source.getAttribute('rel')], [photos.arches.page, '_blank', 'noopener']);
      assert.ok((await source.boundingBox()).height >= 24, 'easy to hit');
      // The rates arrive a moment after a currency is chosen and draw the card again: the picture stays the same one, and keeps the focus.
      await p.evaluate(() => {
        const s = document.querySelector('#card [data-currency]'), b = document.querySelector('#card .photo button');
        b.mark = 1;
        s.value = 'TWD';
        s.dispatchEvent(new Event('change', { bubbles: true }));
        b.focus();
      });
      await p.waitForSelector('#card .fx', { state: 'attached' });
      assert.ok(await p.evaluate(() => document.activeElement.matches('#card .photo button') && document.activeElement.mark === 1));
      await p.click(`${box} button`);
      await loaded(p, big);
      assert.deepEqual(seen(p), ['arches.webp', 'arches-l.webp']);
      const [w, h] = photos.arches.size, r = await p.locator(big).boundingBox(), view = p.viewportSize();
      assert.ok(Math.abs(r.width / r.height - w / h) < 0.01 && r.height > view.height * 0.7, 'the whole photo, as large as fits');
      const d = await p.locator('#photoDialog').boundingBox();
      assert.ok(d.y >= 0 && d.y + d.height <= view.height, 'nothing to scroll');
      assert.match(await text(p, '#photoDialog .told'), /精緻拱門\s+照片：NPS.*來源：National Park Service.*美國政府作品，公有領域/s);
      assert.equal(await p.getAttribute('#photoDialog a', 'href'), photos.arches.page);
      await p.keyboard.press('Escape');
      assert.ok(await p.isHidden('#photoDialog') && await p.isVisible('#card'), 'only the photo closes');
      assert.ok(await p.evaluate(() => document.activeElement.matches('#card .photo button')));
      await p.click(`${box} button`);
      await p.click('#photoDialog [data-close]');
      assert.ok(await p.isHidden('#photoDialog'));
      for (const [lang, by, close, from] of [['en', 'Photo: NPS', 'Close', 'Source: nps.gov'], ['zh-CN', '照片：NPS', '关闭', '来源：nps.gov'], ['ar', 'الصورة: NPS', 'إغلاق', 'المصدر: nps.gov'], ['fr-FR', 'Photo : NPS', 'Fermer', 'Source : nps.gov']]) {
        await p.selectOption('#langSelect', lang);
        await loaded(p, `${box} img`);
        const says = (await text(p, `${box} figcaption`)).replace(/[\u2068\u2069]/g, '');
        assert.ok(says.includes(by) && says.includes(from) && says.includes(lang === 'zh-CN' ? '精致拱门' : 'Delicate Arch'), `${lang}: ${says}`);
        await p.click(`${box} button`);
        assert.equal(await p.getAttribute('#photoDialog [data-close]', 'aria-label'), close);
        await p.keyboard.press('Escape');
      }
      // With a licence: the photographer, the source and the terms can all be opened, and it says that the photo was cut.
      await p.selectOption('#langSelect', 'ja');
      for (const [id, typed, by, links] of [
        ['rotorua', 'Rotorua', '写真：Brian Taylor', [photos.rotorua.author, photos.rotorua.page, 'https://creativecommons.org/licenses/by/2.0/']],
        ['yakushima', '屋久島', '写真：環境省', [photos.yakushima.page, 'https://www.digital.go.jp/resources/open_data/public_data_license_v1.0']],
        ['kalbarri', 'Kalbarri', '写真：robertpaulyoung', [photos.kalbarri.page, 'https://creativecommons.org/licenses/by/2.0/']],
        ['dubrovnik', 'Dubrovnik', '写真：Diego Delso', [photos.dubrovnik.page, 'https://creativecommons.org/licenses/by-sa/3.0/']],
      ]) {
        await show(p, id, typed);
        await loaded(p, `${box} img`);
        assert.ok((await text(p, `${box} figcaption`)).includes(by), id);
        await p.click(`${box} button`);
        await loaded(p, big);
        assert.deepEqual(await p.$$eval('#photoDialog a', l => l.map(a => a.href)), links);
        assert.match(await text(p, '#photoDialog .told'), /RoadTrip Butlerが縮小・トリミング/);
        // These licences also ask for the title that the photographer gave.
        assert.equal((await text(p, '#photoDialog .told')).includes(`原題：${photos[id].title}`), !!photos[id].title);
        // ShareAlike: the cut photo stays under the same licence, and the page says so.
        assert.equal((await text(p, '#photoDialog .told')).includes('切り抜いた写真にも同じライセンスが適用されます'), id === 'dubrovnik');
        await p.keyboard.press('Escape');
      }
      // A phone: as far from the left edge as from the right, a quarter of the screen at most, and the large one from edge to edge.
      const m = await open(t, { phone: true, state: { lang: 'en', selected: ['la', 'yellowstone', 'delawaregap'] } });
      for (const id of ['yellowstone', 'delawaregap']) {
        await m.evaluate(x => document.querySelector(`#dayList [data-open=${x}]`).click(), id);
        await loaded(m, `${box} img`);
        const c = await m.locator('#card').boundingBox(), f = await m.locator(`${box} button`).boundingBox(), whole = await m.locator(box).boundingBox();
        assert.ok(Math.abs(f.x - c.x - (c.x + c.width - f.x - f.width)) < 1, 'even margins');
        assert.ok(whole.height < 211 && !await m.evaluate(() => document.querySelector('#card .body').scrollWidth > document.querySelector('#card .body').clientWidth));
        await m.click(`${box} button`);
        await loaded(m, big);
        const i = await m.locator(big).boundingBox(), v = m.viewportSize();
        assert.ok(i.x === 0 && Math.abs(i.width - v.width) < 1 && i.y >= 0 && i.y + i.height <= v.height, id);
        await m.click('#photoDialog [data-close]');
      }
    }),
    s.test('without a signal a card does without its photo', async t => {
      const photos = { off: true }, p = await open(t, { photos });
      const show = () => p.evaluate(() => document.querySelector('#dayList [data-open=zion]').click());
      await show();
      await p.waitForFunction(() => document.querySelector('#card .photo')?.hidden);
      assert.match(await text(p, '#card .body'), /錫安|公園/);
      await p.selectOption('#card [data-currency]', 'TWD');
      await p.waitForSelector('#card .fx', { state: 'attached' });
      assert.ok(await p.isHidden('#card .photo'), 'stays away while the card is open');
      photos.off = false;
      await show();
      await p.waitForFunction(() => document.querySelector('#card .photo img').naturalWidth);
      assert.ok(await p.isVisible('#card .photo'), 'is asked for again the next time');
      photos.off = true;
      await p.click('#card .photo button');
      await p.waitForFunction(() => /大圖沒有載下來/.test(document.querySelector('#photoDialog').innerText));
      photos.off = false;
      await p.click('#photoDialog [data-close]');
      await p.click('#card .photo button');
      await p.waitForFunction(() => document.querySelector('#photoDialog img')?.naturalWidth);
    })
  ]);
});
