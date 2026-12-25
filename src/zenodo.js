// Sucht frei lizenzierte deutschsprachige .pptx-Dateien auf Zenodo und wählt die bildlastigste aus.
import { readZipDirectory, roughScore, detailedScore } from './score.js';

const API = 'https://zenodo.org/api/records';
const MAX_BYTES = 12e6; // schont Mobilfunkvolumen und den Speicher von iPhones
const MIN_BYTES = 3e5;
const PER_PAGE = 25; // Obergrenze für anonyme Abfragen
// Als deutsch geführte Datensätze, dazu solche ohne Sprachangabe mit deutschem Titel oder deutscher Beschreibung.
const QUERY =
  'language:deu OR (NOT language:* AND (title:(und OR der OR die OR für OR im OR zur OR mit) OR description:(und AND der AND die)))';
let pages = 25; // wird nach der ersten Antwort an die echte Trefferzahl angepasst
const TAIL = 131072;
const FREE_LICENSE = /^(cc0|cc-|cc_|public|pddl|odc|mit|apache|bsd|gpl|other-open|other-pd)/i;
const PLAYED = 'karaoke-gespielt';

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

function played() {
  try {
    return JSON.parse(sessionStorage.getItem(PLAYED)) || [];
  } catch {
    return [];
  }
}
export function markPlayed(deck) {
  try {
    sessionStorage.setItem(PLAYED, JSON.stringify([...played(), deck.url]));
  } catch {
    /* Ohne Speicher kann sich ein Foliensatz wiederholen. */
  }
}

export function toDecks(json) {
  return (json.hits?.hits || []).flatMap((r) => {
    const m = r.metadata || {};
    const license = m.license?.id || '';
    if (m.access_right !== 'open' || !FREE_LICENSE.test(license)) return [];
    return (r.files || [])
      .filter((f) => /\.pptx$/i.test(f.key) && f.size >= MIN_BYTES && f.size <= MAX_BYTES)
      .map((f) => ({
        url: f.links.self,
        size: f.size,
        title: m.title || f.key,
        authors: (m.creators || []).map((c) => c.name).join('; '),
        license,
        german: m.language === 'deu',
        page: `https://zenodo.org/records/${r.id}`,
      }));
  });
}

// Safari und Chrome melden Netzfehler als TypeError; ein kurzer Aussetzer verdient weitere Versuche.
// Vorschaufenster wie das der Claude-App ersetzen fetch durch eine eigene Weiterleitung.
// Sie kann kein AbortSignal übertragen, deshalb geben wir es dort nicht mit.
export const inPreview = !/\[native code\]/.test(Function.prototype.toString.call(window.fetch));
async function request(url, { signal, ...options }) {
  signal.throwIfAborted();
  const res = await fetch(url, inPreview ? options : { ...options, signal });
  signal.throwIfAborted();
  return res;
}
export class NetworkError extends Error {}
async function fetchPatiently(url, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request(url, { signal });
    } catch (e) {
      if (signal.aborted) throw e;
      if (attempt === 2) throw new NetworkError(e.message);
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
}

async function searchPage(signal) {
  const params = new URLSearchParams({
    q: QUERY,
    file_type: 'pptx',
    size: PER_PAGE,
    page: 1 + Math.floor(Math.random() * pages),
    sort: pick(['newest', 'oldest', 'mostviewed']),
  });
  const res = await fetchPatiently(`${API}?${params}`, signal);
  if (res.status === 429) throw new Error('Zenodo nimmt gerade zu viele Anfragen entgegen. Warte bitte eine Minute.');
  if (!res.ok) throw new Error(`Zenodo antwortet mit Fehler ${res.status}.`);
  const json = await res.json();
  pages = Math.max(1, Math.ceil((json.hits?.total || 1) / PER_PAGE));
  return toDecks(json);
}

async function peek(deck, signal) {
  try {
    const start = Math.max(0, deck.size - TAIL);
    const res = await request(deck.url, { headers: { Range: `bytes=${start}-` }, signal });
    if (res.status !== 206) {
      await res.body?.cancel();
      return { ...deck, rough: 0 };
    }
    const entries = readZipDirectory(new Uint8Array(await res.arrayBuffer()), deck.size);
    return { ...deck, rough: entries ? roughScore(entries) : null };
  } catch (e) {
    if (signal.aborted) throw e;
    return { ...deck, rough: null };
  }
}

async function load(deck, signal) {
  try {
    const res = await request(deck.url, { signal });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    const score = await detailedScore(buffer, deck.german);
    return score === null ? null : { ...deck, buffer, score };
  } catch (e) {
    if (signal.aborted) throw e;
    return null;
  }
}

// Liefert geladene Foliensätze, den besten zuerst.
export async function findDecks(signal, onStatus) {
  const skip = new Set(played());
  for (let attempt = 0; attempt < 6; attempt++) {
    onStatus('Suche freie deutschsprachige Präsentationen auf Zenodo …');
    const fresh = shuffle((await searchPage(signal)).filter((d) => !skip.has(d.url)));
    // Höchstens eine Datei je Datensatz, damit große Sammlungen nicht überwiegen.
    const decks = [...new Map(fresh.map((d) => [d.page, d])).values()].slice(0, 8);
    if (!decks.length) continue;
    onStatus('Vergleiche Bilder und Textmenge …');
    const best = (await Promise.all(decks.map((d) => peek(d, signal))))
      .filter((d) => d.rough !== null)
      .sort((a, b) => b.rough - a.rough)
      .slice(0, 3);
    if (!best.length) continue;
    onStatus('Lade die besten Kandidaten …');
    const loaded = (await Promise.all(best.map((d) => load(d, signal)))).filter(Boolean);
    if (loaded.length) return loaded.sort((a, b) => b.score - a.score);
  }
  throw new Error('Diesmal war keine passende deutschsprachige Präsentation dabei.');
}
