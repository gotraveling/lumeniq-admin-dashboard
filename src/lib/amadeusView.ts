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
    const found = stopsOf(r), stops = found.length ? found : [r.route || 'Route not shown'], dates = datesOf(r);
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
