"""The pictures of data/anime.json: anime/<place>-a.webp, the studio's own still, whole but small; anime/<place>.webp, the real place, cut to the same shape so that
the two stand side by side; anime/<place>-l.webp, the same photo for its large view. A still has no large view: its page at the studio is a press away.

  python3 -I tools/anime.py KEPT [place ...]

KEPT is a folder for the originals, <still>.jpg and <place>.jpg; what is not there yet is downloaded, one picture at a time. A photo with "of" is the one of that stop
("n": its n-th further one) from photos/, which tools/photos.py made: only the small picture is cut from it. Makes what is missing, or all of the places named, and writes
the size of each large picture back into data/anime.json.
"""
import io, json, os, subprocess, sys, time
from PIL import Image, ImageCms, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE, OUT = os.path.join(ROOT, 'data', 'anime.json'), os.path.join(ROOT, 'anime')
SMALL, LARGE, LEAST = (640, 346), 1600, 1600  # the stills come as 1920 by 1038: the same shape
kept, only = sys.argv[1], sys.argv[2:]
data = json.load(open(FILE, encoding='utf8'))


def original(name, image):
    path = os.path.join(kept, name + '.jpg')
    if not os.path.exists(path):
        agent = 'RoadTripButlerBot/1.0 (https://roadtripbutler.com)' if '.wikimedia.org/' in image else 'road-map-builder/1.0'
        subprocess.run(['curl', '-sSfL', '-m', '60', '-A', agent, '-o', path, image], check=True)  # refused: stop here, and wait as long as it says before running this again
        time.sleep(15)
    im = ImageOps.exif_transpose(Image.open(path))
    if im.info.get('icc_profile'):
        im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(im.info['icc_profile'])), ImageCms.createProfile('sRGB'), outputMode='RGB')
    return im.convert('RGB')


def save(im, name, most):
    for quality in 80, 70, 60:
        im.save(os.path.join(OUT, name), quality=quality, method=6)
        if os.path.getsize(os.path.join(OUT, name)) < most:
            return


def make(x):
    there = lambda end: os.path.exists(os.path.join(OUT, x['id'] + end))
    if 'still' in x and (only or not there('-a.webp')):
        save(original(x['still'], f'https://www.ghibli.jp/gallery/{x["still"]}.jpg').resize(SMALL, Image.LANCZOS), x['id'] + '-a.webp', 9e4)
    p = x.get('photo')
    if not p or not only and there('.webp') and ('of' in p or 'size' in p and there('-l.webp')):
        return
    if 'of' in p:
        im = Image.open(os.path.join(ROOT, 'photos', f'{p["of"]}{"-%d" % (p["n"] + 1) if "n" in p else "-l"}.webp')).convert('RGB')
    else:
        im = original(x['id'], p['image'])
        x0, y0, x1, y1 = p.get('cut', (0, 0, 1, 1))
        im = im.crop((round(im.width * x0), round(im.height * y0), round(im.width * x1), round(im.height * y1)))
        if im.width < LEAST:
            raise SystemExit(f'{x["id"]}: only {im.width} pixels wide')
    # "part" of the width, "across" and "from" the top: what the small picture shows
    wide = im.width * p.get('part', 1)
    w, h = min(wide, im.height * SMALL[0] / SMALL[1]), min(im.height, wide * SMALL[1] / SMALL[0])
    left, top = (im.width - w) * p.get('across', .5), (im.height - h) * p.get('from', .5)
    save(im.resize(SMALL, Image.LANCZOS, box=(left, top, left + w, top + h)), x['id'] + '.webp', 9e4)
    if 'of' not in p:
        im.thumbnail((LARGE, LARGE), Image.LANCZOS)
        save(im, x['id'] + '-l.webp', 5e5)
        p['size'] = im.size


os.makedirs(OUT, exist_ok=True)
for place in data['places']:
    if not only or place['id'] in only:
        make(place)
open(FILE, 'w', encoding='utf8').write(json.dumps(data, ensure_ascii=False, indent=1) + '\n')
