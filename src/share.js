// Misst den Bildanteil: Welcher Teil der Folienfläche ist von Bildern bedeckt?
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PLAYABLE_IMAGE = /\.(jpe?g|png|gif|webp|bmp|svg)$/i;
const COLS = 32;
const ROWS = 18;

const child = (node, name) => {
  for (let n = node?.firstChild; n; n = n.nextSibling) if (n.localName === name) return n;
  return null;
};
const pair = (node, a, b) => (node ? [Number(node.getAttribute(a)), Number(node.getAttribute(b))] : null);

// Rechteck eines Elements in Folienkoordinaten, verschachtelte Gruppen eingerechnet.
function boxOf(node) {
  const xfrm = child(child(node, 'spPr'), 'xfrm');
  const off = pair(child(xfrm, 'off'), 'x', 'y');
  const ext = pair(child(xfrm, 'ext'), 'cx', 'cy');
  if (!off || !ext) return null;
  let [x, y] = off;
  let [w, h] = ext;
  for (let g = node.parentNode; g; g = g.parentNode) {
    if (g.localName !== 'grpSp') continue;
    const gx = child(child(g, 'grpSpPr'), 'xfrm');
    const go = pair(child(gx, 'off'), 'x', 'y');
    const ge = pair(child(gx, 'ext'), 'cx', 'cy');
    const co = pair(child(gx, 'chOff'), 'x', 'y');
    const ce = pair(child(gx, 'chExt'), 'cx', 'cy');
    if (!go || !ge || !co || !ce || !ce[0] || !ce[1]) continue;
    const sx = ge[0] / ce[0];
    const sy = ge[1] / ce[1];
    x = go[0] + (x - co[0]) * sx;
    y = go[1] + (y - co[1]) * sy;
    w *= sx;
    h *= sy;
  }
  return [x, y, w, h];
}

// Bilder einer Folie: [{ target, box }]. box = null steht für "Größe nicht angegeben".
export function picturesOf(doc, rels, width, height) {
  const targets = new Map(Array.from(rels?.getElementsByTagNameNS('*', 'Relationship') || [], (r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const pics = [];
  for (const blip of Array.from(doc.getElementsByTagNameNS('*', 'blip'))) {
    const target = targets.get(blip.getAttributeNS(REL, 'embed'));
    if (!target || !PLAYABLE_IMAGE.test(target)) continue;
    let node = blip.parentNode;
    while (node && !['pic', 'sp', 'bg'].includes(node.localName)) node = node.parentNode;
    if (!node) continue;
    pics.push({ target, box: node.localName === 'bg' ? [0, 0, width, height] : boxOf(node) });
  }
  return pics;
}

// slides: Liste der Ergebnisse von picturesOf. Liefert den mittleren Anteil von 0 bis 1.
export function imageShare(slides, width, height) {
  if (!slides.length) return 0;
  const uses = new Map();
  for (const pics of slides) for (const t of new Set(pics.map((p) => p.target))) uses.set(t, (uses.get(t) || 0) + 1);
  // Was auf vielen Folien wiederkehrt, ist Logo oder Hintergrund und zählt nicht als Bildinhalt.
  const repeated = Math.max(3, slides.length * 0.2);
  let sum = 0;
  for (const pics of slides) {
    const grid = new Uint8Array(COLS * ROWS);
    for (const { target, box } of pics) {
      if (uses.get(target) >= repeated) continue;
      const [x, y, w, h] = box || [width / 4, height / 4, width / 2, height / 2];
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          const px = ((c + 0.5) / COLS) * width;
          const py = ((r + 0.5) / ROWS) * height;
          if (px >= x && px < x + w && py >= y && py < y + h) grid[r * COLS + c] = 1;
        }
    }
    sum += grid.reduce((a, b) => a + b, 0) / grid.length;
  }
  return sum / slides.length;
}
