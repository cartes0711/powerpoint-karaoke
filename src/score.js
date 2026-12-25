// Prüft einen Foliensatz: Sprache, Format, Umfang und Bildanteil.
import JSZip from 'jszip';
import { imageShare, picturesOf } from './share.js';

const MIN_SLIDES = 6;
const MAX_SLIDES = 80;

const GERMAN = new Set('und der die das den dem des für mit von zu zum zur ist sind im ein eine einer eines nicht werden wird auf bei wie oder auch als aus nach durch über wir sie es dass kann'.split(' '));
const FOREIGN = new Set('the and of to is are for with on by from this that we our as be it at how what de het een van la el los las les et du pour dans y en que con para il di e'.split(' '));

// Erkennt Deutsch an häufigen kurzen Wörtern. null bedeutet: zu wenig Text für ein Urteil.
export function isGerman(text) {
  let german = 0;
  let foreign = 0;
  for (const w of text.toLowerCase().match(/\p{L}+/gu) || []) {
    if (GERMAN.has(w)) german++;
    else if (FOREIGN.has(w)) foreign++;
  }
  return german + foreign < 5 ? null : german > foreign * 1.5;
}

// Liest alle Folien. null bedeutet: ungeeignet. `labelled`: Zenodo führt den Datensatz als deutsch.
export async function analyse(buffer, labelled) {
  const zip = await JSZip.loadAsync(buffer);
  // Die Folienanzeige lehnt übergroße Einzelteile zum Schutz des Speichers ab.
  if (Object.values(zip.files).some((f) => f._data?.uncompressedSize > 32 * 1024 * 1024)) return null;
  const xml = async (path) => {
    const f = zip.file(path);
    return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null;
  };
  const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  if (names.length < MIN_SLIDES || names.length > MAX_SLIDES) return null;

  const size = (await xml('ppt/presentation.xml'))?.getElementsByTagNameNS('*', 'sldSz')[0];
  const width = Number(size?.getAttribute('cx') || 12192000);
  const height = Number(size?.getAttribute('cy') || 6858000);
  if (height > width) return null; // Arbeitsblätter und Poster im Hochformat

  const slides = [];
  let text = '';
  for (const name of names) {
    const doc = await xml(name);
    if (!doc || doc.documentElement.getAttribute('show') === '0') continue;
    const pics = picturesOf(doc, await xml(name.replace('slides/', 'slides/_rels/') + '.rels'), width, height);
    // Dasselbe Bild liegt oft mehrfach unter anderem Namen in der Datei, deshalb zählt die Prüfsumme.
    slides.push(pics.map((p) => ({ ...p, target: zip.file(p.target.replace('../', 'ppt/'))?._data?.crc32 ?? p.target })));
    // Ein Absatz kann mitten im Wort in mehrere Textstücke zerfallen, deshalb absatzweise zusammensetzen.
    for (const p of Array.from(doc.getElementsByTagNameNS('*', 'p')))
      text += ' ' + Array.from(p.getElementsByTagNameNS('*', 't'), (t) => t.textContent).join('');
  }
  if (slides.length < MIN_SLIDES || !(isGerman(text) ?? labelled)) return null;
  const words = text.split(/\s+/).filter(Boolean).length / slides.length;
  return { share: imageShare(slides, width, height), words, slides: slides.length };
}
