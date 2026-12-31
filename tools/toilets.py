#!/usr/bin/env python3
"""Public toilets of the cities: what was fetched, put into data/toilets.json.

  python3 -I tools/toilets.py AREAS OSM_DIR NYC_CSV NYC_DAY

AREAS    the file tools/toilet_areas.mjs writes: for every city its middle, a box and the places a visitor goes to
OSM_DIR  what tools/toilet_data.py wrote, CITY.json for each city; the day of the data is that of the release
NYC_CSV  https://data.cityofnewyork.us/resource/i7jb-7jku.csv?$limit=5000
NYC_DAY  the day New York last changed its list, from https://data.cityofnewyork.us/api/views/i7jb-7jku.json

A city comes from one source only, never from two put together: the ODbL of OpenStreetMap asks for that, or for the whole to be shared alike.
Codes of doors are never written down, only that one has to buy something first or ask for a key.
"""
import csv, json, math, os, re, sys

AREAS, OSM, NYC, NYC_DAY = sys.argv[1:5]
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
        if not any(b[0] <= here[0] <= b[2] and b[1] <= here[1] <= b[3] for b in area['boxes']) and all(miles(here, p) > NEAR for p in area['pts']):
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
    runs = []
    for d in WEEK:
        if runs and runs[-1][2] == days[d]:
            runs[-1][1] = d
        else:
            runs.append([d, d, days[d]])
    return '; '.join(f'{a if a == b else a + "-" + b} {x}' for a, b, x in runs)


def from_nyc():
    rows = []
    for r in csv.DictReader(open(NYC, encoding='utf8')):
        note = r['additional_notes'] or ''
        if r['status'] != 'Operational' or r['open'] == 'Future' or re.search(r'staff only|under construction', note, re.I) or not r['latitude']:
            continue
        hours = r['hours_of_operation'] or ''
        bits = (KEY if re.search(r'\bkeys?\b', note, re.I) else ANY) | {'Fully Accessible': ENTER, 'Partially Accessible': PART, 'Limited Accessibility': PART, 'Not Accessible': STEPS}.get(r['accessibility'], 0) << 4
        bits |= (BABY if r['changing_stations'].strip('"').startswith('Yes') else 0) | (SEASON if r['open'] == 'Seasonal' else 0) | (LATER if 'later seasonally' in hours.lower() else 0)
        name = re.sub(r',? (QPL|BPL|NYPL)$', '', re.sub(r'\s+', ' ', r['facility_name']).strip())
        rows.append([(float(r['latitude']), float(r['longitude'])), bits, nyc_hours(hours), name, ''])
    return rows


areas, table, cities, days = json.load(open(AREAS, encoding='utf8')), {}, {}, {'nyc': NYC_DAY}
for city, area in areas.items():
    if city != 'nyc' and not os.path.exists(os.path.join(OSM, city + '.json')):
        continue
    rows = from_nyc() if city == 'nyc' else from_osm(city, area)
    if city != 'nyc':
        days['osm'] = json.load(open(os.path.join(OSM, city + '.json'), encoding='utf8'))['release'][:10]
    if not rows:
        continue
    lat0, lon0 = round(area['c'][0], 3), round(area['c'][1], 3)
    rows.sort(key=lambda r: miles(area['c'], r[0]))
    out = []
    for at, bits, hours, name, cost in rows:
        x = [round((at[0] - lat0) * 1e5), round((at[1] - lon0) * 1e5), bits, table.setdefault(hours, len(table) + 1) if hours else 0, name, cost]
        while not x[-1] and len(x) > 3:
            x.pop()
        out.append(x)
    cities[city] = {'from': 'nyc' if city == 'nyc' else 'osm', 'at': [lat0, lon0], 'list': out}
line = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
with open(OUT, 'w', encoding='utf8') as f:
    f.write('{\n "days": %s,\n "hours": %s,\n "cities": {\n%s\n }\n}\n' % (line(days), line(list(table)), ',\n'.join(f'  {line(c)}: {line(x)}' for c, x in sorted(cities.items()))))
print(len(cities), 'cities', sum(len(x['list']) for x in cities.values()), 'toilets', os.path.getsize(OUT) // 1024, 'KB', len(table), 'ways to write the hours')
