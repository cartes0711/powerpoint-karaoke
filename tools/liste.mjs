// Ergänzt auswahl.json um gemessene PDF-Foliensätze: node tools/liste.mjs <zenodo-pdf.json> <commons-pdf.json>
// Vorhandene PDF-Einträge werden ersetzt, PowerPoint-Einträge bleiben.
import { readFileSync, writeFileSync } from 'node:fs';
const MIN_SHARE = 0.4;
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const list = read('auswahl.json').filter((d) => !/\.pdf(\/|$)/i.test(d.url));
// Aus demselben Datensatz und unter demselben Titel nur eine Datei, PowerPoint hat Vorrang.
const pages = new Set(list.map((d) => d.page));
const titles = new Set(list.map((d) => plain(d.title)));
for (const d of process.argv.slice(2).flatMap(read).sort((a, b) => b.share - a.share)) {
  if (d.share < MIN_SHARE || pages.has(d.page) || titles.has(plain(d.title))) continue;
  pages.add(d.page);
  titles.add(plain(d.title));
  list.push(Object.fromEntries(['url', 'title', 'authors', 'license', 'page', 'share'].map((k) => [k, d[k]])));
}
list.sort((a, b) => b.share - a.share);
writeFileSync('auswahl.json', '[\n' + list.map((d) => JSON.stringify(d)).join(',\n') + '\n]\n');
const count = (test) => `${list.filter(test).length} (ab 50 %: ${list.filter((d) => test(d) && d.share >= 0.5).length})`;
console.log('PowerPoint', count((d) => !/\.pdf/i.test(d.url)), '| Zenodo-PDF', count((d) => /zenodo.*\.pdf/i.test(d.url)), '| Commons', count((d) => /wikimedia/.test(d.url)), '| gesamt', count(() => true));
