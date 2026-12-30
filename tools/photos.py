"""The photos on the cards, from data/photos.json: photos/<stop>.webp, the strip on the card, and photos/<stop>-l.webp, the whole photo.

  python3 -I tools/photos.py KEPT [stop ...]

KEPT is a folder for the originals; what is not there yet is downloaded. Our own photos have no address: put them there as <stop>.jpg.
Writes the size of each large picture back into data/photos.json.
"""
import io, json, os, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageCms, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE, OUT = os.path.join(ROOT, 'data', 'photos.json'), os.path.join(ROOT, 'photos')
STRIP, LARGE, LEAST = (1280, 533), 2048, 1600  # pixels: sharp on a phone that packs three into one, and over a whole desktop screen
kept, only = sys.argv[1], sys.argv[2:]
text = open(FILE, encoding='utf8').read()
photos = json.loads(text)['photos']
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
        time.sleep(3)


def original(stop):
    path, image = os.path.join(kept, stop + '.jpg'), photos[stop].get('image')
    if not image and not os.path.exists(path):
        raise SystemExit(f'{stop}: our own photo; put the original there as {path}')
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
            return


def make(stop):
    p, im = photos[stop], original(stop)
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


os.makedirs(OUT, exist_ok=True)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(make, only or photos))
head = text[:text.index('"photos": {')]
open(FILE, 'w', encoding='utf8').write(head + '"photos": {\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(p, ensure_ascii=False)}' for k, p in photos.items()) + '\n}\n}\n')
