// Bewertet Foliensätze: viel Bildfläche und wenig Text ergeben eine hohe Punktzahl.
import JSZip from 'jszip';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PLAYABLE_IMAGE = /\.(jpe?g|png|gif|webp|bmp|svg)$/i;
export const MIN_SLIDES = 6;
export const MAX_SLIDES = 80;

// Liest nur das Inhaltsverzeichnis am Ende einer ZIP-Datei.
// `tail` sind die letzten Bytes der Datei, `size` ist ihre Gesamtgröße.
export function readZipDirectory(tail, size) {
  const v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  for (let i = tail.length - 22; i >= 0; i--) {
    if (v.getUint32(i, true) !== 0x06054b50) continue;
    const count = v.getUint16(i + 10, true);
    let p = v.getUint32(i + 16, true) - (size - tail.length);
    if (p < 0) return null; // Verzeichnis beginnt vor dem geladenen Ausschnitt
    const entries = [];
    for (let n = 0; n < count; n++) {
      if (p + 46 > tail.length || v.getUint32(p, true) !== 0x02014b50) return null;
      const nameLen = v.getUint16(p + 28, true);
      entries.push({
        name: new TextDecoder().decode(tail.subarray(p + 46, p + 46 + nameLen)),
        size: v.getUint32(p + 24, true),
      });
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return entries;
  }
  return null;
}

// Grobe Vorauswahl ohne Download. null bedeutet: ungeeignet.
export function roughScore(entries) {
  const slides = entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name));
  if (slides.length < MIN_SLIDES || slides.length > MAX_SLIDES) return null;
  const images = entries.filter((e) => /^ppt\/media\//.test(e.name) && PLAYABLE_IMAGE.test(e.name) && e.size > 15000);
  const xml = slides.reduce((s, e) => s + e.size, 0) / slides.length;
  return Math.min(images.length / slides.length, 1.5) * 60 - Math.min(xml / 1000, 60);
}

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

function sample(list, n) {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]);
}

// Genaue Bewertung anhand von bis zu acht über den Foliensatz verteilten Folien.
// `labelled`: Zenodo führt den Datensatz als deutsch.
export async function detailedScore(buffer, labelled) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = async (path) => {
    const f = zip.file(path);
    return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null;
  };
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
  if (names.length < MIN_SLIDES) return null;

  const size = (await xml('ppt/presentation.xml'))?.getElementsByTagNameNS('*', 'sldSz')[0];
  if (Number(size?.getAttribute('cy')) > Number(size?.getAttribute('cx'))) return null; // Arbeitsblätter und Poster im Hochformat
  const slideArea = Number(size?.getAttribute('cx') || 12192000) * Number(size?.getAttribute('cy') || 6858000);

  const slides = [];
  let allText = '';
  const uses = new Map();
  for (const name of sample(names, 8)) {
    const doc = await xml(name);
    if (!doc) continue;
    const rels = await xml(name.replace('slides/', 'slides/_rels/') + '.rels');
    const targets = new Map(
      [...(rels?.getElementsByTagNameNS('*', 'Relationship') || [])].map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]),
    );
    // Ein Absatz kann mitten im Wort in mehrere Textstücke zerfallen, deshalb absatzweise zusammensetzen.
    const text = [...doc.getElementsByTagNameNS('*', 'p')]
      .map((p) => [...p.getElementsByTagNameNS('*', 't')].map((t) => t.textContent).join(''))
      .join(' ');
    allText += ` ${text}`;
    const words = text.split(/\s+/).filter(Boolean).length;
    const pics = [];
    for (const blip of doc.getElementsByTagNameNS('*', 'blip')) {
      const target = targets.get(blip.getAttributeNS(REL, 'embed'));
      if (!target || !PLAYABLE_IMAGE.test(target)) continue;
      let node = blip.parentNode;
      while (node && !['pic', 'sp', 'bg'].includes(node.localName)) node = node.parentNode;
      const ext = [...(node?.getElementsByTagNameNS('*', 'ext') || [])].find((e) => e.hasAttribute('cx'));
      const area = node?.localName === 'bg' ? 1 : ext ? Math.min((ext.getAttribute('cx') * ext.getAttribute('cy')) / slideArea, 1) : 0.25;
      pics.push({ target, area });
    }
    for (const t of new Set(pics.map((p) => p.target))) uses.set(t, (uses.get(t) || 0) + 1);
    slides.push({ words, pics });
  }
  if (!slides.length || !(isGerman(allText) ?? labelled)) return null;
  const total = slides.reduce((sum, s) => {
    // Bilder, die auf vielen Folien wiederkehren, sind meist Logos oder Hintergründe.
    const area = s.pics.reduce((a, p) => a + p.area * (uses.get(p.target) >= 3 ? 0.15 : 1), 0);
    return sum + Math.min(area, 1) * 100 - Math.min(s.words, 150) * 0.5;
  }, 0);
  return total / slides.length;
}
