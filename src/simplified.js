// Simplified Chinese out of the texts, which are in Traditional Chinese as written in Taiwan. First the characters, then the
// words: 紐西蘭 is 新西兰 on the mainland, not 纽西兰. chars: data/t2s_chars.json; words: data/cn_words.txt, see readWords.
// The app and the pages for search engines both use this.
function makeSimplified(chars, words) {
  const one = new Map([...chars.from].map((c, i) => [c, [...chars.to][i]])), known = new Map();
  const find = new RegExp(Object.keys(words).sort((a, b) => b.length - a.length).join('|'), 'g');
  // 著 becomes 着 as a particle, but stays in words such as 著名. 乾 stays in names such as 乾隆, and 計畫 is written 计划.
  const toChars = s => Array.from(s, c => one.get(c) || c).join('')
    .replace(/着(?=[名作称者])|(?<=[显原名巨编卓])着/g, '著').replace(/干(?=[坤隆陵州])/g, '乾').replace(/计画/g, '计划');
  const toSimplified = s => {
    let made = known.get(s);
    if (made === undefined) {
      if (known.size > 2e4) known.clear();
      known.set(s, made = toChars(s).replace(find, w => words[w]));
    }
    return made;
  };
  return { toChars, toSimplified };
}
