import P from 'pptxgenjs';
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync('test/fx', { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
const photo = async (i) => { await pg.setContent(`<body style="margin:0;height:720px;background:repeating-conic-gradient(from ${i*20}deg,hsl(${i*40} 80% 55%) 0 10deg,hsl(${i*40+60} 80% 40%) 0 20deg)">`);
  return 'image/png;base64,' + (await pg.screenshot()).toString('base64'); };
const imgs = []; for (let i = 0; i < 9; i++) imgs.push(await photo(i));
await b.close();
const make = async (name, n, f, layout = 'LAYOUT_WIDE') => { const p = new P(); p.layout = layout; for (let i = 0; i < n; i++) f(p.addSlide(), i, p); await p.writeFile({ fileName: `test/fx/${name}.pptx` }); };
await make('bilder', 9, (s, i) => { s.addImage({ data: imgs[i], x: 0, y: 0, w: 13.33, h: 7.5 }); s.addText(`Bildfolie ${i + 1}`, { x: 1, y: 3, w: 11, h: 1.2, fontSize: 60, bold: true, color: 'FFFFFF', align: 'center' }); });
await make('text', 9, (s, i) => { s.addText(('Viel Text auf Folie ' + i + ' ').repeat(40), { x: 0.5, y: 0.5, w: 12, h: 6.5, fontSize: 14 }); s.addImage({ data: imgs[i], x: 12, y: 0.1, w: 1, h: 0.6 }); });
await make('logo', 9, (s, i) => { s.addImage({ data: imgs[0], x: 0, y: 0, w: 13.33, h: 7.5 }); s.addText('Text '.repeat(60), { x: 1, y: 1, w: 10, h: 5 }); });
await make('kurz', 3, (s, i) => s.addImage({ data: imgs[i], x: 0, y: 0, w: 13, h: 7 }));
await make('vierdrei', 8, (s, i, p) => { s.addText(`4:3 Folie ${i + 1}`, { x: 1, y: 1, w: 8, h: 1, fontSize: 40 }); s.addChart(p.ChartType.bar, [{ name: 'A', labels: ['a', 'b', 'c'], values: [1, 3, 2] }], { x: 1, y: 2.2, w: 8, h: 4 }); s.addImage({ data: imgs[i], x: 6, y: .2, w: 3, h: 1.7 }); }, 'LAYOUT_4x3');

const mitText = (t) => (s, i) => { s.addImage({ data: imgs[i], x: 0, y: 0, w: 13.33, h: 7.5 }); s.addText(t, { x: 1, y: 3, w: 11, h: 1.5, fontSize: 30 }); };
await make('englisch', 9, mitText('This is the story of how we work with data and what it means for the people in our team'));
await make('deutsch', 8, (s, i) => { mitText('Das ist die Geschichte, wie wir mit Daten arbeiten und was sie für die Menschen in der Stadt bedeutet')(s, i); s.addText('und '.repeat(30), { x: 1, y: 5, w: 10, h: 1 }); });

// Foliensatz mit Animationen: Titel automatisch, Bild per Klick, zwei Absätze, Bewegung, Ausgang
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
await make('anim', 7, (s, i) => { s.addText('Titel', { x: 1, y: .3, w: 6, h: 1, fontSize: 40 }); s.addImage({ data: imgs[i], x: 1, y: 2, w: 5, h: 3 }); s.addText([{ text: 'Erster Punkt', options: { breakLine: true } }, { text: 'Zweiter Punkt' }], { x: 7, y: 2, w: 5, h: 3, fontSize: 28 }); });
const zip = await JSZip.loadAsync(readFileSync('test/fx/anim.pptx'));
let x = await zip.file('ppt/slides/slide1.xml').async('string');
const ids = [...x.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]).slice(-3);
const eff = (node, cls, id, sub, spid, para, extra = '') => `<p:par><p:cTn presetID="${id}" presetClass="${cls}" presetSubtype="${sub}" fill="hold" nodeType="${node}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${extra || `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn dur="500"/><p:tgtEl><p:spTgt spid="${spid}">${para === null ? '' : `<p:txEl><p:pRg st="${para}" end="${para}"/></p:txEl>`}</p:spTgt></p:tgtEl></p:cBhvr></p:animEffect>`}</p:childTnLst></p:cTn></p:par>`;
const click = (...e) => `<p:par><p:cTn fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${e.join('')}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
const move = `<p:animMotion origin="layout" path="M 0 0 L 0.25 0 E"><p:cBhvr><p:cTn dur="1000"/><p:tgtEl><p:spTgt spid="${ids[1]}"/></p:tgtEl></p:cBhvr></p:animMotion>`;
const timing = `<p:timing><p:tnLst><p:par><p:cTn nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>${click(eff('afterEffect', 'entr', 10, 0, ids[0], null))}${click(eff('clickEffect', 'entr', 2, 8, ids[1], null))}${click(eff('clickEffect', 'entr', 22, 8, ids[2], 0))}${click(eff('clickEffect', 'entr', 1, 0, ids[2], 1))}${click(eff('clickEffect', 'path', 63, 0, ids[1], null, move))}${click(eff('clickEffect', 'exit', 10, 0, ids[1], null))}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
zip.file('ppt/slides/slide1.xml', x.replace('</p:sld>', timing + '</p:sld>'));
writeFileSync('test/fx/anim.pptx', await zip.generateAsync({ type: 'nodebuffer' }));
// PDF-Foliensatz mit 7 farbigen Querseiten
{ const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const p = await b.newPage();
  await p.setContent('<style>@page{size:320mm 180mm;margin:0}body{margin:0}div{height:179.9mm;break-inside:avoid;font:80px sans-serif}</style>' + [...Array(7).keys()].map((i) => `<div style="background:hsl(${i * 50} 90% 50%)">Folie ${i + 1}</div>`).join(''));
  await p.pdf({ path: 'test/fx/folien.pdf', printBackground: true, preferCSSPageSize: true }); await b.close(); }
const share = { bilder: 0.9, anim: 0.6, weg: 0.95, vierdrei: 0.45, logo: 0.35, text: 0.1, folien: 0.7 };
writeFileSync('test/fx/auswahl.json', JSON.stringify(Object.entries(share).map(([n, s], i) => ({ url: n === 'folien' ? 'https://upload.wikimedia.org/wikipedia/commons/a/ab/files/folien.pdf' : `https://zenodo.org/api/records/${i}/files/${n}/content`, title: `Titel ${n}`, authors: 'Muster, A.', license: 'cc-by-4.0', page: `https://zenodo.org/records/${i}`, share: s }))));
