// Tries the app on a running emulator, with this checkout standing in for the site: node android/try.mjs app.apk FOLDER-FOR-PICTURES
// Needs adb and openssl, and an Android system that reads Chrome's flags from a file, as the "google_apis" images do.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const [apk, out] = process.argv.slice(2), ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://roadtripbutler.com', APP = 'com.roadtripbutler.app', OPENS = `${APP}/com.google.androidbrowserhelper.trusted.LauncherActivity`;
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8 }), shell = line => adb('shell', line).toString();
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, seconds, test) => {
  for (const end = Date.now() + seconds * 1e3; Date.now() < end; await wait(500)) { const got = await Promise.resolve().then(test).catch(() => null); if (got) return got; }
  throw new Error(`not after ${seconds} s: ${what}`);
};
mkdirSync(out, { recursive: true });
let shots = 0;
const shot = name => writeFileSync(join(out, `${++shots}-${name}.png`), adb('exec-out', 'screencap', '-p'));
process.on('uncaughtException', e => { try { shot('failed'); writeFileSync(join(out, 'log.txt'), adb('logcat', '-d')); console.log(front()); } catch {} console.error(e); process.exit(1); });

// The files of the checkout, under the name of the site, with a certificate made for the occasion.
const dir = mkdtempSync(join(tmpdir(), 'try-')), pem = f => join(dir, f);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=roadtripbutler.com', '-keyout', pem('key'), '-out', pem('cert')], { stdio: 'ignore' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const server = createServer({ key: readFileSync(pem('key')), cert: readFileSync(pem('cert')) }, (q, r) => {
  const path = decodeURIComponent(new URL(q.url, SITE).pathname), file = join(ROOT, normalize(path === '/' ? '/index.html' : path));
  if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(r);
}).listen(8443);

// Chrome: no welcome of its own, this computer for the site, and its word taken for the link between site and app, which Google's servers cannot see here.
// The certificate is trusted by its key: a page that is merely let through counts as dangerous, and Chrome then keeps its address bar over it.
const KEY = createHash('sha256').update(new X509Certificate(readFileSync(pem('cert'))).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const FLAGS = ['--disable-fre', '--no-first-run', `--ignore-certificate-errors-spki-list=${KEY}`, '--ignore-certificate-errors', '--host-resolver-rules="MAP roadtripbutler.com:443 10.0.2.2:8443"', `--disable-digital-asset-link-verification-for-url="${SITE}"`];
writeFileSync(pem('flags'), `chrome ${FLAGS.join(' ')}\n`);
adb('push', pem('flags'), '/data/local/tmp/chrome-command-line');
shell('am set-debug-app --persistent com.android.chrome');
shell('am force-stop com.android.chrome');
console.log(shell('dumpsys package com.android.chrome | grep versionName').trim());
adb('install', '-r', apk);
adb('forward', 'tcp:9333', 'localabstract:chrome_devtools_remote');

// Runs a line in the page that the app shows, as if it came of a touch.
async function page(line) {
  const all = await (await fetch('http://127.0.0.1:9333/json')).json(), one = all.find(x => x.type === 'page' && x.url.startsWith(SITE));
  const ws = new WebSocket(one.webSocketDebuggerUrl);
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  const got = new Promise(r => { ws.onmessage = m => r(JSON.parse(m.data)); });
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: line, returnByValue: true, userGesture: true } }));
  const { result } = await got;
  ws.close();
  assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
const front = () => shell('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity).*/)?.[0] || '', shown = () => /customtabs|webapps/.test(front());
const over = () => page(`[['dialog[open]','window'],['#card:not([hidden])','card'],['#panel.open','sheet']].filter(([q])=>document.querySelector(q)).map(x=>x[1]).join()`);
const back = async () => { shell('input keyevent KEYCODE_BACK'); await wait(1500); };
const full = () => until('the page with its data', 120, () => page(`document.documentElement.hasAttribute('data-full')`));

// The home screen comes a while after the system says it is ready, and would lie over anything opened before it.
await until('the home screen', 120, () => /launcher/i.test(front()));
await wait(10000);
shell(`am start -W -n ${OPENS}`);
await wait(2500);
shot('opening');
await full();
await wait(5000);
// What the page does not get of the screen: the system's own two bars take about 75, an address bar would take 56 more.
const taken = await page('screen.height-innerHeight');
console.log(front(), '| shown as', await page(`['standalone','minimal-ui','browser','fullscreen'].find(m=>matchMedia('(display-mode: '+m+')').matches)`), '|', await page('innerWidth+"x"+innerHeight'), '| taken', taken);
shot('first-visit');
assert.equal(await over(), 'window');
await back();
assert.ok(shown(), `Back left the app: ${front()}`);
assert.equal(await over(), '', 'Back closes the welcome');
shot('map');
await back();
assert.match(front(), /launcher/i, 'with nothing open, Back leaves the app');

shell(`am start -W -n ${OPENS} -a android.intent.action.VIEW -d '${SITE}/#trip?o=la&s=la.lv.zion.bryce.gc'`);
await until('the trip of the link', 60, () => page(`!!document.querySelector('#dayList [data-open=zion]')`));
await full();
await page(`document.querySelector('dialog[open]')?.close(); document.querySelector('#panel').classList.contains('open') || document.querySelector('#sheetHandle').click()`);
await wait(5000);
shot('trip');
await page(`document.querySelector('#dayList [data-open=zion]').click()`);
await wait(4000);
shot('card');
assert.equal(await over(), 'card,sheet');
for (const left of ['sheet', '']) { await back(); assert.ok(shown(), `Back left the app: ${front()}`); assert.equal(await over(), left); }
shot('back-at-the-map');
await back();
assert.match(front(), /launcher/i, 'with nothing open, Back leaves the app');
assert.ok(taken < 110, `an address bar over the app: ${taken}`);
server.close();
server.closeAllConnections();
