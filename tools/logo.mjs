// The mark of the site: a pin on the map for the trip, wearing the bow tie of a butler. Drawn on a field of 64.
// A round head that narrows to a sharp foot standing in its shadow, so that it still reads as a map pin at the 16 pixels of a tab.
export const SIGN = '#173f8a';
const PIN = 'M15.59 34.67A19.8 19.8 0 1 1 48.41 34.67C43.08 42.59 37.61 46.36 33.3 55.91Q32 57.98 30.7 55.91C26.39 46.36 20.92 42.59 15.59 34.67Z';
const TIE = 'M15.3 18.5C15.3 15.7 17.7 14.6 20 16.1L28.3 21.9C29.2 21 30.6 20.8 32 20.8S34.8 21 35.7 21.9L44 16.1C46.3 14.6 48.7 15.7 48.7 18.5V35.5C48.7 38.3 46.3 39.4 44 37.9L35.7 32.1C34.8 33 33.4 33.2 32 33.2S29.2 33 28.3 32.1L20 37.9C17.7 39.4 15.3 38.3 15.3 35.5Z';
const drawn = tie => `<ellipse cx="32" cy="56.6" rx="13" ry="4" fill="white" opacity=".5"/><path d="${PIN}" fill="white"/><path transform="translate(32 23.6) scale(.84) translate(-32 -27)" d="${TIE}" fill="${tie}"/>`;
export const mark = drawn(SIGN);
// On a blue ground, with its corners round or cut to `scale` for phones that shape icons themselves.
export const icon = (size, { round = 0, scale = 1 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="${round}" fill="${SIGN}"/><g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${mark}</g></svg>`;
// For a style sheet: the mark alone, to stand on the blue of a sign, and the whole icon for any other ground.
const css = svg => `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%3A/g, ':').replace(/%2F/g, '/').replace(/%22/g, "'")}")`;
export const logoCss = (tie = SIGN) => css(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="11 3 42 58">${drawn(tie)}</svg>`);
export const LOGO_CSS = logoCss();
export const ICON_CSS = css(icon(64, { round: 14 }));
// The icon file some browsers, feed readers and search tools ask for without looking at the page: one PNG for each size, behind a list of them.
export function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let at = head.length;
  pngs.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    head[o] = head[o + 1] = size; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(png.length, o + 8); head.writeUInt32LE(at, o + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...pngs.map(x => x.png)]);
}
