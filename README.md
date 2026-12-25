# PowerPoint-Karaoke

Reine Web-App ohne eigenen Server. Sie wählt zufällig eine frei lizenzierte deutschsprachige PowerPoint- oder PDF-Präsentation aus `auswahl.json`, lädt sie live von Zenodo (vorbereitet: Wikimedia Commons) und zeigt sie direkt im Browser an, bei PowerPoint mit Animationen.

- `node tools/messen.mjs` durchsucht Zenodo neu, misst den Bildanteil und schreibt `auswahl.json` (lädt rund 7 GB).
- `python3 -I tools/messen_pdf.py zenodo zenodo-pdf.json` misst die PDF-Foliensätze auf Zenodo (rund 12 GB, braucht `pymupdf`). `tools/commons.py` sucht Kandidaten auf Wikimedia Commons. Danach nimmt `node tools/liste.mjs zenodo-pdf.json` die PDFs in `auswahl.json` auf.

- Die veröffentlichte Fassung liegt in `docs/` (Kopie von `dist/`, GitHub Pages).
- `npm install && node build.mjs` baut `dist/` (für Webhosting über HTTPS) und `dist-einzeldatei/`.
- `node test/fixtures.mjs && node build.mjs test/fx/auswahl.json test/bau && node test/run.mjs` prüft den Ablauf mit Testfolien (Pfade zu Playwright und Chrome anpassen).
- Folienanzeige: @aiden0z/pptx-renderer (Apache-2.0), PDF: pdfjs-dist (Apache-2.0).
