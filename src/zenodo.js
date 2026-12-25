// Wählt einen Foliensatz aus der vorab vermessenen Liste und lädt ihn live von Zenodo oder Wikimedia Commons.
// Die Liste (auswahl.json) erzeugen die Werkzeuge in tools/, siehe README.
import LIST from 'auswahl';

const STEPS = [0.5, 0.4, 0.3]; // gewünschter Bildanteil; die nächste Stufe erst, wenn alles gespielt ist
const PLAYED = 'karaoke-gespielt';

let memory = []; // falls der Browser keinen Speicher erlaubt
function played() {
  try {
    return JSON.parse(localStorage.getItem(PLAYED)) || memory;
  } catch {
    return memory;
  }
}
function remember(urls) {
  memory = urls;
  try {
    localStorage.setItem(PLAYED, JSON.stringify(urls));
  } catch {
    /* gilt dann nur bis zum Schließen der Seite */
  }
}
export const markPlayed = (deck) => remember([...new Set([...played(), deck.url])]);

const groupOf = (d) => (/\.pdf(\/|$)/i.test(d.url) ? new URL(d.url).hostname : 'pptx');

export function choose(list, skip, random = Math.random) {
  for (const min of STEPS) {
    const open = list.filter((d) => d.share >= min && !skip.has(d.url));
    if (!open.length) continue;
    // Erst die Gruppe auslosen, dann die Datei: Sonst gingen die wenigen PowerPoints mit Animationen in den vielen PDFs unter.
    const groups = [...new Set(open.map(groupOf))].map((g) => open.filter((d) => groupOf(d) === g));
    const group = groups[Math.floor(random() * groups.length)];
    return group[Math.floor(random() * group.length)];
  }
  return null;
}

// Vorschaufenster wie das der Claude-App ersetzen fetch durch eine eigene Weiterleitung.
// Sie kann kein AbortSignal übertragen, deshalb geben wir es dort nicht mit.
export const inPreview = !/\[native code\]/.test(Function.prototype.toString.call(window.fetch));
export class NetworkError extends Error {
  constructor(message, source) {
    super(message);
    this.source = source;
  }
}
class BusyError extends Error {}
const sourceOf = (url) => (new URL(url).hostname === 'upload.wikimedia.org' ? 'Wikimedia Commons' : 'Zenodo');

// Safari und Chrome melden Netzfehler als TypeError; ein kurzer Aussetzer verdient weitere Versuche.
async function download(url, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      signal.throwIfAborted();
      const res = await fetch(url, inPreview ? {} : { signal });
      if (res.status === 429) throw new BusyError(`${sourceOf(url)} nimmt gerade zu viele Anfragen entgegen. Warte bitte eine Minute.`);
      if (!res.ok) return null; // Datei gibt es nicht mehr
      const buffer = await res.arrayBuffer();
      signal.throwIfAborted();
      return buffer;
    } catch (e) {
      if (signal.aborted || !(e instanceof TypeError || inPreview)) throw e;
      if (attempt === 2) throw new NetworkError(e.message, sourceOf(url));
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
}

export async function nextDeck(signal, onStatus) {
  const missing = new Set();
  let trouble = null;
  for (let i = 0; i < 6; i++) {
    let deck = choose(LIST, new Set([...played(), ...missing]));
    if (!deck && !trouble) {
      remember([]); // alles gespielt: von vorn
      deck = choose(LIST, missing);
    }
    if (!deck) break;
    onStatus(`Lade eine Präsentation von ${sourceOf(deck.url)} …`);
    try {
      const buffer = await download(deck.url, signal);
      if (buffer) return { ...deck, buffer };
      missing.add(deck.url);
    } catch (e) {
      if (signal.aborted || !(e instanceof BusyError || e instanceof NetworkError)) throw e;
      // Eine Quelle fällt aus oder ist überlastet: in dieser Runde nur noch die andere versuchen.
      trouble ||= e;
      const source = sourceOf(deck.url);
      for (const d of LIST) if (sourceOf(d.url) === source) missing.add(d.url);
    }
  }
  if (trouble) throw trouble;
  throw new Error('Diesmal ließ sich keine Präsentation laden.');
}
