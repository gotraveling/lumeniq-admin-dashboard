'use client';

/**
 * Amadeus activity: every pricing and availability result consultants get in
 * Amadeus, saved by the Chrome plugin on their computers.
 * Data: /api/admin/amadeus/* (amadeus-collector service).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

type View = 'pricing' | 'availability' | 'records' | 'computers';
type Row = Record<string, any>;

const TABS: Array<{ key: View; label: string }> = [
  { key: 'pricing', label: 'Pricing' },
  { key: 'availability', label: 'Availability' },
  { key: 'records', label: 'Everything' },
  { key: 'computers', label: 'Computers' },
];

const when = (r: Row) => new Date(r.at).toLocaleString('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const day = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const money = (c?: string, v?: string | number | null) => (v == null ? '' : `${c || ''} ${Number(v).toLocaleString('en-AU', { minimumFractionDigits: 2 })}`.trim());
const KIND: Record<string, string> = { screen: 'Screen text', fetch: 'Page data', xhr: 'Page data', ws: 'Page data' };

type Col = { label: string; get: (r: Row) => string | number; num?: boolean };
const COLS: Record<View, Col[]> = {
  pricing: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'Route', get: r => r.route },
    { label: 'Departs', get: r => day(r.depart) }, { label: 'Classes', get: r => r.classes }, { label: 'Fare basis', get: r => r.fare_basis },
    { label: 'Fare', get: r => money(r.base_currency, r.base), num: true }, { label: 'Total', get: r => money(r.currency, r.total), num: true },
    { label: 'Ticket by', get: r => day(r.ticket_by) },
  ],
  availability: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'Departs', get: r => day(r.depart) },
    { label: 'Flight', get: r => r.flight }, { label: 'Route', get: r => [r.origin, r.destination].filter(Boolean).join('-') },
    { label: 'Leaves', get: r => r.dep_time || '' }, { label: 'Seats by class', get: r => Object.entries(r.seats || {}).map(x => x.join('')).join(' ') },
  ],
  records: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'From', get: r => KIND[r.kind] || r.kind },
    { label: 'Page', get: r => r.url }, { label: 'Sent', get: r => r.request }, { label: 'Characters', get: r => Number(r.size || 0).toLocaleString('en-AU'), num: true },
  ],
  computers: [
    { label: 'Computer', get: r => r.computer }, { label: 'Last seen', get: when }, { label: 'Pricing', get: r => r.pricing, num: true },
    { label: 'Availability', get: r => r.availability, num: true }, { label: 'All records', get: r => r.records, num: true },
  ],
};

// Long text may break over lines; dates, fares and codes stay on one line.
const WRAPS = new Set(['Route', 'Seats by class', 'Page', 'Sent']);

export default function AmadeusActivityPage() {
  const [view, setView] = useState<View>('pricing');
  const [computer, setComputer] = useState('');
  const [computers, setComputers] = useState<Row[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [raw, setRaw] = useState<Row | null>(null);
  const latest = useRef('');

  const get = useCallback(async (path: string) => {
    const r = await fetch(`/api/admin/amadeus/${path}`, { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || 'Could not load');
    return j;
  }, []);

  const load = useCallback(async () => {
    const mine = `${view}|${computer}`;
    latest.current = mine;
    try {
      const [list, pcs] = await Promise.all([
        get(`${view}?computer=${encodeURIComponent(view === 'computers' ? '' : computer)}`),
        get('computers'),
      ]);
      if (latest.current !== mine) return;
      setRows(list); setComputers(pcs); setErr(null);
    } catch (e: any) { if (latest.current === mine) setErr(e.message); }
  }, [view, computer, get]);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 10_000);
    return () => clearInterval(t);
  }, [load]);

  const post = async (path: string, body?: object) => {
    const r = await fetch(`/api/admin/amadeus/${path}`, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || 'That did not work');
    return j;
  };
  const rename = async (id: string, was: string, name: string) => {
    if (!name.trim() || name.trim() === was) return;
    try { await post('rename', { id, name }); await load(); } catch (e: any) { setErr(e.message); }
  };
  const again = async () => {
    setMsg('Processing…');
    try { const j = await post('reprocess'); setMsg(`${j.records} records processed`); await load(); }
    catch (e: any) { setMsg(null); setErr(e.message); }
  };
  const open = async (r: Row) => {
    if (!r.record_id) return;
    try { setRaw(await get(`record?id=${encodeURIComponent(r.record_id)}`)); } catch (e: any) { setErr(e.message); }
  };

  const cols = COLS[view];
  return (
    <div style={{ padding: 24, maxWidth: 1500 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Amadeus activity</h1>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {msg && <span style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>{msg}</span>}
          {view !== 'computers' && (
            <select className="c-select" style={{ width: 'auto' }} aria-label="Computer" value={computer} onChange={e => { setRows(null); setComputer(e.target.value); }}>
              <option value="">All computers</option>
              {computers.map(c => <option key={c.id} value={c.id}>{c.computer}</option>)}
            </select>
          )}
          <button className="c-btn" onClick={again} title="Read all the saved results again, after we improve how they are read">Process again</button>
        </div>
      </div>
      <div style={{ fontSize: 13, color: 'var(--c-fg-muted)', marginTop: 2 }}>
        What consultants price and search in Amadeus, saved by the Chrome plugin. Newest 300, refreshed every 10 seconds. Click a row for the full result.
      </div>

      <div className="c-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.key} role="tab" aria-selected={view === t.key} className={`c-tab${view === t.key ? ' is-active' : ''}`}
            style={{ background: 'none', borderTop: 0, borderLeft: 0, borderRight: 0, font: 'inherit', cursor: 'pointer' }}
            onClick={() => { if (t.key !== view) { setRows(null); setView(t.key); } }}>{t.label}</button>
        ))}
      </div>

      {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
      {!rows && !err && <div style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>Loading…</div>}
      {rows && rows.length === 0 && <div style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>Nothing yet.</div>}
      {rows && rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="c-table">
            <thead><tr>{cols.map(c => <th key={c.label} className={c.num ? 'num' : undefined}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id || `${r.record_id}|${i}`} onClick={view === 'computers' ? undefined : () => open(r)} style={{ cursor: view === 'computers' ? undefined : 'pointer' }}>
                  {cols.map(c => (
                    <td key={c.label} className={c.num ? 'num' : undefined} style={WRAPS.has(c.label) ? { maxWidth: 420, overflowWrap: 'anywhere' } : { whiteSpace: 'nowrap' }}>
                      {view === 'computers' && c.label === 'Computer'
                        ? <input key={r.computer} className="c-input" aria-label="Computer name" defaultValue={r.computer} maxLength={80}
                            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => rename(r.id, r.computer, e.target.value)} />
                        : c.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {raw && (
        <div role="dialog" aria-modal="true" aria-label="Full result" onClick={() => setRaw(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'grid', placeItems: 'center', zIndex: 100 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--c-bg)', borderRadius: 8, padding: 20, width: 'min(1000px, 92vw)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <strong>{when(raw)}</strong><button className="c-btn" autoFocus onClick={() => setRaw(null)}>Close</button>
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12, maxHeight: '68vh', overflow: 'auto', margin: 0 }}>
              {raw.request ? `SENT\n${raw.request}\n\n` : ''}{`RESULT\n${String(raw.response || '').replaceAll('\\n', '\n')}`}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
