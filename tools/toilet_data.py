#!/usr/bin/env python3
"""The public toilets that OpenStreetMap knows near our cities, taken from the open files of Overture Maps.

    python3 tools/toilet_data.py AREAS OUT_DIR [RELEASE]     (needs: pip install pyarrow requests)

AREAS comes from tools/toilet_areas.mjs. Writes OUT_DIR/<city>.json for tools/toilets.py.
Overture publishes a new release each month (https://docs.overturemaps.org/getting-data/cloud-sources/) and keeps the
tags of OpenStreetMap as they are. Only the parts of the files that touch one of our cities are read, about 650 MB of 14 GB.
OpenStreetMap's own query servers are for small questions: they turn a job of this size away.
"""
import io, json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
import pyarrow.parquet as pq
import requests

BUCKET = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
AGENT = {'User-Agent': 'road-map-builder/1.0'}
COLUMNS = ['class', 'bbox.xmin', 'bbox.ymin', 'bbox.xmax', 'bbox.ymax', 'names.primary', 'source_tags.key_value.key', 'source_tags.key_value.value']


class Far(io.RawIOBase):
    """A file far away, read by byte ranges."""
    def __init__(self, key, size):
        self.url, self.size, self.at, self.web, self.got = BUCKET + key, size, 0, requests.Session(), 0

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.at

    def seek(self, to, whence=0):
        self.at = [0, self.at, self.size][whence] + to
        return self.at

    def read(self, n=-1):
        n = self.size - self.at if n is None or n < 0 else min(n, self.size - self.at)
        if n <= 0: return b''
        for turn in range(1, 5):
            try:
                r = self.web.get(self.url, headers={**AGENT, 'Range': f'bytes={self.at}-{self.at + n - 1}'}, timeout=60)
                if r.status_code == 206 and len(r.content) == n:
                    self.at += n; self.got += n
                    return r.content
            except requests.RequestException: pass
            time.sleep(15 * turn)
        raise IOError('no answer from the storage')


def touches(box, low, left, high, right):
    return box[0] <= high and low <= box[2] and box[1] <= right and left <= box[3]


def toilets_of(file):
    key, size = file
    far = Far(key, size)
    book, found = pq.ParquetFile(far, pre_buffer=True), []
    meta = book.metadata
    where = {meta.row_group(0).column(i).path_in_schema: i for i in range(meta.num_columns)}
    for g in range(meta.num_row_groups):
        part = lambda name: meta.row_group(g).column(where[name]).statistics
        if not part('class').min <= 'toilets' <= part('class').max: continue
        edge = part('bbox.ymin').min, part('bbox.xmin').min, part('bbox.ymax').max, part('bbox.xmax').max
        near = [(c, b) for c, b in boxes.items() if touches(b, *edge)]
        if not near: continue
        table = book.read_row_group(g, columns=COLUMNS)
        for i, kind in enumerate(table['class'].to_pylist()):
            if kind != 'toilets': continue
            row = {n: table[n][i].as_py() for n in ('bbox', 'names', 'source_tags')}
            b = row['bbox']; lat, lon = (b['ymin'] + b['ymax']) / 2, (b['xmin'] + b['xmax']) / 2
            tags = dict(row['source_tags'] or [])
            if row['names'] and row['names'].get('primary'): tags.setdefault('name', row['names']['primary'])
            found += [(c, {'lat': round(lat, 6), 'lon': round(lon, 6), 'tags': tags}) for c, box in near if touches(box, lat, lon, lat, lon)]
    return found, far.got


if __name__ == '__main__':
    areas, out = json.load(open(sys.argv[1])), sys.argv[2]
    boxes = {c: a['box'] for c, a in areas.items()}
    release = sys.argv[3] if len(sys.argv) > 3 else requests.get('https://stac.overturemaps.org/catalog.json', headers=AGENT, timeout=30).json()['latest']
    listing = requests.get(BUCKET, params={'list-type': '2', 'prefix': f'release/{release}/theme=base/type=infrastructure/'}, headers=AGENT, timeout=30).text
    files = [(k, int(s)) for k, s in re.findall(r'<Key>(.*?)</Key>.*?<Size>(\d+)</Size>', listing, re.S)]
    if not files: sys.exit(f'no files for release {release}')
    os.makedirs(out, exist_ok=True)
    of, got = {c: [] for c in boxes}, 0
    with ThreadPoolExecutor(8) as pool:
        for found, n in pool.map(toilets_of, files):
            got += n
            for c, x in found: of[c].append(x)
            print(f'{sum(map(len, of.values()))} toilets, {got / 1e6:.0f} MB', flush=True)
    for c, list_ in of.items(): json.dump({'release': release, 'elements': list_}, open(f'{out}/{c}.json', 'w'), ensure_ascii=False)
    print('none:', [c for c, x in of.items() if not x])
