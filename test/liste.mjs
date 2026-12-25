// Öffnet jeden Foliensatz der Liste aus dem Zwischenspeicher und blättert ihn durch.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { createServer } from 'node:http'; import { readFileSync, mkdirSync } from 'node:fs'; import { createHash } from 'node:crypto';
const L = JSON.parse(readFileSync('auswahl.json')); mkdirSync('/tmp/liste', { recursive: true }); const cache = (u) => readFileSync('/tmp/decks/' + createHash('sha1').update(u).digest('hex'));
const srv = createServer((q, r) => { const f = 'dist' + q.url.split('?')[0].replace(/\/$/, '/index.html'); try { const d = readFileSync(f); r.writeHead(200, { 'content-type': f.endsWith('html') ? 'text/html' : f.endsWith('css') ? 'text/css' : 'text/javascript' }); r.end(d); } catch { r.writeHead(404).end(); } }).listen(8127);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const work = [...L.keys()]; let ok = 0, slow = 0;
await Promise.all([0, 1, 2, 3].map(async () => { for (let i; (i = work.shift()) !== undefined; ) { const p = await b.newPage({ viewport: { width: 800, height: 450 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 150)));
  try { await p.route('https://zenodo.org/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: cache(r.request().url()) }));
  await p.addInitScript((u) => localStorage.setItem('karaoke-gespielt', JSON.stringify(u)), L.filter((_, k) => k !== i).map((d) => d.url));
  await p.goto('http://localhost:8127/'); const t = Date.now(); await p.click('#go'); await p.waitForFunction(() => ['play', 'error'].includes(document.body.dataset.screen), null, { timeout: 30000 }); slow = Math.max(slow, Date.now() - t);
  const s = await p.evaluate(() => [document.body.dataset.screen, document.getElementById('source').href]); if (s[0] !== 'play' || s[1] !== L[i].page) errs.push(s.join());
  for (let k = 0, c = ''; k < 60 && !(await p.isDisabled('#next')); k++) { await p.keyboard.press('ArrowRight'); const n = parseInt(await p.textContent('#count')); if (i < 18 && [3, 6, 9].includes(n) && n !== c) { await p.waitForTimeout(250); await p.screenshot({ path: `/tmp/liste/${i}-${n}.jpg`, type: 'jpeg', quality: 60 }); } c = n; } } catch (e) { errs.push(e.message.slice(0, 120)); }
  errs.length ? console.log(i, L[i].title.slice(0, 50), [...new Set(errs)].slice(0, 3)) : ok++; await p.close().catch(() => {}); } }));
console.log(ok, 'von', L.length, 'ohne Fehler, längster Start', slow, 'ms'); await b.close(); srv.close();
