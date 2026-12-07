'use client';

/**
 * Bookings held for approval.
 *
 * A booking over the limit in Settings (booking_approval_threshold_aud) is not
 * sent to the supplier. It waits here. An admin approves it (with a code
 * emailed to them; the rate is priced again and booked only if nothing moved)
 * or rejects it. Nobody can approve a booking they asked for. Consultants can
 * see the list but not act on it.
 */

import { useCallback, useEffect, useState } from 'react';

type Approval = {
  id: string; status: string; requested_by: string | null; requested_at: string;
  total_amount: string | null; currency: string | null; total_aud: string | null; threshold_aud: string | null;
  hotel_id: string; hotel_name: string | null; supplier: string | null; check_in: string | null; check_out: string | null;
  guest_name: string | null; decided_by: string | null; decided_at: string | null; decision_note: string | null;
  internal_booking_id: string | null; last_error: string | null;
  room_type_name: string | null; rate_plan: string | null; refundable: string | null; free_cancel_until: string | null;
};

const STATUSES = [
  ['pending_approval', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['failed', 'Failed'], ['all', 'All'],
] as const;

const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const fmtWhen = (d?: string | null) => (d ? new Date(d).toLocaleString('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const money = (n?: string | number | null, ccy?: string | null) =>
  n == null ? 'unknown' : `${ccy || 'AUD'} ${Number(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ApprovalsPage() {
  const [status, setStatus] = useState<string>('pending_approval');
  const [rows, setRows] = useState<Approval[]>([]);
  const [viewer, setViewer] = useState<{ email: string | null; canApprove: boolean } | null>(null);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Approve needs an emailed code: which row is asking, and what was typed.
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeMsg, setCodeMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/admin/approvals?status=${status}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.message || j.error || `HTTP ${r.status}`);
      setRows(j.data.approvals || []);
      setThreshold(j.data.thresholdAud ?? null);
      setViewer(j.viewer || null);
    } catch (e: any) {
      setErr(e.message || 'Could not load approvals');
    } finally {
      setLoading(false);
    }
  }, [status]);
  useEffect(() => { void load(); }, [load]);

  async function askCode(id: string) {
    setCodeFor(id); setCode(''); setCodeMsg('Sending a code to your email…'); setNotice(null);
    const r = await fetch('/api/admin/step-up', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'approval' }) });
    const j = await r.json().catch(() => ({}));
    setCodeMsg(r.ok && j.success ? `We emailed a 6-digit code to ${j.data?.sentTo}. It expires in 10 minutes.` : (j.message || 'Could not send the code.'));
  }

  async function act(id: string, action: 'approve' | 'reject') {
    let note = '';
    if (action === 'reject') {
      const n = window.prompt('Reason for rejecting (the consultant will see this):', '');
      if (n === null) return;
      note = n;
    }
    setBusy(id); setNotice(null); setErr(null);
    try {
      const r = await fetch(`/api/admin/approvals/${id}/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'approve' ? { stepUpCode: code } : { note }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 && j.error === 'step_up_required') { setCodeMsg(`${j.message} Ask for a new code.`); return; }
      if (!r.ok || !j.success) throw new Error(j.message || j.error || `HTTP ${r.status}`);
      setCodeFor(null); setCode(''); setCodeMsg(null);
      setNotice(action === 'approve'
        ? `Approved and booked: ${j.data?.booking?.internalBookingId || ''} (${j.data?.booking?.status || 'confirmed'}).`
        : 'Rejected. Nothing was booked.');
      await load();
    } catch (e: any) {
      setErr(e.message || 'Failed');
      setCodeFor(null); setCode(''); setCodeMsg(null);
      await load();
    } finally {
      setBusy(null);
    }
  }

  const mine = (a: Approval) => !!viewer?.email && a.requested_by?.toLowerCase() === viewer.email.toLowerCase();

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Approvals</h1>
      <p style={{ color: 'var(--c-fg-soft)', fontSize: 13.5, marginTop: 6, lineHeight: 1.5 }}>
        Bookings over {threshold != null ? `AUD ${Number(threshold).toLocaleString('en-AU')}` : 'the approval limit'} wait here and are not sent to the supplier.
        Approving prices the rate again and books it only if the price and terms have not moved. Nobody can approve their own.
        {viewer && !viewer.canApprove && ' Only an admin can approve or reject.'}
      </p>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
        {STATUSES.map(([v, label]) => (
          <button key={v} className={`c-btn${status === v ? ' c-btn-primary' : ''}`} onClick={() => setStatus(v)}>{label}</button>
        ))}
      </div>

      {err && <div className="c-error" style={{ marginTop: 12 }}>{err}</div>}
      {notice && <div style={{ marginTop: 12, padding: '10px 12px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 6, fontSize: 13.5 }}>{notice}</div>}
      {loading ? <div style={{ marginTop: 16, color: 'var(--c-fg-soft)' }}>Loading…</div>
        : rows.length === 0 ? <div style={{ marginTop: 16, color: 'var(--c-fg-soft)' }}>Nothing here.</div>
        : rows.map((a) => (
          <section key={a.id} className="c-card" style={{ marginTop: 14, padding: 16, border: '1px solid var(--c-border, var(--c-line))', borderRadius: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{a.hotel_name || `Hotel #${a.hotel_id}`}</div>
                <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', marginTop: 2 }}>
                  #{a.id} · {fmtDate(a.check_in)} to {fmtDate(a.check_out)} · {a.guest_name || 'guest ?'}
                  {a.room_type_name ? ` · ${a.room_type_name}` : ''}{a.rate_plan ? ` · ${a.rate_plan}` : ''}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>
                  <strong>{money(a.total_amount, a.currency)}</strong>
                  {a.currency && a.currency !== 'AUD' && a.total_aud ? ` (about AUD ${Number(a.total_aud).toFixed(2)})` : ''}
                  {' · '}{a.refundable === 'false' ? 'non-refundable' : a.free_cancel_until ? `free cancel until ${fmtWhen(a.free_cancel_until)}` : 'cancellation not stated'}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)', marginTop: 4 }}>
                  Asked by {a.requested_by || 'API'} on {fmtWhen(a.requested_at)} (Sydney)
                  {a.decided_by ? ` · ${a.status.replace('_', ' ')} by ${a.decided_by}${a.decided_at ? ` on ${fmtWhen(a.decided_at)}` : ''}` : ''}
                  {a.internal_booking_id ? ` · booking ${a.internal_booking_id}` : ''}
                </div>
                {a.decision_note && <div style={{ fontSize: 12.5, marginTop: 4 }}>Note: {a.decision_note}</div>}
                {a.last_error && <div style={{ fontSize: 12.5, marginTop: 4, color: 'var(--c-danger)' }}>{a.last_error}</div>}
              </div>
              {a.status === 'pending_approval' && viewer?.canApprove && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220 }}>
                  {mine(a) ? (
                    <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)' }}>You asked for this one. Another admin must approve it.</div>
                  ) : codeFor === a.id ? (
                    <form onSubmit={(e) => { e.preventDefault(); if (/^\d{6}$/.test(code)) void act(a.id, 'approve'); }} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 12.5 }}>{codeMsg}</div>
                      <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" value={code}
                        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        style={{ fontSize: 18, letterSpacing: 4, textAlign: 'center', padding: '6px 8px', border: '1px solid var(--c-line)', borderRadius: 6 }} />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="c-btn" onClick={() => { setCodeFor(null); setCode(''); setCodeMsg(null); }}>Cancel</button>
                        <button type="button" className="c-btn" onClick={() => void askCode(a.id)}>New code</button>
                        <button type="submit" className="c-btn c-btn-primary" disabled={busy === a.id || !/^\d{6}$/.test(code)}>{busy === a.id ? 'Booking…' : 'Approve and book'}</button>
                      </div>
                    </form>
                  ) : (
                    <button className="c-btn c-btn-primary" disabled={!!busy} onClick={() => void askCode(a.id)}>Approve…</button>
                  )}
                  <button className="c-btn" disabled={!!busy} onClick={() => void act(a.id, 'reject')}>Reject</button>
                </div>
              )}
            </div>
          </section>
        ))}
    </div>
  );
}
