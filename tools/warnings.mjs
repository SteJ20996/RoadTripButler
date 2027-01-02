// Warnings that hold for a whole country, from data/travel_warnings.json. They are kept in one place because they come and go at
// short notice: everything that follows from one (the card, the score, the presets, the suggested routes) is worked out here
// or in src/core.js, so that taking a country off the list puts all of it back.
import { ADVISED, landOf } from './add_stops.mjs';

const against = p => ['all', 'essential'].includes(p.advisory?.level);

// Puts the warning on every stop of these countries, in place of one that spoke of parts of the country.
export function warnStops(stops, list) {
  for (const [id, s] of Object.entries(stops)) {
    const c = list.countries[landOf(s.state || '')];
    if (c) s.advisory = { ...c.warning, text: list.stops[id]?.warning || c.warning.text };
  }
  return stops;
}

// The original stops, before any other is added: their presets leave them out and say how many are left.
export function warnOriginals(data, list) {
  const count = r => r.ids ? r.ids.length : Object.values(data.POIS).filter(p => !against(p) && (r.id === 'all_global' || r.states.includes(p.state))).length;
  const before = data.REGION_PRESETS.map(count);
  warnStops(data.POIS, list);
  data.REGION_PRESETS.forEach((r, i) => {
    r.label = r.label.replace(new RegExp(`(?<=[( ])${before[i]} 站\\)`), `${count(r)} 站)`);
    if (list.origins[r.id]) r.origin = list.origins[r.id];
  });
}

// Once all stops are in: universities as well, and no original score above what the warning allows. The estimates
// of the added stops were made from the original scores before that.
export function finishWarnings(data, list) {
  warnStops(data.POIS, list);
  for (const [id, p] of Object.entries(data.POIS)) {
    const c = list.countries[landOf(p.state || '')];
    if (!c) continue;
    if (p.safety > ADVISED[c.warning.level]) [p.safety, p.safetyCap] = [ADVISED[c.warning.level], 'advisory'];
    const notice = c.notice && { ...c.notice, checked: list.checked, text: list.stops[id]?.notice || c.notice.text };
    if (notice) (data.NOTICES ||= {})[id] = notice;
  }
}
