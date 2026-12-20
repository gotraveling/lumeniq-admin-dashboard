'use client';

import { useEffect, useState } from 'react';

type Texts = { subtitle: string; description_override: string };
const EMPTY: Texts = { subtitle: '', description_override: '' };
const SHORT_MAX = 500;
// Typed but not saved, so closing the hotel and opening it again keeps the words.
const drafts = new Map<number, Texts>();

/**
 * The two texts a hotel page shows as our own: the short description at the top
 * and About This Property. They are stored on the hotel, so a supplier update
 * never replaces them. Empty = the supplier's text, or nothing when the
 * supplier's is the automatic city-hotel kind the website does not show.
 */
export default function HotelText({ hotelId }: { hotelId: number }) {
  const [text, setText] = useState<Texts>(EMPTY);
  const [saved, setSaved] = useState<Texts | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const url = `/api/admin/editorial?hotelId=${hotelId}`;

  useEffect(() => {
    let alive = true;
    setSaved(null); setText(EMPTY); setMsg(null);
    (async () => {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        const d = await r.json();
        if (!r.ok || !d?.overrides) throw new Error();
        const t = { subtitle: d.overrides.data?.subtitle || '', description_override: d.overrides.data?.description_override || '' };
        if (alive) { setText(drafts.get(hotelId) || t); setSaved(t); }
      } catch { if (alive) setMsg({ ok: false, text: 'Could not load the hotel text. Reload the page to try again.' }); }
    })();
    return () => { alive = false; };
  }, [url, hotelId]);

  const change = (patch: Partial<Texts>) => {
    const next = { ...text, ...patch };
    drafts.set(hotelId, next); setText(next); setMsg(null);
  };
  const dirty = !!saved && (text.subtitle !== saved.subtitle || text.description_override !== saved.description_override);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(text) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setSaved(text); drafts.delete(hotelId);
      setMsg({ ok: true, text: 'Saved. The hotel page shows it within a minute.' });
    } catch (e) { setMsg({ ok: false, text: `Not saved: ${(e as Error).message}` }); }
    finally { setBusy(false); }
  };

  const box = { width: '100%', padding: '8px 10px', border: '1px solid #d4d4d4', borderRadius: 6, fontSize: 14, lineHeight: 1.5, background: '#fff' } as const;
  const label = { display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 } as const;
  const help = { fontSize: 12, fontWeight: 400, color: '#666' } as const;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <label style={label}>
        Short description
        <span style={help}>Top of the hotel page, and on a collection card that has no text of its own. {text.subtitle.length}/{SHORT_MAX}</span>
        <textarea rows={2} maxLength={SHORT_MAX} style={box} disabled={!saved} value={text.subtitle}
          onChange={(e) => change({ subtitle: e.target.value })} />
      </label>
      <label style={label}>
        About this property
        <span style={help}>Replaces the supplier’s description. Leave a blank line between paragraphs. Empty goes back to the supplier’s.</span>
        <textarea rows={7} style={box} disabled={!saved} value={text.description_override}
          onChange={(e) => change({ description_override: e.target.value })} />
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13 }}>
        <button type="button" onClick={save} disabled={!dirty || busy}
          style={{ padding: '7px 14px', borderRadius: 6, border: 0, background: '#1f2937', color: '#fff', fontWeight: 600, opacity: !dirty || busy ? 0.4 : 1, cursor: !dirty || busy ? 'default' : 'pointer' }}>
          {busy ? 'Saving…' : 'Save hotel text'}
        </button>
        {msg ? <span role="status" style={{ color: msg.ok ? '#15803d' : '#b91c1c' }}>{msg.text}</span>
          : dirty ? <span style={{ color: '#92600a' }}>Not saved yet</span> : null}
      </div>
    </div>
  );
}
