"""The air temperature by the sea, in data/climate.txt: what weather stations measured, instead of the climate model.

    python3 tools/shore_weather.py FOLDER            needs numpy, pyarrow and requests; FOLDER keeps the downloads

CHELSA, from which tools/climate.py reads the weather, takes its temperatures from a grid of some 30 km. By the shore that grid is half
sea, so its days come out too cool and its nights too warm: Honolulu in August 26 degrees, where 31 are measured. So a stop of
data/sea_temps.txt gets the averages of a station of the Global Historical Climatology Network (GHCN-Daily, NOAA, CC0): one within NEAR km
(FAR, if there is none), no more than HIGH metres up, that measured enough days, see ENOUGH. Its line then ends in the number of the station,
its name and the years. Where no such station is near, the usual error is taken off, and the line ends in `usual`: USUAL is the median of
model against station over the 281 stops that have both; learned from one half of them, it brings the error of the highs in the other half
from 2.2 degrees down to 1.0, that of the lows from 1.4 to 1.2. The rain stays as it was.

Lines that end in one of these are done and are left alone, so new stops only need their line of tools/climate.py. Left alone as well: a
stop whose weather is read at another place on purpose (the name in the third column), and one that lies at another height than the
station (HEIGHT degrees over the whole day), such as Mount Teide above the beaches of Tenerife. The pins of BEACHES stand in the hills in the
middle of an island, but people stay by the sea. For those of INLAND the only station lies far from the water, where days are hotter and
nights cooler: Liberia's airport, 45 km from the beach of Tamarindo.
"""
import collections, concurrent.futures as cf, io, json, math, os, re, sys
import numpy as np
import pyarrow.parquet as pq
import requests

NEAR, FAR, HIGH, LOOK, HEIGHT = 30, 50, 90, 6, 3
ENOUGH = ((1991, 2020, 20, 10), (1981, 2026, 20, 10), (1981, 2026, 10, 5))  # from, to, days of a month, years of every month
USUAL = (1.6, 1.8, 1.9, 2.3, 2.4, 2.2, 2.4, 2.4, 2.2, 2.0, 1.9, 1.6), (-1.1, -1.0, -0.9, -0.8, -0.8, -0.6, -0.5, -0.6, -1.0, -1.2, -1.3, -1.1)  # highs, lows
BEACHES = 'bali maui'.split()
INLAND = 'tamarindo'.split()
BUCKET = 'https://noaa-ghcn-pds.s3.amazonaws.com/'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')


def get(path, session=requests.Session()):
    for turn in range(4):
        try:
            r = session.get(BUCKET + path, headers={'User-Agent': 'road-map-builder/1.0'}, timeout=60)
            if r.status_code == 200:
                return r.content
        except requests.RequestException:
            pass
    raise SystemExit(f'no answer: {path}')


def kept(folder, name, path):
    file = os.path.join(folder, name)
    if not os.path.exists(file):
        data = get(path)
        open(file, 'wb').write(data)
    return open(file, 'rb').read()


def km(a, b, c, d):
    r = math.pi / 180
    return 12742 * math.asin(math.sqrt(math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2))


def stations(folder):
    """Those that measure both the highs and the lows, over enough years."""
    years = collections.defaultdict(dict)
    for line in kept(folder, 'inventory.txt', 'ghcnd-inventory.txt').decode().splitlines():
        what = line[31:35]
        if what in ('TMAX', 'TMIN'):
            years[line[:11]][what] = (int(line[36:40]), int(line[41:45]))
    for line in kept(folder, 'stations.txt', 'ghcnd-stations.txt').decode('utf-8', 'replace').splitlines():
        have = years.get(line[:11], {})
        if len(have) == 2 and all(last - max(first, 1981) >= 5 for first, last in have.values()):
            yield line[:11], float(line[12:20]), float(line[21:30]), float(line[31:37]), line[41:71].strip()


def monthly(folder, station):
    """How good it is (0 the best), [twelve highs, twelve lows] in degrees, and the years they come from; None when too few days were measured."""
    days = {}
    for what in ('TMAX', 'TMIN'):
        file = os.path.join(folder, f'{station}.{what}.parquet')
        if not os.path.exists(file):
            prefix = f'parquet/by_station/STATION={station}/ELEMENT={what}/'
            keys = re.findall('<Key>([^<]+)</Key>', get(f'?list-type=2&prefix={prefix}').decode())
            if not keys:
                return None
            assert len(keys) == 1, (station, keys)
            open(file, 'wb').write(get(keys[0]))
        t = pq.read_table(file, columns=['DATE', 'DATA_VALUE', 'Q_FLAG']).to_pydict()
        days[what] = [(int(str(d).replace('-', '')[:4]), int(str(d).replace('-', '')[4:6]), float(v)) for d, v, q in zip(*t.values()) if not q or q != q]
    for rank, (first, last, least, years) in enumerate(ENOUGH):
        out = []
        for what in ('TMAX', 'TMIN'):
            months = collections.defaultdict(list)
            for year, month, value in days[what]:
                if first <= year <= last:
                    months[month, year].append(value)
            mean = [[np.mean(v) for (m, y), v in months.items() if m == month and len(v) >= least] for month in range(1, 13)]
            if min(map(len, mean)) < years:
                break
            out.append([round(float(np.mean(m)) / 10, 1) for m in mean])
        if len(out) == 2:
            return rank, out, f'{first}-{last}'
    return None


def main(folder):
    os.makedirs(folder, exist_ok=True)
    shore = {l.split('|')[0] for l in open(f'{ROOT}/sea_temps.txt', encoding='utf-8') if l[:1] not in '#\n'}
    lines = open(f'{ROOT}/climate.txt', encoding='utf-8').read().splitlines()
    spots = {}
    for line in lines:
        part = line.split('|')
        if part[0] in shore and not part[2] and len(part) == 6:
            spots[part[0]] = (*map(float, part[1].split(',')), [float(x) for x in part[3].split(',')], [float(x) for x in part[4].split(',')])
    every = [s for s in stations(folder) if s[3] <= HIGH and s[3] > -50]
    grid = collections.defaultdict(list)
    for s in every:
        grid[int(s[1]), int(s[2])].append(s)
    near = {k: sorted((round(d, 1), s) for i in (-1, 0, 1) for j in (-1, 0, 1) for s in grid[int(lat) + i, int(lon) + j] if k not in INLAND and (d := km(lat, lon, s[1], s[2])) <= FAR)[:LOOK] for k, (lat, lon, *_) in spots.items()}
    wanted = sorted({s[0] for l in near.values() for _, s in l})
    print(len(spots), 'stops by the sea,', sum(map(bool, near.values())), 'with a station near,', len(wanted), 'stations to read', flush=True)
    with cf.ThreadPoolExecutor(8) as pool:
        read = dict(zip(wanted, pool.map(lambda s: monthly(folder, s), wanted)))
    # First a station near by with long records, then one with shorter ones, then one further off. One that is much warmer or colder than
    # the model over the whole day lies at another height than the stop: Mount Teide is not the beach below it.
    found, other = {}, []
    for k, (_, _, high, low) in spots.items():
        good = [((d > NEAR, read[s[0]][0] > 1, d), s) for d, s in near[k] if read[s[0]]]
        same = [g for g in good if k in BEACHES or abs(np.mean(read[g[1][0]][1]) - np.mean([high, low])) <= HEIGHT]
        if same:
            (_, _, d), s = min(same)
            rank, (high, low), years = read[s[0]]
            found[k] = {'km': d, 'station': s[0], 'name': s[4], 'rank': rank, 'high': high, 'low': low, 'years': years}
        elif good:
            other.append(k)
    json.dump({'spots': spots, 'found': found}, open(f'{folder}/found.json', 'w'))
    print(len(found), 'stops measured; at another height:', *other)
    print('not measured:', *[k for k in spots if k not in found and k not in other])
    off = np.array([[np.array(f[w]) - spots[k][i] for i, w in ((2, 'high'), (3, 'low'))] for k, f in found.items()])
    if len(off) > 100:
        print('the model is off by', np.median(off, 0).round(1).tolist())
        half = np.arange(len(off)) % 2 == 0  # does the usual error, learned from half of the stops, help the other half?
        for name, i in (('highs', 0), ('lows', 1)):
            fix = np.median(off[half], 0)[i]
            print(name, 'mean error before', abs(off[~half][:, i]).mean().round(2), 'after', abs(off[~half][:, i] - fix).mean().round(2))
    whole = lambda values: ','.join(str(round(v)) for v in values)
    for i, line in enumerate(lines):
        part = line.split('|')
        if (k := part[0]) in found:
            f = found[k]
            part[3:5] = whole(f['high']), whole(f['low'])
            part.append(f"{f['station']} {f['name'].title()} {f['years']}")
        elif k in spots and k not in other:
            part[3:5] = (whole(a + b for a, b in zip(spots[k][j], USUAL[j - 2])) for j in (2, 3))
            part.append('usual')
        lines[i] = '|'.join(part)
    open(f'{ROOT}/climate.txt', 'w', encoding='utf-8').write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main(sys.argv[1])
