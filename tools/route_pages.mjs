// One page per suggested route, for whoever searches for a road trip through a certain region: every day of it, what to
// see at each stop, what is closed or has to be booked, and where that was read. Only in the languages the texts exist in.
import { ICON_CSS } from './logo.mjs';
export const ROUTE_LANGS = ['en', 'zh-TW', 'zh-CN'];
export const slugOf = id => id.replaceAll('_', '-');

// title: the second form is for a name with a colon of its own.
const TEXTS = {
  en: {
    title: ['{name}: {n}-day road trip itinerary', '{name} ({n}-day road trip itinerary)'], about: 'About {n} days from {a} to {b}, {stops} stops: {how}.', loop: 'About {n} days from {a} and back, {stops} stops: {how}.', drive: '{dist} by car in about {h}',
    desc: 'Day-by-day route with places to see, opening hours, closures, and what to book first.', days: 'Day by day', none: 'No driving', flight: 'by plane', ferry: 'by ferry', stops: 'Stops on this route', sights: 'What to see', know: 'Good to know', shut: 'Closures and limits', map: 'Open this route on the map',
    change: 'On the map you can change the start, the dates, the days, and how long you drive each day.', shape: 'Shape of the route, with the stops numbered in order', more: 'More routes: {c}', home: 'Suggested routes',
    made: 'Our planner works out the days, distances, and driving times for the middle of the best season, without live traffic. Opening hours and closures were read on the pages listed with each stop, on the dates shown, so check again before you go.', source: 'Sources, checked {d}',
  },
  'zh-TW': {
    title: ['{name}：{n} 天自駕行程', '{name}（{n} 天自駕行程）'], about: '從{a}到{b}，約 {n} 天，共 {stops} 站：{how}。', loop: '從{a}出發再回到{a}，約 {n} 天，共 {stops} 站：{how}。', drive: '開車 {dist}，約 {h}',
    desc: '每天怎麼走、每站看什麼、開放時間、哪裡封閉、哪些要先預約。', days: '每天的路線', none: '不開車', flight: '搭飛機', ferry: '搭渡輪', stops: '路線上的每一站', sights: '看什麼', know: '先知道', shut: '封閉與限制', map: '在地圖上打開這條路線',
    change: '在地圖上可以改起點、日期、天數和每天開車的時數。', shape: '路線的形狀，站點依順序編號', more: '更多路線：{c}', home: '推薦路線',
    made: '天數、里程和開車時間由規劃器依最適合的季節估算，不含即時路況。開放時間與封閉資訊是在標示的日期從各站列出的網頁讀到的，出發前請再確認。', source: '資料來源，{d} 查證',
  },
  'zh-CN': {
    title: ['{name}：{n} 天自驾游路线', '{name}（{n} 天自驾游路线）'], about: '从{a}到{b}，约 {n} 天，共 {stops} 站：{how}。', loop: '从{a}出发再回到{a}，约 {n} 天，共 {stops} 站：{how}。', drive: '开车 {dist}，约 {h}',
    desc: '每天怎么走、每站看什么、开放时间、哪里封闭、哪些要提前预约。', days: '每天的路线', none: '不开车', flight: '坐飞机', ferry: '坐渡轮', stops: '路线上的每一站', sights: '看什么', know: '先知道', shut: '封闭与限制', map: '在地图上打开这条路线',
    change: '在地图上可以改起点、日期、天数和每天开车的时数。', shape: '路线的形状，站点按顺序编号', more: '更多路线：{c}', home: '推荐路线',
    made: '天数、里程和开车时间由规划器按最适合的季节估算，不含实时路况。开放时间与封闭信息是在标示的日期从各站列出的网页读到的，出发前请再确认。', source: '资料来源，{d} 查证',
  },
};

export const ROUTE_STYLE = `
.crumbs { margin: 18px 0 14px; color: var(--muted); font-size: 14.5px; }
.crumbs .home { display: inline-flex; align-items: center; gap: 9px; color: var(--ink); font-size: 17px; font-weight: 700; text-decoration: none; vertical-align: middle; }
.crumbs .home::before { content: ""; flex: none; width: 34px; height: 34px; background: ${ICON_CSS} center / contain no-repeat; }
.crumbs .home:hover { text-decoration: underline; }
.whole { white-space: nowrap; }
.warn { margin: 16px 0; padding: 12px 16px; border-radius: 10px; background: var(--sunk); }
.open { display: inline-block; margin: 6px 0; padding: 11px 24px; border-radius: 10px; background: var(--act); color: var(--act-ink); font-weight: 700; text-decoration: none; }
.shape { margin: 22px 0 0; padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--sunk); }
.shape svg { display: block; width: 100%; height: auto; max-width: 640px; margin: 0 auto; }
.shape path { fill: none; stroke: var(--act); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.shape path.sea { stroke-dasharray: 1 7; }
.shape circle { fill: var(--act); stroke: var(--sunk); stroke-width: 2.5; }
.shape text { fill: var(--act-ink); font: 700 16px system-ui, sans-serif; text-anchor: middle; }
.days { margin: 10px 0 0; padding: 0; list-style: none; }
.days li { display: grid; grid-template-columns: 5.6em 1fr; gap: 0 14px; padding: 11px 0; border-bottom: 1px solid var(--line); }
.days b, .days p { margin: 0; }
.days span { display: block; color: var(--muted); font-size: 14.5px; }
.stop { padding-bottom: 8px; border-bottom: 1px solid var(--line); }
.stop h3 small { color: var(--muted); font-size: 15px; font-weight: 400; }
.stop h4 { margin: 14px 0 0; }
.stop p { margin: 4px 0 0; max-width: 72ch; }
.stop p.warn { margin: 10px 0; }
.stop dl { display: grid; grid-template-columns: 9.5em 1fr; gap: 7px 14px; margin: 12px 0 0; }
.stop dt { color: var(--muted); font-size: 15px; font-weight: 700; }
.stop dd { margin: 0; max-width: 66ch; }
.stop ul { margin: 4px 0 0; padding-inline-start: 20px; }
.stop li { margin: 5px 0; max-width: 72ch; }
.src { margin: 14px 0 12px; color: var(--muted); font-size: 13.5px; }
.src a { color: inherit; }
.quiet { color: var(--muted); font-size: 14.5px; }
@media (max-width: 560px) { .days li, .stop dl { grid-template-columns: 1fr; } .stop dl { row-gap: 0; } .stop dd { margin-bottom: 9px; } }
`;

const FIRST = 5; // sights told of a stop; the rest are on the map
const noEmoji = s => s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+\s*/gu, '').trim();

// The line on the ground, turned into a picture 560 wide, so that the numbers can be read on a phone. No map lies under it: tiles may not be copied into a page.
function shapeOf(core, POIS, trip, esc, label) {
  const legs = trip.days.flatMap(d => d.legs).filter(l => l.part === 1), stops = [...new Set(trip.route)];
  const lines = legs.map(l => ({ sea: !!l.sea, pts: l.sea ? [l.from, l.to].map(id => [POIS[id].lat, POIS[id].lon]) : core.roadPath(l.from, l.to) }));
  const all = [...lines.flatMap(l => l.pts), ...stops.map(id => [POIS[id].lat, POIS[id].lon])];
  const east = all.map(p => p[1]), wrap = lon => Math.max(...east) - Math.min(...east) > 180 && lon < 0 ? lon + 360 : lon; // across the date line
  const lats = all.map(p => p[0]), lons = all.map(p => wrap(p[1])), lat0 = Math.max(...lats), lon0 = Math.min(...lons), cos = Math.cos((lat0 + Math.min(...lats)) / 2 * Math.PI / 180);
  const w = Math.max((Math.max(...lons) - lon0) * cos, .05), h = Math.max(lat0 - Math.min(...lats), .05), k = Math.min(496 / w, 340 / h), W = 560, H = Math.max(180, Math.round(h * k + 64)), top = (H - h * k) / 2, left = (W - w * k) / 2;
  const at = ([lat, lon]) => [left + (wrap(lon) - lon0) * cos * k, top + (lat0 - lat) * k], f = n => n.toFixed(1).replace('.0', '');
  const path = l => {
    const out = [];
    for (const q of l.pts.map(at)) if (!out.length || Math.hypot(q[0] - out.at(-1)[0], q[1] - out.at(-1)[1]) >= 2) out.push(q);
    out.push(at(l.pts.at(-1)));
    return `<path${l.sea ? ' class="sea"' : ''} d="M${out.map(q => q.map(f).join(' ')).join('L')}"/>`;
  };
  // Stops close together are moved apart until every number can be read.
  const dots = stops.map(id => at([POIS[id].lat, POIS[id].lon]));
  for (let turn = 0; turn < 200; turn++) for (let i = 0; i < dots.length; i++) for (let j = 0; j < i; j++) {
    const dx = dots[i][0] - dots[j][0], dy = dots[i][1] - dots[j][1], gap = Math.hypot(dx, dy), push = (29 - gap) / 2;
    if (push > 0) for (const [d, s] of [[dots[i], 1], [dots[j], -1]]) { d[0] = Math.min(W - 16, Math.max(16, d[0] + s * push * (gap ? dx / gap : 1))); d[1] = Math.min(H - 16, Math.max(16, d[1] + s * push * (gap ? dy / gap : .3))); }
  }
  return `<figure class="shape"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${lines.map(path).join('')}${dots.map((d, i) => `<circle cx="${f(d[0])}" cy="${f(d[1])}" r="14"/><text x="${f(d[0])}" y="${f(d[1] + 5.6)}">${i + 1}</text>`).join('')}</svg></figure>`;
}

// x: the route with its trip; say: Chinese text → the page's language; the rest as in tools/pages.mjs.
export function routePage({ core, data, x, lang, path, site, say, t, esc, name, stop, unit, facts, near, land, head, style }) {
  const { POIS } = data, own = TEXTS[lang], en = lang === 'en', fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]), trip = x.trip, list = en ? '; ' : '；', comma = en ? ', ' : '，';
  const us = ['US', 'GB'].includes(core.countryOf(POIS[x.origin])), dist = mi => us ? unit(mi, 'mile') : unit(mi * 1.609344, 'kilometer');
  const time = h => { const m = Math.round(h * 12) * 5, a = Math.floor(m / 60), b = m % 60; return [a && unit(a, 'hour'), b && unit(b, 'minute')].filter(Boolean).join(' ') || unit(5, 'minute'); };
  const short = h => h < 1 || (h < 2 && h * 2 % 1 > 0), long = h => h >= 8 ? unit(Math.round(h / 4) / 2, 'day', { unitDisplay: 'long', maximumFractionDigits: 1 }) : short(h) ? unit(Math.round(h * 12) * 5, 'minute') : unit(h, 'hour', { maximumFractionDigits: 1 });
  const stay = s => !s ? '' : !s.max || s.max === s.min ? t(s.max ? 'stayAbout' : 'stayLeast', { h: long(s.min) }) : t('stayRange', { a: long(s.min), b: long(s.max) });
  const day = d => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  const stops = [...new Set(trip.route)], number = Object.fromEntries(stops.map((id, i) => [id, i + 1])), last = trip.route.at(-1), link = id => `<a href="#${id}">${esc(stop(id))}</a>`;
  // What a day or the whole trip is made of: the drive, then the flights and ferries.
  const howFar = (legs, clock, drive, one) => {
    const land = legs.filter(l => !l.sea), sum = k => land.reduce((s, l) => s + l[k], 0), by = k => legs.filter(l => l.sea === k && l.part === 1).length;
    return [land.length && drive(dist(sum('miles')), clock(sum('hours'))), ...[['flight', 'tourFlights'], ['ferry', 'tourFerries']].map(([k, key]) => by(k) && (one && by(k) === 1 ? own[k] : t(key, { n: by(k) })))].filter(Boolean).join(comma);
  };
  const title = fill(own.title[+/[:：]/.test(name)], { name, n: trip.days.length }), about = fill(last === x.origin ? own.loop : own.about, { n: trip.days.length, a: stop(x.origin), b: stop(last), how: howFar(trip.days.flatMap(d => d.legs), h => unit(Math.max(1, Math.round(h)), 'hour'), (dist, h) => fill(own.drive, { dist, h })), stops: stops.length });
  const map = `/#go?lang=${lang}&amp;tour=${x.id}`, out = (url, text) => `<a href="${esc(url)}" rel="noopener">${esc(text)}</a>`;

  const chain = legs => legs.map((l, i) => `${i && legs[i - 1].to === l.from ? '' : `${i ? '<br>' : ''}${link(l.from)}`} → ${link(l.to)}${l.parts > 1 ? ` (${l.part}/${l.parts})` : ''}`).join('');
  const dayRow = (d, i) => {
    const how = howFar(d.legs, time, (dist, h) => `${dist}${comma}${h}`, true) || own.none;
    return `<li><b>${esc(t('dayN', { n: i + 1 }))}</b><p>${chain(d.legs) || link(d.stay || x.origin)}<span>${esc(how)}</span></p></li>`;
  };
  // Where the texts of a stop were read, each page once. Sights nobody looked up one by one go back to Wikivoyage, as on their cards.
  const pagesOf = (p, sights, g) => {
    const seen = new Map(), wiki = sights.some(a => a.brief && !a.sources);
    for (const s of [...(data.CHECKS.stops[p.id]?.sources || []), ...(p.sources || []), ...sights.flatMap(a => a.sources || []), ...(g?.sources || [])]) if (!seen.has(s.url)) seen.set(s.url, s.title);
    const times = {}; // pages without a title in this language go by the name of their site
    return [...seen].map(([url, s]) => { const n = say.title(s, url), i = times[n] = (times[n] || 0) + 1; return out(url, i > 1 ? `${n} (${i})` : n); }).concat(wiki ? `${out('https://en.wikivoyage.org/', 'Wikivoyage')} (CC BY-SA)` : []);
  };
  const stopHtml = id => {
    const p = POIS[id], all = data.CITY_ATTRACTIONS[id] || [], g = data.GUIDES[id], sights = all.slice(0, FIRST);
    const spots = sights.length ? sights.map(a => [a.url ? out(a.url, facts.sight(a)) : esc(facts.sight(a)), say(a.brief ? a.why : a.review.replace(/^客觀真實評價：/, '')), stay(data.STAYS.sights[a.id])]) : (g?.viewpoints || []).slice(0, FIRST).map(v => [esc(facts.guide(v.name)), say(v.note), '']);
    const need = data.STAYS.stops[id], kept = core.planStay(id);
    const notes = [[t('stay'), need && stay(need) + (need.min > kept ? `${en ? '. ' : '。'}${t('stayShort', { h: long(kept) })}` : '')], [t('hours'), p.hours && say(p.hours)], [own.shut, p.cutoff && say(p.cutoff)], [t('booking'), p.reserve && say(p.reserve)], [own.know, p.truth && `${say(noEmoji(p.truth.badge))}${en ? '. ' : '。'}${say(p.truth.fact)}`]].filter(n => n[1]);
    const guide = !sights.length && spots.length ? g : null, from = pagesOf(p, sights, guide), local = p.local || p.localName;
    const when = [data.CHECKS.stops[id] && data.CHECKS.checked, p.checked, guide?.checked, ...sights.map(a => a.sources && a.checked)].filter(Boolean).sort()[0]; // the oldest
    const warn = p.advisory, notice = data.NOTICES?.[id], says = (s, from, d) => `${esc(s)} <span class="src">${from.join(list)}${en ? ', ' : '，'}${esc(t('checkedOn', { d: day(d) }))}</span>`;
    return `<section class="stop" id="${id}">
<h3>${number[id]}. ${esc(stop(id))}${en && local && local !== stop(id) ? ` <small>${esc(local)}</small>` : ''}</h3>
${warn ? `<p class="warn"><b>${esc(t(`warn_${warn.level}`))}</b><br>${says(say(warn.text), [out(warn.url, 'GOV.UK')], warn.updated)}</p>\n` : ''}${notice ? `<p class="warn"><b>${esc(t('notice'))}</b><br>${says(say(notice.text), notice.sources.map(s => out(s.url, say.title(s.title, s.url))), notice.checked)}</p>\n` : ''}<p>${esc(say(p.summary))}</p>
<dl>${notes.map(([h, s]) => `<dt>${esc(h)}</dt><dd>${esc(s)}</dd>`).join('\n')}</dl>
${spots.length ? `<h4>${esc(own.sights)}</h4>\n<ul>${spots.map(([n, s, h]) => `<li><b>${n}</b>${en ? ': ' : '：'}${esc(s)}${h ? ` <span class="quiet">${esc(h)}</span>` : ''}</li>`).join('')}</ul>` : ''}
${from.length ? `<p class="src">${esc(when ? fill(own.source, { d: day(when) }) : t('sources'))}${en ? ': ' : '：'}${from.join(list)}</p>` : ''}
</section>`;
  };
  const crumbs = [['RoadTrip Butler', `/${path}`], [own.home, `/${path}#${core.continentOf(POIS[x.origin]).toLowerCase()}`], [name, `/${path}/${slugOf(x.id)}`]];
  const ld = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, url], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: site + url })) };
  return `<!DOCTYPE html>
<html lang="${en ? 'en' : lang === 'zh-CN' ? 'zh-Hans' : 'zh-Hant'}">
<head>
<meta charset="UTF-8">
<script>if (location.hash.startsWith('#trip?')) location.replace('/' + location.hash)</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
${head({ title: title.length > 45 ? title : `${title} | RoadTrip Butler`, desc: `${about}${en ? ' ' : ''}${own.desc}` })}
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<style>${style}${ROUTE_STYLE}</style>
</head>
<body>
<header>
<nav class="crumbs">${crumbs.slice(0, 2).map(([n, url], i) => `<a${i ? '' : ' class="home"'} href="${url}">${esc(n)}</a>`).join(' / ')} / ${esc(land)}</nav>
<h1>${esc(title).replace(/\d+-day/, '<span class="whole">$&</span>')}</h1>
</header>
<main>
<p>${esc(about)}</p>
${x.months ? `<p>${esc(facts.season(x))}</p>` : ''}
${x.note ? `<p class="warn">${esc(facts.note(x))} ${out(x.note[3], say.title(x.note[2], x.note[3]))}</p>` : ''}
<p><a class="open" href="${map}">${esc(own.map)}</a></p>
<p class="quiet">${esc(own.change)}</p>
${shapeOf(core, POIS, trip, esc, own.shape)}
<h2>${esc(own.days)}</h2>
<ol class="days">${trip.days.map(dayRow).join('\n')}</ol>
<h2>${esc(own.stops)}</h2>
${stops.map(stopHtml).join('\n')}
<p class="src">${esc(t('tourFrom'))} ${x.sources.map(([n, url]) => out(url, say.title(n, url))).join(list)}</p>
<p class="quiet">${esc(own.made)}${en ? ` ${esc(t('englishNote'))}` : ''}</p>
${near.length ? `<h2>${esc(fill(own.more, { c: land }))}</h2>\n<ul>${near.map(([n, id]) => `<li><a href="/${path}/${slugOf(id)}">${esc(n)}</a></li>`).join('')}</ul>` : ''}
</main>
<footer>
<p><a href="${map}">${esc(own.map)}</a></p>
<nav class="langs">${facts.langs(slugOf(x.id))}</nav>
</footer>
</body>
</html>
`;
}
