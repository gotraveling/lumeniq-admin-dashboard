/** How saved Amadeus results are grouped and worded on the Amadeus prices page. */
export type Row = Record<string, any>;
export type Trip = { key: string; stops: string[]; dates: string[]; rows: Row[]; low: number | null; currency: string };

const SYD = 'Australia/Sydney';
export const when = (at?: string | null) => (at ? new Date(at).toLocaleString('en-AU', { timeZone: SYD, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export const day = (d?: string | null, year = true) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }), timeZone: 'UTC' }) : '');
export const money = (c?: string | null, v?: string | number | null) => (v == null || v === '' ? '' : `${c || ''} ${Number(v).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim());

/** "29 Dec, 4:25 am to 4:54 am (29 min)" */
export function span(from: string, to: string): string {
  const mins = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  if (mins < 1) return when(from);
  const d = (x: string) => new Date(x).toLocaleDateString('en-AU', { timeZone: SYD });
  const end = d(from) === d(to) ? new Date(to).toLocaleTimeString('en-AU', { timeZone: SYD, hour: 'numeric', minute: '2-digit' }) : when(to);
  return `${when(from)} to ${end} (${mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`})`;
}

/** The places actually visited: a change of planes (connection) is left out. */
export function stopsOf(r: Row): string[] {
  const segs: Row[] = r.segments || [];
  const out: string[] = [];
  segs.forEach((s, i) => {
    if (s.from && out.at(-1) !== s.from && (i === 0 || !segs[i - 1].connection)) out.push(s.from);
    if (s.to && (!s.connection || i === segs.length - 1)) out.push(s.to);
  });
  return out;
}
/** The date of each departure that starts a new part of the trip. */
const datesOf = (r: Row): string[] => (r.segments || []).filter((s: Row, i: number, a: Row[]) => s.date && (i === 0 || !a[i - 1].connection)).map((s: Row) => s.date);

/** Prices for the same places on the same dates belong together, whatever the airline or connection. */
export function groupTrips(rows: Row[]): Trip[] {
  const trips = new Map<string, Trip>();
  for (const r of rows) {
    const found = r.info?.stops ? r.info.stops.split('-') : stopsOf(r), stops = found.length ? found : [r.route || 'Route not shown'], dates = r.info?.dates || datesOf(r);
    const key = `${stops.join('-')}|${dates.join()}|${r.currency || ''}`;
    if (!trips.has(key)) trips.set(key, { key, stops, dates, rows: [], low: null, currency: r.currency || '' });
    trips.get(key)!.rows.push(r);
  }
  for (const t of trips.values()) {
    t.rows.sort((a, b) => (a.total == null ? Infinity : Number(a.total)) - (b.total == null ? Infinity : Number(b.total)));
    t.low = t.rows[0].total == null ? null : Number(t.rows[0].total);
  }
  return [...trips.values()];
}

/** Commands that only move around a result already on screen. */
export const isScroll = (c: string) => /^(M|P)(D|U|T|B|N|Y)?[A-Z]?\d*(\/.*)?$/.test(c);
const COMMANDS: Array<[RegExp, string]> = [
  [/^FQN/, 'Fare rules'], [/^FQD/, 'Fare list'], [/^FQP/, 'Price check'], [/^FXD/, 'Fare search'], [/^FX/, 'Price'],
  [/^(AN|AD|SN|SD)/, 'Seat search'], [/^SS/, 'Sell seats'], [/^RT/, 'Open booking'], [/^TQT/, 'Stored fare'], [/^IG|^IR/, 'Ignore changes'], [/^E[RT]/, 'Save booking'], [/^XE|^XI/, 'Cancel flights'],
];
export const typedLabel = (c: string) => COMMANDS.find(([re]) => re.test(c))?.[1] || 'Typed';
/** What was typed in a session, counted: "Fare rules ×8, Fare list". */
export function typedSummary(commands: string[]): string {
  const seen = new Map<string, number>();
  for (const c of commands) if (!isScroll(c)) { const l = typedLabel(c) === 'Typed' ? 'Other' : typedLabel(c); seen.set(l, (seen.get(l) || 0) + 1); }
  return [...seen].map(([l, k]) => (k > 1 ? `${l} ×${k}` : l)).join(', ');
}

export type Lowest = { key: string; stops: string[]; currency: string; oneWay: boolean; rows: Row[]; best: Row[] };
/**
 * A session's prices by trip. `rows` is the lowest for each airline and cabin, cheapest first;
 * `best` is the lowest in each single cabin. One direction priced on its own never mixes with return prices.
 */
export function lowestByTrip(quotes: Row[]): Lowest[] {
  const trips = new Map<string, Lowest>();
  for (const r of quotes) {
    if (r.total == null || !r.info?.stops) continue;
    const oneWay = !!r.info.part, key = `${r.info.stops}|${oneWay}|${r.currency || ''}`;
    if (!trips.has(key)) trips.set(key, { key, stops: r.info.stops.split('-'), currency: r.currency || '', oneWay, rows: [], best: [] });
    trips.get(key)!.rows.push(r);
  }
  for (const t of trips.values()) {
    t.rows.sort((a, b) => Number(a.total) - Number(b.total));
    for (const r of t.rows) if (!r.info.unsure && !t.best.some(x => cabinOf(x) === cabinOf(r)) && !cabinOf(r).includes('+')) t.best.push(r);
    // A cabin Amadeus did not name only matters when it is the cheapest of all.
    t.best = t.best.filter((r, i) => cabinOf(r) || i === 0);
    if (!t.best.length) t.best = [t.rows[0]];
  }
  return [...trips.values()].sort((a, b) => Number(a.oneWay) - Number(b.oneWay) || b.rows.length - a.rows.length);
}
export const cabinOf = (r: Row): string => r.info?.cabin || '';
/** The cabin in words, by direction when Amadeus showed it: "Business out, First back". */
export function cabinLabel(r: Row): string {
  const legs: string[] = r.info?.legs || [];
  if (r.info?.unsure) return `${cabinOf(r)} fare, check each flight`;
  if (legs.length && legs.every(Boolean) && new Set(legs).size > 1) return legs.length === 2 ? `${legs[0]} out, ${legs[1]} back` : legs.join(', then ');
  return cabinOf(r) || 'Not shown';
}
/** What to know before using a price. */
export const priceNotes = (r: Row): string[] => [r.info?.rebook && 'Needs another booking class', r.info?.deal && 'Needs our discount step', r.older && `Was ${money(r.currency, r.older.total)} on ${when(r.older.at)}`].filter(Boolean) as string[];
export const datesText = (dates: string[] = []) => dates.map((d, i) => day(d, i === dates.length - 1)).join(' → ');

const AIRLINES: Record<string, string> = {
  AA: 'American', AC: 'Air Canada', AF: 'Air France', AI: 'Air India', AY: 'Finnair', BA: 'British Airways', BR: 'EVA Air', CA: 'Air China', CI: 'China Airlines', CX: 'Cathay Pacific', CZ: 'China Southern', DL: 'Delta',
  EK: 'Emirates', EY: 'Etihad', FJ: 'Fiji Airways', GA: 'Garuda', JL: 'Japan Airlines', JQ: 'Jetstar', KE: 'Korean Air', KL: 'KLM', LA: 'LATAM', LH: 'Lufthansa', LX: 'SWISS', MH: 'Malaysia Airlines', MU: 'China Eastern', NH: 'ANA',
  NZ: 'Air New Zealand', OS: 'Austrian', OZ: 'Asiana', QF: 'Qantas', QR: 'Qatar Airways', SQ: 'Singapore Airlines', TG: 'Thai', TK: 'Turkish Airlines', UA: 'United', VA: 'Virgin Australia', VN: 'Vietnam Airlines', VS: 'Virgin Atlantic', ZH: 'Shenzhen Airlines',
};
export const airlineName = (codes = ''): string => codes.split('/').map(c => AIRLINES[c] || c).join(' + ');
/** A session's own address. The time finds it again even if its start moves a little. */
export const sessionLink = (device: string, at: string) => `/console/flights/amadeus?session=${encodeURIComponent(`${device.slice(0, 8)}_${new Date(at).toISOString()}`)}`;
export function findSession(sessions: Row[], id: string): Row | undefined {
  const [device, at] = id.split('_'), t = Date.parse(at || '');
  return sessions.find(s => s.device.startsWith(device) && Date.parse(s.at) - 60_000 <= t && t <= Date.parse(s.ended) + 60_000);
}

/** What someone asked the assistant, in words. */
export function questionText(a: Row = {}): string {
  const cabin = a.outCabin || a.backCabin ? `${a.outCabin || a.cabin || 'any cabin'} out, ${a.backCabin || a.cabin || 'any cabin'} back` : a.cabin;
  const range = (from?: string, to?: string) => (from && to && from !== to ? `${day(from)} to ${day(to)}` : from && to ? day(from) : from ? `from ${day(from)}` : to ? `until ${day(to)}` : '');
  const out = range(a.departFrom, a.departTo), back = range(a.returnFrom, a.returnTo);
  return [`${String(a.from || '?').toUpperCase()} to ${String(a.to || '?').toUpperCase()}`, a.trip === 'oneway' && 'one way', cabin, a.airline && airlineName(a.airline.toUpperCase()), out && `leaving ${out}`, back && `returning ${back}`, a.maxPrice && `up to ${Number(a.maxPrice).toLocaleString('en-AU')}`].filter(Boolean).join(', ');
}
export function answerText(r: Row): string {
  if (r.error) return r.error === 'failed' ? 'Error' : `Not understood: ${r.error}`;
  if (r.searched === false) return 'Nobody has searched this trip yet';
  if (!r.matches) return r.unclear ? 'Only prices with no clear cabin' : 'Trip searched, but nothing matched';
  return `${Number(r.matches).toLocaleString('en-AU')} ${r.matches === 1 ? 'price' : 'prices'}, lowest ${money(r.currency, r.lowest)}`;
}

/** The cabins the website uses, by the name Amadeus gave. A trip partly in economy is left for the person to choose. */
export const SITE_CABINS = ['First Class', 'First & Business Class', 'Business Class', 'Premium Economy', 'Economy'];
const SITE_CABIN: Record<string, string> = { First: 'First Class', 'Business + First': 'First & Business Class', Business: 'Business Class', 'Premium economy': 'Premium Economy', Economy: 'Economy' };
export type JustBooked = { stops: string[]; airlines: string[]; cabin: string; depart: string; back: string; price: string; rtw: boolean; private: boolean };
/**
 * What the Just Booked form starts with. Null for one direction priced on its own.
 * The price stays empty: Amadeus shows the airline's fare, which can be our cost.
 */
export function justBookedFrom(r: Row): JustBooked | null {
  const stops: string[] = String(r.info?.stops || '').toUpperCase().split('-').filter(Boolean), dates: string[] = r.info?.dates || [];
  if (r.info?.part || stops.length < 2 || !r.info?.airline || !dates.length) return null;
  const returns = stops.length > 2 && stops[0] === stops.at(-1) && dates.length > 1;
  return {
    stops, airlines: r.info.airline.split('/'), cabin: r.info.unsure ? '' : SITE_CABIN[cabinOf(r)] || '',
    depart: dates[0].slice(0, 7), back: returns ? dates.at(-1)!.slice(0, 7) : '', price: '', rtw: false, private: !!r.info.deal,
  };
}
