// Zeigt PDF-Foliensätze. Die Bibliothek wird erst geladen, wenn die erste PDF-Datei an der Reihe ist.
import { loadPdfjs } from 'pdfjs';

const MAX_PIXELS = 2600; // längste Seite des Bildes; mehr belastet iPhone und iPad zu stark

export const isPdf = (buffer) => String.fromCharCode(...new Uint8Array(buffer, 0, 1024)).includes('%PDF-');

export async function openPdf(buffer) {
  const { getDocument } = await loadPdfjs();
  // verbosity 0: nur Fehler melden, keine Hinweise zu Schriften.
  const task = getDocument({ data: buffer, isEvalSupported: false, useWasm: false, verbosity: 0 });
  const doc = await task.promise;
  const target = Math.min(MAX_PIXELS, Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1));
  const drawn = new Map();

  function draw(index) {
    if (!drawn.has(index)) {
      const entry = { stopped: false };
      entry.job = (async () => {
        const page = await doc.getPage(index + 1);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: target / Math.max(size.width, size.height) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        if (entry.stopped) throw new Error('übersprungen');
        entry.render = page.render({ canvas, viewport });
        await entry.render.promise;
        page.cleanup();
        return { canvas, width: size.width, height: size.height };
      })();
      entry.job.catch(() => drawn.get(index) === entry && drawn.delete(index));
      drawn.set(index, entry);
    }
    return drawn.get(index).job;
  }

  return {
    count: doc.numPages,
    async page(index) {
      // Nur die Nachbarfolien behalten; Safari begrenzt den Speicher für Zeichenflächen.
      for (const [i, entry] of drawn)
        if (Math.abs(i - index) > 1) {
          drawn.delete(i);
          entry.stopped = true;
          entry.render?.cancel();
          // Die noch sichtbare Folie bleibt stehen, bis die nächste fertig ist.
          entry.job.then(({ canvas }) => canvas.isConnected || (canvas.width = canvas.height = 0), () => {});
        }
      const result = await draw(index);
      for (const i of [index + 1, index - 1]) if (i >= 0 && i < doc.numPages) draw(i).catch(() => {});
      return result;
    },
    destroy: () => task.destroy(),
  };
}
