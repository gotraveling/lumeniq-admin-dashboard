/**
 * Which of our hotels a name on another site is. Only the same name counts as a
 * match, once words like "Resort" and "Maldives" are put aside. Anything less
 * is a suggestion for a person to accept ("Joali" is not "Joali Being").
 */
type Hotel = { hotelId: number; name: string };
const FILLER = new Set(['the', 'a', 'an', 'and', 'at', 'by', 'in', 'of', 'on', 'hotel', 'hotels', 'resort', 'resorts', 'spa', 'island', 'islands', 'private', 'villa', 'villas',
  'luxury', 'collection', 'maldives', 'atoll', 'male', 'all', 'inclusive']);

const words = (name: string) => new Set(name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !FILLER.has(w)));
const within = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((w) => b.has(w));

export function matchHotel(name: string, ours: Hotel[]): { match: Hotel | null; maybe: Hotel[] } {
  const n = words(name);
  const same = ours.filter((h) => { const o = words(h.name); return within(n, o) && within(o, n); });
  if (same.length === 1) return { match: same[0], maybe: [] };
  if (same.length) return { match: null, maybe: same };
  return { match: null, maybe: ours.filter((h) => { const o = words(h.name); return within(n, o) || within(o, n); }).slice(0, 3) };
}
