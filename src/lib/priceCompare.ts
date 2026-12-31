/** Price compare: the shapes the booking engine sends, words for them, and the CSV. */
export type Meals = 'room_only' | 'breakfast' | 'half_board' | 'full_board' | 'all_inclusive';
export type Basis = 'per_room' | 'per_person' | 'per_night';
export type Status = 'dearer' | 'cheaper' | 'same' | 'not_comparable' | 'check_again' | 'no_entry';
export type Stay = {
  totalAud: number; /** What a signed-in member pays, when we hold a lower member rate. */ memberTotalAud?: number | null; /** We looked for one for this exact stay in the last week. */ memberChecked?: boolean; nights: number | null; checkIn: string | null; checkOut: string | null; adults: number; children: number;
  room: string | null; meals: Meals | null; transfer: boolean; transferType: string | null; flights: boolean; refundable: boolean | null;
  offer: string | null; readAt: string | null; feesAtHotelAud: number; basis?: 'card' | 'same_nights' | 'their_dates';
};
export type Entry = {
  id: number | null; hotelId: number; competitor: string; source: 'manual' | 'paste' | 'feed' | 'spreadsheet'; priceTotal: number | null; memberPrice: number | null;
  basis: Basis | null; currency: string; feesAtHotel: number | null; priceAud: number | null; memberPriceAud: number | null; feesAud: number | null; fxNote: string | null;
  nights: number | null; checkIn: string | null; checkOut: string | null; adults: number | null; children: number | null; room: string | null; meals: Meals | null;
  transfer: boolean | null; transferType: string | null; flights: boolean | null; refundable: boolean | null; inclusions: string | null;
  link: string | null; note: string | null; enteredBy: string; enteredAt: string | null;
  referenceOnly?: boolean; observedDay?: string | null;
  provenance?: { workbookId: string; sheet: string; cell: string; scope: string };
};
export type SourceCheck = { source: string; status: string; url: string | null };
export type SourceCoverage = { name: string; mode: string; daily: boolean; referenceQuotes: number; detail: string };
/** Our markup on the stay compared, and the one that would make us the lowest. Shown only, never applied (booking engine: services/markupAdvice.js). */
export type Markup = {
  currentPct: number; floorPct: number; status: 'lead' | 'lead_small' | 'cannot_lead' | 'no_match';
  suggestedPct: number | null; priceAud: number | null; gapAud: number | null; competitor: string | null;
};
/** Member price against member price; a side without one sells members its public price. */
export type MemberResult = { oursAud: number; theirsAud: number; gapAud: number; oursIsMember: boolean; theirsIsMember: boolean };
export type Row = {
  markup?: Markup | null;
  place: number; hotelId: number; name: string; rowIds: number[]; card: Stay | null; ours: Stay | null; theirs: Entry | null;
  stays: { nights: number; totalAud: number; checkIn: string; checkOut: string }[];
  result: {
    status: Status; headline: string; gapAud: number | null; differs: { field: string; label: string }[];
    reasons?: string[]; member?: MemberResult | null; transferAddedAud?: number | null;
    oursPerNight: number | null; theirsPerNight: number | null; theirsTotalAud: number | null; last: { status: Status; headline: string; gapAud: number | null } | null;
  };
  trend: { text: string; direction: 'grew' | 'shrank' | 'same'; day: string } | null;
  referenceQuotes?: Entry[]; sourceChecks?: SourceCheck[];
};
export type OurHotel = { hotelId: number; name: string };
export type HiddenHotel = OurHotel & { rowIds: number[] };

/** All-competitors view: every competitor side by side for each hotel. */
export type Band = 'good' | 'thin' | 'dearer' | 'not_comparable' | 'check' | 'none';
export type CompetitorResult = {
  status: Status; headline: string; gapAud: number | null; band: Band;
  oursPerNight: number | null; theirsPerNight: number | null; theirsTotalAud: number | null; transferAddedAud?: number | null;
  differs: { field: string; label: string }[]; last: { status: Status; headline: string; gapAud: number | null } | null;
};
export type CompetitorCell = { competitor: string; theirs: Entry; ours: Stay; result: CompetitorResult };
export type AllRow = {
  markup?: Markup | null;
  place: number; hotelId: number; name: string; rowIds: number[]; card: Stay | null; ours: Stay | null;
  competitors: CompetitorCell[];
  overall: { status: Status; headline: string; gapAud: number | null; band: Band; competitor: string | null };
  lowest: { competitor: string; theirsTotalAud: number; band: Band } | null;
  credit: number | null; lowestAfterCredit: number | null;
  referenceQuotes?: Entry[]; sourceChecks?: SourceCheck[];
};
export type AllBoard = {
  collection: { id: number; slug: string; title: string; pinned: boolean }; competitors: string[]; day: string; total: number;
  counts: Record<'all' | 'dearer' | 'cheaper' | 'same' | 'not_comparable' | 'to_check', number>;
  rows: AllRow[]; hidden: HiddenHotel[]; hotels: OurHotel[]; sourceCoverage?: SourceCoverage[];
};
export type Board = {
  collection: { id: number; slug: string; title: string; pinned: boolean }; competitor: string; competitors: string[]; day: string; total: number;
  counts: Record<'all' | 'dearer' | 'cheaper' | 'same' | 'not_comparable' | 'to_check', number>;
  rows: Row[]; hidden: HiddenHotel[]; hotels: OurHotel[]; sourceCoverage?: SourceCoverage[];
};

export const COMPETITOR = 'Luxury Escapes';
export const MEALS: Record<Meals, string> = {
  room_only: 'Room only', breakfast: 'Breakfast', half_board: 'Half board', full_board: 'Full board', all_inclusive: 'All inclusive',
};
export const BASES: Record<Basis, string> = { per_room: 'per room, whole stay', per_person: 'per person', per_night: 'per night' };
export const SOURCES: Record<Entry['source'], string> = { manual: 'typed in', paste: 'pasted text', feed: 'read automatically', spreadsheet: 'spreadsheet reference' };

export const aud = (n: number | null | undefined) => (n == null ? '—' : `A$${Math.round(n).toLocaleString('en-AU')}`);
/** A price as it was quoted: A$ for AUD, the code for the rest. */
export const quoted = (n: number | null, currency: string) => (n == null ? '' : currency === 'AUD' ? aud(n) : `${currency} ${n.toLocaleString('en-AU')}`);
export const day = (d: string | null | undefined) => (d
  ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export const when = (t: string | null | undefined) => (t
  ? new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' }) : '');
export const dates = (s: { checkIn: string | null; checkOut: string | null }) => (s.checkIn ? [day(s.checkIn), day(s.checkOut)].filter(Boolean).join(' to ') : '');
export const nightsText = (n: number | null | undefined) => (n ? `${n} night${n === 1 ? '' : 's'}` : '');
export const guests = (s: { adults: number | null; children: number | null }) => (s.adults
  ? `${s.adults} adult${s.adults === 1 ? '' : 's'}${s.children ? `, ${s.children} child${s.children === 1 ? '' : 'ren'}` : ''}` : '');
export const pct = (n: number | null | undefined) => (n == null ? '—' : `${n}%`);
/** What the suggested markup would do, in one line. */
export function markupNote(m: Markup): string {
  if (m.suggestedPct == null || m.gapAud == null) return 'No matching price to work from';
  const gap = aud(Math.abs(m.gapAud));
  if (m.status === 'cannot_lead') return `Lowest we go. Still ${gap} dearer than ${m.competitor}`;
  return `We sell at ${aud(m.priceAud)}, ${gap} under ${m.competitor}${m.status === 'lead_small' ? `. ${pct(m.floorPct)} is the lowest we go` : ''}`;
}
export const yesNo = (v: boolean | null | undefined, yes = 'Yes', no = 'No') => (v == null ? '' : v ? yes : no);
export const who = (e: string) => e.split('@')[0];

/** What the price covers, in one line. Only what is known. */
export function includes(s: Pick<Entry | Stay, 'meals' | 'transfer' | 'transferType' | 'flights' | 'refundable'>): string {
  const transfer = s.transferType && s.transfer ? (/transfer/.test(s.transferType) ? s.transferType : `${s.transferType} transfer`) : 'return transfer';
  return [s.meals && MEALS[s.meals], s.transfer == null ? '' : s.transfer ? transfer : 'no transfer', s.flights == null ? '' : s.flights ? 'flights' : 'no flights',
    s.refundable == null ? '' : s.refundable ? 'refundable' : 'not refundable'].filter(Boolean).join(', ');
}

/** Our page for this hotel, on the dates compared. */
export function hotelHref(hotelId: number, s: Pick<Stay, 'checkIn' | 'checkOut'> | null): string {
  const q = s?.checkIn && s?.checkOut ? `?checkIn=${s.checkIn}&checkOut=${s.checkOut}` : '';
  return `https://www.firstclass.com.au/luxury-hotels/${hotelId}${q}`;
}

/** Our price is not always the card's; say which stay it is. */
export function oursNote(r: { ours: Stay | null }): string {
  if (!r.ours) return 'No price saved for this hotel';
  if (r.ours.basis === 'their_dates') return 'Our price for the same dates';
  if (r.ours.basis === 'same_nights') return `Our lowest ${r.ours.nights}-night price, on other dates`;
  return 'The price on our website card';
}

const cell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // a spreadsheet must not run it
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(b: Pick<Board, 'rows' | 'competitor'>): string {
  const inc = (v: boolean | null | undefined) => yesNo(v, 'Included', 'Not included');
  const t = b.competitor;
  const head = ['Place on website', 'Hotel', 'Result', 'We are dearer by (A$)', 'Since last time',
    'Our price (A$)', 'Markup now (%)', 'Suggested markup (%)', 'With the suggested markup', 'Our price is', 'Our nights', 'Our check-in', 'Our check-out', 'Our guests', 'Our room', 'Our meals', 'Our transfer', 'Our flights', 'Our refundable', 'Our price read',
    ...['price', 'member price', 'price is', 'currency', 'fees at hotel', 'total with fees (A$)', 'nights', 'check-in', 'check-out', 'guests', 'room', 'meals', 'transfer', 'flights', 'refundable', 'includes', 'link', 'note'].map((h) => `${t} ${h}`),
    'Entered by', 'Entered at', 'How'];
  const lines = b.rows.map((r) => {
    const o = r.ours; const e = r.theirs;
    return [r.place, r.name, r.result.headline, r.result.gapAud, r.trend?.text,
      o?.totalAud, r.markup?.currentPct, r.markup?.suggestedPct, r.markup && markupNote(r.markup), oursNote(r), o?.nights, o?.checkIn, o?.checkOut, o && guests(o), o?.room, o?.meals && MEALS[o.meals], inc(o?.transfer), inc(o?.flights), yesNo(o?.refundable), when(o?.readAt),
      e?.priceTotal, e?.memberPrice, e?.basis && BASES[e.basis], e?.currency, e?.feesAtHotel, r.result.theirsTotalAud, e?.nights, e?.checkIn, e?.checkOut, e && guests(e), e?.room, e?.meals && MEALS[e.meals],
      inc(e?.transfer), inc(e?.flights), yesNo(e?.refundable), e?.inclusions, e?.link, e?.note, e && who(e.enteredBy), when(e?.enteredAt), e && SOURCES[e.source]];
  });
  return [head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
}

/** The form for one price. Everything is text, so an empty field stays "not stated". */
export const EMPTY_FORM = {
  priceTotal: '', memberPrice: '', basis: '', currency: '', nights: '', checkIn: '', checkOut: '', adults: '', children: '', room: '', meals: '', transfer: '',
  transferType: '', flights: '', feesAtHotel: '', refundable: '', inclusions: '', link: '', note: '',
};
export type Form = typeof EMPTY_FORM;
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[,\s$]/g, '')));
const bool = (v: string) => (v === '' ? null : v === 'yes');

export const formFrom = (values: Record<string, string | number | boolean | undefined>): Form => ({
  ...EMPTY_FORM, ...Object.fromEntries(Object.entries(values).filter(([k, v]) => k in EMPTY_FORM && v !== undefined).map(([k, v]) => [k, typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)])),
});

/** What is wrong with a form before it can be saved, or ''. */
export function formProblem(f: Form): string {
  const prices = [f.priceTotal, f.memberPrice].filter((v) => v.trim());
  if (!prices.length) return 'Enter a price.';
  if (prices.some((v) => !(Number(num(v)) > 0))) return 'The price must be a number.';
  if (!f.currency) return 'Choose the currency.';
  return '';
}

export const toEntry = (f: Form, hotel: OurHotel, competitor: string, source: 'manual' | 'paste') => ({
  hotelId: hotel.hotelId, hotelName: hotel.name, competitor, source,
  priceTotal: num(f.priceTotal), memberPrice: num(f.memberPrice), basis: f.basis, currency: f.currency, feesAtHotel: num(f.feesAtHotel), nights: num(f.nights),
  checkIn: f.checkIn, checkOut: f.checkOut, adults: num(f.adults), children: num(f.children), room: f.room, meals: f.meals, transfer: bool(f.transfer),
  transferType: f.transferType, flights: bool(f.flights), refundable: bool(f.refundable), inclusions: f.inclusions, link: f.link, note: f.note,
});

export async function saveEntries(entries: ReturnType<typeof toEntry>[]): Promise<void> {
  const r = await fetch('/api/admin/price-compare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(j.error || 'Could not save. Try again.');
}
