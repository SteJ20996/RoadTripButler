"""Every outside link the published pages carry: does its page still stand, and is it still the same page?

  python3 -m venv SOMEWHERE && SOMEWHERE/bin/pip install aiohttp protego
  SOMEWHERE/bin/python tools/check_links.py OUT.jsonl          about 25 minutes; run it again to go on where it stopped
  SOMEWHERE/bin/python tools/check_links.py OUT.jsonl --again  asks once more for all that did not answer with a page
  SOMEWHERE/bin/python tools/check_links.py OUT.jsonl --show   what has changed since the last time, with the data file each link comes from
  SOMEWHERE/bin/python tools/check_links.py OUT.jsonl --keep   once a person has looked at all of that: writes tools/links_seen.txt
  SOMEWHERE/bin/python tools/check_links.py OUT.jsonl --read URL ...   only these, for a new address before it goes into the data

Changes nothing in data/. A program sees less than a visitor does: what it cannot open is not thereby dead. So a person looks at the
list, opens the page, finds where it went, and only then changes the data. Before a "not found" is believed, ask for the home page of that
site: where even that answers 404 (all of ohio.gov, comunidad.madrid), programs are turned away and visitors are not.

tools/links_seen.txt holds the links that look wrong and were found right, or could not be judged, each with the day it first looked so.
What cannot be reached is shown again after six weeks: by then it is more than a bad day.

robots.txt is read before the first page of a site and kept to. One page at a time from each site, a second or more apart. No language is
asked for: some sites send a visitor who wants English to a page that does not exist. Wikipedia and its sisters are asked through their
API, fifty titles at a time, under the name of this site, as their robot policy wants.
"""
import asyncio, collections, datetime, glob, html, json, os, re, sys, time
from urllib.parse import unquote, urlencode, urljoin, urlsplit

import aiohttp
from protego import Protego

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGENT, WIKI_AGENT = 'road-map-builder/1.0', 'RoadTripButlerBot/1.0 (https://roadtripbutler.com)'
AT_ONCE, PAUSE, ENOUGH = 40, 1.0, 90_000  # sites read side by side; seconds between two pages of one site; bytes of a page that tell what it is
WIKI = re.compile(r'(^|\.)(wikipedia|wikimedia|wikidata|wikivoyage)\.org$')
# These told us before that they want no programs. They are not asked again.
REFUSED = '''flickr.com lofter.com nate.com eurocampings.co.uk photolib.noaa.gov toureiffel.paris legifrance.gouv.fr geofabrik.de imf.org
 visitsavannah.com fs.usda.gov travel.state.gov canada.ca mass.gov ksturnpike.com hctra.org gov.br tfl.gov.uk xiaohongshu.com bendibao.com
 ltn.com.tw smzdm.com reddit.com parks.desi.qld.gov.au nt.gov.au knps.or.kr heritage.go.kr khs.go.kr kogl.or.kr ysnp.gov.tw ahram.org.eg
 whc.unesco.org wiltshire.gov.uk aklan.gov.ph mb.com.ph rappler.com dailyguardian.com.ph panaynews.net touristengland.com teknokamp.com.tr
 ppp.gov.ph info4camper.com google.com google.co.jp'''.split()
# A page that says it is not there, though the site answers that all is well.
NOT_THERE = re.compile(r'''not found|\b404\b|no longer (exist|avail)|does ?n.t exist|introuvable|no encontrad|non trovat|nicht gefunden|não encontrad|nenalezen
|找不到|不存在|無法找到|无法找到|已删除|新浪网首页|新浪首页|页面丢失|見つかりません|存在しません|존재하지|찾을 수 없|bulunamad|nie znalezion|ikke (fundet|funnet)|hittades inte|ej hittad|niet gevonden|nem található|ei löydy'''.replace('\n', ''), re.I)
# Words of a name that has lapsed and that somebody else has bought. In Las Vegas a casino is only a casino, so a person decides.
SOLD = '''domain is for sale|buy this domain|domain for sale|registration has expired|hugedomains|sedoparking|parkingcrew|afternic|dan.com|casino|escort
|slot gacor|situs slot|togel|judi online|bet365|娱乐城|博彩|百家乐|オンラインカジノ
|tragamonedas|caça-níqueis|spilleautomat|kasino|canlı bahis|카지노|바카라|nhà cái|สล็อต|казино|sportsbook|account suspended'''.replace('\n', '').split('|')
# Asks whether a person is there, or lets people in by turns: the page behind it stands.
GATE = re.compile(r'perfdrive\.com|queue-it\.net|waitingroom')
MISSING = re.compile(r'/(404|babyhome|not-?found|error)\b[^/]*(/index)?(\.\w+)?$', re.I)  # pages kept for addresses that are gone
LOGIN = re.compile(r'(log|sign)[_-]?in\b|/cas/')
TITLE = re.compile(r'<title[^>]*>(.*?)</title>', re.S | re.I)


def shown():
    """The links in the published files, as a visitor's browser would open them."""
    found = re.compile(r'(.?)(https?:(?:/|\\/)(?:/|\\/)[^\s"<>`]+)')
    whole = re.compile(r'https?://[\w.-]+(:\d+)?(/|$|\?|#)')
    out = set()
    for f in [*glob.glob(ROOT + '/*.html'), *glob.glob(ROOT + '/*/*.html'), *glob.glob(ROOT + '/parts/*/*.json')]:
        for before, u in found.findall(open(f, encoding='utf8').read()):
            u = html.unescape(u.replace('\\/', '/')).split('\\')[0]
            if before not in '"=':  # an address within a sentence ends where the sentence goes on
                u = re.split('[，。；）」、]', u)[0].rstrip("'),.;")
            if u.endswith(')') and u.count('(') < u.count(')'):
                u = u[:-1]
            if whole.match(u) and '${' not in u and 'w3.org/' not in u and 'roadtripbutler.com' not in u:
                out.add(u)
    return sorted(out)


def refused(host):
    return any(host == x or host.endswith('.' + x) for x in REFUSED)


class Reader:
    def __init__(self, session):
        self.session, self.robots, self.last = session, {}, {}
        self.locks, self.wait = collections.defaultdict(asyncio.Lock), aiohttp.ClientTimeout(total=40, sock_connect=25, sock_read=25)

    async def get(self, url, most):
        host = urlsplit(url).hostname
        async with self.locks[host]:
            rules = self.robots.get(host)
            pause = max(PAUSE, float(rules.crawl_delay(AGENT) or 0)) if isinstance(rules, Protego) else PAUSE
            await asyncio.sleep(max(0, self.last.get(host, 0) + min(pause, 30) - time.monotonic()))
            try:
                async with self.session.get(url, allow_redirects=False, timeout=self.wait) as r:
                    body = b''
                    if not 300 < r.status < 400:
                        async for part in r.content.iter_chunked(16384):
                            body += part
                            if len(body) >= most:
                                break
                    return r.status, r.headers.get('Location') if 300 < r.status < 400 else None, r.headers.get('Content-Type', ''), body, r.charset
            finally:
                self.last[host] = time.monotonic()

    async def rules(self, host):
        """What robots.txt allows; 'none' where there is no such file; else why nothing may be read."""
        if host in self.robots:
            return self.robots[host]
        url, said = f'https://{host}/robots.txt', 'none'
        try:
            for _ in range(4):
                status, to, _, body, _ = await self.get(url, 500_000)
                if to:
                    url = urljoin(url, to)
                    if not url.startswith('https:'):
                        break
                    continue
                if status == 200:
                    said = 'none' if body.lstrip()[:1] == b'<' else Protego.parse(body.decode('utf8', 'replace'))
                elif status in (401, 403, 429) or status >= 500:
                    said = f'robots {status}'
                break
        except Exception as e:
            said = 'down ' + why(e)
        self.robots[host] = said
        return said

    async def page(self, link):
        url, hops = ('https:' + link[5:] if link.startswith('http:') else link).split('#')[0], 0
        while True:
            at = urlsplit(url)
            if not at.hostname or refused(at.hostname):
                return {'u': link, 'end': url, 'e': 'known refusal'}
            if at.port not in (None, 443):
                return {'u': link, 'end': url, 'e': 'other port'}
            rules = await self.rules(at.hostname)
            if isinstance(rules, str) and rules != 'none':
                return {'u': link, 'end': url, 'e': rules}
            if isinstance(rules, Protego) and not rules.can_fetch(url, AGENT):
                return {'u': link, 'end': url, 'e': 'robots disallow'}
            try:
                status, to, kind, body, charset = await self.get(url, ENOUGH)
            except Exception as e:
                return {'u': link, 'end': url, 'e': 'down ' + why(e)}
            if to:
                to, hops = urljoin(url, to).split('#')[0], hops + 1
                if to == 'http:' + url[6:]:
                    return {'u': link, 'end': to, 'e': 'http only'}
                url = 'https:' + to[5:] if to.startswith('http:') else to
                if hops > 7:
                    return {'u': link, 'end': url, 'e': 'loop'}
                continue
            out = {'u': link, 'end': url, 's': status}
            if 'html' in kind or not kind:
                text = decoded(body, charset)
                title, words = TITLE.search(text), re.sub(r'<(script|style|noscript)\b.*?</\1>|<[^>]+>', ' ', text, flags=re.S | re.I)
                out.update(t=squeezed(title[1])[:160] if title else '', x=squeezed(words)[:260], k=[w for w in SOLD if w in text.lower()])
            return out


def why(e):
    return f'proxy {e.status}' if getattr(e, 'status', 0) else f'{type(e).__name__} {str(e)[:160]}'


def squeezed(text):
    return re.sub(r'\s+', ' ', html.unescape(text)).strip()


def decoded(body, charset):
    said = re.search(rb'charset=["\']?([\w-]+)', body[:3000])
    for name in (charset, said and said[1].decode('ascii', 'ignore'), 'utf8'):
        try:
            if name:
                return body.decode('gb18030' if name.lower() in ('gbk', 'gb2312') else name, 'replace')
        except LookupError:
            pass
    return body.decode('utf8', 'replace')


async def wiki(session, links, put):
    """Whether the articles stand, and which now send on to another."""
    titles = collections.defaultdict(lambda: collections.defaultdict(list))
    for u in links:
        at = urlsplit(u)
        parts = unquote(at.path).split('/', 2)
        if len(parts) == 3 and parts[2] and re.fullmatch('wiki|zh(-[a-z]+)?', parts[1]):
            titles[at.hostname.replace('.m.', '.')][parts[2].replace('_', ' ')].append(u)
    for host, of in sorted(titles.items(), key=lambda x: len(x[1])):
        todo = list(of)
        for i in range(0, len(todo), 50):
            ask = dict(action='query', titles='|'.join(todo[i:i + 50]), redirects=1, prop='info', format='json', formatversion=2, maxlag=5)
            for _ in range(12):
                async with session.post(f'https://{host}/w/api.php', data=urlencode(ask), headers={'User-Agent': WIKI_AGENT, 'Content-Type': 'application/x-www-form-urlencoded'}) as r:
                    said = await r.json(content_type=None) if r.status == 200 else None
                    if r.status != 429:
                        break
                    await asyncio.sleep(int(r.headers.get('Retry-After') or 5) + 1)
            if not said or 'query' not in said:
                print(host, 'gives no answer; its links are left out')
                break
            query = said['query']
            to = {x['from']: x['to'] for k in ('normalized', 'redirects') for x in query.get(k, [])}
            gone = {x['title'] for x in query['pages'] if x.get('missing') or x.get('invalid')}
            for title in todo[i:i + 50]:
                end = title
                for _ in range(4):
                    end = to.get(end, end)
                for u in of[title]:
                    put({'u': u, 'end': f'https://{host}/wiki/{end.replace(" ", "_")}', 's': 404 if end in gone else 200, 't': end})
            await asyncio.sleep(3)


async def run(links, out):
    hosts, started, done = collections.defaultdict(list), time.time(), 0
    for u in links:
        hosts[urlsplit(u).hostname].append(u)
    wikis = [u for h in list(hosts) if h and WIKI.search(h) for u in hosts.pop(h)]
    line = collections.deque(sorted(hosts, key=lambda h: -len(hosts[h])))

    def put(found):
        nonlocal done
        done += 1
        out.write(json.dumps(found, ensure_ascii=False) + '\n')
        out.flush()

    headers = {'User-Agent': AGENT, 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8'}
    async with aiohttp.ClientSession(trust_env=True, headers=headers, connector=aiohttp.TCPConnector(limit=AT_ONCE + 1, limit_per_host=1, keepalive_timeout=2), max_line_size=32768, max_field_size=65536) as session:
        reader = Reader(session)

        async def work():
            while line:
                for u in hosts[line.popleft()]:
                    try:
                        put(await asyncio.wait_for(reader.page(u), 240))
                    except Exception as e:
                        put({'u': u, 'end': u, 'e': 'down ' + why(e)})

        async def tell():
            while True:
                await asyncio.sleep(30)
                print(int(time.time() - started), 's', done, 'of', len(links), flush=True)

        telling = asyncio.create_task(tell())
        await asyncio.gather(wiki(session, wikis, put), *[work() for _ in range(AT_ONCE)])
        telling.cancel()


def state(x):
    """In one word, what a person should look at. None: the page stands."""
    if x.get('s') in (404, 410):
        return 'not found'
    e, was, now = x.get('e', ''), urlsplit(x['u']), urlsplit(x['end'])
    if GATE.search(x['end']):
        return 'may not read'
    if e.startswith('down'):
        # The proxy says 502 where a name has no address or nothing answers there: see which with a public name server.
        return 'certificate' if 'Certificate' in e else 'cut off' if 'reset by peer' in e else 'no address?' if 'proxy 502' in e else 'down'
    if x.get('s') != 200:
        return 'down' if e in ('http only', 'loop') else 'may not read' if e else 'refused' if x['s'] in (401, 403, 406, 429) else 'error'
    name = lambda h: '.'.join(h.split('.')[-2:])
    if NOT_THERE.search(x.get('t', '')) or MISSING.search(now.path) and not MISSING.search(was.path):
        return 'says not found'
    if LOGIN.search(now.path) and not LOGIN.search(was.path):
        return 'members only'
    if name(was.hostname) != name(now.hostname):
        return 'another site'
    if was.path.strip('/') and not now.path.strip('/') and (not now.query or was.query != now.query):
        return 'home page'
    return 'words' if x.get('k') else None


# Nothing to look at: the site turns programs away, or cuts them off, whatever the page.
QUIET = 'may not read', 'refused', 'cut off'
# These may pass by themselves, so they are not taken for good.
PASSING, PATIENCE = ('down', 'error', 'no address?', 'certificate'), 42
SEEN = ROOT + '/tools/links_seen.txt'


def seen():
    """What the last person who looked has settled: link -> (state, day it began)."""
    rows = [l.rstrip('\n').split('\t') for l in open(SEEN, encoding='utf8') if l[0] != '#'] if os.path.exists(SEEN) else []
    return {u: (what, day) for what, day, u in rows}


def flagged(last):
    """The published links that do not simply stand: link -> state. One that leads elsewhere is a new case when it leads somewhere new."""
    out = {}
    for u in shown():
        what = state(last[u]) if u in last else None
        if what and what not in QUIET:
            out[u] = f'{what}: {urlsplit(last[u]["end"]).hostname}' if what == 'another site' else what
    return out


def uses():
    """Where in data/ each link stands."""
    out = collections.defaultdict(list)

    def walk(x, path):
        for k, v in x.items() if isinstance(x, dict) else enumerate(x) if isinstance(x, list) else ():
            walk(v, path + [str(k)])
        if isinstance(x, str) and x.startswith('http'):
            out[x].append('/'.join(path))
    for f in glob.glob(ROOT + '/data/*.json'):
        walk(json.load(open(f, encoding='utf8')), [os.path.basename(f)])
    return out


def main():
    if len(sys.argv) < 2 or sys.argv[1].startswith('-') or not set(sys.argv[2:3]) <= {'--again', '--show', '--keep', '--read'}:
        sys.exit(__doc__)
    path, args = sys.argv[1], sys.argv[2:]
    last = {}  # the last answer counts
    if os.path.exists(path):
        for line in open(path, encoding='utf8'):
            x = json.loads(line)
            last[x['u']] = x
    today = datetime.date.today()
    if '--show' in args or '--keep' in args:
        now, before, at = flagged(last), seen(), uses()
        since = {u: before[u][1] if before.get(u, ('',))[0] == what else str(today) for u, what in now.items()}
    if '--keep' in args:
        with open(SEEN, 'w', encoding='utf8') as out:
            out.write('# Looked at by a person. Written by tools/check_links.py --keep: state, first day, link\n')
            out.writelines(f'{what}\t{since[u]}\t{u}\n' for u, what in sorted(now.items(), key=lambda x: (x[1], x[0])))
        return print(len(now), 'links kept in', os.path.relpath(SEEN, ROOT))
    if '--show' in args:
        of = collections.defaultdict(list)
        for u, what in now.items():
            days = (today - datetime.date.fromisoformat(since[u])).days
            if before.get(u, ('',))[0] != what:
                of[what].append(u)
            elif what in PASSING and days > PATIENCE:
                of[f'{what} for {days} days'].append(u)
        for what, list_ in sorted(of.items(), key=lambda x: len(x[1])):
            print(f'\n{what}: {len(list_)}')
            for u in list_:
                x = last[u]
                print(' ', u, *([] if x['end'] == u else ['->', x['end']]), '|', x.get('t') or x.get('e', ''), '|', ' '.join(at[u][:3]))
        quiet = sum(state(x) in QUIET for x in last.values())
        return print(f'\n{len(last)} links asked. {quiet} sites\' pages may not be read by a program. {len(now) - sum(map(len, of.values()))} others are as they were.')
    links = args[1:] if args[:1] == ['--read'] else [u for u in shown() if (u in last and state(last[u]) not in (None, *QUIET, 'words')) == ('--again' in args) and ('--again' in args or u not in last)]
    print(len(links), 'links')
    with open(path, 'a', encoding='utf8') as out:
        asyncio.run(run(links, out))


main()
