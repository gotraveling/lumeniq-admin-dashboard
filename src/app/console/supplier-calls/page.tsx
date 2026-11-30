'use client';

/**
 * Supplier calls: how many times we asked each supplier, and why, against the
 * bookings we made with them. Suppliers watch "searches per booking"
 * (look-to-book), so this is the number to keep an eye on.
 * Data: GET /api/admin/audit/call-counts (booking-engine supplier_call_counts).
 */

import { useCallback, useEffect, useState } from 'react';

type Purpose = 'live_search' | 'hotel_page' | 'consultant_search' | 'prewarm' | 'season_calendar' | 'card_check'
  | 'price_check' | 'booking' | 'booking_status' | 'cancel' | 'content' | 'other';
type Row = {
  day?: string; supplier: string; calls: Record<Purpose, number>; totalCalls: number; errors: number;
  searches: number; bookings: number; searchesPerBooking: number | null;
};
type Data = { days: number; since: string; purposes: Purpose[]; searchPurposes: Purpose[]; totals: Row[]; daily: Row[] };

const SUPPLIER: Record<string, string> = { ratehawk: 'RateHawk', hummingbird: 'Hummingbird', hotelbeds: 'Hotelbeds (test)' };
const sup = (s: string) => SUPPLIER[s] || s;

const LABEL: Record<Purpose, { label: string; note: string }> = {
  live_search:       { label: 'Website search', note: 'Customers browsing lists and collection cards.' },
  hotel_page:        { label: 'Website hotel page', note: 'Customers opening a hotel page for dates.' },
  consultant_search: { label: 'Console search', note: 'Consultants searching in the console.' },
  prewarm:           { label: 'Price refresh', note: 'The 6-hourly job that saves card prices.' },
  season_calendar:   { label: 'Season calendar', note: 'The year-ahead weekly price sampler.' },
  card_check:        { label: 'Card vs page check', note: 'Opening hotel pages to compare with cards.' },
  price_check:       { label: 'Price check', note: 'Re-checking a chosen rate before booking.' },
  booking:           { label: 'Booking', note: 'Making the booking.' },
  booking_status:    { label: 'Booking status', note: 'Reading back booking status and references.' },
  cancel:            { label: 'Cancel', note: 'Cancelling a booking.' },
  content:           { label: 'Hotel content', note: 'Hotel descriptions and photos.' },
  other:             { label: 'Other', note: 'Rebook watch, rate sheets and anything else.' },
};

const NUM = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } as const;
const TH = { verticalAlign: 'bottom', whiteSpace: 'normal' } as const;
const n = (v: number) => v.toLocaleString('en-AU');
const ratio = (r: Row) => (r.searchesPerBooking != null ? n(r.searchesPerBooking) : r.searches ? 'No bookings' : '—');
const dayLabel = (d?: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

export default function SupplierCallsPage() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/admin/audit/call-counts?days=${days}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.message || j.error || 'Could not load');
      setData(j.data);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  // Only the purposes that have any calls in this period get a column.
  const cols = data ? data.purposes.filter(p => data.totals.some(t => (t.calls[p] || 0) > 0)) : [];

  const table = (rows: Row[], withDay: boolean) => (
    <div style={{ overflowX: 'auto' }}>
      <table className="c-table">
        <thead>
          <tr>
            {withDay && <th style={TH}>Day</th>}
            <th style={TH}>Supplier</th>
            {cols.map(p => <th key={p} style={{ ...TH, ...NUM }} title={LABEL[p]?.note}>{LABEL[p]?.label || p}</th>)}
            <th style={{ ...TH, ...NUM }}>All calls</th>
            <th style={{ ...TH, ...NUM }} title="Calls the supplier answered with an error">Errors</th>
            <th style={{ ...TH, ...NUM }}>Searches</th>
            <th style={{ ...TH, ...NUM }}>Bookings</th>
            <th style={{ ...TH, ...NUM }}>Searches per booking</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={`${r.day || 'all'}|${r.supplier}`}>
              {withDay && <td>{dayLabel(r.day)}</td>}
              <td>{sup(r.supplier)}</td>
              {cols.map(p => <td key={p} style={NUM}>{r.calls[p] ? n(r.calls[p]) : ''}</td>)}
              <td style={NUM}>{n(r.totalCalls)}</td>
              <td style={{ ...NUM, color: r.errors ? 'var(--c-danger, #a51919)' : undefined }}>{r.errors ? n(r.errors) : ''}</td>
              <td style={NUM}>{n(r.searches)}</td>
              <td style={NUM}>{r.bookings ? n(r.bookings) : ''}</td>
              <td style={{ ...NUM, fontWeight: 600 }}>{ratio(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div style={{ padding: 24, maxWidth: 1400 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Supplier calls</h1>
        <label style={{ fontSize: 13 }}>
          Last{' '}
          <select className="c-input" style={{ width: 'auto' }} value={days} onChange={e => setDays(Number(e.target.value))}>
            {[7, 30].map(d => <option key={d} value={d}>{d} days</option>)}
          </select>
        </label>
      </div>
      <div style={{ fontSize: 13, color: 'var(--c-fg-muted)', marginTop: 2, maxWidth: 860 }}>
        Every time we ask a supplier for prices, rooms or a booking, and why. Suppliers watch how many searches we
        make for each booking, so “Searches per booking” is the number to watch. Searches count the website,
        the console and our own background jobs. Days run on Sydney time; counting started 29 Nov 2026.
      </div>

      {err && <div className="c-error" style={{ marginTop: 12 }}>{err}</div>}
      {loading && !data && <div style={{ marginTop: 16, fontSize: 13, color: 'var(--c-fg-muted)' }}>Loading…</div>}

      {data && data.totals.length === 0 && (
        <div style={{ marginTop: 16, fontSize: 13, color: 'var(--c-fg-muted)' }}>No supplier calls recorded in this period yet.</div>
      )}

      {data && data.totals.length > 0 && (
        <>
          <section style={{ marginTop: 18 }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 8px' }}>Last {data.days} days</h2>
            {table(data.totals, false)}
          </section>
          <section style={{ marginTop: 24 }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 8px' }}>By day</h2>
            {table(data.daily, true)}
          </section>
        </>
      )}
    </div>
  );
}
