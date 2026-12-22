import 'server-only';

/**
 * "Needs attention": what is waiting for a person to act on, worked out from
 * live data on each load. Nothing is stored except dismissals (hotel-api
 * /api/console-tasks, table console_task_dismissals).
 *
 * Adding a source = one entry in SOURCES. Each returns a group or null (nothing
 * to do, or the data could not be read; a broken source is left out rather
 * than breaking the box).
 *
 * A group either lists its items (each dismissable on its own) or is a plain
 * count. A dismissed group comes back when its count grows; a dismissed item
 * comes back when its fingerprint changes (e.g. a different cause).
 */

const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const ADMIN_KEY = process.env.COLLECTIONS_ADMIN_KEY || '';
const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const BOOKING_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

export type Audience = 'admin' | 'mapper';
export type TaskItem = { key: string; label: string; why?: string; fp?: string; href?: string };
export type TaskGroup = {
  key: string;
  icon: string;           // lucide icon name, mapped in the UI
  title: string;
  why: string;
  count: number;
  href: string;
  items?: TaskItem[];
};
type Source = { key: string; audience: Audience[]; load: (ctx: Ctx) => Promise<TaskGroup | null> };

// ---- shared fetches, cached briefly so the nav badge and the box share one call ----
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: Promise<any> }>();
function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = fn().catch((e) => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), value });
  return value;
}
async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}
type Ctx = {
  hotelCounts: () => Promise<Record<string, { n: number; hotels?: number } | null>>;
  booking: (path: string) => Promise<any>;
};
const ctx: Ctx = {
  hotelCounts: () => cached('hotel-counts', async () =>
    (await getJson(`${HOTEL_API_URL}/api/console-tasks/counts`, { 'x-admin-key': ADMIN_KEY })).data),
  booking: (path) => cached(`be:${path}`, async () =>
    (await getJson(`${BOOKING_API_URL}${path}`, { 'X-API-Key': BOOKING_KEY })).data),
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

// Card vs hotel page. The check fixes supplier price moves and cards with no
// rooms behind them itself (booking-engine services/cardFixes); "another
// supplier is cheaper" is left for a person, so only that comes here.
const aud = (n: number | null | undefined) => (n == null ? 'none' : `A$${Math.round(Number(n)).toLocaleString('en-AU')}`);
const SUPPLIER_LABEL: Record<string, string> = { ratehawk: 'RateHawk', hummingbird: 'Hummingbird', hotelbeds: 'Hotelbeds', gotravel: 'Go Travel' };
const supplierLabel = (s: string | null | undefined) => (s ? SUPPLIER_LABEL[s] || s : '?');
const FAILED_SEARCH_MIN = 3;

const SOURCES: Source[] = [
  {
    // On-request bookings (Go Travel, and any supplier that confirms later):
    // nothing is promised to the guest until a person confirms with the supplier.
    key: 'bookings.awaiting',
    audience: ['admin'],
    load: async ({ booking }) => {
      const d = await booking('/api/bookings?status=awaiting_supplier_confirmation&limit=50');
      const items: TaskItem[] = (d.bookings || []).map((b: any) => {
        const bd = b.bookingDetails || {};
        const stay = [bd.checkIn || bd.checkin, bd.checkOut || bd.checkout].filter(Boolean).join(' to ');
        return { key: `bookings.awaiting:${b.bookingId}`, label: `${b.bookingId} ${bd.hotelName || ''}`.trim(),
          why: [stay, supplierLabel(b.supplierId)].filter(Boolean).join(', '), href: '/console/bookings' };
      });
      if (!items.length) return null;
      return { key: 'bookings.awaiting', icon: 'receipt', title: 'Bookings to confirm with the supplier', count: items.length,
        why: 'Booked on request. Confirm or cancel each one with the supplier.',
        href: '/console/bookings', items };
    },
  },
  {
    key: 'reviews.pending',
    audience: ['admin'],
    load: async ({ hotelCounts }) => {
      const n = (await hotelCounts()).reviews_pending?.n ?? 0;
      if (!n) return null;
      return { key: 'reviews.pending', icon: 'review', title: 'Reviews to approve', count: n,
        why: `${plural(n, 'review')} added outside the console, not on the site until approved.`,
        href: '/console/hotels/reviews?status=pending' };
    },
  },
  {
    key: 'reviews.summary-suggestions',
    audience: ['admin'],
    load: async ({ hotelCounts }) => {
      const c = (await hotelCounts()).review_summaries_suggested;
      if (!c || !c.n) return null;   // null = table not there yet
      return { key: 'reviews.summary-suggestions', icon: 'sparkles', title: 'Review summaries to update', count: c.n,
        why: 'New reviews came in for summaries someone edited. Use the suggestion or keep yours.',
        href: '/console/hotels/reviews' };
    },
  },
  {
    key: 'room-mappings.unsure',
    audience: ['admin', 'mapper'],
    load: async ({ hotelCounts }) => {
      const c = (await hotelCounts()).room_mappings_unsure;
      if (!c || !c.n) return null;
      return { key: 'room-mappings.unsure', icon: 'link', title: 'Room mappings marked Not sure', count: c.n,
        why: `Across ${plural(c.hotels ?? 0, 'hotel')}. Kept apart in search until someone decides.`,
        href: '/console/hotels/room-mappings' };
    },
  },
  {
    key: 'room-mappings.review-low',
    audience: ['mapper'],
    load: async ({ hotelCounts }) => {
      const c = (await hotelCounts()).room_mappings_review_low;
      if (!c || !c.n) return null;
      return { key: 'room-mappings.review-low', icon: 'link', title: 'Room mappings to check', count: c.n,
        why: `Low-confidence matches across ${plural(c.hotels ?? 0, 'hotel')}.`,
        href: '/console/hotels/room-mappings' };
    },
  },
  {
    key: 'card-checks',
    audience: ['admin'],
    load: async ({ booking }) => {
      const d = await booking('/api/admin/card-checks?days=3');
      const last = new Map<number, string>((d.byHotel || []).map((h: any) => [h.hotel_id, h.last_checked]));
      // A hotel counts while its most recent check is flagged.
      const items: TaskItem[] = (d.recent || [])
        .filter((r: any) => last.get(r.hotel_id) === r.checked_at && r.action === 'flagged')
        .map((r: any) => {
          const stay = r.check_in && r.check_out
            ? `&checkIn=${String(r.check_in).slice(0, 10)}&checkOut=${String(r.check_out).slice(0, 10)}` : '';
          return {
            key: `card-checks:${r.hotel_id}`,
            label: r.hotel_name || `Hotel ${r.hotel_id}`,
            why: `card ${aud(r.card_aud)} ${supplierLabel(r.card_supplier)}, page ${aud(r.page_aud)} ${supplierLabel(r.page_supplier)}`,
            // Stays dismissed until the suppliers involved change.
            fp: `${r.card_supplier}>${r.page_supplier}`,
            href: `/console/hotels/search?hotelId=${r.hotel_id}${stay}`,
          };
        });
      if (!items.length) return null;
      return { key: 'card-checks', icon: 'activity', title: 'Card vs hotel page: another supplier is cheaper', count: items.length,
        why: 'The card quotes one supplier and the hotel page has a cheaper one. Price moves and sold-out cards are fixed automatically.',
        href: '/console/hotels/card-checks', items };
    },
  },
  {
    key: 'supplier-payments',
    audience: ['admin'],
    load: async ({ booking }) => {
      const d = await booking('/api/admin/supplier-payments');
      const soon = ymd(new Date(Date.now() + 7 * 86400_000));
      const items: TaskItem[] = (d.periods || [])
        .filter((p: any) => p.status === 'overdue' || p.status === 'needs_due_date'
          || (p.status === 'due' && p.dueDate && p.dueDate <= soon))
        .map((p: any) => {
          const amt = Object.entries(p.expected || {}).map(([c, v]) => `${c} ${Math.round(Number(v)).toLocaleString('en-AU')}`).join(' + ');
          const when = p.status === 'needs_due_date' ? 'needs a due date' : `${p.status === 'overdue' ? 'overdue since' : 'due'} ${p.dueDate}`;
          return { key: `supplier-payments:${p.supplier}:${p.ref}`, label: `${p.supplierLabel || p.supplier} ${p.ref}`,
            why: [amt, when].filter(Boolean).join(', '), fp: p.status };
        });
      if (!items.length) return null;
      return { key: 'supplier-payments', icon: 'receipt', title: 'Supplier payments due', count: items.length,
        why: 'Overdue, missing a due date, or due in the next 7 days.',
        href: '/console/supplier-payments', items };
    },
  },
  {
    key: 'search.failed',
    audience: ['admin'],
    load: async ({ booking }) => {
      const d = await booking('/api/admin/search-insights/failed-searches?days=7');
      const items: TaskItem[] = (d.searches || [])
        .filter((s: any) => s.found_nothing > 0)
        .map((s: any) => ({ key: `search.failed:${s.query}`, label: `"${s.query}"`,
          why: `found nothing ${plural(s.found_nothing, 'time')}`, fp: String(s.found_nothing) }));
      if (items.length < FAILED_SEARCH_MIN) return null;
      return { key: 'search.failed', icon: 'search', title: 'Hotel searches that found nothing', count: items.length,
        why: 'Console searches in the last 7 days with no results. A missing hotel or a name we should match.',
        href: '/console/search-insights', items };
    },
  },
];

// ---- dismissals ----
type Dismissal = { task_key: string; fingerprint: string | null; count: number | null; until: string | null };

async function dismissalsFor(email: string): Promise<Dismissal[]> {
  const d = await getJson(`${HOTEL_API_URL}/api/console-tasks/dismissals?by=${encodeURIComponent(email)}`, { 'x-admin-key': ADMIN_KEY });
  return d.data || [];
}

export async function tasksFor(email: string, audience: Set<Audience>): Promise<{ groups: TaskGroup[]; failed: string[] }> {
  const sources = SOURCES.filter((s) => s.audience.some((a) => audience.has(a)));
  if (!sources.length) return { groups: [], failed: [] };
  const [results, dismissals] = await Promise.all([
    Promise.allSettled(sources.map((s) => s.load(ctx))),
    dismissalsFor(email).catch(() => [] as Dismissal[]),
  ]);
  const byKey = new Map(dismissals.map((d) => [d.task_key, d]));
  const failed: string[] = [];
  const groups: TaskGroup[] = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') { failed.push(sources[i].key); console.error('[console-tasks]', sources[i].key, r.reason?.message); return; }
    let g = r.value;
    if (!g) return;
    if (g.items) {
      const items = g.items.filter((it) => { const d = byKey.get(it.key); return !d || (d.fingerprint ?? '') !== (it.fp ?? ''); });
      if (!items.length) return;
      g = { ...g, items, count: items.length };
    }
    const gd = byKey.get(g.key);
    if (gd && g.count <= (gd.count ?? 0)) return;
    groups.push(g);
  });
  return { groups, failed };
}

export async function dismiss(email: string, body: { task_key: string; count?: number; fingerprint?: string; snooze_days?: number }) {
  const days = Number(body.snooze_days);
  const until = days === 1 || days === 7 ? new Date(Date.now() + days * 86400_000).toISOString() : null;
  const res = await fetch(`${HOTEL_API_URL}/api/console-tasks/dismissals`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'x-admin-key': ADMIN_KEY },
    body: JSON.stringify({ task_key: body.task_key, by: email, count: body.count ?? null, fingerprint: body.fingerprint ?? null, until }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`dismiss → ${res.status}`);
}
