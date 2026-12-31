#!/usr/bin/env python3
"""Public toilets of the cities: what was fetched, put into data/toilets.json.

  python3 -I tools/toilets.py AREAS OSM_DIR LISTS

AREAS    the file tools/toilet_areas.mjs writes: for every city its middle, a box and the places a visitor goes to
OSM_DIR  what tools/toilet_data.py wrote, CITY.json for each city; the day of the data is that of the release
LISTS    the lists cities publish themselves, KEY.csv as named in OFFICIAL below, and days.json: the day each was last changed

A city comes from one source only, never from two put together: the ODbL of OpenStreetMap asks for that, or for the whole to be shared alike.
Codes of doors are never written down, only that one has to buy something first or ask for a key.
"""
import csv, json, math, os, re, sys

AREAS, OSM, LISTS = sys.argv[1:4]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'toilets.json')
NEAR = 0.5  # miles from a sight, a zone, a place to eat: as far as one walks for it
ANY, BUY, KEY = 1, 2, 3  # who may use it: everybody, customers, whoever asks for the key; 0 is not said
FREE, PAY = 1, 2
ENTER, PART, STEPS = 1, 2, 3  # with a wheelchair
BABY, SEASON, LATER = 64, 128, 256
NO_NAME = re.compile(r"^(public |accessible |disabled |male |female |unisex |men'?s |women'?s |ladies|gents|les |the )*(toilets?|toilettes?( publiques?)?|wc|w\.c\.|restrooms?|washrooms?|bathrooms?|aseos?|baños?( p[uú]blicos?)?|sanitarios?|sanisettes?|banheiros?|servizi igienici|bagni?( pubblici)?|(öffentliche )?toiletten?|公[共眾众]?[廁厕][所間间]?|公衆トイレ|公衆便所|トイレ|洗手[間间]|卫生间|화장실|공중화장실|공공화장실|toaleta|toalety|tuvalet|wc publik|nhà vệ sinh( công cộng)?|toilet umum|ห้องน้ำ|ห้องน้ำสาธารณะ|สุขา|sulabh( shauchalaya)?|(wo)?m[ae]n|(fe)?male|(all[- ]gender|unisex( ambulant| accessible)?|family) (toilet|restroom)s?|toalett|流動[廁厕]所|簡易トイレ)$", re.I)

NOT_FOR_US = re.compile(r'\b(patients?|staff|faculty|employees?|students?|teachers?)\b|\b(toilet|restroom|washroom)s? [A-Z]{0,2}\d{3,4}[A-Z]{0,2}\b', re.I)


def miles(a, b):
    r = math.pi / 180
    x = math.sin((b[0] - a[0]) * r / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin((b[1] - a[1]) * r / 2) ** 2
    return 7917.5 * math.asin(math.sqrt(x))


def near(area, at):
    return any(b[0] <= at[0] <= b[2] and b[1] <= at[1] <= b[3] for b in area['boxes']) or any(miles(at, p) <= NEAR for p in area['pts'])


def table_of(key, code='utf-8-sig'):
    """A CSV as dictionaries, the names of its columns without the blanks some of them carry."""
    rows = csv.reader(open(os.path.join(LISTS, key + '.csv'), encoding=code, errors='replace', newline=''))
    head = [c.strip() for c in next(rows)]
    return [dict(zip(head, (c.strip() for c in r))) for r in rows]


def money(t):
    """「2.50 EUR」 and 「€1」 as 「EUR 2.50」, which the site can turn into the visitor's money; anything else is left out."""
    signs = {'€': 'EUR', '£': 'GBP', '¥': 'JPY', '₩': 'KRW', '฿': 'THB', '₹': 'INR', '₫': 'VND', '₱': 'PHP'}
    m = re.fullmatch(r'\s*(?:([A-Z]{3}|[€£¥₩฿₹₫₱])\s*)?(\d+(?:[.,]\d{1,2})?)\s*([A-Z]{3}|[€£₩฿₹₫₱])?\s*', t or '')
    code = m and (m[1] or m[3])
    code = None if signs.get(code, code) == 'TRL' else code  # the lira of before 2005
    much = float(m[2].replace(',', '.')) if code else 0
    return f'{signs.get(code, code)} {much:.0f}' if much and much == int(much) else f'{signs.get(code, code)} {much:.2f}' if much else ''


def from_osm(city, area):
    rows = []
    for e in json.load(open(os.path.join(OSM, city + '.json'), encoding='utf8'))['elements']:
        g, at = e.get('tags', {}), e.get('center') or e
        who = g.get('toilets:access') or g.get('access') or ''
        hours = re.sub(r'\s+', ' ', g.get('opening_hours', '')).strip()
        if who in ('no', 'private', 'employees', 'residents', 'students', 'university', 'members', 'permit', 'delivery', 'military') or re.search(r'^(off|closed)\b|24/7 off|geschlossen|ferm[ée]e?\b|cerrado|closed for', hours) or g.get('abandoned') == 'yes' or g.get('disused') == 'yes' or g.get('operational_status') in ('closed', 'out_of_order'):
            continue
        # a room of a hospital, an office or a school, or one past the security check: on the map, but not for a visitor
        room = g.get('indoor') in ('room', 'area') or 'room' in g
        if g.get('airside', 'no') != 'no' or NOT_FOR_US.search(g.get('name', '')) or room and not (who or hours or g.get('fee')):
            continue
        here = (at['lat'], at['lon'])
        if not near(area, here):
            continue
        cost = money(g.get('charge') or g.get('toilets:charge') or (g.get('fee') if re.search(r'\d', g.get('fee', '')) else ''))
        name = re.sub(r'\s+', ' ', g.get('name', '')).strip()
        bits = {'customers': BUY, 'yes': ANY, 'permissive': ANY, 'public': ANY, 'key': KEY}.get(who, 0)
        bits |= (PAY if cost or g.get('fee') in ('yes', 'interval') or re.search(r'\d', g.get('fee', '')) else FREE if g.get('fee') in ('no', 'donation') else 0) << 2
        bits |= {'yes': ENTER, 'designated': ENTER, 'limited': PART, 'no': STEPS}.get(g.get('toilets:wheelchair') or g.get('wheelchair'), 0) << 4
        bits |= BABY if (g.get('changing_table') or g.get('diaper')) in ('yes', 'limited', 'room') else 0
        bits |= SEASON if g.get('seasonal') not in (None, 'no') else 0
        if NO_NAME.match(name) or len(name) > 44:
            name = ''
        if not name and bits & 3 == BUY:
            name = (g.get('operator') or g.get('brand') or '')[:44]
        rows.append([here, bits, hours, name, cost, len(g)])
    # the doors for men and women are often two points a few steps apart: the one that tells more stands for both
    rows.sort(key=lambda r: -r[5])
    kept = []
    for r in rows:
        if not any(abs(k[0][0] - r[0][0]) < 0.0004 and miles(k[0], r[0]) < 0.0125 and k[1] & 15 == r[1] & 15 for k in kept):
            kept.append(r)
    return [r[:5] for r in kept]


WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']


def clock(t):
    m = re.fullmatch(r'\s*(\d{1,2})(?::?(\d\d))?\s*([ap])\.?m\.?\s*', t, re.I)
    return m and f'{int(m[1]) % 12 + 12 * (m[3].lower() == "p"):02d}:{m[2] or "00"}'


def span(t):
    ends = [clock(x) for x in re.split(r'\s*[-–—]\s*|\s+to\s+', t.strip())]
    if len(ends) == 2 and all(ends):
        return '' if ends[0] >= ends[1] > '06:00' else f'{ends[0]}-{"24:00" if ends[1] == "00:00" else ends[1]}'  # "10:00 pm - 6:00 pm" is a slip of the pen
    return 'off' if re.fullmatch(r'\s*closed\s*', t, re.I) else ''


def nyc_hours(t):
    """New York writes its hours out; here they become those of OpenStreetMap, so that one reader does for both."""
    t = t.replace('\xa0', ' ').strip()
    if re.fullmatch(r'24 ?hours?( daily)?|24/7', t, re.I):
        return '24/7'
    one = span(re.sub(r'(?i),? *open later seasonally|^(every ?day|daily):? *|,? *(daily|every ?day|7 days a week)$', '', t))
    if one and one != 'off':
        return one
    days = {}
    for d, x in re.findall(r'(?i)(mon|tue|wed|thu|fri|sat|sun)[a-z]*[:\s]+(closed|\d[^\n]*?[ap]\.?m\.?\s*(?:[-–—]|to)\s*\d[\d:]*\s*[ap]\.?m\.?)', t):
        days[d[:2].title()] = span(x)
    if len(days) < 7 or not all(days.values()):
        return ''
    return week(days)


def week(days):
    """The hours of each day of the week as one line: 「Mo-Fr 09:00-17:00; Sa-Su off」."""
    runs = []
    for d in WEEK:
        if runs and runs[-1][2] == days[d]:
            runs[-1][1] = d
        else:
            runs.append([d, d, days[d]])
    return '; '.join(f'{a if a == b else a + "-" + b} {x}' for a, b, x in runs)


def from_nyc(area):
    rows = []
    for r in table_of('nyc'):
        note = r['additional_notes'] or ''
        if r['status'] != 'Operational' or r['open'] == 'Future' or re.search(r'staff only|under construction', note, re.I) or not r['latitude']:
            continue
        hours = r['hours_of_operation'] or ''
        bits = (KEY if re.search(r'\bkeys?\b', note, re.I) else ANY) | {'Fully Accessible': ENTER, 'Partially Accessible': PART, 'Limited Accessibility': PART, 'Not Accessible': STEPS}.get(r['accessibility'], 0) << 4
        bits |= (BABY if r['changing_stations'].strip('"').startswith('Yes') else 0) | (SEASON if r['open'] == 'Seasonal' else 0) | (LATER if 'later seasonally' in hours.lower() else 0)
        name = re.sub(r',? (QPL|BPL|NYPL)$', '', re.sub(r'\s+', ' ', r['facility_name']).strip())
        rows.append([(float(r['latitude']), float(r['longitude'])), bits, nyc_hours(hours), name, ''])
    return rows


JA_DAYS = dict(zip(['月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日', '日曜日', '祝日'], WEEK + ['PH']))
# places a visitor has no business in, and rooms that open only to those who booked the hall
JA_NOT_FOR_US = re.compile(r'消防|警察|学校|小学|中学|高校|保育|幼稚園|児童館|学童|こども園|子ども家庭|子育て|障害|福祉|老人|高齢|いきいき|シニア|おとしより|はつらつ|就労|保健|指導教室|病院|診療|清掃事務所|都税事務所|営業所|管理事務所$|セレモニー|斎場|住宅|ハイツ|の杜・|美竹の丘|教育センター|勤労|卸売市場')
JA_SHUT = re.compile(r'工事|改修|休止|閉鎖|使用不可$|使用者|利用時のみ|開催時のみ|イベント|入園者のみ|入館者のみ|専用トイレ|内部のみ|供用開始の時期')


def ja_span(t):
    """「0900_1700」, 「9：00～17:00」, 「終日_終日」, 「日の出_1700」 as OpenStreetMap writes them; None where nothing can be read."""
    t = re.sub(r'\s', '', t).translate(str.maketrans('：～~＿．.', ':___::'))
    if re.fullmatch(r'終日(_終日)?|24H|24時間|0?0:?00_(24:?00|23:?59)', t):
        return '00:00-24:00'
    if t == '始発_終車':
        return 'trains'
    if re.fullmatch(r'休館日?|休園|閉庁|閉館|使用不可|×', t):
        return 'off'
    m = re.fullmatch(r'(?:(\d{1,2}):?(\d\d)|(日の出))_(\d{1,2}):?(\d\d)', t)
    if not m or int(m[4]) > 24 or int(m[5]) > 59:
        return None
    return f"{'sunrise' if m[3] else f'{int(m[1]):02d}:{m[2]}'}-{int(m[4]):02d}:{m[5]}"


def ja_hours(r):
    if r.get('利用できる時間は、通年変わらない') == '×':
        return ''  # other hours in summer and winter: more than one line can say
    told = {k: ja_span(r[d]) if r[d] else 'off' for d, k in JA_DAYS.items() if r[d] or k != 'PH'}  # an empty holiday says nothing, an empty weekday of an office or museum that it is shut
    holiday = told.pop('PH', '')
    if None in (*told.values(), holiday) or set(told.values()) == {'off'}:
        return ''
    if set(told.values()) == {'trains'}:
        return 'trains'
    if 'trains' in told.values():
        return ''
    if set(told.values()) == {'00:00-24:00'}:
        return '24/7'
    line = week(told)
    line = re.sub(r'^Mo-Su ', '', line)
    return line if not holiday or holiday == told['Su'] else f'{line}; PH {holiday}'


def from_tokyo(area):
    """Tokyo lists the toilets for wheelchair users in public buildings, parks and stations, floor by floor; here a place counts once."""
    places = {}
    for key, title in (('tokyo', '施設名'), ('tokyo_stations', '鉄道駅名')):
        for r in table_of(key, 'cp932'):
            try:
                at = (float(r['緯度']), float(r['経度']))
            except ValueError:
                continue
            name = re.sub(r'[\s\u3000]+', '', r[title])
            if r['データの削除年月'] or not near(area, at) or key == 'tokyo' and (JA_NOT_FOR_US.search(name) or JA_SHUT.search(r['その他'] + ' ' + r['備考'])):
                continue
            if key == 'tokyo_stations':
                name = name if name.endswith('駅') else name + '駅'
            name = re.sub(r'^都営.*線(?=.+駅$)|線駅(?=.+駅$)', '', re.sub(r'線駅', '線', name))
            bits = {'○': ENTER, '〇': ENTER, '×': PART}.get(r['車椅子が出入りできる（出入口の有効幅員80cm以上）'], 0) << 4
            bits |= BABY if r['乳幼児用おむつ交換台等を備えている'] in ('○', '〇') else 0
            hours, floor = ja_hours(r), r['設置フロア'].upper().replace('Ｆ', 'F').replace('１', '1')
            # the one on the ground floor and with its hours stands for the building
            rank = (bool(hours), '24/7' == hours, floor in ('1F', '1階', '1', '地上'), bool(bits & BABY))
            old = next((p for p in places.get(name, []) if miles(p[0], at) < 0.12), None)
            if old and old[5] >= rank:
                old[1] |= bits & BABY
                continue
            if old:
                places[name].remove(old)
                bits |= old[1] & BABY
            places.setdefault(name, []).append([at, bits, hours, name, '', rank])
    return [p[:5] for v in places.values() for p in v]


def from_taipei(area):
    """Taipei's Department of Environmental Protection counts the stalls of every toilet it inspects, but does not say when they open."""
    rows = []
    for r in table_of('taipei'):
        at = (float(r['緯度']), float(r['經度']))
        name = re.sub(r'[\s\u3000]+|\((署|市)\)$', '', r['公廁名稱'])
        if not near(area, at) or re.search(r'派出所|分局|消防|國稅局|稽徵所|監理|戶政|軍人', name) or r['公廁類別'] == '醫院':
            continue
        rows.append([at, (ENTER << 4 if int(r['無障礙廁座數'] or 0) else 0) | (BABY if int(r['親子廁座數'] or 0) else 0), '', name, ''])
    return rows


# A list a city or country publishes itself takes the place of OpenStreetMap where it knows as many places and tells more about them.
OFFICIAL = {
    'nyc': (from_nyc, {'title': 'NYC Open Data: Public Restrooms', 'url': 'https://data.cityofnewyork.us/d/i7jb-7jku'}),
    'tokyo': (from_tokyo, {'title': '車椅子使用者対応トイレのバリアフリー情報（令和７年度更新版）、東京都（改変して利用）', 'url': 'https://spec.api.metro.tokyo.lg.jp/spec/t000054d0000000342-025a701c80f56cff33ef29adb7d49352-0?lang=en', 'terms': {'title': 'クリエイティブ・コモンズ・ライセンス 表示4.0国際', 'url': 'https://creativecommons.org/licenses/by/4.0/deed.ja'}}),
    'taipei': (from_taipei, {'title': '臺北市公廁點位資訊，臺北市政府環境保護局', 'url': 'https://data.gov.tw/dataset/138798', 'terms': {'title': '政府資料開放授權條款－第1版', 'url': 'https://data.gov.tw/license'}}),
}
OSM_FROM = {'title': '© OpenStreetMap contributors, Overture Maps Foundation (ODbL)', 'url': 'https://www.openstreetmap.org/copyright'}

areas, table, cities, lists = json.load(open(AREAS, encoding='utf8')), {}, {}, {}
changed = json.load(open(os.path.join(LISTS, 'days.json'), encoding='utf8'))
for city, area in areas.items():
    if city in OFFICIAL:
        read, about = OFFICIAL[city]
        rows, key, day = read(area), city, changed[city]
    elif os.path.exists(os.path.join(OSM, city + '.json')):
        rows, key, about, day = from_osm(city, area), 'osm', OSM_FROM, json.load(open(os.path.join(OSM, city + '.json'), encoding='utf8'))['release'][:10]
    else:
        continue
    if not rows:
        continue
    lists[key] = {**about, 'day': day}
    lat0, lon0 = round(area['c'][0], 3), round(area['c'][1], 3)
    rows.sort(key=lambda r: miles(area['c'], r[0]))
    out = []
    for at, bits, hours, name, cost in rows:
        x = [round((at[0] - lat0) * 1e5), round((at[1] - lon0) * 1e5), bits, table.setdefault(hours, len(table) + 1) if hours else 0, name, cost]
        while not x[-1] and len(x) > 3:
            x.pop()
        out.append(x)
    cities[city] = {'from': key, 'at': [lat0, lon0], 'list': out}
line = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
with open(OUT, 'w', encoding='utf8') as f:
    f.write('{\n "from": %s,\n "hours": %s,\n "cities": {\n%s\n }\n}\n' % (line(lists), line(list(table)), ',\n'.join(f'  {line(c)}: {line(x)}' for c, x in sorted(cities.items()))))
print(len(cities), 'cities', sum(len(x['list']) for x in cities.values()), 'toilets', os.path.getsize(OUT) // 1024, 'KB', len(table), 'ways to write the hours')
