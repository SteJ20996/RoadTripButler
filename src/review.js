// The page on which the owner of the site reads the routes visitors offer: /review. Only the owner sees it, so it is in Chinese only.
// Everything a visitor wrote is put in as text, never as HTML. NONCE is filled in by routes.js for each visit.
export const REVIEW = String.raw`<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>審核投稿 | RoadTrip Butler</title>
<style nonce="NONCE">
:root { color-scheme: light dark; --bg: #fff; --ink: #172033; --muted: #5b6476; --line: #d5dae3; --sunk: #f1f3f7; --act: #173f8a; --act-ink: #fff; }
@media (prefers-color-scheme: dark) { :root { --bg: #14171d; --ink: #e6e9ef; --muted: #a3abba; --line: #363c48; --sunk: #1d212a; --act: #9db9f2; --act-ink: #10203f; } }
* { box-sizing: border-box; margin: 0; }
[hidden] { display: none !important; }
body { max-width: 720px; margin: 0 auto; padding: 20px 16px 60px; font: 16px/1.5 system-ui, sans-serif; color: var(--ink); background: var(--bg); }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h1 { font-size: 22px; } h2 { margin: 24px 0 4px; font-size: 18px; } h3 { font-size: 16px; }
p, li { max-width: 40em; } ol { padding-inline-start: 1.4em; } small, .muted { color: var(--muted); font-size: 14px; }
form, article { display: grid; gap: 10px; }
form { margin-top: 16px; }
article { margin-top: 12px; padding: 14px; border: 1px solid var(--line); border-radius: 12px; }
label { display: grid; gap: 4px; font-size: 14px; font-weight: 650; }
input, textarea { width: 100%; padding: 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--ink); font-size: 16px; line-height: 1.4; font-family: inherit; }
textarea { resize: vertical; }
button, a.button { min-height: 44px; padding: 10px 16px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--ink); font-size: 15px; font-weight: 650; line-height: 1.4; font-family: inherit; text-decoration: none; cursor: pointer; }
button.go { border-color: var(--act); background: var(--act); color: var(--act-ink); }
button:disabled { opacity: .5; }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
a { color: var(--act); }
#news { margin: 12px 0; font-weight: 600; }
#news:empty { margin: 0; }
#setup { margin-top: 16px; padding: 14px; border-radius: 12px; background: var(--sunk); }
</style>
</head>
<body>
<header><h1>審核投稿</h1><button type="button" id="out" hidden>登出</button></header>
<p id="news" role="status"></p>
<form id="enter"><label>審核密碼<input id="key" type="password" autocomplete="current-password" required></label><button class="go">進入</button></form>
<div id="setup" hidden>
  <h3>還沒有設定審核密碼</h3>
  <ol>
    <li>打開 Cloudflare，左邊選 Workers &amp; Pages，再選 roadtripbutler。</li>
    <li>選上方的 Settings，在最上面的 Runtime variables 按 Add variable。下面 Builds 裡的那一個沒有用。</li>
    <li>Key 填 <b>REVIEW_KEY</b>，Value 填一個自己取的密碼，至少 16 個字元，再勾右邊的 Secret。</li>
    <li>按 Add variable and deploy，再回到這一頁重新整理。</li>
  </ol>
</div>
<main id="list" hidden></main>
<script nonce="NONCE">
const $ = id => document.getElementById(id), LANGS = { 'zh-TW': '繁體中文', 'zh-CN': '简体中文', en: '英文', ko: '韓文', ja: '日文', 'fr-FR': '法文', 'es-MX': '西班牙文', 'pt-BR': '葡萄牙文', ar: '阿拉伯文' };
let pass = ''; // what the server gives for the key; it ends after half a day, and with the tab
try { pass = sessionStorage.review || ''; } catch {}
const say = text => { $('news').textContent = text; };
async function ask(body) {
  const r = await fetch('/api/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body.key ? body : { pass, ...body }) }).catch(() => ({ status: 0 }));
  if (r.status === 401) leave(body.key ? '密碼不對。' : pass ? '登入已過期，請再輸入一次密碼。' : '');
  else if (r.status === 429) leave('試太多次了，請等一分鐘再試。');
  else if (r.status === 501) { leave(''); $('enter').hidden = true; $('setup').hidden = false; }
  else if (r.status === 404) say('這一則已經不在了，請重新整理。');
  else if (r.status === 400) say('名稱和理由都要有內容。');
  else if (r.status !== 200) say('沒有連上，請再試一次。');
  return r;
}
function leave(why) {
  pass = '';
  try { delete sessionStorage.review; } catch {}
  $('list').hidden = $('out').hidden = true;
  $('list').textContent = '';
  $('enter').hidden = false;
  say(why);
}
const el = (tag, set = {}, ...kids) => { const x = Object.assign(document.createElement(tag), set); x.append(...kids); return x; };
function card(x) {
  const field = (name, box) => el('label', {}, name, box), title = el('input', { value: x.said, maxLength: 60, dir: 'auto' }), note = el('textarea', { value: x.note, maxLength: 500, rows: 5, dir: 'auto' }), nick = el('input', { value: x.nick, maxLength: 30, dir: 'auto' });
  const act = (text, what, done, sure) => {
    const b = el('button', { type: 'button', textContent: text });
    b.onclick = async () => {
      if (sure && b.textContent === text) { b.textContent = sure; setTimeout(() => { b.textContent = text; }, 4000); return; }
      b.disabled = true;
      const r = await ask({ do: what, n: x.n, title: title.value, note: note.value, nick: nick.value });
      b.disabled = false;
      if (r.status === 200) { await load(); say(done); }
    };
    return b;
  };
  const go = act(x.shown_utc ? '儲存修改' : '公開', 'show', x.shown_utc ? '已儲存。網站上最多五分鐘後更新。' : '已公開。網站上最多五分鐘後看得到。');
  go.className = 'go';
  const buttons = [go, x.shown_utc && act('撤下', 'hide', '已撤下，移回等待審核。網站上最多五分鐘後消失。'), act(x.shown_utc ? '刪除' : '不採用並刪除', 'drop', '已刪除。', '再按一次就刪除')].filter(Boolean);
  return el('article', {}, el('h3', { textContent: x.title }), el('small', { textContent: ['#' + x.n, x.about, x.month && x.month + ' 月', LANGS[x.lang], x.made_utc + ' UTC'].filter(Boolean).join(' · ') }),
    el('a', { href: '/#trip?' + x.trip, target: '_blank', rel: 'noopener', textContent: '在地圖上打開這條路線' }), field('路線名稱', title), field('為什麼推薦', note), field('暱稱', nick), el('div', { className: 'row' }, ...buttons));
}
async function load() {
  const r = await ask({ do: 'list' });
  if (r.status !== 200) return;
  const all = await r.json(), some = (name, list, none) => [el('h2', { textContent: name + '（' + list.length + '）' }), ...(list.length ? list.map(card) : [el('p', { className: 'muted', textContent: none })])];
  $('list').replaceChildren(...some('等待審核', all.filter(x => !x.shown_utc), '目前沒有等待審核的投稿。'), ...some('已公開', all.filter(x => x.shown_utc), '還沒有公開的投稿。'));
  $('enter').hidden = $('setup').hidden = true;
  $('list').hidden = $('out').hidden = false;
}
$('enter').onsubmit = async e => {
  e.preventDefault();
  say('');
  const r = await ask({ key: $('key').value });
  $('key').value = '';
  if (r.status !== 200) return;
  ({ pass } = await r.json());
  try { sessionStorage.review = pass; } catch {}
  await load();
};
$('out').onclick = () => leave('已登出。');
if (pass) load(); else ask({}); // is there a key at all?
</script>
</body>
</html>
`;
