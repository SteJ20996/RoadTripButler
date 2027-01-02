// One name for a place in the Traditional Chinese texts: data/tw_names.txt lists the ones not to use.
const { fromEntries } = Object;
// The lines of the list: the name not to use, the one to use, then what stays as it is.
export const lines = list => list.split('\n').filter(l => l && l[0] !== '#').map(l => l.split(' '));

// Returns text => text with the names of the list put right. The longest entry that starts first is the one used.
export function makeNames(list) {
  const rows = lines(list), to = fromEntries(rows.flatMap(([from, name, ...keep]) => [[from, name], ...keep.map(k => [k, k])]));
  const any = new RegExp(Object.keys(to).sort((a, b) => b.length - a.length).join('|'), 'g');
  return text => text.replace(any, w => to[w]);
}

// The same for every text of a piece of data, in place. Tags are for sites in Simplified Chinese; `cn` and `i18n` are other languages. FIND holds other names on purpose.
const OTHER = new Set(['tag', 'tags', 'cn', 'i18n', 'FIND']);
export function nameAll(data, names) {
  for (const [key, v] of Object.entries(data)) {
    if (OTHER.has(key)) continue;
    if (typeof v === 'string') data[key] = names(v);
    else if (v && typeof v === 'object') nameAll(v, names);
  }
  return data;
}
