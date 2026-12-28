'use client';

/**
 * Amadeus activity: every pricing and availability result consultants get in
 * Amadeus, saved by the Chrome plugin on their computers.
 * Data: /api/admin/amadeus/* (amadeus-collector service).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

type View = 'pricing' | 'itineraries' | 'fares' | 'availability' | 'records' | 'noise' | 'computers';
type Row = Record<string, any>;

const TABS: Array<{ key: View; label: string; count?: string }> = [
  { key: 'pricing', label: 'Pricing', count: 'pricing' },
  { key: 'itineraries', label: 'Itineraries', count: 'itineraries' },
  { key: 'fares', label: 'Fare lists', count: 'fares' },
  { key: 'availability', label: 'Availability', count: 'availability' },
  { key: 'records', label: 'All Amadeus pages', count: 'useful' },
  { key: 'computers', label: 'Computers' },
];

const when = (r: Row) => new Date(r.at).toLocaleString('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const day = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const money = (c?: string, v?: string | number | null) => (v == null ? '' : `${c || ''} ${Number(v).toLocaleString('en-AU', { minimumFractionDigits: 2 })}`.trim());
const KIND: Record<string, string> = { screen: 'Screen text', fetch: 'Page data', xhr: 'Page data', ws: 'Page data' };

const n = (v: unknown) => Number(v || 0);
const count = (v: unknown) => n(v).toLocaleString('en-AU');
/** One line per flight: "VA8004 · D · SYD-SFO · 19 May 2027 10:10". */
const flights = (r: Row) => (r.segments || []).map((f: Row) =>
  [f.flight, f.class, [f.from, f.to].filter(Boolean).join('-'), [day(f.date), String(f.dep || '').replace(/^(\d{2})(\d{2})$/, '$1:$2')].filter(Boolean).join(' ')].filter(Boolean).join(' · ')).join('\n');
/** Is this computer really sending pricing, or only connected? */
const status = (c: Row): { ok: boolean; label: string; text: string } => {
  const old = c.version ? '' : ' It has the first version of the plugin, which misses the booking screen. Install the new one.';
  if (n(c.pricing)) return { ok: true, label: 'Recording pricing', text: `Last price ${when({ at: c.last_price })}.` };
  if (n(c.useful) || n(c.availability)) return { ok: false, label: 'No pricing yet', text: `Amadeus pages are coming in, last at ${when({ at: c.last_useful || c.at })}, with no pricing in them.${old}` };
  if (n(c.noise)) return { ok: false, label: 'Not recording pricing', text: `Only Amadeus's help chat and ads are coming in (${count(c.noise)} records).${old}` };
  return { ok: false, label: 'Nothing yet', text: 'The plugin is installed. Nothing from Amadeus so far.' };
};
const skipped = (c: Row) => (c.pages || []).filter((p: Row) => String(p.note).startsWith('skipped')).map((p: Row) => `${p.url} (${String(p.note).replace('skipped: ', '')})`).join('\n');

type Col = { label: string; get: (r: Row) => string | number; num?: boolean };
const RAW: Col[] = [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'From', get: r => KIND[r.kind] || r.kind },
    { label: 'Page', get: r => r.url }, { label: 'Sent', get: r => r.request }, { label: 'Characters', get: r => Number(r.size || 0).toLocaleString('en-AU'), num: true },
  ];
const COLS: Record<View, Col[]> = {
  pricing: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'Type', get: r => r.what || 'Quote' }, { label: 'Route', get: r => r.route },
    { label: 'Flights', get: flights }, { label: 'Fare basis', get: r => r.fare_basis },
    { label: 'Fare', get: r => money(r.base_currency, r.base), num: true }, { label: 'Total', get: r => money(r.currency, r.total) || 'Not shown', num: true },
    { label: 'Ticket by', get: r => day(r.ticket_by) },
  ],
  itineraries: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'Route', get: r => r.route }, { label: 'Flights', get: flights },
  ],
  fares: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'Route', get: r => `${r.origin}-${r.destination}` }, { label: 'Travel date', get: r => day(r.depart) },
    { label: 'Airline', get: r => r.airline || '' }, { label: 'Fare basis', get: r => r.fare_basis }, { label: 'Class', get: r => r.class || '' },
    { label: 'One way', get: r => money(r.currency, r.one_way), num: true }, { label: 'Return', get: r => money(r.currency, r.return), num: true },
    { label: 'Refund', get: r => (r.non_refundable ? 'Non-refundable' : 'See rules') },
  ],
  availability: [
    { label: 'Time', get: when }, { label: 'Computer', get: r => r.computer }, { label: 'Departs', get: r => day(r.depart) },
    { label: 'Flight', get: r => r.flight }, { label: 'Route', get: r => [r.origin, r.destination].filter(Boolean).join('-') },
    { label: 'Leaves', get: r => r.dep_time || '' }, { label: 'Seats by class', get: r => Object.entries(r.seats || {}).map(x => x.join('')).join(' ') },
  ],
  records: RAW,
  noise: RAW,
  computers: [
    { label: 'Computer', get: r => r.computer }, { label: 'Status', get: r => status(r).label }, { label: 'Last seen', get: when }, { label: 'Plugin', get: r => r.version || 'First version' },
    { label: 'Pricing', get: r => count(r.pricing), num: true },
    { label: 'Availability', get: r => count(r.availability), num: true }, { label: 'Amadeus pages', get: r => count(r.useful), num: true },
    { label: 'Help chat and ads', get: r => count(r.noise), num: true }, { label: 'Pages skipped', get: skipped },
  ],
};

// Long text may break over lines; dates, fares and codes stay on one line.
const WRAPS = new Set(['Route', 'Seats by class', 'Page', 'Sent', 'Pages skipped']);
const EMPTY: Record<View, string> = {
  pricing: 'No pricing recorded yet.', itineraries: 'No itineraries recorded yet.', fares: 'No fare lists recorded yet.', availability: 'No availability recorded yet.', noise: 'No help chat or ads.', computers: 'No computers yet.',
  records: 'No Amadeus booking pages recorded yet.',
};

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
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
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
  const tab = view === 'noise' ? 'records' : view;
  const shown = computers.filter(c => !computer || c.id === computer);
  const total = (k: string) => shown.reduce((a, c) => a + n(c[k]), 0);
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
        What consultants price and search in Amadeus, saved by the Chrome plugin. Newest 300, refreshed every 30 seconds. Click a row for the full result.
      </div>

      {computers.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0, border: '1px solid var(--c-line)', borderRadius: 8 }}>
          {shown.map((c, i) => {
            const s = status(c);
            return (
              <li key={c.id} style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap', padding: '10px 14px', fontSize: 13, borderTop: i ? '1px solid var(--c-line)' : undefined }}>
                <strong>{c.computer}</strong>
                <span className={`c-pill ${s.ok ? 'c-pill-success' : 'c-pill-warn'}`}>{s.label}</span>
                <span style={{ flex: '1 1 320px' }}>{s.text}</span>
                <span style={{ color: 'var(--c-fg-muted)' }}>Last seen {when(c)}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="c-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`c-tab${tab === t.key ? ' is-active' : ''}`}
            style={{ background: 'none', borderTop: 0, borderLeft: 0, borderRight: 0, font: 'inherit', cursor: 'pointer' }}
            onClick={() => { if (t.key !== view) { setRows(null); setView(t.key); } }}>{t.label}{t.count && computers.length ? ` (${count(total(t.count))})` : ''}</button>
        ))}
      </div>

      {tab === 'records' && (
        <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
          <input type="checkbox" checked={view === 'noise'} onChange={e => { setRows(null); setView(e.target.checked ? 'noise' : 'records'); }} />
          Show help chat and ads instead ({count(total('noise'))})
        </label>
      )}

      {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
      {!rows && !err && <div style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>Loading…</div>}
      {rows && rows.length === 0 && <div style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>{EMPTY[view]}</div>}
      {rows && rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="c-table">
            <thead><tr>{cols.map(c => <th key={c.label} className={c.num ? 'num' : undefined}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id || `${r.record_id}|${i}`} onClick={view === 'computers' ? undefined : () => open(r)} style={{ cursor: view === 'computers' ? undefined : 'pointer' }}>
                  {cols.map(c => (
                    <td key={c.label} className={c.num ? 'num' : undefined} style={WRAPS.has(c.label) ? { minWidth: 190, maxWidth: 420, overflowWrap: 'anywhere', whiteSpace: 'pre-line' } : { whiteSpace: c.label === 'Flights' ? 'pre' : 'nowrap' }}>
                      {view === 'computers' && c.label === 'Computer'
                        ? <input key={r.computer} className="c-input" style={{ minWidth: 170 }} aria-label="Computer name" defaultValue={r.computer} maxLength={80}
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
