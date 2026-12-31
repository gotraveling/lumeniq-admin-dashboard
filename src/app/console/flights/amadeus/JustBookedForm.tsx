'use client';

import { useState } from 'react';
import { airlineName, justBookedFrom, money, SITE_CABINS, type JustBooked, type Row } from '@/lib/amadeusView';

type Sent = { route: string; review: string; already: '' | 'waiting' | 'website'; price: number; link: string };
const muted = { color: 'var(--c-fg-muted)', fontSize: 13 } as const;

/** Sends one Amadeus trip to the website's Just Booked review. The product link is chosen and posted there. */
export default function JustBookedForm({ row, onClose }: { row: Row; onClose: () => void }) {
  const [f, setF] = useState<JustBooked>(() => justBookedFrom(row)!);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const set = (x: Partial<JustBooked>) => setF(was => ({ ...was, ...x }));

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await fetch('/api/admin/amadeus/just-booked', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, price: Number(f.price) }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || j.error || 'That did not work');
      setSent(j);
    } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work'); }
    setBusy(false);
  };
  const field = (label: string, input: React.ReactNode) => <label style={{ display: 'block', fontSize: 13, fontWeight: 500 }}>{label}<div style={{ marginTop: 4 }}>{input}</div></label>;
  const full = { width: '100%' } as const;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="jb-title" onClick={() => !busy && onClose()} onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'grid', placeItems: 'center', zIndex: 100, padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--c-bg)', borderRadius: 8, padding: 20, width: 'min(460px, 100%)', maxHeight: '90vh', overflow: 'auto' }}>
        <h2 id="jb-title" style={{ fontSize: 17, fontWeight: 600, margin: '0 0 4px' }}>Just Booked</h2>
        <div style={{ fontSize: 14 }}><strong>{f.stops.join(' – ')}</strong> · {airlineName(row.info.airline)}</div>
        {sent ? (
          <>
            <p style={{ fontSize: 14, margin: '14px 0 4px' }}>
              {sent.already === 'website' ? `${sent.route} is already on the website at $${sent.price.toLocaleString('en-AU')}.`
                : sent.already ? `${sent.route} is already waiting for review at $${sent.price.toLocaleString('en-AU')}. Change it there.`
                : `${sent.route} is waiting for review.`}
            </p>
            <p style={{ ...muted, margin: 0 }}>{sent.link ? `Product page: ${sent.link}` : 'No product page matched. Add the link in the review.'}</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
              <a className="c-btn c-btn-primary" href={sent.review} target="_blank" rel="noopener noreferrer" autoFocus>Open Just Booked review</a>
              <button className="c-btn" onClick={onClose}>Close</button>
            </div>
          </>
        ) : (
          <form onSubmit={send}>
            <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
              {field('Our price per person (AUD)', <input className="c-input" style={full} type="number" inputMode="numeric" min={500} step="any" required autoFocus value={f.price} onChange={e => set({ price: e.target.value })} />)}
              <div style={{ ...muted, marginTop: -6 }}>Amadeus showed {money(row.currency, row.total)}. Enter what the client pays, this goes on the website.</div>
              {field('Cabin', <select className="c-select" style={full} required value={f.cabin} onChange={e => set({ cabin: e.target.value })}><option value="">Choose</option>{SITE_CABINS.map(c => <option key={c}>{c}</option>)}</select>)}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {field('Departs', <input className="c-input" style={full} type="month" required value={f.depart} onChange={e => set({ depart: e.target.value })} />)}
                {field('Returns', <input className="c-input" style={full} type="month" min={f.depart} value={f.back} onChange={e => set({ back: e.target.value })} />)}
              </div>
              <label style={{ fontSize: 13 }}><input type="checkbox" checked={f.rtw} onChange={e => set({ rtw: e.target.checked })} /> Round the World</label>
              <label style={{ fontSize: 13 }}><input type="checkbox" checked={f.private} onChange={e => set({ private: e.target.checked })} /> Private fare</label>
            </div>
            {err && <div className="c-error" role="alert" style={{ marginTop: 12 }}>{err}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
              <button className="c-btn c-btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send to review'}</button>
              <button type="button" className="c-btn" disabled={busy} onClick={onClose}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
