// node tools/toilet_areas.mjs [ID...] > areas.json : where a visitor is likely to need a toilet, for tools/toilets.py
// For every city with safety zones: its middle, one box around it all, the boxes of its zones, and its sights, photo spots and places to eat.
import { readFileSync } from 'node:fs';
import { pageData } from './english.mjs';

const { POIS, CITY_MICRO, CITY_ATTRACTIONS } = pageData(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
const FAR = 20, EDGE = 0.012, rad = Math.PI / 180; // miles from the middle; degrees around the outermost place
const miles = (a, b) => 7917.5 * Math.asin(Math.hypot(Math.sin((b[0] - a[0]) * rad / 2), Math.sqrt(Math.cos(a[0] * rad) * Math.cos(b[0] * rad)) * Math.sin((b[1] - a[1]) * rad / 2)));
const out = {};
for (const id of [...new Set([...Object.keys(CITY_MICRO), ...process.argv.slice(2)])]) {
  const m = CITY_MICRO[id], at = l => (l || []).map(x => [x.lat, x.lon]), seen = at(CITY_ATTRACTIONS[id]);
  const mid = k => seen.map(p => p[k]).sort((a, b) => a - b)[seen.length >> 1], c = seen.length ? [mid(0), mid(1)] : [POIS[id].lat, POIS[id].lon]; // the middle of its sights: the map of the Bay Area has its own in the water
  const boxes = (m?.zones || []).map(z => [0, 1].flatMap(() => [z.coords.map(p => p[0]), z.coords.map(p => p[1])])).map(([a, b]) => [Math.min(...a), Math.min(...b), Math.max(...a), Math.max(...b)]).filter(b => miles(c, b) < FAR);
  const pts = [c, ...seen, ...at(m?.viral), ...at(m?.foods)].filter(p => miles(c, p) < FAR), all = [...pts, ...boxes.flatMap(b => [[b[0], b[1]], [b[2], b[3]]])];
  const lat = all.map(p => p[0]), lon = all.map(p => p[1]), wide = EDGE / Math.cos(c[0] * rad);
  out[id] = { c, box: [Math.min(...lat) - EDGE, Math.min(...lon) - wide, Math.max(...lat) + EDGE, Math.max(...lon) + wide].map(x => +x.toFixed(4)), boxes, pts };
}
console.log(JSON.stringify(out));
