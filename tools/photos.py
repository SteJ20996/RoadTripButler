"""The photos, from data/photos.json: photos/<stop>.webp, the strip on the card of the stop, and photos/<stop>-l.webp, the whole photo;
from "more", those that only the journal of a trip shows: photos/<stop>-2.webp, -3 and so on, smaller, for a trip has dozens of them.

  python3 -I tools/photos.py KEPT [stop ...]

KEPT is a folder for the originals, <stop>.jpg and <stop>-2.jpg and so on; what is not there yet is downloaded. Our own photos have no address: put them there.
Makes the pictures that are missing, or all those of the stops named. Writes the size of each large picture back into data/photos.json.
"""
import io, json, os, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageCms, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE, OUT = os.path.join(ROOT, 'data', 'photos.json'), os.path.join(ROOT, 'photos')
STRIP, LARGE, MORE, LEAST = (1280, 533), 2048, 1600, 1600  # pixels: sharp on a phone that packs three into one, and over a whole desktop screen
kept, only = sys.argv[1], sys.argv[2:]
text = open(FILE, encoding='utf8').read()
data = json.loads(text)
photos, more = data['photos'], data.get('more', {})
wikimedia, refused = threading.Lock(), threading.Event()


def download(image, path):
    def get(agent):
        subprocess.run(['curl', '-sSfL', '-m', '60', '-A', agent, '-o', path, image], check=True)
    if '.wikimedia.org/' not in image:
        return get('road-map-builder/1.0')
    with wikimedia:  # its robot policy: say who asks, one at a time, and no more once it refuses. After a 429, wait as long as it says and run this again
        if refused.is_set():
            raise SystemExit('Wikimedia refused; nothing more was asked')
        try:
            get('RoadTripButlerBot/1.0 (https://roadtripbutler.com)')
        except subprocess.CalledProcessError:
            refused.set()
            raise
        time.sleep(15)


def original(name, image):
    path = os.path.join(kept, name + '.jpg')
    if not image and not os.path.exists(path):
        raise SystemExit(f'{name}: our own photo; put the original there as {path}')
    if image and image.startswith('https://www.nps.gov/'):  # asked for smaller: some originals there are huge
        image += '?maxWidth=2400&maxHeight=2400&quality=92'
    if not os.path.exists(path):
        download(image, path)
    im = ImageOps.exif_transpose(Image.open(path))
    if im.info.get('icc_profile'):  # the colours of the camera's own profile would come out dull without it
        im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(im.info['icc_profile'])), ImageCms.createProfile('sRGB'), outputMode='RGB')
    return im.convert('RGB')


def save(im, name, most):
    for quality in 80, 70, 60:  # leaves and reeds take many more bytes than a sky
        im.save(os.path.join(OUT, name), quality=quality, method=6)
        if os.path.getsize(os.path.join(OUT, name)) < most:
            return True


def made(p, name):
    return 'size' in p and os.path.exists(os.path.join(OUT, name))


def make(stop):
    p = photos[stop]
    if not only and made(p, stop + '-l.webp'):
        return
    im = original(stop, p.get('image'))
    x0, y0, x1, y1 = p.get('cut', (0, 0, 1, p.get('keep', 1)))
    im = im.crop((round(im.width * x0), round(im.height * y0), round(im.width * x1), round(im.height * y1)))
    if im.width < (LEAST if p.get('image') else STRIP[0]):  # ours come as a phone sends them
        raise SystemExit(f'{stop}: only {im.width} pixels wide')
    wide = im.width * p.get('part', 1)
    w, h = min(wide, im.height * STRIP[0] / STRIP[1]), min(im.height, wide * STRIP[1] / STRIP[0])
    x, y = (im.width - w) * p.get('across', .5), (im.height - h) * p.get('from', .5)
    save(im.resize(STRIP, Image.LANCZOS, box=(x, y, x + w, y + h)), stop + '.webp', 33e4)
    im.thumbnail((LARGE, LARGE), Image.LANCZOS)
    save(im, stop + '-l.webp', 125e4)
    p['size'] = im.size


def make_more(stop):
    for n, p in enumerate(more[stop], 2):
        if not only and made(p, f'{stop}-{n}.webp'):
            continue
        im = original(f'{stop}-{n}', p['image'])
        if max(im.size) < LEAST:
            raise SystemExit(f'{stop}-{n}: only {im.width} by {im.height} pixels')
        x0, y0, x1, y1 = p.get('cut', (0, 0, 1, 1))
        im = im.crop((round(im.width * x0), round(im.height * y0), round(im.width * x1), round(im.height * y1)))
        for edge in MORE, 1400, 1200:
            im.thumbnail((edge, edge), Image.LANCZOS)
            if save(im, f'{stop}-{n}.webp', 3e5):
                break
        p['size'] = im.size


os.makedirs(OUT, exist_ok=True)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(make, [stop for stop in only or photos if stop in photos]))
    list(pool.map(make_more, [stop for stop in only or more if stop in more]))
line = lambda k, v: f'{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}'
lists = [f'{json.dumps(k)}: [\n' + ',\n'.join(json.dumps(p, ensure_ascii=False) for p in v) + '\n]' for k, v in more.items()]
head = text[:text.index('"photos": {')]
open(FILE, 'w', encoding='utf8').write(head + '"photos": {\n' + ',\n'.join(line(k, p) for k, p in photos.items()) + '\n}' + (',\n"more": {\n' + ',\n'.join(lists) + '\n}' if more else '') + '\n}\n')
