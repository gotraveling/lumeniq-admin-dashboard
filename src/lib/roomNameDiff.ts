// What one supplier's room name says that the other's does not, in words, for
// the person checking a pair ("Only Hummingbird says private pool"). A supplier
// may just leave a word out, so this is something to check, not a refusal.
// Bed set-up is left out: beds alone do not make rooms different (staff rule).

// says: the name states it. same: enough in the other name to count as said.
type Feature = { label: string; says: RegExp; same?: RegExp };
const POOL = /\bpools?\b|\bswim(ming)? ?up\b/;
const FEATURES: Feature[] = [
  { label: 'private pool', says: /\bprivate (\w+ )?pools?\b/, same: POOL },
  { label: 'plunge pool', says: /\bplunge\b/, same: POOL },
  { label: 'swim-up', says: /\bswim ?up\b/ },
  { label: 'pool', says: /\bpools?\b(?! ?(side|view|access))/, same: POOL },
  { label: 'pool view', says: /\bpool ?view\b/, same: /\bpool/ },
  { label: 'poolside', says: /\bpool ?side\b/, same: /\bpool/ },
  { label: 'beachfront', says: /\bbeach ?front\b/, same: /\bbeach|\b(ocean|sea) ?front\b/ },
  { label: 'beach', says: /\bbeach\b(?! ?front)/, same: /\bbeach/ },
  { label: 'oceanfront', says: /\b(ocean|sea) ?front\b/, same: /\b(ocean|sea|beach) ?front\b/ },
  { label: 'sea or ocean view', says: /\b(ocean|sea) ?views?\b/, same: /\b(ocean|sea)/ },
  { label: 'overwater', says: /\bover ?water\b/, same: /\bwater\b|\boverwater\b/ },
  { label: 'water', says: /\bwater (villa|bungalow|suite|residence|pool)\b/, same: /\b(over)?water\b/ },
  { label: 'lagoon', says: /\blagoon\b/ },
  { label: 'garden', says: /\bgardens?\b/ },
  { label: 'sunset', says: /\bsunset\b/ },
  { label: 'sunrise', says: /\bsunrise\b/ },
  { label: 'courtyard', says: /\bcourtyard\b/ },
  { label: 'rooftop', says: /\broof ?top\b/ },
  { label: 'balcony', says: /\bbalcony\b/, same: /\b(balcony|terrace|patio|veranda\w*)\b/ },
  { label: 'terrace', says: /\bterrace\b/, same: /\b(balcony|terrace|patio|veranda\w*)\b/ },
  { label: 'patio', says: /\bpatio\b/, same: /\b(balcony|terrace|patio|veranda\w*)\b/ },
  { label: 'soaking tub', says: /\bsoaking tub\b/, same: /\btub\b/ },
  { label: 'jacuzzi', says: /\b(jacuzzi|whirlpool|hot tub)\b/ },
  { label: 'slide', says: /\bslide\b/ },
  { label: 'butler', says: /\bbutler\b/ },
  { label: 'club', says: /\bclub\b/ },
  { label: 'lounge access', says: /\blounge\b/ },
  { label: 'adults only', says: /\badults? only\b/ },
  { label: 'honeymoon', says: /\bhoneymoon\b/ },
  { label: 'family', says: /\bfamily\b/ },
  { label: 'penthouse', says: /\bpenthouse\b/ },
  { label: 'duplex', says: /\bduplex\b/, same: /\bduplex\b|\b2 store?ys?\b/ },
  { label: 'two storeys', says: /\b2 store?ys?\b/, same: /\bduplex\b|\b2 store?ys?\b/ },
  { label: 'ground floor', says: /\bground (floor|level)\b/ },
  { label: 'basement', says: /\bbasement\b/ },
  { label: 'tower', says: /\btower\b/ },
  { label: 'junior suite', says: /\bjunior\b/ },
  { label: 'deluxe', says: /\bdeluxe\b/ },
  { label: 'superior', says: /\bsuperior\b/ },
  { label: 'premium', says: /\bpremium\b/ },
  { label: 'grand', says: /\bgrande?\b/ },
  { label: 'royal', says: /\broyale?\b/ },
  { label: 'presidential', says: /\bpresidential\b/ },
];

const NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8' };

/** Lower case, one spelling. RateHawk sometimes writes "Swip-up". */
function plain(name: string): string {
  return name.toLowerCase()
    .replace(/\bw\//g, ' with ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(one|two|three|four|five|six|seven|eight)\b/g, (w) => NUMBERS[w])
    .replace(/\bbrs?\b/g, 'bedroom')
    .replace(/\bswip\b/g, 'swim')
    .replace(/\s+/g, ' ').trim();
}

const bedrooms = (n: string) => Number(/\b(\d+) ?bedrooms?\b/.exec(n)?.[1]) || null;

/** One line on what the two names do not both say, or null when nothing stands out. */
export function roomNameDiff(hummingbird: string | null, ratehawk: string | null): string | null {
  if (!hummingbird || !ratehawk) return null;
  const h = plain(hummingbird); const r = plain(ratehawk);
  const parts: string[] = [];
  const hBeds = bedrooms(h); const rBeds = bedrooms(r);
  // A name without a number usually means one bedroom.
  if ((hBeds || 1) !== (rBeds || 1)) {
    const say = (n: number | null) => (n ? `${n} bedroom${n > 1 ? 's' : ''}` : 'no number of bedrooms');
    parts.push(`Hummingbird says ${say(hBeds)}, RateHawk says ${say(rBeds)}`);
  }
  const only = (a: string, b: string) => {
    const found = FEATURES.filter((f) => f.says.test(a) && !(f.same || f.says).test(b)).map((f) => f.label);
    // "private pool" already says "pool".
    return found.filter((l) => !found.some((o) => o !== l && o.split(' ').includes(l)));
  };
  const onlyH = only(h, r); const onlyR = only(r, h);
  if (onlyH.length) parts.push(`only Hummingbird says ${onlyH.join(', ')}`);
  if (onlyR.length) parts.push(`only RateHawk says ${onlyR.join(', ')}`);
  if (!parts.length) return null;
  const line = parts.join('; ');
  return line[0].toUpperCase() + line.slice(1);
}
