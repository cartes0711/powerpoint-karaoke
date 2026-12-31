"""Misst deutschsprachige PDF-Foliensätze und schreibt die Treffer als JSON.

Aufruf: python3 -I tools/messen_pdf.py zenodo <ziel.json> [Zwischenspeicher]
        python3 -I tools/messen_pdf.py <kandidaten.json> <ziel.json> [Zwischenspeicher]
Braucht: pip install pymupdf. Behält nur geeignete Dateien im Zwischenspeicher.
"""
import hashlib, json, os, re, subprocess, sys, time, urllib.parse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import pymupdf

SOURCE, TARGET = sys.argv[1:3]
CACHE = sys.argv[3] if len(sys.argv) > 3 else '/tmp/pdfs'
MIN_BYTES, MAX_BYTES = 3e5, 40e6
FREE = re.compile(r'^(cc0|cc-|cc_|public|pddl|odc|mit|apache|bsd|gpl|other-open|other-pd)', re.I)
COLS, ROWS = 32, 18
# Dieselben Wortlisten wie in src/score.js.
GERMAN = set('und der die das den dem des für mit von zu zum zur ist sind im ein eine einer eines nicht werden wird auf bei wie oder auch als aus nach durch über wir sie es dass kann'.split())
FOREIGN = set('the and of to is are for with on by from this that we our as be it at how what de het een van la el los las les et du pour dans y en que con para il di e'.split())


def fetch(url, path):
    if not os.path.exists(path):
        subprocess.run(['curl', '-sSfL', '--retry', '8', '--retry-delay', '30', '-m', '180', '-A', 'KaraokeFolienliste/1.0', '-o', path + '.teil', url], check=True, capture_output=True)
        os.replace(path + '.teil', path)


def measure(path):
    """Bildanteil, Wörter und Seitenzahl; None heißt ungeeignet."""
    pymupdf.TOOLS.mupdf_display_errors(False)
    doc = pymupdf.open(path)
    if doc.needs_pass or not 6 <= len(doc) <= 80:
        return None
    pages, text = [], ''
    for page in doc:
        r = page.rect
        if r.width < r.height * 1.2:
            return None  # Hochformat: Aufsatz, Handout oder Poster
        text += ' ' + page.get_text()
        pages.append((r, page.get_image_info(hashes=True)))
        for img in page.get_images():
            if img[8] in ('JPXDecode', 'JBIG2Decode'):
                return None  # diese Bildformate zeigt die App nicht an
    words = re.findall(r'[^\W\d_]+', text.lower())
    german, foreign = sum(w in GERMAN for w in words), sum(w in FOREIGN for w in words)
    if german < 10 or german <= foreign * 1.5:
        return None
    uses = Counter(d for _, infos in pages for d in {i['digest'] for i in infos})
    limit, total = max(3, len(pages) * .2), 0
    for r, infos in pages:
        grid = set()
        for i in infos:
            if uses[i['digest']] >= limit:
                continue  # Logo oder Hintergrund
            x0, y0, x1, y1 = i['bbox']
            for a in range(ROWS):
                for b in range(COLS):
                    x, y = r.x0 + (b + .5) / COLS * r.width, r.y0 + (a + .5) / ROWS * r.height
                    if x0 <= x < x1 and y0 <= y < y1:
                        grid.add((a, b))
        total += len(grid) / (COLS * ROWS)
    return {'share': round(total / len(pages), 2), 'words': round(len(words) / len(pages)), 'slides': len(pages)}


def work(d):
    path = f"{CACHE}/{hashlib.sha1(d['url'].encode()).hexdigest()}"
    try:
        if os.path.exists(path + '.json'):
            return json.load(open(path + '.json'))
        fetch(d['url'], path)
        m = measure(path)
    except Exception as e:
        if not os.path.exists(path):
            return {'fehler': str(e)[:80]}
        m = None
    result = {**d, **m} if m else {}
    json.dump(result, open(path + '.json', 'w'))
    if not m or m['share'] < .3:
        os.remove(path)
    return result


DEUTSCH = '(language:deu OR (NOT language:* AND (title:(und OR der OR die OR für OR im OR zur OR mit OR das OR von OR eine OR ein) OR description:(und AND der AND die))))'
QUERIES = [
    f'resource_type.type:presentation AND {DEUTSCH}',
    f'resource_type.type:(lesson OR other OR video OR image) AND {DEUTSCH}',
    'NOT resource_type.type:(presentation OR lesson OR other OR video OR image) AND language:deu AND (title:(Folien OR Vortrag OR Präsentation OR Workshop) OR keywords:(Folien OR Vortrag OR Präsentation))',
]


def zenodo():
    seen = set()
    for query in QUERIES:
        page = last = 1
        while page <= last:
            q = urllib.parse.urlencode({'q': query, 'file_type': 'pdf', 'size': 25, 'page': page, 'sort': 'oldest'})
            path = f'{CACHE}/liste-{hashlib.sha1(q.encode()).hexdigest()}'
            if not os.path.exists(path):
                fetch('https://zenodo.org/api/records?' + q, path)
                time.sleep(3)  # Zenodo begrenzt Suchanfragen
            j = json.load(open(path))
            last = -(-j['hits']['total'] // 25)
            for r in j['hits']['hits']:
                m = r['metadata']
                lic = m.get('license', {}).get('id', '')
                if m.get('access_right') != 'open' or not FREE.match(lic):
                    continue
                for f in r['files']:
                    url = f['links']['self']
                    if f['key'].lower().endswith('.pdf') and MIN_BYTES <= f['size'] <= MAX_BYTES and url not in seen:
                        seen.add(url)
                        yield {'url': url, 'title': m['title'], 'authors': '; '.join(c['name'] for c in m.get('creators', [])), 'license': lic, 'page': f"https://zenodo.org/records/{r['id']}", 'size': f['size']}
            page += 1


if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True)
    decks = list(zenodo()) if SOURCE == 'zenodo' else json.load(open(SOURCE))
    print('Dateien:', len(decks), round(sum(d['size'] for d in decks) / 1e6), 'MB', flush=True)
    good, failed, start = [], 0, time.time()
    with ProcessPoolExecutor(int(os.environ.get('PARALLEL', 6))) as pool:
        for n, r in enumerate(pool.map(work, decks), 1):
            failed += 'fehler' in r
            if r.get('share', 0) >= .3:
                good.append(r)
            if n % 100 == 0:
                print(n, 'ab 30 %:', len(good), 'ab 50 %:', sum(g['share'] >= .5 for g in good), 'Fehler:', failed, round(time.time() - start), 's', flush=True)
    json.dump(good, open(TARGET, 'w'), ensure_ascii=False, indent=0)
    print('fertig, ab 30 %:', len(good), 'ab 50 %:', sum(g['share'] >= .5 for g in good), 'Fehler:', failed)
