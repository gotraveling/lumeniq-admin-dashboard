/**
 * Search shortcuts, as consultants type them into HitchHiker:
 *   sydlon1103             SYD to LON on 11 March, back 14 days later
 *   sydlon1103/2503        out 11 March, back 25 March
 *   sydlon1103 2503        the same
 *   sydlon11mar/25mar      month as letters
 *   sydlon1103 ow          one way
 *   sydlon1103/2503 f      cabin: y economy, w premium economy, c or j business, f first
 * The year is the next time that date comes round. Returns null when the
 * text is not a shortcut, so plain typing is left alone.
 */
export type Shortcut = { origin: string; destination: string; departDate: string; returnDate?: string; tripType: 'RT' | 'OW'; cabin?: string };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CABIN: Record<string, string> = { y: 'economy', w: 'premium_economy', c: 'business', j: 'business', f: 'first' };
const DATE = '(\\d{4}|\\d{1,2}[a-z]{3})';
const RE = new RegExp(`^([a-z]{3})([a-z]{3})${DATE}(?:[\\s/-]+${DATE})?(?:\\s*(ow))?(?:\\s*([ywcjf]))?$`);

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
  const m = RE.exec(text.trim().toLowerCase());
  if (!m) return null;
  const [, o, d, out, back, ow, cab] = m;
  const dep = dateOf(out, now);
  if (!dep) return null;
  const s: Shortcut = { origin: o.toUpperCase(), destination: d.toUpperCase(), departDate: iso(dep), tripType: ow ? 'OW' : 'RT' };
  if (!ow) {
    let ret = back ? dateOf(back, dep) : new Date(dep.getTime() + 14 * 864e5);
    if (!ret) return null;
    s.returnDate = iso(ret);
  }
  if (cab) s.cabin = CABIN[cab];
  return s;
}
