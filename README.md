# PowerPoint-Karaoke

Reine Web-App ohne eigenen Server. Sie wählt zufällig eine frei lizenzierte deutschsprachige .pptx-Datei aus `auswahl.json`, lädt sie live von Zenodo und zeigt sie direkt im Browser an, Animationen eingeschlossen.

- `node tools/messen.mjs` durchsucht Zenodo neu, misst den Bildanteil und schreibt `auswahl.json` (lädt rund 7 GB).

- Die veröffentlichte Fassung liegt in `docs/` (Kopie von `dist/`, GitHub Pages).
- `npm install && node build.mjs` baut `dist/` (für Webhosting über HTTPS) und `dist-einzeldatei/`.
- `node test/fixtures.mjs && node build.mjs test/fx/auswahl.json test/bau && node test/run.mjs` prüft den Ablauf mit Testfolien (Pfade zu Playwright und Chrome anpassen).
- Folienanzeige: @aiden0z/pptx-renderer (Apache-2.0).
