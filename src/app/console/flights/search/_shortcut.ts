/**
 * Quick search, as consultants type it into HitchHiker. Route and date first,
 * then any of the extras in any order, separated by spaces or slashes:
 *   sydlon1103             SYD to LON on 11 March, back 14 days later
 *   sydlon11mar            month as letters
 *   sydlon1103/2503        back on 25 March (also "-" or a space)
 *   sydlon1103 10n         back after 10 nights
 *   sydlon1103 ow          one way
 *   sydlon1103 j           cabin: y economy, w premium economy, c or j business, f first
 *   sydlon1103 2a          2 adults
 *   sydlon1103 +3          dates flexible by up to 3 days either side
 * The year is the next time that date comes round. Returns null when the
 * text is not a shortcut.
 */
export type Shortcut = {
  origin: string; destination: string; departDate: string; returnDate?: string;
  tripType: 'RT' | 'OW'; cabin?: string; adults?: number; flexDays?: number;
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CABIN: Record<string, string> = { y: 'economy', w: 'premium_economy', c: 'business', j: 'business', f: 'first' };
const DATE = /^(\d{4}|\d{1,2}[a-z]{3})$/;
const HEAD = /^([a-z]{3})([a-z]{3})\s*(\d{4}|\d{1,2}[a-z]{3})(.*)$/;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** '1103' or '11mar' -> the next such date on or after `from`. */
function dateOf(token: string, from: Date): Date | null {
  let day: number; let month: number;
  const m = /^(\d{1,2})([a-z]{3})$/.exec(token);
  if (m) { day = Number(m[1]); month = MONTHS.indexOf(m[2]); }
  else { day = Number(token.slice(0, 2)); month = Number(token.slice(2, 4)) - 1; }
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const today = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  for (const y of [today.getUTCFullYear(), today.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, month, day));
    if (d.getUTCMonth() !== month) return null; // 31 April
    if (d >= today) return d;
  }
  return null;
}

export function parseShortcut(text: string, now = new Date()): Shortcut | null {
  const m = HEAD.exec(text.trim().toLowerCase());
  if (!m) return null;
  const [, o, d, out, rest] = m;
  const dep = dateOf(out, now);
  if (!dep) return null;
  let back: string | undefined; let nights: number | undefined; let ow = false;
  let cabin: string | undefined; let adults: number | undefined; let flex: number | undefined;
  // "-" separates a return date but not "+3": split on spaces, slashes and a
  // dash that is not part of a number sign.
  for (const t of rest.split(/[\s/]+|-(?=\d)/).filter(Boolean)) {
    let x: RegExpExecArray | null;
    if (DATE.test(t) && !back) back = t;
    else if (t === 'ow') ow = true;
    else if (t.length === 1 && CABIN[t]) cabin = CABIN[t];
    else if ((x = /^(\d{1,2})n$/.exec(t))) nights = Number(x[1]);
    else if ((x = /^([1-9])a$/.exec(t))) adults = Number(x[1]);
    else if ((x = /^\+([1-3])$/.exec(t))) flex = Number(x[1]);
    else return null;
  }
  const s: Shortcut = { origin: o.toUpperCase(), destination: d.toUpperCase(), departDate: iso(dep), tripType: ow ? 'OW' : 'RT' };
  if (!ow) {
    const ret = back ? dateOf(back, dep) : new Date(dep.getTime() + (nights ?? 14) * 864e5);
    if (!ret || ret <= dep) return null;
    s.returnDate = iso(ret);
  }
  if (cabin) s.cabin = cabin;
  if (adults) s.adults = adults;
  if (flex) s.flexDays = flex;
  return s;
}

const fmt = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** What a shortcut will search, in words, for the preview under the box. */
export function describeShortcut(s: Shortcut, cabinLabel: Record<string, string>): string {
  const parts = [`${s.origin} → ${s.destination}`, s.returnDate ? `${fmt(s.departDate)} → ${fmt(s.returnDate)}` : `${fmt(s.departDate)}, one way`];
  if (s.cabin) parts.push(cabinLabel[s.cabin] || s.cabin);
  if (s.adults) parts.push(`${s.adults} adult${s.adults === 1 ? '' : 's'}`);
  if (s.flexDays) parts.push(`±${s.flexDays} day${s.flexDays === 1 ? '' : 's'}`);
  return parts.join(' · ');
}
