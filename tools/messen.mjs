// Misst alle deutschsprachigen Foliensätze auf Zenodo und schreibt auswahl.json.
// Aufruf: node tools/messen.mjs [Zwischenspeicher-Ordner]; lädt beim ersten Mal rund 7 GB.
import { DOMParser } from '@xmldom/xmldom';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
globalThis.DOMParser = class { parseFromString(s, t) { return new DOMParser({ onError() {} }).parseFromString(s, t); } };
const { analyse } = await import('../src/score.js');
const { toDecks, QUERY } = await import('../src/decks.js');
const curl = promisify(execFile);
const CACHE = process.argv[2] || '/tmp/decks';
mkdirSync(CACHE, { recursive: true });
const get = async (url) => {
  const f = `${CACHE}/${createHash('sha1').update(url).digest('hex')}`;
  if (!existsSync(f)) await curl('curl', ['-sSfL', '--retry', '4', '--retry-delay', '15', '-m', '120', '-o', f, url]);
  return readFileSync(f);
};
const decks = [];
for (let page = 1, last = 1; page <= last; page++) {
  const j = JSON.parse(await get(`https://zenodo.org/api/records?${new URLSearchParams({ q: QUERY, file_type: 'pptx', size: 25, page, sort: 'oldest' })}`));
  last = Math.ceil(j.hits.total / 25);
  decks.push(...toDecks(j));
}
console.log('Dateien in passender Größe:', decks.length, Math.round(decks.reduce((s, d) => s + d.size, 0) / 1e6), 'MB');
const out = [];
let next = 0, failed = 0;
const stop = Date.now() + Number(process.env.SEKUNDEN || 1e6) * 1000;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < decks.length && Date.now() < stop) {
    const d = decks[next++];
    try { const r = await analyse(await get(d.url), d.german); if (r) out.push({ ...d, ...r }); } catch (e) { failed++; }
  }
}));
console.log('gelesen', next, 'geeignet', out.length, 'Fehler', failed);
for (const t of [0.6, 0.5, 0.4, 0.3, 0.2]) console.log(`Bildanteil >= ${t}:`, out.filter((d) => d.share >= t).length);

// Ab 30 % in die Liste, höchstens drei Dateien je Datensatz, gleiche Dateien nur einmal.
const seen = new Set();
const perRecord = new Map();
const list = out
  .sort((a, b) => b.share - a.share)
  .filter((d) => {
    const key = `${d.title}|${d.slides}|${d.share.toFixed(3)}`;
    const n = perRecord.get(d.page) || 0;
    if (d.share < 0.3 || seen.has(key) || n >= 3) return false;
    seen.add(key);
    perRecord.set(d.page, n + 1);
    return true;
  })
  .map(({ url, title, authors, license, page, share }) => ({ url, title, authors, license, page, share: Math.round(share * 100) / 100 }));
writeFileSync('auswahl.json', '[\n' + list.map((d) => JSON.stringify(d)).join(',\n') + '\n]\n');
console.log('In der Liste:', list.length, 'davon ab 50 %:', list.filter((d) => d.share >= 0.5).length);
