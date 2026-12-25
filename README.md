# PowerPoint-Karaoke

Reine Web-App ohne eigenen Server. Sie sucht frei lizenzierte .pptx-Dateien auf Zenodo und zeigt sie direkt im Browser an.

- Die veröffentlichte Fassung liegt in `docs/` (Kopie von `dist/`, GitHub Pages).
- `npm install && node build.mjs` baut `dist/` (für Webhosting über HTTPS) und `dist-einzeldatei/`.
- `node test/fixtures.mjs && node test/run.mjs` prüft den Ablauf mit Testfolien (Pfade zu Playwright und Chrome anpassen).
- Folienanzeige: @aiden0z/pptx-renderer (Apache-2.0).
