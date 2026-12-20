'use client';

/**
 * /console/hotels/offers — Offer discovery reports.
 *
 * Finding deals across a region is otherwise a manual slog through supplier
 * sheets. This page runs a MATRIX of live queries — the selected hotels ×
 * check-in months × stay-lengths — extracts the offer on each cheapest rate
 * (promo name, discount %, net/sell, board, transfer), and SAVES the assembled
 * result so it's browsable later without re-querying.
 *
 * Generation runs client-side (same admin rates endpoint as the Discount
 * Scanner) with bounded concurrency + a progress bar, then POSTs the report to
 * the booking-engine to persist it. All figures are data-driven; nothing is
 * fabricated.
 */

import { useEffect, useMemo, useState } from 'react';
import { Tag, Loader2, Search, Trash2, ArrowLeft, RefreshCw, Link as LinkIcon } from 'lucide-react';
import { useHotelAddresses } from '../../_hotelIdentity';

// ── Types ────────────────────────────────────────────────────────────────────
type Hotel = { id: number; name: string; city?: string; country?: string };
type Row = {
  hotelId: string; hotelName: string; region: string | null;
  checkIn: string; nights: number;
  promoName: string | null; discountPct: number | null;
  netTotal: number | null; sellTotal: number | null; currency: string | null;
  board: string | null; transfer: string | null; refundable: boolean | null; supplier: string | null;
  // From a discovery run. minNightsIsFloor travels with the number: it says the
  // shortest stay probed WAS the answer, so the real minimum may be lower.
  // Without it an observation reads as a contractual term, which is the mistake
  // this whole feature exists to stop.
  minNightsObserved?: number | null; minNightsIsFloor?: boolean | null;
  packageSummary?: string | null; packageInclusions?: string | null;
};
type ReportParams = {
  months?: string[];
  stayLengths?: number[];
  hotelIds?: number[];
  adults?: number;
};
type ReportMeta = {
  id: number; name: string; region: string | null; params: ReportParams | null;
  rowCount: number; offerCount: number; createdBy: string | null; createdAt: string;
};
type Report = ReportMeta & { rows: Row[] };
type AdminRate = {
  pricing?: {
    net?: { aud?: { totalAmount?: number }; totalAmount?: number };
    aud?: { totalAmount?: number };
    sell?: { totalAmount?: number };
    currency?: string;
  };
  grossTotal?: number;
  discountAmount?: number;
  offers?: { name?: string | null }[];
  ratePlan?: string | null;
  transfer?: string | null;
  refundable?: boolean | null;
  supplier?: string | null;
};
type HotelHit = { id: number; name: string; city?: string; country?: string };
type MonthlyRate = {
  month: string;
  checkIn: string;
  nights: number;
  fromTotal: number;
  fromNightly: number | null;
  supplierWasTotal: number | null;
  currency: string | null;
  supplier: string | null;
  board: string | null;
  transfer: string | null;
  freeCancellation: boolean | null;
  offerName: string | null;
};
type MonthlyHotel = {
  months: MonthlyRate[];
  bestMonth: string | null;
  bestTotal: number | null;
  swingPct: number | null;
  dearestMonth: string | null;
};
type MonthlyScout = {
  los: number | null;
  occupancy: string;
  channel: string;
  results: Record<string, MonthlyHotel>;
  missing?: number[];
};
type OfferCombo = { hotel: Hotel; checkIn: string; nights: number };
type RunProgress = { running: boolean; done: number; total: number; throttled: number };
type CollectionListRow = { id: number; slug: string; title: string; status: string; hotelCount: number };
type CollectionHotel = { hotelId?: number | string | null; name?: string | null; country?: string | null; atoll?: string | null };
type CollectionDetail = { slug?: string; title?: string; searchDestination?: string | null; hotels?: CollectionHotel[]; error?: string };

// ── Helpers ──────────────────────────────────────────────────────────────────
// Next 12 months as { key: 'YYYY-MM', label, checkIn: 'YYYY-MM-15' }. A mid-month
// check-in is a fair representative sample of the month's pricing/offers.
function nextMonths(n = 12) {
  const out: { key: string; label: string; checkIn: string }[] = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 15);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({ key, label: d.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' }), checkIn: `${key}-15` });
  }
  return out;
}
function addNights(iso: string, nights: number) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + nights);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtMoney(n?: number | null) {
  if (n == null || isNaN(n)) return '—';
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}
// An amount with no currency code cannot be read safely, so we show nothing
// rather than a bare number.
function fmtMoneyCcy(n?: number | null, ccy?: string | null) {
  if (n == null || isNaN(n) || !ccy) return '—';
  return `${fmtMoney(n)} ${ccy}`;
}
function boardOf(ratePlan?: string) {
  return String(ratePlan || '').split('·')[0].trim() || null;
}
function messageOf(e: unknown, fallback: string) {
  return e instanceof Error ? e.message : fallback;
}

// Run tasks with bounded concurrency, calling onTick after each completes.
async function runPool<T>(items: T[], limit: number, worker: (item: T, i: number) => Promise<void>, onTick: () => void) {
  let idx = 0;
  async function next(): Promise<void> {
    const i = idx++;
    if (i >= items.length) return;
    try { await worker(items[i], i); } catch { /* skip failed combo */ }
    onTick();
    return next();
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Fetch one combo's rates with rate-limit-aware retry. The booking engine
// surfaces supplier throttling as HTTP 429 or {error:'rate_limit'} — on either,
// back off (exponential + jitter) and retry rather than dropping the combo, so
// a big matrix never fails a hotel just because we queried too fast. Returns
// { rates, throttled } — throttled=true if we hit a limit at all (for the UI).
async function fetchRatesRetry(hotelId: number, qs: string, maxTries = 5): Promise<{ rates: AdminRate[]; throttled: boolean }> {
  let throttled = false;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    try {
      const res = await fetch(`/api/admin/search/rates/${hotelId}?${qs}`);
      const json = await res.json().catch(() => ({}));
      const limited = res.status === 429 || json?.error === 'rate_limit' || json?.error === 'endpoint_exceeded_limit';
      if (limited) {
        throttled = true;
        // 1.5s, 3s, 6s, 12s (+ up to 1s jitter)
        await sleep(1500 * Math.pow(2, attempt) + Math.random() * 1000);
        continue;
      }
      return { rates: json?.data?.rates || [], throttled };
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return { rates: [], throttled };
}

const STAY_OPTIONS = [1, 2, 3, 4, 5, 7, 10];

async function collectOfferRows(
  combos: OfferCombo[],
  adults: number,
  onTick: () => void,
  onThrottle: () => void
): Promise<Row[]> {
  const rows: Row[] = [];
  const guests = JSON.stringify([{ adults, children: [] }]);

  await runPool(combos, 3, async ({ hotel, checkIn, nights }) => {
    const checkOut = addNights(checkIn, nights);
    const qs = new URLSearchParams({ checkIn, checkOut, guests, accountType: 'cug' });
    const { rates, throttled } = await fetchRatesRetry(hotel.id, qs.toString());
    if (throttled) onThrottle();
    if (!rates.length) return;
    const best = rates.reduce((a, b) => {
      const sa = a?.pricing?.sell?.totalAmount ?? Infinity;
      const sb = b?.pricing?.sell?.totalAmount ?? Infinity;
      return sb < sa ? b : a;
    });
    const gross = Number(best.grossTotal) || 0;
    const disc = Number(best.discountAmount) || 0;
    const discountPct = gross > 0 && disc > 0 ? Math.round((disc / gross) * 100) : 0;
    rows.push({
      hotelId: String(hotel.id), hotelName: hotel.name,
      region: hotel.country || null, checkIn, nights,
      promoName: best.offers?.[0]?.name ?? null,
      discountPct,
      // Net and sell must come from the SAME currency basis or the margin
      // between the two columns is a subtraction across currencies.
      ...(best.pricing?.aud?.totalAmount != null && best.pricing?.net?.aud?.totalAmount != null
        ? { netTotal: best.pricing.net.aud.totalAmount, sellTotal: best.pricing.aud.totalAmount, currency: 'AUD' }
        : { netTotal: best.pricing?.net?.totalAmount ?? null,
            sellTotal: best.pricing?.sell?.totalAmount ?? null,
            currency: best.pricing?.currency ?? null }),
      board: boardOf(best.ratePlan ?? undefined), transfer: best.transfer ?? null,
      refundable: typeof best.refundable === 'boolean' ? best.refundable : null,
      supplier: best.supplier ?? null,
    });
  }, onTick);

  return rows;
}

function hotelsFromReport(report: Report): Hotel[] {
  const byId = new Map<number, Hotel>();
  for (const r of report.rows || []) {
    const id = Number(r.hotelId);
    if (!Number.isFinite(id) || byId.has(id)) continue;
    byId.set(id, { id, name: r.hotelName || `Hotel #${id}`, country: r.region || undefined });
  }
  return [...byId.values()];
}

export default function OffersPage() {
  const [view, setView] = useState<'list' | 'detail'>('list');
  const [reports, setReports] = useState<ReportMeta[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [current, setCurrent] = useState<Report | null>(null);

  // ── New-report form state ──
  const months = useMemo(() => nextMonths(12), []);
  const [dest, setDest] = useState('');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [searching, setSearching] = useState(false);
  const [collections, setCollections] = useState<CollectionListRow[]>([]);
  const [collectionSlug, setCollectionSlug] = useState('');
  const [loadingCollection, setLoadingCollection] = useState(false);
  const [selMonths, setSelMonths] = useState<string[]>(months.slice(0, 6).map((m) => m.key));
  const [selStays, setSelStays] = useState<number[]>([5, 7]);
  const [customStay, setCustomStay] = useState('');
  const [adults, setAdults] = useState(2);
  const [gen, setGen] = useState<{ running: boolean; done: number; total: number; throttled: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Add an arbitrary stay length (1–60 nights) so Tina isn't limited to the presets.
  const addCustomStay = () => {
    const n = Math.round(Number(customStay));
    if (!Number.isFinite(n) || n < 1 || n > 60) return;
    setSelStays((s) => (s.includes(n) ? s : [...s, n].sort((a, b) => a - b)));
    setCustomStay('');
  };

  // Deep-link: on mount, open a report if ?report=ID is in the URL (shareable /
  // refreshable). openReport/back keep the URL in sync.
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('report'));
    if (id) void openReport(id);
  }, []);

  async function loadList() {
    setLoadingList(true);
    try {
      const res = await fetch('/api/admin/search/offer-reports', { cache: 'no-store' });
      const json = await res.json();
      setReports(json.reports || []);
    } catch { /* keep prior */ } finally { setLoadingList(false); }
  }
  useEffect(() => { void loadList(); }, []);
  useEffect(() => {
    fetch('/api/admin/collections?status=all', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setCollections(j.collections || []))
      .catch(() => setCollections([]));
  }, []);

  async function loadCollection(slug: string) {
    setCollectionSlug(slug);
    if (!slug) return;
    setLoadingCollection(true); setErr(null);
    try {
      const res = await fetch(`/api/admin/collections/${encodeURIComponent(slug)}`, { cache: 'no-store' });
      const detail = await res.json() as CollectionDetail;
      if (!res.ok) throw new Error(detail.error || `HTTP ${res.status}`);
      const list = (detail.hotels || [])
        .filter((h) => Number.isFinite(Number(h.hotelId)))
        .map((h) => ({
          id: Number(h.hotelId),
          name: h.name || `Hotel #${h.hotelId}`,
          city: h.atoll || undefined,
          country: h.country || detail.searchDestination || undefined,
        }));
      if (!list.length) throw new Error('That collection has no saved hotel IDs.');
      setDest(detail.searchDestination || detail.title || slug);
      setHotels(list);
      setSelectedIds(new Set(list.map((h) => h.id)));
    } catch (e: unknown) {
      setErr(messageOf(e, 'Collection load failed'));
    } finally {
      setLoadingCollection(false);
    }
  }

  async function searchHotels() {
    if (!dest.trim()) return;
    setSearching(true); setErr(null);
    try {
      // The endpoint caps 50/request, so page through ALL matches for the
      // keyword (up to a safety cap) — we don't want to silently miss hotels.
      const PAGE = 50, MAX = 400;
      const all: Hotel[] = [];
      const seen = new Set<number>();
      for (let offset = 0; offset < MAX; offset += PAGE) {
        const res = await fetch('/api/admin/search/hotels', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: dest.trim(), limit: PAGE, offset }),
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'search failed');
        const hits: HotelHit[] = json.data.hits || [];
        for (const h of hits) if (!seen.has(h.id)) { seen.add(h.id); all.push({ id: h.id, name: h.name, city: h.city, country: h.country }); }
        // Stop when the page is short (real end — estimatedTotalHits overshoots).
        if (hits.length < PAGE) break;
      }
      setHotels(all);
      // Select all by default — the goal is completeness. The query count on the
      // Generate button shows the cost, and you can Clear to trim.
      setSelectedIds(new Set(all.map((h) => h.id)));
    } catch (e: unknown) { setErr(messageOf(e, 'Hotel search failed')); } finally { setSearching(false); }
  }

  const selectedHotels = useMemo(() => hotels.filter((h) => selectedIds.has(h.id)), [hotels, selectedIds]);
  const toggleHotel = (id: number) => setSelectedIds((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  async function generate() {
    const chosenMonths = months.filter((m) => selMonths.includes(m.key));
    if (!selectedHotels.length || !chosenMonths.length || !selStays.length) {
      setErr('Select at least one hotel, one month, and one stay length.');
      return;
    }
    setErr(null);
    // Build the matrix of combos over the SELECTED hotels only.
    const combos: OfferCombo[] = [];
    for (const h of selectedHotels) for (const m of chosenMonths) for (const n of selStays) combos.push({ hotel: h, checkIn: m.checkIn, nights: n });

    setGen({ running: true, done: 0, total: combos.length, throttled: 0 });
    const rows = await collectOfferRows(
      combos,
      adults,
      () => setGen((g) => g ? { ...g, done: g.done + 1 } : g),
      () => setGen((g) => g ? { ...g, throttled: g.throttled + 1 } : g)
    );

    // Save the assembled report.
    try {
      const name = `${dest.trim() || 'Offers'} · ${selectedHotels.length} hotels · ${chosenMonths.length}mo · ${selStays.join('/')}n`;
      const res = await fetch('/api/admin/search/offer-reports', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name, region: selectedHotels[0]?.country || dest.trim() || null,
          params: { months: selMonths, stayLengths: selStays, hotelIds: selectedHotels.map((h) => h.id), adults },
          rows,
        }),
      });
      const json = await res.json();
      setGen(null);
      await loadList();
      if (json.id) void openReport(json.id);
    } catch (e: unknown) {
      setErr(messageOf(e, 'Save failed'));
      setGen(null);
    }
  }

  async function openReport(id: number) {
    setView('detail'); setCurrent(null);
    window.history.replaceState({}, '', `?report=${id}`);   // deep-linkable
    const res = await fetch(`/api/admin/search/offer-reports/${id}`, { cache: 'no-store' });
    setCurrent(await res.json());
  }
  function backToList() {
    setView('list'); setCurrent(null);
    window.history.replaceState({}, '', window.location.pathname);
  }

  async function deleteReport(id: number) {
    if (!confirm('Delete this report?')) return;
    await fetch(`/api/admin/search/offer-reports/${id}`, { method: 'DELETE' });
    await loadList();
    if (current?.id === id) backToList();
  }

  // ── Detail view ──
  if (view === 'detail') {
    return <ReportDetail report={current} onBack={backToList} onSaved={(id) => { void loadList(); void openReport(id); }} />;
  }

  // ── List + New report ──
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 className="c-page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Tag size={20} /> Offers
        </h1>
        <p className="c-page-sub">
          Run live supplier checks for selected hotels, months, and stay lengths, then save the results as dated
          reports Tina can review and advertise from.
        </p>
      </div>

      {/* New report */}
      <div className="c-card" style={{ padding: 16 }}>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>New live report</div>
          <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 2 }}>
            Runs supplier queries now and saves a dated snapshot. Generate it again when you need fresh live data.
          </div>
        </div>

        {/* Destination → hotels */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
          <select
            className="c-input"
            value={collectionSlug}
            onChange={(e) => void loadCollection(e.target.value)}
            disabled={loadingCollection}
            style={{ minWidth: 260 }}>
            <option value="">{loadingCollection ? 'Loading collection…' : 'Choose collection…'}</option>
            {collections.filter((c) => c.hotelCount > 0).map((c) => (
              <option key={c.id} value={c.slug}>{c.title} ({c.hotelCount})</option>
            ))}
          </select>
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>or</span>
          <input
            className="c-input" placeholder="Destination or region (e.g. Maldives)"
            value={dest} onChange={(e) => setDest(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void searchHotels(); }}
            style={{ minWidth: 260 }}
          />
          <button className="c-btn" onClick={() => void searchHotels()} disabled={searching}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {searching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            {searching ? 'Searching…' : 'Find hotels'}
          </button>
          {hotels.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
              {selectedIds.size} of {hotels.length} selected
            </span>
          )}
        </div>

        {/* Selectable hotel list — pick exactly which properties to include. */}
        {hotels.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 12, marginBottom: 6 }}>
              <button onClick={() => setSelectedIds(new Set(hotels.map((h) => h.id)))} style={linkBtn}>Select all</button>
              <button onClick={() => setSelectedIds(new Set())} style={linkBtn}>Clear</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 200, overflowY: 'auto', padding: 2 }}>
              {hotels.map((h) => {
                const on = selectedIds.has(h.id);
                const meta = [h.city, h.country, `#${h.id}`].filter(Boolean).join(' · ');
                return (
                  <button key={h.id} onClick={() => toggleHotel(h.id)} title={meta}
                    style={{
                      ...pill(on),
                      maxWidth: 340,
                      display: 'grid',
                      gap: 2,
                      textAlign: 'left',
                      lineHeight: 1.2,
                    }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {on ? '✓ ' : ''}{h.name}
                    </span>
                    <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--c-fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {meta}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Months */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.04, color: 'var(--c-fg-muted)', marginBottom: 6 }}>Check-in months</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {months.map((m) => {
              const on = selMonths.includes(m.key);
              return (
                <button key={m.key} onClick={() => setSelMonths((s) => on ? s.filter((x) => x !== m.key) : [...s, m.key])}
                  style={pill(on)}>{m.label}</button>
              );
            })}
          </div>
        </div>

        {/* Stay lengths + guests */}
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.04, color: 'var(--c-fg-muted)', marginBottom: 6 }}>Stay length</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {Array.from(new Set([...STAY_OPTIONS, ...selStays])).sort((a, b) => a - b).map((n) => {
                const on = selStays.includes(n);
                return <button key={n} onClick={() => setSelStays((s) => on ? s.filter((x) => x !== n) : [...s, n].sort((a, b) => a - b))} style={pill(on)}>{n} nights</button>;
              })}
              <input
                className="c-input"
                type="number"
                min={1}
                max={60}
                placeholder="custom"
                value={customStay}
                onChange={(e) => setCustomStay(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomStay(); } }}
                style={{ width: 84 }}
              />
              <button onClick={addCustomStay} style={pill(false)}>Add</button>
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.04, color: 'var(--c-fg-muted)', marginBottom: 6 }}>Adults</div>
            <input className="c-input" type="number" min={1} max={9} value={adults} onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 2))} style={{ width: 80 }} />
          </div>
        </div>

        {err && <div style={{ color: 'var(--c-danger)', fontSize: 12.5, marginBottom: 10 }}>{err}</div>}

        {gen?.running ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Loader2 size={15} className="animate-spin" />
            <span style={{ fontSize: 13 }}>Querying {gen.done}/{gen.total}…</span>
            <div style={{ flex: 1, minWidth: 160, maxWidth: 320, height: 6, borderRadius: 999, background: 'var(--c-line-soft)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${gen.total ? (gen.done / gen.total) * 100 : 0}%`, background: 'var(--c-accent)', transition: 'width 0.2s' }} />
            </div>
            {gen.throttled > 0 && (
              <span style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }} title="Hit a supplier rate limit and backed off/retried — the report still completes">
                slowing down to respect supplier limits ({gen.throttled})
              </span>
            )}
          </div>
        ) : (
          <button className="c-btn c-btn-primary" onClick={() => void generate()}
            disabled={!selectedIds.size || !selMonths.length || !selStays.length}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Tag size={13} /> Generate report
            {selectedIds.size > 0 && <span style={{ opacity: 0.8, fontWeight: 400 }}>({selectedIds.size * selMonths.length * selStays.length} queries)</span>}
          </button>
        )}
      </div>

      {/* Saved reports */}
      <div className="c-card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Saved reports</div>
            <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 2 }}>
              Snapshots from the time they were generated. Re-run a live report above to refresh prices/offers.
            </div>
          </div>
          <button className="c-btn" onClick={() => void loadList()} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
        {loadingList ? (
          <div style={{ color: 'var(--c-fg-muted)', fontSize: 13, padding: 12 }}>Loading…</div>
        ) : reports.length === 0 ? (
          <div style={{ color: 'var(--c-fg-muted)', fontSize: 13, padding: 12 }}>No reports yet — generate one above.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--c-fg-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.04 }}>
                <th style={{ padding: '6px 8px' }}>Report</th>
                <th style={{ padding: '6px 8px' }}>Region</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Offers</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Rows</th>
                <th style={{ padding: '6px 8px' }}>Created</th>
                <th style={{ padding: '6px 8px' }}></th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--c-line-soft)', cursor: 'pointer' }} onClick={() => void openReport(r.id)}>
                  <td style={{ padding: '8px', fontWeight: 600, color: 'var(--c-accent)' }}>{r.name}</td>
                  <td style={{ padding: '8px', color: 'var(--c-fg-muted)' }}>{r.region || '—'}</td>
                  <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>{r.offerCount}</td>
                  <td style={{ padding: '8px', textAlign: 'right', color: 'var(--c-fg-muted)' }}>{r.rowCount}</td>
                  <td style={{ padding: '8px', color: 'var(--c-fg-muted)' }}>{new Date(r.createdAt).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>
                    <button onClick={(e) => { e.stopPropagation(); void deleteReport(r.id); }} title="Delete" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-fg-muted)' }}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ── Report detail: filterable/sortable grid ──────────────────────────────────
function ReportDetail({ report, onBack, onSaved }: { report: Report | null; onBack: () => void; onSaved: (id: number) => void }) {
  const [minPct, setMinPct] = useState(0);
  const [onlyOffers, setOnlyOffers] = useState(true);
  const [q, setQ] = useState('');
  const [sortKey, setSortKey] = useState<'discountPct' | 'sellTotal' | 'hotelName' | 'checkIn' | 'perNight'>('perNight');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [rerun, setRerun] = useState<RunProgress | null>(null);
  const [rerunErr, setRerunErr] = useState<string | null>(null);
  const reportStays = useMemo(() => {
    const fromParams = Array.isArray(report?.params?.stayLengths) ? report?.params?.stayLengths : [];
    const fromRows = report?.rows?.map((r) => r.nights) || [];
    return [...new Set([...fromParams, ...fromRows].map(Number).filter((n) => Number.isFinite(n) && n > 0))]
      .sort((a, b) => a - b);
  }, [report]);
  const [scoutLos, setScoutLos] = useState<number>(7);
  const [scout, setScout] = useState<MonthlyScout | null>(null);
  const [scoutBusy, setScoutBusy] = useState(false);

  useEffect(() => {
    if (reportStays.length && !reportStays.includes(scoutLos)) setScoutLos(reportStays[0]);
  }, [reportStays, scoutLos]);

  useEffect(() => {
    const hotelIds = [...new Set((report?.rows || []).map((r) => Number(r.hotelId)).filter(Number.isFinite))];
    if (!hotelIds.length || !scoutLos) { setScout(null); return; }
    let cancelled = false;
    setScoutBusy(true);
    const qs = new URLSearchParams({
      hotelIds: hotelIds.join(','),
      los: String(scoutLos),
      occupancy: '2c',
      channel: 'b2c',
      months: '12',
    });
    fetch(`/api/admin/search/rates-by-month?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setScout(j.success ? j : null); })
      .catch(() => { if (!cancelled) setScout(null); })
      .finally(() => { if (!cancelled) setScoutBusy(false); });
    return () => { cancelled = true; };
  }, [report, scoutLos]);

  const rows = useMemo(() => {
    if (!report) return [];
    let r = report.rows.slice();
    if (onlyOffers) r = r.filter((x) => (x.discountPct ?? 0) > 0 || (x.promoName && x.promoName.trim()));
    if (minPct > 0) r = r.filter((x) => (x.discountPct ?? 0) >= minPct);
    if (q.trim()) {
      const t = q.trim().toLowerCase();
      r = r.filter((x) => x.hotelName.toLowerCase().includes(t) || (x.promoName || '').toLowerCase().includes(t));
    }
    r.sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      // perNight is derived, not a stored column — compute it to sort on.
      const val = (row: Row) => sortKey === 'perNight'
        ? (perNight(row) ?? Number.MAX_SAFE_INTEGER)
        : (row[sortKey as keyof Row] ?? (typeof row[sortKey as keyof Row] === 'string' ? '' : 0));
      const av = val(a) as string | number;
      const bv = val(b) as string | number;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
    return r;
  }, [report, minPct, onlyOffers, q, sortKey, sortDir]);
  // Street address under each hotel name: many properties share a name.
  const addresses = useHotelAddresses(rows.map((x) => x.hotelId));

  function th(label: string, key: typeof sortKey, align: 'left' | 'right' = 'left') {
    const active = sortKey === key;
    return (
      <th onClick={() => { if (active) setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); else { setSortKey(key); setSortDir('desc'); } }}
        style={{ padding: '6px 8px', textAlign: align, cursor: 'pointer', whiteSpace: 'nowrap', color: active ? 'var(--c-accent)' : 'var(--c-fg-muted)' }}>
        {label}{active ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
      </th>
    );
  }

  async function runFreshCopy() {
    if (!report) return;
    const templateHotels = hotelsFromReport(report);
    const adults = Number(report.params?.adults) || 2;
    const months = Array.isArray(report.params?.months) && report.params.months.length
      ? report.params.months
      : [...new Set((report.rows || []).map((r) => String(r.checkIn || '').slice(0, 7)).filter(Boolean))];
    const stays = Array.isArray(report.params?.stayLengths) && report.params.stayLengths.length
      ? report.params.stayLengths.map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : [...new Set((report.rows || []).map((r) => Number(r.nights)).filter((n) => Number.isFinite(n) && n > 0))];
    if (!templateHotels.length || !months.length || !stays.length) {
      setRerunErr('This report does not have enough saved hotel/month/stay information to run again.');
      return;
    }

    const combos: OfferCombo[] = [];
    for (const h of templateHotels) for (const month of months) for (const n of stays) combos.push({ hotel: h, checkIn: `${month}-15`, nights: n });
    setRerun({ running: true, done: 0, total: combos.length, throttled: 0 });
    setRerunErr(null);

    try {
      const freshRows = await collectOfferRows(
        combos,
        adults,
        () => setRerun((g) => g ? { ...g, done: g.done + 1 } : g),
        () => setRerun((g) => g ? { ...g, throttled: g.throttled + 1 } : g)
      );
      const stamp = new Date().toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const res = await fetch('/api/admin/search/offer-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${report.name} · fresh ${stamp}`,
          region: report.region,
          params: { months, stayLengths: stays, hotelIds: templateHotels.map((h) => h.id), adults, rerunOf: report.id },
          rows: freshRows,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setRerun(null);
      if (json.id) onSaved(json.id);
    } catch (e: unknown) {
      setRerunErr(messageOf(e, 'Fresh report failed'));
      setRerun(null);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button onClick={onBack} className="c-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
          <ArrowLeft size={13} /> All reports
        </button>
        {report && (
          <button
            onClick={() => { navigator.clipboard?.writeText(window.location.href); }}
            className="c-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}
            title="Copy a shareable link to this report">
            <LinkIcon size={13} /> Copy link
          </button>
        )}
        {report && (
          <button
            onClick={() => void runFreshCopy()}
            className="c-btn c-btn-primary"
            disabled={!!rerun?.running}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}
            title="Run the same hotel/month/stay setup again using current live rates">
            {rerun?.running ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            {rerun?.running ? `Running ${rerun.done}/${rerun.total}` : 'Run fresh copy'}
          </button>
        )}
      </div>
      {rerunErr && <div style={{ color: 'var(--c-danger)', fontSize: 12.5 }}>{rerunErr}</div>}

      {!report ? (
        <div style={{ color: 'var(--c-fg-muted)', fontSize: 13, padding: 12 }}>Loading report…</div>
      ) : (
        <>
          <div>
            <h1 className="c-page-title">{report.name}</h1>
            <p className="c-page-sub">{report.offerCount} offers across {report.rowCount} queries · {report.region || '—'} · saved {new Date(report.createdAt).toLocaleString('en-AU')}</p>
          </div>

          <MonthlyScoutPanel
            report={report}
            scout={scout}
            busy={scoutBusy}
            los={scoutLos}
            stayOptions={reportStays.length ? reportStays : [3, 4, 5, 7]}
            onLos={setScoutLos}
          />

          {/* Filters */}
          <div className="c-card" style={{ padding: 12, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <input className="c-input" placeholder="Filter hotel / promo…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 200 }} />
            <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Min discount
              <input className="c-input" type="number" min={0} max={90} value={minPct} onChange={(e) => setMinPct(Math.max(0, Number(e.target.value) || 0))} style={{ width: 70 }} />%
            </label>
            <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={onlyOffers} onChange={(e) => setOnlyOffers(e.target.checked)} /> Only rows with an offer
            </label>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--c-fg-muted)' }}>{rows.length} shown</span>
          </div>

          {/* Grid */}
          <div className="c-card" style={{ padding: 0, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5, letterSpacing: 0.04, borderBottom: '1px solid var(--c-line)' }}>
                  {th('Hotel', 'hotelName')}
                  {th('Check-in', 'checkIn')}
                  <th style={{ padding: '6px 8px' }}>Nights</th>
                  <th style={{ padding: '6px 8px' }}>Supplier</th>
                  <th style={{ padding: '6px 8px' }}>Promotion</th>
                  {th('Discount', 'discountPct', 'right')}
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Net</th>
                  {th('Sell', 'sellTotal', 'right')}
                  {/* The scouting column. Cheapest total is meaningless across
                      different stay lengths; per-night is what ranks hotels. */}
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Sell / night</th>
                  <th style={{ padding: '6px 8px' }}>Board</th>
                  <th style={{ padding: '6px 8px' }}>Transfer</th>
                  <th style={{ padding: '6px 8px' }}>Conditions</th>
                  <th style={{ padding: '6px 8px' }}>Package line</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} style={{ borderTop: '1px solid var(--c-line-soft)' }}>
                    <td style={{ padding: '7px 8px', fontWeight: 600 }}>
                      {r.hotelName}
                      {addresses.get(Number(r.hotelId)) && (
                        <div style={{ fontWeight: 400, fontSize: 11.5, color: 'var(--c-fg-soft)' }}>{addresses.get(Number(r.hotelId))}</div>
                      )}
                    </td>
                    <td style={{ padding: '7px 8px', fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>{new Date(r.checkIn).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'center' }}>{r.nights}</td>
                    <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', textTransform: 'capitalize' }}>{r.supplier || '—'}</td>
                    <td style={{ padding: '7px 8px', color: 'var(--c-fg-soft)' }}>{r.promoName || '—'}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: (r.discountPct ?? 0) > 0 ? 700 : 400, color: (r.discountPct ?? 0) > 0 ? 'var(--c-accent)' : 'var(--c-fg-muted)' }}>
                      {(r.discountPct ?? 0) > 0 ? `${r.discountPct}%` : '—'}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right', color: 'var(--c-fg-muted)', fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>{fmtMoneyCcy(r.netTotal, r.currency)}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 600, fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>{fmtMoneyCcy(r.sellTotal, r.currency)}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700, fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>
                      {fmtMoneyCcy(perNight(r), r.currency)}
                    </td>
                    <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{r.board || '—'}</td>
                    <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{r.transfer || '—'}</td>
                    <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', color: r.refundable ? 'var(--c-success)' : 'var(--c-fg-muted)' }}>
                      {r.refundable == null ? '—' : r.refundable ? 'Refundable' : 'Non-refundable'}
                    </td>
                    <td style={{ padding: '7px 8px', maxWidth: 380 }}>
                      {r.packageSummary ? (
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                          <div style={{ lineHeight: 1.35 }}>
                            <div style={{ fontWeight: 600 }}>
                              {r.packageSummary}
                              {r.minNightsObserved != null && (
                                <span
                                  title={r.minNightsIsFloor
                                    ? `Seen at ${r.minNightsObserved} nights, the shortest stay probed — the real minimum may be lower. Not a contractual term.`
                                    : `Not seen below ${r.minNightsObserved} nights across the stays probed. An observation, not a contractual term.`}
                                  style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: '1px 5px', borderRadius: 999, cursor: 'help',
                                           color: r.minNightsIsFloor ? 'var(--c-fg-muted)' : '#92600a',
                                           background: r.minNightsIsFloor ? 'var(--c-bg-soft)' : 'rgba(245,177,66,0.18)' }}
                                >min {r.minNightsObserved}n{r.minNightsIsFloor ? '?' : ''}</span>
                              )}
                            </div>
                            {r.packageInclusions && (
                              <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)' }}>{r.packageInclusions}</div>
                            )}
                          </div>
                          <button className="c-btn" title="Copy both lines for the collection editor"
                            style={{ padding: '2px 6px', flexShrink: 0 }}
                            onClick={() => navigator.clipboard?.writeText(
                              [r.packageSummary, r.packageInclusions].filter(Boolean).join('\n'))}>
                            <LinkIcon size={11} />
                          </button>
                        </div>
                      ) : <span style={{ color: 'var(--c-fg-muted)' }}>—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function MonthlyScoutPanel({
  report, scout, busy, los, stayOptions, onLos,
}: {
  report: Report;
  scout: MonthlyScout | null;
  busy: boolean;
  los: number;
  stayOptions: number[];
  onLos: (n: number) => void;
}) {
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of report.rows || []) if (r.hotelId && r.hotelName) m.set(String(r.hotelId), r.hotelName);
    return m;
  }, [report.rows]);

  const rows = useMemo(() => {
    const raw = Object.entries(scout?.results || {}).map(([hotelId, v]) => {
      const best = (v.months || []).find((m) => m.month === v.bestMonth) || null;
      return { hotelId, hotelName: names.get(String(hotelId)) || `Hotel #${hotelId}`, ...v, best };
    });
    return raw
      .filter((r) => r.best && r.best.fromTotal > 0)
      .sort((a, b) => (a.best?.fromTotal || Infinity) - (b.best?.fromTotal || Infinity))
      .slice(0, 12);
  }, [scout, names]);
  const addresses = useHotelAddresses(rows.map((x) => x.hotelId));

  const adLine = (r: { hotelName: string; best: MonthlyRate | null; swingPct: number | null }) => {
    if (!r.best) return '';
    const month = new Date(`${r.best.month}-15T00:00:00`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' });
    const price = fmtMoneyCcy(r.best.fromTotal, r.best.currency);
    const parts = [
      `${r.hotelName}: ${r.best.nights} nights from ${price}`,
      month,
      r.best.board,
      r.best.transfer,
      r.best.offerName,
      r.swingPct != null && r.swingPct > 0 ? `${r.swingPct}% cheaper than the priciest warmed month` : null,
    ].filter(Boolean);
    return parts.join(' · ');
  };

  return (
    <div className="c-card" style={{ padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700 }}>Cheapest future windows</div>
          <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 2 }}>
            Cached prewarm prices, ranked by best month for advertising.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {stayOptions.map((n) => (
            <button key={n} onClick={() => onLos(n)} style={pill(los === n)}>{n} nights</button>
          ))}
        </div>
      </div>

      {busy ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--c-fg-muted)', fontSize: 12, marginTop: 10 }}>
          <Loader2 size={13} className="animate-spin" /> Checking cached months…
        </div>
      ) : rows.length === 0 ? (
        <div className="c-empty" style={{ padding: '10px 0 0', fontSize: 12 }}>
          No cached monthly prices for this report yet. Warm the collection or wait for the nightly prewarm.
        </div>
      ) : (
        <div style={{ marginTop: 10, overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5, letterSpacing: 0.04, color: 'var(--c-fg-muted)' }}>
                <th style={{ padding: '6px 8px' }}>Hotel</th>
                <th style={{ padding: '6px 8px' }}>Best month</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>From</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Swing</th>
                <th style={{ padding: '6px 8px' }}>Supplier / inclusions</th>
                <th style={{ padding: '6px 8px' }}></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.hotelId} style={{ borderTop: '1px solid var(--c-line-soft)' }}>
                  <td style={{ padding: '7px 8px', fontWeight: 600 }}>
                    {r.hotelName}
                    {addresses.get(Number(r.hotelId)) && (
                      <div style={{ fontWeight: 400, fontSize: 11.5, color: 'var(--c-fg-soft)' }}>{addresses.get(Number(r.hotelId))}</div>
                    )}
                  </td>
                  <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{r.best ? fmtMonth(r.best.month) : '—'}</td>
                  <td style={{ padding: '7px 8px', textAlign: 'right', fontFamily: 'var(--c-mono)', fontWeight: 700 }}>
                    {r.best ? fmtMoneyCcy(r.best.fromTotal, r.best.currency) : '—'}
                  </td>
                  <td style={{ padding: '7px 8px', textAlign: 'right', color: (r.swingPct || 0) > 0 ? 'var(--c-accent)' : 'var(--c-fg-muted)', fontWeight: 700 }}>
                    {r.swingPct != null && r.swingPct > 0 ? `${r.swingPct}%` : '—'}
                  </td>
                  <td style={{ padding: '7px 8px', color: 'var(--c-fg-soft)' }}>
                    {[r.best?.supplier, r.best?.board, r.best?.transfer, r.best?.offerName].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                    <button className="c-btn" title="Copy advertising line" onClick={() => navigator.clipboard?.writeText(adLine(r))}>
                      <LinkIcon size={11} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function fmtMonth(month: string) {
  return new Date(`${month}-15T00:00:00`).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
}

/** Per-night is what makes hotels comparable; a total conflates price with length. */
function perNight(r: Row): number | null {
  const total = r.sellTotal;
  if (!total || !r.nights) return null;
  return Math.round(total / r.nights);
}

function pill(active: boolean): React.CSSProperties {
  return {
    fontSize: 12, fontWeight: 600, padding: '4px 11px', borderRadius: 999, cursor: 'pointer',
    border: active ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
    background: active ? 'rgba(155,123,51,0.08)' : 'var(--c-bg)',
    color: active ? 'var(--c-accent)' : 'var(--c-fg)',
  };
}
const linkBtn: React.CSSProperties = {
  background: 'none', border: 'none', cursor: 'pointer', padding: 0,
  fontSize: 11.5, fontWeight: 600, color: 'var(--c-accent)',
};
