'use client';

/**
 * Rate checks: prices consultants found on Amadeus, Booking.com, Expedia or the
 * hotel's own site, logged from the hotel drawer on B2B Search, next to what we
 * charged for the same stay at that moment.
 * Data: GET /api/admin/outside-rates (booking-engine outside_rate_log).
 */

import { useCallback, useEffect, useState } from 'react';

type Row = {
  id: number; logged_at: string; logged_by: string | null;
  hotel_id: number; hotel_name: string | null; city: string | null; country: string | null;
  check_in: string; check_out: string; nights: number | null;
  source: string; source_label: string; room_name: string | null; board: string | null; refundable: boolean | null;
  price_total: number; currency: string; price_aud: number | null; fx_note: string | null;
  our_net_aud: number | null; our_sell_aud: number | null; our_supplier: string | null;
  gap_aud: number | null; gap_pct: number | null;
  verdict: 'we_cheaper' | 'they_cheaper' | 'same' | 'no_compare';
  note: string | null;
};
type Summary = {
  checks: number; comparable: number; they_cheaper: number; we_cheaper: number; same: number;
  they_cheaper_pct: number | null; avg_gap_pct: number | null; avg_gap_aud: number | null;
  avg_gap_when_they_cheaper_pct: number | null;
  worst_hotels: { hotel_id: number; hotel_name: string | null; checks: number; they_cheaper: number; avg_gap_pct: number | null }[];
};
type Filters = { sources: { key: string; label: string }[]; consultants: string[]; destinations: string[]; hotels: string[] };

const BOARD: Record<string, string> = { nomeal: 'Room only', breakfast: 'Breakfast', halfboard: 'Half board', fullboard: 'Full board', allinclusive: 'All inclusive' };
const NUM = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;
const MUTED = { fontSize: 12, color: 'var(--c-fg-muted)' } as const;
const aud = (v: number | null | undefined) => (v == null ? '—' : `$${Math.round(v).toLocaleString('en-AU')}`);
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
const logged = (ts: string) => new Date(ts).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' });
const who = (e: string | null) => (e ? e.split('@')[0] : '—');

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div style={{ border: '1px solid var(--c-line)', borderRadius: 10, padding: '12px 14px', background: 'var(--c-bg)' }}>
      <div style={MUTED}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {note && <div style={{ ...MUTED, marginTop: 2 }}>{note}</div>}
    </div>
  );
}

function verdictText(r: Row) {
  if (r.verdict === 'they_cheaper') return { text: "They're cheaper", color: 'var(--c-danger, #c33)' };
  if (r.verdict === 'we_cheaper') return { text: "We're cheaper", color: 'var(--c-success, #2e7d32)' };
  if (r.verdict === 'same') return { text: 'Same price', color: 'var(--c-fg-soft)' };
  return { text: 'Cannot compare', color: 'var(--c-fg-muted)' };
}

export default function RateChecksPage() {
  const [source, setSource] = useState('');
  const [hotel, setHotel] = useState('');
  const [destination, setDestination] = useState('');
  const [consultant, setConsultant] = useState('');
  const [days, setDays] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filters, setFilters] = useState<Filters | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/admin/outside-rates?view=filters', { cache: 'no-store' });
        const j = await r.json();
        if (r.ok && j.success) setFilters(j.data);
      } catch { /* filter lists are a convenience */ }
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const qs = new URLSearchParams();
      if (source) qs.set('source', source);
      if (hotel) qs.set('hotel', hotel);
      if (destination) qs.set('destination', destination);
      if (consultant) qs.set('consultant', consultant);
      if (days) qs.set('days', days);
      const r = await fetch(`/api/admin/outside-rates?${qs}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || j.message || 'Could not load');
      setRows(j.data.rows); setSummary(j.data.summary);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, [source, hotel, destination, consultant, days]);
  useEffect(() => { void load(); }, [load]);

  const sel = { fontSize: 13, padding: '6px 8px', minWidth: 150 } as const;
  const th = { padding: '6px 8px', fontSize: 11.5, fontWeight: 600, color: 'var(--c-fg-muted)', textAlign: 'left', whiteSpace: 'nowrap' } as const;
  const td = { padding: '7px 8px', borderTop: '1px solid var(--c-line)', verticalAlign: 'top', fontSize: 13 } as const;

  return (
    <div style={{ padding: 24, maxWidth: 1400 }}>
      <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>Rate checks</h1>
      <div style={{ ...MUTED, fontSize: 13, marginTop: 4, maxWidth: 860 }}>
        Prices found on Amadeus and other sites, set against what we charged for the same stay on the day they were logged.
        Log one from a hotel on B2B Search (Manage, then Rate comparison). Prices in another currency are turned into AUD
        with our exchange rate on the day, which includes our currency buffer; hover a price to see the rate used.
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16, alignItems: 'center' }}>
        <select className="c-input" style={sel} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sites</option>
          {(filters?.sources || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select className="c-input" style={sel} value={hotel} onChange={(e) => setHotel(e.target.value)}>
          <option value="">All hotels</option>
          {(filters?.hotels || []).map((h) => <option key={h} value={h}>{h}</option>)}
        </select>
        <select className="c-input" style={sel} value={destination} onChange={(e) => setDestination(e.target.value)}>
          <option value="">All places</option>
          {(filters?.destinations || []).map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select className="c-input" style={sel} value={consultant} onChange={(e) => setConsultant(e.target.value)}>
          <option value="">Everyone</option>
          {(filters?.consultants || []).map((c) => <option key={c} value={c}>{who(c)}</option>)}
        </select>
        <select className="c-input" style={sel} value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="">Any time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
        {loading && <span style={MUTED}>Loading…</span>}
      </div>

      {err && <div style={{ color: 'var(--c-danger, #c33)', marginTop: 12, fontSize: 13 }}>{err}</div>}

      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 16 }}>
          <Tile label="Checks" value={summary.checks.toLocaleString('en-AU')}
            note={summary.comparable < summary.checks ? `${summary.comparable} with both prices` : undefined} />
          <Tile label="They were cheaper" value={summary.they_cheaper_pct == null ? '—' : `${Math.round(summary.they_cheaper_pct)}%`}
            note={`${summary.they_cheaper} of ${summary.comparable} checks`} />
          <Tile label="Average difference" value={summary.avg_gap_pct == null ? '—' : `${summary.avg_gap_pct > 0 ? '+' : ''}${summary.avg_gap_pct.toFixed(1)}%`}
            note={summary.avg_gap_aud == null ? undefined
              : summary.avg_gap_aud >= 0 ? `theirs ${aud(summary.avg_gap_aud)} above ours on average` : `theirs ${aud(-summary.avg_gap_aud)} below ours on average`} />
          <Tile label="When they were cheaper" value={summary.avg_gap_when_they_cheaper_pct == null ? '—' : `${Math.abs(summary.avg_gap_when_they_cheaper_pct).toFixed(1)}% below us`}
            note="average across those checks" />
        </div>
      )}

      {summary && summary.worst_hotels.length > 0 && (
        <section style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 6px' }}>Hotels where others beat us most</h2>
          <table style={{ borderCollapse: 'collapse', minWidth: 520 }}>
            <thead><tr><th style={th}>Hotel</th><th style={{ ...th, textAlign: 'right' }}>Times cheaper</th><th style={{ ...th, textAlign: 'right' }}>Checks</th><th style={{ ...th, textAlign: 'right' }}>Average, when cheaper</th></tr></thead>
            <tbody>
              {summary.worst_hotels.map((h) => (
                <tr key={h.hotel_id}>
                  <td style={td}><a href="#" onClick={(e) => { e.preventDefault(); setHotel(h.hotel_name || ''); }} style={{ color: 'inherit' }}>{h.hotel_name || `Hotel ${h.hotel_id}`}</a></td>
                  <td style={{ ...td, ...NUM }}>{h.they_cheaper}</td>
                  <td style={{ ...td, ...NUM }}>{h.checks}</td>
                  <td style={{ ...td, ...NUM }}>{h.avg_gap_pct == null ? '—' : `${Math.abs(h.avg_gap_pct).toFixed(1)}% below us`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section style={{ marginTop: 20 }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 6px' }}>All checks, newest first</h2>
        {!loading && !rows.length ? (
          <div style={MUTED}>No rates logged yet{source || hotel || destination || consultant || days ? ' for these filters' : ''}.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={th}>Logged</th><th style={th}>By</th><th style={th}>Hotel</th><th style={th}>Stay</th>
                  <th style={th}>Where</th><th style={th}>Their room</th>
                  <th style={{ ...th, textAlign: 'right' }}>Their price (AUD)</th>
                  <th style={{ ...th, textAlign: 'right' }}>Our net</th>
                  <th style={{ ...th, textAlign: 'right' }}>Client pays with us</th>
                  <th style={{ ...th, textAlign: 'right' }}>Difference</th>
                  <th style={th}>Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const v = verdictText(r);
                  return (
                    <tr key={r.id}>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{logged(r.logged_at)}</td>
                      <td style={td}>{who(r.logged_by)}</td>
                      <td style={td}>
                        {r.hotel_name || `Hotel ${r.hotel_id}`}
                        <div style={MUTED}>{[r.city, r.country].filter(Boolean).join(', ')}</div>
                      </td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{day(r.check_in)} to {day(r.check_out)}<div style={MUTED}>{r.nights} night{r.nights === 1 ? '' : 's'}</div></td>
                      <td style={td}>{r.source_label}</td>
                      <td style={td}>
                        {r.room_name || '—'}
                        <div style={MUTED}>{[r.board ? BOARD[r.board] || r.board : null, r.refundable === true ? 'refundable' : r.refundable === false ? 'non-refundable' : null].filter(Boolean).join(' · ')}</div>
                        {r.note && <div style={{ ...MUTED, whiteSpace: 'pre-line' }}>{r.note}</div>}
                      </td>
                      <td style={{ ...td, ...NUM }} title={r.fx_note || undefined}>
                        {aud(r.price_aud)}
                        {r.currency !== 'AUD' && <div style={MUTED}>{r.currency} {Math.round(r.price_total).toLocaleString('en-AU')}</div>}
                        {r.currency !== 'AUD' && r.fx_note && <div style={{ ...MUTED, fontSize: 11, whiteSpace: 'normal', maxWidth: 200, marginLeft: 'auto' }}>{r.fx_note}</div>}
                      </td>
                      <td style={{ ...td, ...NUM }}>{aud(r.our_net_aud)}</td>
                      <td style={{ ...td, ...NUM }}>
                        {aud(r.our_sell_aud)}
                        {r.our_supplier && <div style={{ ...MUTED, textTransform: 'capitalize' }}>{r.our_supplier}</div>}
                      </td>
                      <td style={{ ...td, ...NUM }}>
                        {r.gap_aud == null ? '—' : `${r.gap_aud > 0 ? '+' : r.gap_aud < 0 ? '−' : ''}${aud(Math.abs(r.gap_aud))}`}
                        {r.gap_pct != null && <div style={MUTED}>{r.gap_pct > 0 ? '+' : r.gap_pct < 0 ? '−' : ''}{Math.abs(r.gap_pct).toFixed(1)}%</div>}
                      </td>
                      <td style={{ ...td, color: v.color, fontWeight: 600, whiteSpace: 'nowrap' }}>{v.text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ ...MUTED, marginTop: 6 }}>Difference is their price minus what the client pays with us. A plus means we are cheaper.</div>
          </div>
        )}
      </section>
    </div>
  );
}
