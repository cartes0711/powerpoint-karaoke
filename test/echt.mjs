// Spielt zwischengespeicherte echte Foliensätze komplett durch. Aufruf: node test/echt.mjs <ordner> <anzahl>
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { createServer } from 'node:http'; import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import JSZip from 'jszip';
const [dir, n] = [process.argv[2], +process.argv[3]]; const pick = [];
for (const f of readdirSync(dir)) { if (pick.length >= n) break; const b = readFileSync(`${dir}/${f}`); if (b[0] !== 80 || b.length > 15e6) continue; try { const z = await JSZip.loadAsync(b); let a = 0; for (const k of Object.keys(z.files)) if (/^ppt\/slides\/slide\d+\.xml$/.test(k) && (await z.file(k).async('string')).includes('presetClass')) a++; if (a > 1) pick.push(f); } catch {} }
writeFileSync('/tmp/echt.json', JSON.stringify(pick.map((f) => ({ url: `https://zenodo.org/x/${f}`, title: f, authors: '', license: '', page: '', share: 0.9 }))));
execFileSync('node', ['build.mjs', '/tmp/echt.json', '/tmp/echtbau']); mkdirSync('/tmp/echtshots', { recursive: true });
const srv = createServer((q, r) => { const f = '/tmp/echtbau/dist' + q.url.split('?')[0].replace(/\/$/, '/index.html'); try { const d = readFileSync(f); r.writeHead(200, { 'content-type': f.endsWith('html') ? 'text/html' : f.endsWith('css') ? 'text/css' : 'text/javascript' }); r.end(d); } catch { r.writeHead(404).end(); } }).listen(8126);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const work = [...pick.keys()];
await Promise.all([0, 1, 2].map(async () => { for (let i; (i = work.shift()) !== undefined; ) { const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 150)));
  await p.route('https://zenodo.org/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: readFileSync(`${dir}/${r.request().url().split('/').pop()}`) }));
  await p.addInitScript((u) => localStorage.setItem('karaoke-gespielt', JSON.stringify(u)), pick.filter((_, k) => k !== i).map((f) => `https://zenodo.org/x/${f}`));
  await p.goto('http://localhost:8126/'); await p.click('#go'); try { await p.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.screen), null, { timeout: 30000 }); if (await p.evaluate(() => document.body.dataset.screen) === 'ready') await p.click('#begin'); } catch (e) { errs.push('Zeit'); }
  let clicks = 0, shot = 0, last = ''; while (clicks < 400 && !(await p.isDisabled('#next'))) { await p.keyboard.press('ArrowRight'); clicks++; const c = await p.textContent('#count'); if (c === last && shot < 3 && clicks > 3) { await p.waitForTimeout(150); await p.screenshot({ path: `/tmp/echtshots/${i}-${shot++}.jpg`, type: 'jpeg', quality: 60 }); } last = c; }
  console.log(i, pick[i].slice(0, 8), await p.textContent('#count'), 'Klicks', clicks, [...new Set(errs)].slice(0, 3)); await p.close(); } }));
await b.close(); srv.close();
