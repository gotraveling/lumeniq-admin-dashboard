/**
 * What to send when a collection is saved: the difference between what was
 * loaded and what is on the screen, one action per change. The whole collection
 * used to be sent back, so an old tab undid everybody else's work.
 * hotel-api lib/collectionEdits.js applies it.
 */
type Row = { rowId?: number; sortOrder?: number; hotelId?: number; name: string; sectionId?: number | null } & Record<string, unknown>;
type Section = { id?: number; title: string; intro?: string };
type Loaded = { hotels: Row[]; sections?: Section[] };
export type Action = { do: string } & Record<string, unknown>;
export type Conflict = { what: string; field: string; hotel?: string; gone?: boolean; theirs?: unknown; yours?: unknown };

const HOTEL_FIELDS = ['name', 'atoll', 'editorial', 'offer', 'bookBy', 'whyThisHotel', 'customisable', 'tier', 'sectionId',
  'packages', 'offerSelection', 'competitor', 'hidden', 'hiddenReason'];

const blank = (v: unknown) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);
const same = (a: unknown, b: unknown) => (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b);
const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));

/** Only the fields that changed, with what each one was when loaded. */
export function changedFields<T extends Record<string, unknown>>(was: T, now: T): { set: Partial<T>; was: Partial<T> } | null {
  const keys = Object.keys(now).filter((k) => !same(was[k], now[k]));
  return keys.length ? { set: pick(now, keys) as Partial<T>, was: pick(was, keys) as Partial<T> } : null;
}

export function collectionChanges(base: Loaded, now: Loaded): Action[] {
  const out: Action[] = [];
  // A section not saved yet has no id; its hotels point at -(position + 1).
  const secId = (s: Section, i: number) => s.id ?? -(i + 1);
  const was = base.sections || [];
  const secs = (now.sections || []).map((s, i) => ({ ...s, key: secId(s, i) })).filter((s) => s.id || s.title.trim());
  for (const s of was) if (!secs.some((x) => x.id === s.id)) out.push({ do: 'section.remove', id: s.id });
  for (const s of secs) {
    const b = was.find((x) => x.id === s.id);
    if (!b) { out.push({ do: 'section.add', temp: s.key, title: s.title, intro: s.intro || null }); continue; }
    const d = changedFields({ title: b.title, intro: b.intro }, { title: s.title, intro: s.intro });
    if (d) out.push({ do: 'section.update', id: s.id, ...d });
  }
  const order = secs.map((s) => s.key);
  const wasOrder = was.map((s) => s.id);
  if (!same(order, wasOrder.filter((id) => order.includes(id!)))) out.push({ do: 'section.order', ids: order, was: wasOrder });

  const rows = now.hotels.map((h, i) => ({ h, key: h.rowId ?? `n${i}` }));
  for (const b of base.hotels) if (!rows.some((r) => r.key === b.rowId)) out.push({ do: 'hotel.remove', rowId: b.rowId });
  for (const { h, key } of rows) {
    const b = h.rowId ? base.hotels.find((x) => x.rowId === h.rowId) : undefined;
    // A linked hotel's photos are saved on the hotel as they are picked. Only a
    // manual entry has an image of its own.
    const fields = h.hotelId ? HOTEL_FIELDS : [...HOTEL_FIELDS, 'image'];
    if (!b) { out.push({ do: 'hotel.add', temp: key, hotel: { hotelId: h.hotelId ?? null, ...pick(h, fields) } }); continue; }
    const d = changedFields(pick(b, fields), pick(h, fields));
    if (d) out.push({ do: 'hotel.update', rowId: h.rowId, name: b.name, ...d });
  }
  const shown = rows.map((r) => r.key);
  const before = base.hotels.map((h) => h.rowId!);
  if (!same(shown, before.filter((id) => shown.includes(id)))) {
    // Compared with the stored order, which is not always the order on screen.
    const stored = [...base.hotels].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.rowId! - b.rowId!).map((h) => h.rowId);
    out.push({ do: 'hotel.order', rows: shown, was: stored });
  }
  return out;
}

const show = (v: unknown) => {
  if (blank(v)) return 'empty';
  if (v === true) return 'yes';
  const s = typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  return s ? `“${s.length > 140 ? `${s.slice(0, 140)}…` : s}”` : 'changed';
};

/** One plain line per field somebody else had changed. */
export function conflictLines(conflicts: Conflict[]): string[] {
  return conflicts.map((c) => {
    const at = [c.hotel, c.what].filter(Boolean).join(': ');
    if (c.field === 'add') return `${c.hotel || 'A hotel'} was already added, so that copy was kept.`;
    if (c.field === 'order') return 'The order of the list was changed by somebody else, so theirs was kept.';
    if (c.gone) return `${at} was not saved because it was removed from the collection.`;
    if (!('theirs' in c)) return `${at} was not saved.`;
    return `${at} is now ${show(c.theirs)}. Yours was ${show(c.yours)}.`;
  });
}
