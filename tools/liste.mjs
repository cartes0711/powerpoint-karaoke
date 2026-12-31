// Baut auswahl.json aus gemessenen und von Hand geprüften Foliensätzen:
//   node tools/liste.mjs <fotos.json> [fotos.json …]     (Ausgabe von tools/fotos.py)
// Aufgenommen wird nur, was in tools/geprueft.txt steht. share ist der Flächenanteil echter Bilder.
import { readFileSync, writeFileSync } from 'node:fs';
const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const isPdf = (d) => /\.pdf(\/|$)/i.test(d.url);
const checked = new Set(readFileSync(new URL('geprueft.txt', import.meta.url), 'utf8').split('\n').filter(Boolean));
const found = process.argv.slice(2).flatMap((f) => JSON.parse(readFileSync(f, 'utf8'))).filter((d) => checked.has(d.url));
// Aus demselben Datensatz und unter demselben Titel nur eine Datei, PowerPoint hat Vorrang.
found.sort((a, b) => isPdf(a) - isPdf(b) || b.photo - a.photo);
const pages = new Set();
const titles = new Set();
const list = [];
for (const d of found) {
  if (pages.has(d.page) || titles.has(plain(d.title))) continue;
  pages.add(d.page);
  titles.add(plain(d.title));
  const { url, title, authors, license, page, photo } = d;
  list.push({ url, title, authors, license, page, share: Math.round(photo * 100) / 100 });
}
list.sort((a, b) => b.share - a.share);
writeFileSync('auswahl.json', '[\n' + list.map((d) => JSON.stringify(d)).join(',\n') + '\n]\n');
const from = (min) => list.filter((d) => d.share >= min).length;
console.log(`${list.length} Foliensätze, ${list.filter((d) => !isPdf(d)).length} PowerPoint | ab 40 %: ${from(0.4)}, ab 30 %: ${from(0.3)}, ab 20 %: ${from(0.2)}`);
