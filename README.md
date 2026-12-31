# PowerPoint-Karaoke

Reine Web-App ohne eigenen Server. Sie wählt zufällig eine frei lizenzierte deutschsprachige PowerPoint- oder PDF-Präsentation aus `auswahl.json`, lädt sie live von Zenodo (vorbereitet: Wikimedia Commons) und zeigt sie direkt im Browser an, bei PowerPoint mit Animationen.

So entsteht `auswahl.json` (es zählen nur echte Bilder: Fotos, Gemälde, Illustrationen; keine Diagramme, Karten, Screenshots oder Textscans):

1. Kandidaten suchen und laden: `node tools/messen.mjs` (PowerPoint, schreibt nach `auswahl.json`; Ergebnis als `pptx.json` beiseitelegen) und `python3 -I tools/messen_pdf.py zenodo pdf.json` (PDF, braucht `pymupdf`). `tools/commons.py` sucht Kandidaten auf Wikimedia Commons.
2. `python3 -I tools/fotos.py <kandidaten.json> <fotos.json> <zwischenspeicher>` misst den Flächenanteil echter Bilder.
3. Die Besten ansehen und ihre Adressen in `tools/geprueft.txt` eintragen. Die Messung allein verwechselt zum Beispiel Karten mit Fotos.
4. `node tools/liste.mjs <fotos.json> …` schreibt `auswahl.json`. Die App spielt zuerst die Präsentationen mit dem höchsten Bildanteil.

- Die veröffentlichte Fassung liegt in `docs/` (Kopie von `dist/`, GitHub Pages).
- `npm install && node build.mjs` baut `dist/` (für Webhosting über HTTPS) und `dist-einzeldatei/`.
- `node test/fixtures.mjs && node build.mjs test/fx/auswahl.json test/bau && node test/run.mjs` prüft den Ablauf mit Testfolien (Pfade zu Playwright und Chrome anpassen).
- Folienanzeige: @aiden0z/pptx-renderer (Apache-2.0), PDF: pdfjs-dist (Apache-2.0).
