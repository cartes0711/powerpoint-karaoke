// Einzeldatei: PDF-Bibliothek steckt mit in der Datei und läuft ohne eigenen Hintergrundprozess.
import * as lib from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
globalThis.pdfjsWorker = worker;
export const loadPdfjs = async () => lib;
