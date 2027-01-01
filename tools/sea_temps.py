"""Writes data/sea_temps.txt: what the sea is like at the surface, month by month, at every stop by the shore.

    node -e "…pageData(index.html)…" > stops.json      {"<stop>": {"at": [lat, lon], "beach": [[lat, lon], …]}}
    python3 tools/sea_temps.py stops.json FOLDER       needs numpy, h5py and pyshp; FOLDER keeps the monthly means and the coastline

The daily files come from NOAA's open data on AWS (about 1.5 MB each, 360 of them, added up as they arrive and not kept).
The coastline is Natural Earth's 1:10m, in FOLDER/coast: ne_10m_coastline and ne_10m_minor_islands_coastline.
"""
import io, json, math, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import h5py, numpy as np, shapefile

BUCKET = 'https://noaa-cdr-sea-surface-temp-optimum-interpolation-pds.s3.amazonaws.com/data/v2.1/avhrr/'
YEARS, DAYS = range(2016, 2026), (5, 15, 25)
NEAR, WIDE, APART = 6, 35, 3.5  # km from the stop to the shore, km from there to the middle of the cell, degrees between the four nearest cells
# The middle of these cities is farther inland, their shore is not; and these have a shore that nobody swims from.
ALSO = 'melbourne lima christchurch izu iwaki hue montpellier lecce yilan tainan margaretriver'.split()
# The pins of these stand inland; people swim here: Kaanapali, Santa Monica, Tybee Island.
BEACH = {'maui': (20.926, -156.696), 'la': (34.010, -118.500), 'savannah': (32.000, -80.841)}
NOT = 'yancheng toyako yandangshan lukang'.split()
HEAD = """# What the sea is like at the surface, month by month: our own averages from NOAA's OISST v2.1 (daily, quarter-degree cells), ten years, 2016 to 2025,
# from the days 5, 15 and 25 of each month (tools/sea_temps.py). NOAA's data are open to the public and may be used as desired, with attribution and without
# any suggestion that NOAA stands behind what is made of them: https://registry.opendata.aws/noaa-cdr-oceanic/ , https://www.ncei.noaa.gov/products/optimum-interpolation-sst
# Only for stops on the shore (6 km or less) or with a beach among their sights. The value is that of the nearest cell of open water, whose middle lies `km` away. Left out: cells
# farther than 35 km, and places where the four nearest cells differ by more than 3.5 degrees in some month, such as bays beside a warm current.
# stop|km|twelve means in degrees Celsius
"""


def one(day):
    y, m, d = day
    url = f'{BUCKET}{y}{m:02d}/oisst-avhrr-v02r01.{y}{m:02d}{d:02d}.nc'
    raw = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'road-map-builder/1.0'}), timeout=60).read()
    with h5py.File(io.BytesIO(raw)) as f:
        v = f['sst']
        a = v[0, 0].astype('i4')
        return np.where(a == int(v.attrs['_FillValue'][0]), np.nan, a * float(v.attrs['scale_factor'][0]) + float(v.attrs['add_offset'][0]))


def months(folder):
    out = []
    for m in range(1, 13):
        path = os.path.join(folder, f'{m:02d}.npy')
        if not os.path.exists(path):
            total = 0
            with ThreadPoolExecutor(6) as many:
                for a in many.map(one, [(y, m, d) for y in YEARS for d in DAYS]):
                    total = total + a
            np.save(path, (total / (len(YEARS) * len(DAYS))).astype('f4'))
        out.append(np.load(path))
    return np.stack(out)


def shore(folder):
    """Points of the coastline no more than 1.5 km apart, in radians: longitude, latitude."""
    points = []
    for name in ('ne_10m_coastline', 'ne_10m_minor_islands_coastline'):
        for s in shapefile.Reader(os.path.join(folder, 'coast', name)).iterShapes():
            starts = set(list(s.parts)[1:])
            for i, (a, b) in enumerate(zip(s.points, s.points[1:])):
                points.append(a)
                if i + 1 in starts:
                    continue
                n = int(math.hypot((b[0] - a[0]) * math.cos(math.radians(a[1])), b[1] - a[1]) * 111 / 1.5)
                points += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n)]
    return np.radians(np.array(points))


def km(lat, lon, lats, lons):
    a, o = math.radians(lat), math.radians(lon)
    return 12742 * np.arcsin(np.sqrt(np.sin((lats - a) / 2) ** 2 + math.cos(a) * np.cos(lats) * np.sin((lons - o) / 2) ** 2))


def main(stops, folder):
    sea, coast = months(folder), shore(folder)
    row, col = np.nonzero(~np.isnan(sea).any(0))
    lats, lons = np.radians(-89.875 + row * .25), np.radians((.125 + col * .25 + 180) % 360 - 180)
    off = lambda p: float(km(p[0], p[1], coast[:, 1], coast[:, 0]).min())
    lines = []
    for id, x in json.load(open(stops)).items():
        beaches = [b for b in x.get('beach', []) if off(b) < 3] or ([BEACH[id]] if id in BEACH else [])
        if id in NOT or not (beaches or id in ALSO or off(x['at']) <= NEAR):
            continue
        far, cells = min(((float(d[o[0]]), o) for d, o in ((d, np.argsort(d)[:4]) for d in (km(p[0], p[1], lats, lons) for p in beaches or [x['at']]))), key=lambda v: v[0])
        t = sea[:, row[cells], col[cells]]
        if far > WIDE or np.abs(t[:, 1:] - t[:, :1]).max() > APART:
            print('left out:', id, round(far), 'km', round(float(np.abs(t[:, 1:] - t[:, :1]).max()), 1), 'degrees')
            continue
        lines.append(f"{id}|{round(far)}|{','.join(str(round(float(v), 1) + 0.) for v in t[:, 0])}\n")
    open('data/sea_temps.txt', 'w', encoding='utf8').write(HEAD + ''.join(lines))
    print(len(lines), 'stops')


if __name__ == '__main__':
    main(*sys.argv[1:3])
