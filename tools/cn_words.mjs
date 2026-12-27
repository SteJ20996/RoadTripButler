// Reads data/cn_words.txt: a word of Taiwan → what the mainland says, both in simplified characters. A line with one word keeps it.
export function readWords(text) {
  const words = {};
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [from, to = from, more] = line.split(' ');
    if (!from || !to || more !== undefined || from in words) throw new Error(`data/cn_words.txt: ${line}`);
    words[from] = to;
  }
  return words;
}
