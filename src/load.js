// The page brings the app and the places: enough for the map, the languages and choosing a start. The rest stands in files of its own, parts/, and is
// fetched when it is wanted (FILES, made by build.mjs): `roads` and `routes`, what a trip is worked out with; `common`, what every card may need; one part for each
// shelf of data/shelves.txt, what is known of the stops there; and beside most of them the English, `france-en`, for those who read it.
// What has not come is there as empty lists. HERE says what has come, LOST what did not and why: 'gone' when the site no longer has the file, as it
// has been brought up to date since the page was opened, or 'cut'.
const take = part => { const el = document.getElementById(`data-${part}`), data = JSON.parse(el.textContent); el.remove(); return data; };
const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
const fill = (into, from) => { for (const [k, v] of Object.entries(from)) if (isMap(into[k]) && isMap(v)) fill(into[k], v); else if (k.endsWith('+')) into[k.slice(0, -1)].push(...v); else into[k] = v; }; // `+`: the rest of a long list
const FILES = take('files'), DATA = take('places'), HERE = new Set(), LOST = new Map(), jobs = new Map();
for (const [id, p] of Object.entries(DATA.POIS)) p.id = id; // the page says it once
let app = null, told = [];
const pause = ms => new Promise(ok => setTimeout(ok, ms));
async function fetchPart(name, quiet) {
  let why;
  for (const wait of [0, 1000, 4000]) {
    if (wait) await pause(wait);
    try {
      return await Promise.all(Object.keys(FILES[name]).map(async file => {
        const r = await fetch(`parts/${file}`, { signal: AbortSignal.timeout(12e4), priority: quiet ? 'low' : 'high' });
        why = r.status === 404 ? 'gone' : 'cut';
        if (!r.ok) throw new Error(`${file}: ${r.status}`);
        return r.json();
      }));
    } catch {
      if (navigator.onLine === false) break;
    }
  }
  return why === 'gone' ? why : 'cut';
}
// Brings a part. What stands on a shelf needs `common`, and is put in after it. `beside`: the English of it, for a reader of that; the Chinese is not shown before both are here. `quiet`: nobody waits for it.
function load(name, { beside = '', quiet = false } = {}) {
  if (HERE.has(name)) return Promise.resolve();
  if (!jobs.has(name)) jobs.set(name, (async () => {
    const shelf = name in DATA.SHELVES, [got] = await Promise.all([fetchPart(name, quiet), beside && load(beside, { quiet }), shelf && load('common', { quiet })]);
    if (shelf && Array.isArray(got) && !HERE.has('common')) await load('common', { quiet }); // it broke off, and may be on its way again
    const here = Array.isArray(got) && (HERE.has('common') || !shelf);
    if (here) for (const x of got) fill(DATA, x);
    if (here) { HERE.add(name); LOST.delete(name); } else LOST.set(name, Array.isArray(got) ? 'cut' : got);
    jobs.delete(name);
    if (!told.length) setTimeout(() => { const names = told.splice(0); app?.arrived(names); }); // several that come at once are drawn once
    told.push(name);
  })());
  return jobs.get(name);
}
// Someone who has been here and has routes waits for the roads, or every figure would be wrong at first, and nothing else is fetched beside them; everyone
// else begins with the places.
const hasRoute = () => {
  if (/^#(trip\?|go\?(.*&)?tour=)/.test(location.hash)) return true;
  try { const s = JSON.parse(localStorage.getItem('sjrt01_state')); return s.selected.length > 1 || s.trips.length > 0 || !!s.voyage; } catch { return false; }
};
if (hasRoute()) Promise.all([load('roads'), load('routes')]).then(() => { told.length = 0; app = startApp(); });
else app = startApp();
