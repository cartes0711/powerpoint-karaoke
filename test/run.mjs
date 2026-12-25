import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { createServer } from 'node:http';
import { readFileSync, statSync, existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('test/shots', { recursive: true });
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
const srv = createServer((q, r) => { if (q.url === '/vorschau') return r.writeHead(200, { 'content-type': 'text/html' }).end('<iframe sandbox="allow-scripts" style="width:900px;height:600px" src="/gesperrt"></iframe>'); if (q.url === '/gesperrt') return r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self' 'unsafe-inline' data: blob:" }).end(readFileSync('dist-einzeldatei/powerpoint-karaoke.html')); const f = 'dist' + (q.url.split('?')[0].replace(/\/$/, '/index.html')); if (!existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': T[f.split('.').pop()] }); r.end(readFileSync(f)); }).listen(8123);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
let ok = 0, bad = 0; const check = (n, c, extra = '') => { c ? ok++ : bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : extra); };
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
async function open(names, opt = {}, mode = 'ok') {
  const ctx = await b.newContext(opt); const p = await ctx.newPage(); const errs = [], full = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.clock.install();
  await p.route('https://zenodo.org/**', (r) => { const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: H });
    if (mode === 'offline') return r.abort(); if (mode === 'wackelt' && !u.includes('/files/') && !full.wackel) { full.wackel = 1; return r.abort(); }
    if (u.includes('/files/')) { const n = u.match(/files\/(\w+)/)[1]; const d = readFileSync(`test/fx/${n}.pptx`); const g = r.request().headers().range;
      if (g) { const s = +g.match(/\d+/)[0]; return r.fulfill({ status: 206, headers: H, body: d.subarray(s) }); } full.push(n); return r.fulfill({ status: 200, headers: H, body: d }); }
    (full.queries ||= []).push(new URL(u).searchParams.get('q'));
    if (mode === '429') return r.fulfill({ status: 429, headers: H, body: '{}' });
    return r.fulfill({ status: 200, headers: H, json: { hits: { total: names.length, hits: names.map((n, i) => ({ id: i, metadata: { title: `Titel ${n}`, access_right: 'open', ...(n === 'deutsch' ? {} : { language: 'deu' }), license: { id: n === 'logo' ? 'cc-by-4.0' : 'cc-by-4.0' }, creators: [{ name: 'Muster, A.' }] }, files: [{ key: `${n}.pptx`, size: Math.max(statSync(`test/fx/${n}.pptx`).size), links: { self: `https://zenodo.org/api/records/${i}/files/${n}/content` } }] })) } } }); });
  await p.goto('http://localhost:8123/'); return { p, errs, full, ctx };
}
const scr = (p) => p.evaluate(() => document.body.dataset.screen);
const start = async (p) => { await p.click('#go'); const pump = setInterval(() => p.clock.runFor(300).catch(() => {}), 100); try { await p.waitForFunction(() => ['play', 'error'].includes(document.body.dataset.screen), null, { timeout: 20000 }); } finally { clearInterval(pump); } };
const rect = (p) => p.evaluate(() => { const r = document.getElementById('slide').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); });
const V = { iphoneQ: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, iphoneH: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, ipad: { viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: true }, pc: { viewport: { width: 1440, height: 900 } } };
try {
{ const { p, errs, full } = await open(['text', 'bilder', 'logo', 'kurz'], V.pc); await p.screenshot({ path: 'test/shots/pc-start.png' }); await start(p);
  check('Runde läuft', await scr(p) === 'play', await p.textContent('#error')); check('bildlastige Datei gewinnt', await p.textContent('#source') === 'Titel bilder', await p.textContent('#source'));
  check('zu kurze Datei nicht geladen', !full.includes('kurz')); check('Vollbild aktiv', await p.evaluate(() => !!document.fullscreenElement));
  check('Zähler 1/9', await p.textContent('#count') === '1 / 9'); await p.mouse.click(700, 450); check('Klick blättert', await p.textContent('#count') === '2 / 9');
  await p.keyboard.press('ArrowLeft'); check('Pfeil zurück', await p.textContent('#count') === '1 / 9'); await p.click('#next'); check('Button Weiter', await p.textContent('#count') === '2 / 9'); await p.click('#prev'); check('Button Zurück', await p.textContent('#count') === '1 / 9'); check('Zurück am Anfang gesperrt', await p.isDisabled('#prev'));
  for (let i = 0; i < 12; i++) await p.keyboard.press(' '); check('endet auf letzter Folie', await p.textContent('#count') === '9 / 9', await p.textContent('#count'));
  await p.screenshot({ path: 'test/shots/pc-play.png' }); await p.clock.fastForward(5000); check('Bedienung blendet aus', await p.evaluate(() => document.getElementById('frame').classList.contains('idle')));
  await p.evaluate(() => { window.__osc = 0; const o = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.__osc++; return o.call(this); }; });
  await p.clock.fastForward(330000); const t = await p.textContent('#timer'); check('Countdown läuft', /^00:[0-2]\d$/.test(t), t); await p.clock.fastForward(31000); await p.waitForTimeout(200); await p.clock.runFor(300);
  check('Zeit abgelaufen', await scr(p) === 'over'); check('00:00', await p.textContent('#timer') === '00:00'); check('Ton', await p.evaluate(() => window.__osc) === 3); await p.screenshot({ path: 'test/shots/pc-over.png' });
  await p.click('#again'); await p.waitForFunction(() => document.body.dataset.screen === 'play', null, { timeout: 20000 }); check('neue Runde überspringt Gespieltes', await p.textContent('#source') !== 'Titel bilder'); check('Uhr neu', /^0(6:00|5:5\d)$/.test(await p.textContent('#timer')));
  check('keine Fehler', errs.length === 0, errs.join('|')); }
{ const { p, errs } = await open(['bilder'], V.iphoneQ); await start(p); check('iPhone quer: volle Höhe', (await rect(p))[3] === 390, await rect(p)); await p.click('#fill'); const r = await rect(p); check('Füllen deckt alles', r[0] <= 0 && r[1] <= 0 && r[2] >= 844 && r[3] >= 390, r); await p.screenshot({ path: 'test/shots/iq-fill.png' }); check('keine Fehler', !errs.length, errs.join('|')); }
{ const { p, errs } = await open(['bilder'], V.iphoneH); await p.evaluate(() => { ScreenOrientation.prototype.lock = () => Promise.reject(new Error('x')); }); await p.screenshot({ path: 'test/shots/ih-start.png' }); await start(p); check('hochkant: volle Breite', (await rect(p))[2] === 390, await rect(p)); await p.screenshot({ path: 'test/shots/ih-play.png' });
  await p.tap('#turn'); await p.waitForTimeout(300); let r = await rect(p); check('gedreht: volle Breite', r[2] === 390 && r[3] === 693, r); await p.screenshot({ path: 'test/shots/ih-turned.png' });
  await p.touchscreen.tap(195, 420); check('Tippen gedreht', await p.textContent('#count') === '2 / 9'); await p.tap('#turn'); await p.waitForTimeout(200); r = await rect(p); check('zurück hochkant', r[2] === 390 && r[3] < 230, r);
  await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(200); check('Gerät drehen: Folie passt sich an', (await rect(p))[3] === 390); check('Folie bleibt', await p.textContent('#count') === '2 / 9'); check('keine Fehler', !errs.length, errs.join('|')); }
{ const { p } = await open(['vierdrei'], V.ipad); await start(p); check('iPad hochkant 4:3', (await rect(p))[2] === 1024, await rect(p)); await p.waitForTimeout(500); await p.screenshot({ path: 'test/shots/ipad.png' }); await p.click('#quit'); check('Beenden', await scr(p) === 'start'); }
{ const { p } = await open([], V.pc, 'offline'); await start(p); check('offline-Meldung', /nicht erreichbar/.test(await p.textContent('#error'))); }
{ const { p } = await open(['bilder'], V.pc, 'wackelt'); await p.click('#go'); for (let i = 0; i < 20 && await scr(p) === 'loading'; i++) { await p.clock.runFor(500); await p.waitForTimeout(150); } check('kurzer Netzaussetzer wird überbrückt', await scr(p) === 'play', await p.textContent('#error')); }
{ const p = await b.newPage(); await p.goto('http://localhost:8123/vorschau'); const f = p.frames().at(-1); await f.click('#go'); await f.waitForFunction(() => document.body.dataset.screen === 'error', null, { timeout: 15000 }); const m = await f.textContent('#error'); check('Vorschau-Sperre wird erklärt', /Vorschau/.test(m) && /Safari oder Chrome/.test(m), m); await p.screenshot({ path: 'test/shots/vorschau.png' }); }
{ const { p, full } = await open(['englisch', 'deutsch'], V.pc); await start(p); check('englischer Foliensatz trotz falscher Sprachangabe aussortiert', await p.textContent('#source') === 'Titel deutsch', await p.textContent('#source') + await p.textContent('#error')); check('Suche fragt nach Deutsch', /language:deu/.test(full.queries?.[0]), full.queries?.[0]); }
{ const { p } = await open(['englisch'], V.pc); await start(p); check('nur Englisch gefunden: keine Runde', await scr(p) === 'error'); }
// Nachbau des Claude-Vorschaufensters: fetch läuft über postMessage, ein AbortSignal lässt sich dabei nicht übertragen.
for (const antwort of [true, false]) { const { p } = await open(['bilder', 'text']); await p.addInitScript((antwort) => { const echt = window.fetch.bind(window); window.fetch = async (u, o) => { structuredClone([u, o]); if (!antwort) throw new Error('Host not allowed'); return echt(u, o); }; }, antwort); await p.reload(); await start(p); const m = await p.textContent('#error');
  if (antwort) check('Claude-Vorschau mit Netz: Runde startet', await scr(p) === 'play', m); else check('Claude-Vorschau ohne Netz: Anleitung', /Vorschau/.test(m) && /Safari oder Chrome/.test(m), m); }
{ const { p } = await open([], V.pc, '429'); await start(p); check('Limit-Meldung', /zu viele/.test(await p.textContent('#error'))); }
{ const { p } = await open(['kurz'], V.pc); await start(p); check('nichts Passendes', /keine passende deutsch/.test(await p.textContent('#error'))); }
} catch (e) { bad++; console.log(e); }
console.log(ok, 'ok', bad, 'Fehler'); await b.close(); srv.close();
