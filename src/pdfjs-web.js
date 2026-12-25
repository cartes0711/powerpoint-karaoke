// Webfassung: PDF-Bibliothek als eigene Dateien, erst bei Bedarf geladen.
export async function loadPdfjs() {
  const base = new URL('pdfjs/', document.baseURI).href;
  const lib = await import(`${base}pdf.min.mjs`);
  lib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
  return lib;
}
