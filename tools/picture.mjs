// What the pictures shown with a link have in common: a map on the left, words on the right, 1200 by 630. Used by share.mjs and route_pictures.mjs.
import { readFileSync } from 'node:fs';
import { LOGO_CSS, SIGN } from './logo.mjs';
const read = p => readFileSync(new URL(`../vendor/leaflet/${p}`, import.meta.url), 'utf8');
export const leaflet = read('leaflet.js');
// Whom the map is owed to, in the words of its service (copyrightText of World_Topo_Map/MapServer?f=json). A picture of the map has to name them, see README.md.
export const CREDIT = 'Sources: Esri, HERE, Garmin, Intermap, increment P Corp., GEBCO, USGS, FAO, NPS, NRCAN, GeoBase, IGN, Kadaster NL, Ordnance Survey, Esri Japan, METI, Esri China (Hong Kong), © OpenStreetMap contributors, and the GIS User Community';
const NOTO = { 'zh-TW': 'Noto Sans TC', 'zh-CN': 'Noto Sans SC', ko: 'Noto Sans KR', ja: 'Noto Sans JP', ar: 'Noto Sans Arabic', en: 'Noto Sans' };
const STYLE = `*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;display:grid;grid-template:630px/560px 640px;direction:ltr;color:#15181d;background:#fff;overflow:hidden}
#map{position:relative;background:#cfe3ee}.leaflet-control-container{display:none}.leaflet-map-pane{z-index:400}
.by{position:absolute;z-index:900;right:0;bottom:0;padding:3px 7px 2px;background:#fffd;color:#333;font:500 9.5px/1.25 Overpass,sans-serif;direction:ltr}
.pin{position:absolute;z-index:820;width:46px;height:46px;margin:-23px;border:3px solid #fff;border-radius:12px;background:${SIGN};color:#fff;font:800 26px/43px Overpass,sans-serif;text-align:center;box-shadow:0 2px 6px #0007}.pin.from{border-radius:50%}
.pin span{position:absolute;top:50%;inset-inline-start:49px;transform:translateY(-50%);padding:7px 11px 6px;border-radius:8px;background:#fff;color:#15181d;font:800 23px/1.15 var(--face);white-space:nowrap;box-shadow:0 1px 4px #0006}.pin.left span{inset-inline:auto 49px}.pin.over span,.pin.up span{top:auto;bottom:51px;inset-inline:-14px auto;transform:none}.pin.up span{inset-inline:auto -3px}
main{display:flex;flex-direction:column;font-family:var(--face)}
header{padding:30px 40px 26px;background:${SIGN};color:#fff}header b{display:flex;align-items:center;gap:13px;font:700 28px/1 Overpass,sans-serif;direction:ltr}[dir=rtl] header b{justify-content:flex-end}
header b::before{content:"";width:35px;height:48px;background:${LOGO_CSS} center/contain no-repeat}h1{margin-top:14px;font-size:46px;line-height:1.22;font-weight:800;white-space:nowrap}
section{flex:1;display:flex;flex-direction:column;justify-content:space-evenly;padding:10px 40px 14px}h2{font-size:27px;line-height:1.3;font-weight:800;color:${SIGN}}h2 small{display:block;font-size:22px;font-weight:600;color:#5a616b}
.stop{display:grid;grid-template-columns:44px 1fr auto;align-items:center;column-gap:14px}.stop i{height:44px;border-radius:11px;background:${SIGN};color:#fff;font:800 25px/46px Overpass,sans-serif;text-align:center}.stop h3{font-size:29px;line-height:1.3;font-weight:800}.stop span{font-size:21px;font-weight:600;color:#5a616b}.stop p{grid-column:1/-1;margin-top:3px;font-size:25px;line-height:1.3;font-weight:500}`;
// Tiles two levels finer, drawn at the size of the picture: the map's own lettering then stays in the background.
// lines: [{ pts, color, sea }], sea for what is flown or sailed. plain: only the lines, on no map.
export const paint = D => {
  const map = window.map = L.map('map', { zoomSnap: 0, zoomControl: false, attributionControl: false, fadeAnimation: false, zoomAnimation: false }), pts = D.lines.flatMap(l => l.pts);
  map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [70, 40], paddingBottomRight: [70, 50] });
  const zoom = map.getZoom(), z = Math.floor(zoom) + 2, side = 2 ** (zoom - z) * 256, o = map.project(map.containerPointToLatLng([0, 0]), zoom), size = map.getSize(), canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), jobs = [];
  canvas.width = size.x; canvas.height = size.y; canvas.style.cssText = 'position:absolute;inset:0'; map.getContainer().prepend(canvas); pen.imageSmoothingQuality = 'high';
  if (!D.plain) for (let x = Math.floor(o.x / side); x * side < o.x + size.x; x++) for (let y = Math.floor(o.y / side); y * side < o.y + size.y; y++) jobs.push(new Promise((done, fail) => {
    const im = new Image(), at = (n, from) => Math.floor(n * side - from);
    im.onload = () => done(pen.drawImage(im, at(x, o.x), at(y, o.y), at(x + 1, o.x) - at(x, o.x), at(y + 1, o.y) - at(y, o.y)));
    im.onerror = () => fail(new Error('a map tile is missing')); im.src = `https://services.arcgisonline.com/arcgis/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${(x % 2 ** z + 2 ** z) % 2 ** z}`;
  }));
  for (const under of [true, false]) for (const l of D.lines) L.polyline(l.pts, { color: under ? '#fff' : l.color, weight: under ? 10 : 6, opacity: 1, ...(l.sea && { dashArray: '1 13' }) }).addTo(map);
  for (const at of D.rest) L.circleMarker(at, { radius: D.rest.length > 40 ? 3 : 5, color: D.sign, weight: D.rest.length > 40 ? 1.5 : 2.5, fillColor: '#fff', fillOpacity: 1 }).addTo(map);
  for (const p of D.pins) { const { x, y } = map.latLngToContainerPoint(p.at), e = document.createElement('div'); e.className = `pin ${p.look}`; e.dir = 'ltr'; e.style.cssText = `left:${x}px;top:${y}px`; e.innerHTML = `${p.mark}<span>${p.name}</span>`; map.getContainer().append(e); }
  return Promise.all(jobs).then(() => document.fonts.ready).then(() => {
    const box = e => e.getBoundingClientRect(), bad = [];
    for (const e of document.querySelectorAll('h1,h2,h3,p,.stop span,.pin span')) { const r = document.createRange(); r.selectNodeContents(e); const a = box(r), b = e.closest('main') ? { left: 599, right: 1161, bottom: 622 } : { left: 8, right: 552, bottom: 600 }; if (a.left < b.left || a.right > b.right || a.bottom > b.bottom || e.tagName === 'P' && a.height > 40) bad.push(e.textContent); }
    const names = [...document.querySelectorAll('.pin,.pin span')];
    for (const a of names) for (const b of names) if (a.textContent < b.textContent && !a.contains(b) && !b.contains(a)) { const x = box(a), y = box(b); if (x.left < y.right + 6 && y.left < x.right + 6 && x.top < y.bottom + 2 && y.top < x.bottom + 2) bad.push(`${a.textContent} touches ${b.textContent}`); }
    return bad;
  });
};
// app: the built index.html, which holds the lettering of the site. credit: what stands in the corner of the map.
export function pictureHtml({ app, lang, tag, rtl = false, main, style = '', credit = CREDIT }) {
  const own = (app.match(/@font-face\{[^}]*\}/g) || []).join(''), face = NOTO[lang], web = face ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${face.replace(/ /g, '+')}:wght@500;600;800&display=block">` : '';
  return `<!doctype html><html lang="${tag}"${rtl ? ' dir="rtl"' : ''}><meta charset="utf-8">${web}<style>${read('leaflet.css')}${own}:root{--face:Overpass${face ? `,"${face}"` : ''},sans-serif}${STYLE}${style}</style><div id="map"><div class="by">${credit}</div></div>
<main${rtl ? ' dir="rtl"' : ''}>${main}</main>`;
}
