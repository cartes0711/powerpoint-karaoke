import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; import { createServer } from 'node:http'; import { readFileSync, mkdirSync } from 'node:fs';
const run = promisify(execFile); mkdirSync('test/live', { recursive: true });
const srv = createServer((q, r) => { const f = 'dist' + q.url.split('?')[0].replace(/\/$/, '/index.html'); try { const d = readFileSync(f); r.writeHead(200, { 'content-type': f.endsWith('html') ? 'text/html' : f.endsWith('css') ? 'text/css' : f.endsWith('js') ? 'text/javascript' : 'application/octet-stream' }); r.end(d); } catch { r.writeHead(404).end(); } }).listen(8124);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
let bytes = 0; const errs = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 160))); p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
await p.route('https://zenodo.org/**', async (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: H }); const g = r.request().headers().range;
  try { const { stdout } = await run('curl', ['-sSL', '-m', '60', '-w', '%{stderr}%{http_code}', ...(g ? ['-H', 'Range: ' + g] : []), r.request().url()], { encoding: 'buffer', maxBuffer: 5e7 }).then((x) => (x.code = +x.stderr.toString().slice(-3), r.fulfill({ status: x.code, headers: H, body: x.stdout }), x)); bytes += stdout.length; } catch (e) { r.abort().catch(() => {}); } });
await p.goto('http://localhost:8124/');
for (let i = 0; i < 10; i++) { bytes = 0; errs.length = 0; const t = Date.now(); await p.click(i ? '#go' : '#go'); await p.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.screen), null, { timeout: 90000 }); if (await p.evaluate(() => document.body.dataset.screen) === 'ready') await p.click('#begin');
  const s = await p.evaluate(() => [document.body.dataset.screen, document.getElementById('count').textContent, document.getElementById('source').textContent.slice(0, 70), document.getElementById('error').textContent]); console.log(i, ((Date.now() - t) / 1000).toFixed(1) + 's', (bytes / 1e6).toFixed(1) + 'MB', s.join(' | '), [...new Set(errs)].slice(0, 3));
  if (s[0] === 'play') { for (let k = 0; k < 3; k++) { await p.waitForTimeout(400); await p.screenshot({ path: `test/live/${i}-${k}.jpg`, type: 'jpeg', quality: 70 }); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); } await p.click('#quit'); } else await p.click('#home2'); }
await b.close(); srv.close();
