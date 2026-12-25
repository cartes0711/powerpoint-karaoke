"""Sucht auf Wikimedia Commons nach PDF-Foliensätzen im Querformat und schreibt sie als Kandidatenliste.

Aufruf: python3 -I tools/commons.py <kandidaten.json>; danach mit tools/messen_pdf.py messen.
"""
import html, json, re, subprocess, sys, time, urllib.parse

API = 'https://commons.wikimedia.org/w/api.php'
AGENT = 'KaraokeFolienliste/1.0'
SEARCHES = ['Folien', 'Vortragsfolien', 'Präsentation', 'Präsentationsfolien', 'Vortrag', 'Foliensatz', 'Workshop deutsch', 'Schulung', 'Einführung',
            'WikiCon', 'AdminCon', 'GLAM Museum Präsentation', 'Wikipedia Vortrag', 'OER Schule', 'Unterricht', 'Vorlesung', 'Projekt Vorstellung', 'Verein Vortrag',
            'Ausstellung Präsentation', 'Tagung Vortrag', 'Barcamp', 'Seminar Präsentation', 'Referat', 'PowerPoint', 'Lightning Talk', 'Coding da Vinci',
            'Wiki Loves Monuments Präsentation', 'Wikidata Vortrag', 'OpenStreetMap Vortrag', 'Freiwillige Projekt', 'Geschichte Vortrag', 'Denkmal Präsentation',
            'Natur Präsentation', 'Stadt Präsentation', 'Fotografie Vortrag', 'Bibliothek Präsentation', 'Digitalisierung Vortrag', 'Bildung Präsentation',
            'deepcat:"Presentations in German"', 'deepcat:"WikiCon presentations"', 'deepcat:"Presentations by Wikimedia Deutschland"', 'incategory:"Presentation slides"']


def ask(params):
    url = API + '?' + urllib.parse.urlencode({'format': 'json', 'formatversion': 2, 'action': 'query', 'maxlag': 5, **params})
    for wait in (5, 15, 30, 0):
        r = subprocess.run(['curl', '-sS', '-m', '60', '-A', AGENT, url], capture_output=True, text=True)
        try:
            j = json.loads(r.stdout)
            if 'error' not in j:
                return j
        except ValueError:
            pass
        time.sleep(wait)
    return {}


def plain(value):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', value or ''))).strip()


found = {}
for s in SEARCHES:
    more = {}
    for _ in range(10):
        j = ask({'generator': 'search', 'gsrnamespace': 6, 'gsrlimit': 50, 'gsrsearch': f'filemime:pdf {s} -"Internet Archive"', 'prop': 'imageinfo',
                 'iiprop': 'size|url|extmetadata', 'iiextmetadatafilter': 'License|LicenseShortName|Artist|ObjectName', **more})
        for p in j.get('query', {}).get('pages', []):
            i = (p.get('imageinfo') or [{}])[0]
            if not i.get('width') or i['width'] < i['height'] * 1.2 or not 6 <= i.get('pagecount', 0) <= 80 or not 3e5 <= i['size'] <= 40e6:
                continue
            m = i.get('extmetadata', {})
            license = plain(m.get('LicenseShortName', {}).get('value'))
            if not re.match(r'(cc|public domain|pd)', license, re.I):
                continue
            found[p['title']] = {'url': i['url'].split('?')[0], 'title': re.sub(r'^File:|\.pdf$', '', p['title']), 'authors': plain(m.get('Artist', {}).get('value'))[:120],
                                 'license': license, 'page': i['descriptionurl'], 'size': i['size']}
        more = j.get('continue')
        if not more:
            break
    print(s, len(found), flush=True)
json.dump(list(found.values()), open(sys.argv[1], 'w'), ensure_ascii=False, indent=0)
print(len(found), 'Kandidaten,', round(sum(d['size'] for d in found.values()) / 1e6), 'MB')
