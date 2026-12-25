// Baut dist/ (für Webhosting) und dist-einzeldatei/ (eine HTML-Datei zum Ausprobieren am Computer).
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const opts = { entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', target: 'safari16', charset: 'utf8',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"about:blank"' }, external: ['pdfjs-dist'], write: false, legalComments: 'none' };
const js = (await build(opts)).outputFiles[0].text.replaceAll('</script', '<\\/script');
const css = readFileSync('src/style.css', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const fillIn = (map) => Object.entries(map).reduce((h, [k, v]) => h.replace(k, () => v), html);
for (const d of ['dist', 'dist-einzeldatei']) { rmSync(d, { recursive: true, force: true }); mkdirSync(d); }

const v = createHash('sha256').update(js + css).digest('hex').slice(0, 10);
cpSync('public', 'dist', { recursive: true });
writeFileSync('dist/app.js', js);
writeFileSync('dist/style.css', css);
writeFileSync('dist/index.html', fillIn({ __SCRIPT__: "'self'",
  __HEAD__: `<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n<link rel="stylesheet" href="style.css?v=${v}">`,
  __TAIL__: `<script src="app.js?v=${v}"></script>` }));

const hash = createHash('sha256').update(js).digest('base64');
writeFileSync('dist-einzeldatei/powerpoint-karaoke.html', fillIn({ __SCRIPT__: `'sha256-${hash}'`, __HEAD__: `<style>${css}</style>`, __TAIL__: `<script>${js}</script>` }));
console.log('fertig', Math.round(js.length / 1024), 'KB');
