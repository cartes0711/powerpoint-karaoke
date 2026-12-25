// Welche Dateien auf Zenodo in Frage kommen.
export const MAX_BYTES = 60e6; // bilderreiche Dateien sind groß; mehr belastet Speicher und Datenvolumen zu stark
const MIN_BYTES = 3e5;
const FREE_LICENSE = /^(cc0|cc-|cc_|public|pddl|odc|mit|apache|bsd|gpl|other-open|other-pd)/i;
// Als deutsch geführte Datensätze, dazu solche ohne Sprachangabe mit deutschem Titel oder deutscher Beschreibung.
export const QUERY =
  'language:deu OR (NOT language:* AND (title:(und OR der OR die OR für OR im OR zur OR mit) OR description:(und AND der AND die)))';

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
