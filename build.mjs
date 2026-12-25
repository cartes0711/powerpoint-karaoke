// Baut dist/ (für Webhosting) und dist-einzeldatei/ (eine HTML-Datei zum Ausprobieren am Computer).
import { build } from 'esbuild';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

// Aufruf mit Testdaten: node build.mjs <liste.json> <zielordner>
const LIST = resolve(process.argv[2] || 'auswahl.json');
const OUT = process.argv[3] || '.';

// Die Folienanzeige kennzeichnet Elemente nicht. Für Animationen brauchen wir je Form ihre PowerPoint-ID
// und je Absatz seine Nummer. Die Bibliothek ist auf 1.4.0 festgelegt; passt eine Stelle nicht mehr, bricht der Bau ab.
const PATCHES = [
  ['function Ya(e, t) {\n  if (e.hidden) return null;', 'function Ya(e, t) {\n  const n = YaRaw(e, t);\n  if (n && n.dataset && (t.nodeOrigin || "slide") === "slide") n.dataset.spid = e.id;\n  return n;\n}\nfunction YaRaw(e, t) {\n  if (e.hidden) return null;'],
  ['const P = document.createElement("div");\n    P.style.width = "100%", P.style.minWidth = "0px"', 'const P = document.createElement("div");\n    P.dataset.absatz = E;\n    P.style.width = "100%", P.style.minWidth = "0px"'],
];
const plugin = (pdfjs) => ({ name: 'karaoke', setup(b) {
  b.onResolve({ filter: /^pdfjs$/ }, () => ({ path: resolve(pdfjs) }));
  b.onResolve({ filter: /^pdfjs-dist\/legacy/ }, ({ path }) => ({ path: resolve('node_modules', path) })); // sonst gälte unten `external`
  b.onResolve({ filter: /^auswahl$/ }, () => ({ path: LIST }));
  b.onLoad({ filter: /aiden0z-pptx-renderer\.es\.js$/ }, ({ path }) => {
    let code = readFileSync(path, 'utf8');
    for (const [from, to] of PATCHES) {
      if (code.split(from).length !== 2) throw new Error('Folienanzeige hat sich geändert, Stelle nicht gefunden: ' + from.slice(0, 40));
      code = code.replace(from, () => to);
    }
    return { contents: code, loader: 'js' };
  });
} });

const opts = { entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', target: 'safari16', charset: 'utf8',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"about:blank"' }, external: ['pdfjs-dist'], write: false, legalComments: 'none' };
const bundle = async (pdfjs) => (await build({ ...opts, plugins: [plugin(pdfjs)] })).outputFiles[0].text.replaceAll('</script', '<\\/script');
const [js, jsFile] = await Promise.all([bundle('src/pdfjs-web.js'), bundle('src/pdfjs-datei.js')]);
// Schriften stecken im Stylesheet, damit die App ohne fremde Server und als Einzeldatei gleich aussieht.
const css = readFileSync('src/style.css', 'utf8').replace(/url\(fonts\/([\w-]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync('src/fonts/' + f, 'base64')})`);
const html = readFileSync('src/index.html', 'utf8');
const fillIn = (map) => Object.entries(map).reduce((h, [k, v]) => h.replace(k, () => v), html);
for (const d of ['dist', 'dist-einzeldatei']) { rmSync(join(OUT, d), { recursive: true, force: true }); mkdirSync(join(OUT, d), { recursive: true }); }

const v = createHash('sha256').update(js + css).digest('hex').slice(0, 10);
cpSync('public', join(OUT, 'dist'), { recursive: true });
mkdirSync(join(OUT, 'dist/pdfjs'));
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync('node_modules/pdfjs-dist/legacy/build/' + f, join(OUT, 'dist/pdfjs', f));
writeFileSync(join(OUT, 'dist/app.js'), js);
writeFileSync(join(OUT, 'dist/style.css'), css);
writeFileSync(join(OUT, 'dist/index.html'), fillIn({ __SCRIPT__: "'self'",
  __HEAD__: `<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n<link rel="stylesheet" href="style.css?v=${v}">`,
  __TAIL__: `<script src="app.js?v=${v}"></script>` }));

const hash = createHash('sha256').update(jsFile).digest('base64');
writeFileSync(join(OUT, 'dist-einzeldatei/powerpoint-karaoke.html'), fillIn({ __SCRIPT__: `'sha256-${hash}'`, __HEAD__: `<style>${css}</style>`, __TAIL__: `<script>${jsFile}</script>` }));
console.log('fertig', Math.round(js.length / 1024), 'KB, Einzeldatei', Math.round(jsFile.length / 1024), 'KB');
