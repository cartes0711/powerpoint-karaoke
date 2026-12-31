"""Misst den Anteil echter Bilder (Fotos, Gemälde, Illustrationen) statt jeder Grafik.

Aufruf: python3 -I tools/fotos.py <liste.json> <ziel.json> <Zwischenspeicher> [weitere Zwischenspeicher]
Braucht: pip install pymupdf pillow numpy. Diagramme, Tabellen, Screenshots, Logos und Textscans zählen nicht.
"""
import hashlib, io, json, os, posixpath, re, sys, zipfile
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pymupdf
from PIL import Image

Image.MAX_IMAGE_PIXELS = 3e8
COLS, ROWS = 32, 18
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'


def is_picture(image):
    """Fotos haben kaum einfarbige Flächen und keine Farbe, die alles beherrscht; Diagramme und Screenshots schon."""
    if min(image.size) < 60:
        return False
    if image.mode in ('RGB', 'L', 'CMYK'):
        image.thumbnail((800, 800), Image.BOX)  # JPEGs gleich verkleinert laden
    if image.mode in ('RGBA', 'LA', 'P'):
        image = image.convert('RGBA')
        white = Image.new('RGBA', image.size, 'white')
        white.alpha_composite(image)
        image = white
    image = image.convert('RGB')
    image.thumbnail((400, 400), Image.BOX if max(image.size) > 800 else Image.BILINEAR)
    a = np.asarray(image).astype(int)
    flat = ((np.abs(np.diff(a, axis=1)).max(2)[:-1] <= 1) & (np.abs(np.diff(a, axis=0)).max(2)[:, :-1] <= 1)).mean()
    q = (a // 16) @ [256, 16, 1]
    counts = np.sort(np.bincount(q.ravel(), minlength=4096))[::-1] / q.size
    dominant = counts[:2].sum()
    colours = (counts > 0.0005).sum()  # Fotos verteilen sich auf viele Farbtöne
    paper = (a.min(2) > 225).mean()  # weißer Grund: Diagramm, Tabelle, Dokument
    return bool(flat < 0.35 and dominant < 0.45 and colours > 45 and paper < 0.4)


def child(n, name):
    return next((c for c in n if c.tag.rsplit('}', 1)[-1] == name), None) if n is not None else None


def pair(n, a, b):
    return (float(n.get(a)), float(n.get(b))) if n is not None else None


def box_of(node, parents):
    x = child(child(node, 'spPr'), 'xfrm')
    off, ext = pair(child(x, 'off'), 'x', 'y'), pair(child(x, 'ext'), 'cx', 'cy')
    if not off or not ext:
        return None
    (x, y), (w, h) = off, ext
    while node in parents:
        node = parents[node]
        if not node.tag.endswith('}grpSp'):
            continue
        g = child(child(node, 'grpSpPr'), 'xfrm')
        o, e, co, ce = (pair(child(g, n), *k) for n, k in (('off', 'xy'), ('ext', ('cx', 'cy')), ('chOff', 'xy'), ('chExt', ('cx', 'cy'))))
        if not (o and e and co and ce and ce[0] and ce[1]):
            continue
        sx, sy = e[0] / ce[0], e[1] / ce[1]
        x, y, w, h = o[0] + (x - co[0]) * sx, o[1] + (y - co[1]) * sy, w * sx, h * sy
    return x, y, x + w, y + h


def pptx_slides(path):
    z = zipfile.ZipFile(path)
    names = sorted((n for n in z.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n)), key=lambda n: int(re.search(r'(\d+)\.xml', n)[1]))
    size = next(e for e in ET.fromstring(z.read('ppt/presentation.xml')).iter() if e.tag.endswith('}sldSz'))
    W, H = float(size.get('cx')), float(size.get('cy'))
    for n in names:
        root = ET.fromstring(z.read(n))
        if root.get('show') == '0':
            continue
        parents = {c: p for p in root.iter() for c in p}
        rels = {}
        rel = n.replace('slides/', 'slides/_rels/') + '.rels'
        if rel in z.namelist():
            rels = {r.get('Id'): posixpath.normpath(posixpath.join('ppt/slides', r.get('Target'))) for r in ET.fromstring(z.read(rel)) if r.get('TargetMode') != 'External'}
        pics = []
        for blip in (e for e in root.iter() if e.tag.endswith('}blip')):
            target = rels.get(blip.get(R + 'embed'))
            if not target or target not in z.namelist() or not re.search(r'\.(jpe?g|png|gif|webp|bmp)$', target, re.I):
                continue
            node = blip
            while node in parents and node.tag.rsplit('}', 1)[-1] not in ('pic', 'sp', 'bg'):
                node = parents[node]
            b = (0, 0, W, H) if node.tag.endswith('}bg') else box_of(node, parents) or (W / 4, H / 4, W * .75, H * .75)
            pics.append((z.getinfo(target).CRC, [b[0] / W, b[1] / H, b[2] / W, b[3] / H], lambda t=target: z.read(t)))
        yield pics


def pdf_slides(path):
    pymupdf.TOOLS.mupdf_display_errors(False)
    doc = pymupdf.open(path)
    for page in doc:
        r = page.rect
        pics = []
        for i in page.get_image_info(hashes=True, xrefs=True):
            b = i['bbox']
            if i['xref']:
                pics.append((i['digest'], [(b[0] - r.x0) / r.width, (b[1] - r.y0) / r.height, (b[2] - r.x0) / r.width, (b[3] - r.y0) / r.height], lambda x=i['xref']: doc.extract_image(x)['image']))
        yield pics


def measure(path):
    with open(path, 'rb') as f:
        slides = list(pdf_slides(path) if b'%PDF-' in f.read(1024) else pptx_slides(path))
    uses = Counter(k for s in slides for k in {p[0] for p in s})
    limit = max(3, len(slides) * .2)
    known, shares = {}, []
    for s in slides:
        grid = np.zeros((ROWS, COLS), bool)
        for key, (x0, y0, x1, y1), load in s:
            visible = max(0, min(1, x1) - max(0, x0)) * max(0, min(1, y1) - max(0, y0))
            if uses[key] >= limit or visible < .015:
                continue
            if key not in known:
                try:
                    known[key] = is_picture(Image.open(io.BytesIO(load())))
                except Exception:
                    known[key] = False
            if known[key]:
                xs, ys = (np.arange(COLS) + .5) / COLS, (np.arange(ROWS) + .5) / ROWS
                grid |= np.outer((ys >= y0) & (ys < y1), (xs >= x0) & (xs < x1))
        shares.append(float(grid.mean()))
    return {'photo': round(sum(shares) / len(shares), 3), 'with': round(sum(s > .15 for s in shares) / len(shares), 2), 'slides': len(shares)}


def work(d):
    name = hashlib.sha1(d['url'].encode()).hexdigest()
    path = next((p for p in (f'{c}/{name}' for c in sys.argv[3:]) if os.path.exists(p)), None)
    try:
        return {**d, **measure(path)}
    except Exception as e:
        return {**d, 'photo': 0, 'fehler': repr(e)[:100]}


if __name__ == '__main__':
    decks = json.load(open(sys.argv[1]))
    with ProcessPoolExecutor() as pool:
        out = sorted(pool.map(work, decks), key=lambda d: -d['photo'])
    json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False, indent=0)
    print(len(out), 'gemessen, Fehler:', [d['fehler'] for d in out if 'fehler' in d][:5], {t: sum(d['photo'] >= t for d in out) for t in (.5, .4, .3, .25, .2, .15)})
