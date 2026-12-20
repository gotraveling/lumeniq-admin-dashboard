'use client';

/**
 * A hotel's interests (diving, wellness, family ...) as tick chips. One
 * component, used in Manage hotel (/console/hotels/search) and on each hotel in the
 * collection editor (/console/hotels/collections), so both edit the same saved list
 * (hotel-api hotel_interests, stored per property). A tick saves at once.
 *
 * "Suggest with AI" asks hotel-api (Gemini, from the hotel's own text) and
 * pre-ticks the answer in amber; nothing is stored until someone clicks Save.
 * The AI never proposes Honeymoon.
 *
 * BulkInterestSuggest does the same for every hotel in a collection that has
 * no interests yet, with one "Save all".
 *
 * Interests set by our AI first pass (updatedBy "AI …") are live on the site
 * but show here as amber "AI" chips until a person confirms them: the Confirm
 * button, or any edit, re-saves the list under their email. InterestsReview
 * lists a collection's hotels still waiting for that review.
 */

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';

export const INTERESTS: Array<{ key: string; short: string; label: string }> = [
  { key: 'diving', short: 'Diving', label: 'Diving & snorkelling' },
  { key: 'wellness', short: 'Wellness', label: 'Wellness & spa' },
  { key: 'food', short: 'Food', label: 'Food & dining' },
  { key: 'underwater', short: 'Underwater', label: 'Underwater experiences' },
  { key: 'family', short: 'Family', label: 'Family friendly' },
  { key: 'honeymoon', short: 'Honeymoon', label: 'Honeymoon & romance' },
  { key: 'surfing', short: 'Surfing', label: 'Surfing' },
];

type Suggestion = { hotelId: number; name?: string; saved: string[]; suggested: string[]; source: string; error?: string };

async function saveInterests(hotelId: number, interests: string[], updatedBy: string): Promise<string[]> {
  const res = await fetch(`/api/admin/interests?hotelId=${hotelId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ interests, updatedBy }),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error || 'Save failed');
  return Array.isArray(d.interests) ? d.interests : interests;
}

async function suggestInterests(hotelIds: number[], onlyEmpty: boolean): Promise<Suggestion[]> {
  const res = await fetch('/api/admin/interests', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hotelIds, onlyEmpty }),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error || 'Suggest failed');
  return d.hotels || [];
}

function Chips({ value, highlight, aiTag, disabled, onToggle }: {
  value: string[]; highlight?: string[]; aiTag?: string[]; disabled?: boolean; onToggle: (key: string) => void;
}) {
  return (
    <>
      {INTERESTS.map((i) => {
        const on = value.includes(i.key);
        const ai = on && !!aiTag?.includes(i.key);
        const amber = ai || (on && !!highlight?.includes(i.key));
        return (
          <label key={i.key} title={ai ? `${i.label} — set by AI, not confirmed yet` : amber ? `${i.label} — suggested, not saved yet` : i.label} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5,
            padding: '4px 10px', borderRadius: 999, cursor: disabled ? 'default' : 'pointer',
            border: amber ? '1px dashed #d97706' : `1px solid ${on ? 'var(--c-accent, #111)' : 'var(--c-border, #d4d4d8)'}`,
            background: amber ? '#fef3c7' : on ? 'var(--c-accent-soft, #f4f4f5)' : 'transparent',
            fontWeight: on ? 600 : 400, opacity: disabled ? 0.6 : 1,
          }}>
            <input type="checkbox" checked={on} disabled={disabled} onChange={() => onToggle(i.key)} />
            {i.short}
            {ai && <span style={{ fontSize: 9.5, fontWeight: 700, color: '#92400e', border: '1px solid #d97706', borderRadius: 3, padding: '0 3px' }}>AI</span>}
          </label>
        );
      })}
    </>
  );
}

export default function HotelInterests({ hotelId, reloadKey = 0, onSaved }: {
  hotelId: number; reloadKey?: number; onSaved?: () => void;
}) {
  const [user] = useAuthState(auth);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<string[]>([]);
  const [pending, setPending] = useState<{ list: string[]; suggested: string[] } | null>(null);
  const [busy, setBusy] = useState<'' | 'saving' | 'suggesting'>('');
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    setSaved(null); setErr(null); setNote(null); setPending(null);
    fetch(`/api/admin/interests?hotelId=${hotelId}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not load interests');
        if (!off) {
          setSaved(Array.isArray(d.saved) ? d.saved : []);
          setUnconfirmed(Array.isArray(d.unconfirmed) ? d.unconfirmed : []);
        }
      })
      .catch((e) => { if (!off) { setSaved([]); setErr((e as Error).message); } });
    return () => { off = true; };
  }, [hotelId, reloadKey]);

  const by = user?.email || 'console';

  const save = async (next: string[]) => {
    const before = saved;
    setSaved(next); setBusy('saving'); setErr(null); setNote(null);
    try {
      setSaved(await saveInterests(hotelId, next, by));
      setUnconfirmed([]);
      setPending(null);
      setNote('Saved');
      onSaved?.();
    } catch (e) {
      setSaved(before);
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const toggle = (key: string) => {
    if (!saved || busy) return;
    if (pending) {
      const list = pending.list.includes(key) ? pending.list.filter((k) => k !== key) : [...pending.list, key];
      setPending({ ...pending, list });
      return;
    }
    void save(saved.includes(key) ? saved.filter((k) => k !== key) : [...saved, key]);
  };

  const suggest = async () => {
    if (!saved) return;
    setBusy('suggesting'); setErr(null); setNote(null);
    try {
      const [r] = await suggestInterests([hotelId], false);
      const add = (r?.suggested || []).filter((k) => !saved.includes(k));
      if (!add.length) { setNote('AI found nothing new to add'); return; }
      setPending({ list: [...saved, ...add], suggested: add });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const shown = pending ? pending.list : saved || [];

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Chips value={shown} highlight={pending?.suggested} aiTag={unconfirmed} disabled={!saved || !!busy} onToggle={toggle} />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }}>
        {pending ? (
          <>
            <button type="button" className="c-btn c-btn-primary" disabled={!!busy} onClick={() => void save(pending.list)}>
              {busy === 'saving' ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="c-btn" disabled={!!busy} onClick={() => setPending(null)}>Discard</button>
            <span style={{ fontSize: 11.5, color: '#92400e' }}>Amber = AI suggestion, not saved yet. Untick any that are wrong, then Save.</span>
          </>
        ) : (
          <>
          {saved && unconfirmed.length > 0 && (
            <>
              <button type="button" className="c-btn c-btn-primary" disabled={!!busy} onClick={() => void save(saved)}
                title="Keeps these interests and marks them checked by you">Confirm</button>
              <span style={{ fontSize: 11.5, color: '#92400e' }}>AI, not confirmed. Live on the site; untick any that are wrong or Confirm.</span>
            </>
          )}
          <button type="button" className="c-btn" disabled={!saved || !!busy} onClick={() => void suggest()}
            title="Reads the hotel's own description and amenities. Never suggests Honeymoon.">
            <Sparkles size={13} style={{ marginRight: 5, verticalAlign: -2, color: '#7c3aed' }} />
            {busy === 'suggesting' ? 'Asking AI…' : 'Suggest with AI'}
          </button>
          </>
        )}
        {!saved && <span style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>Loading…</span>}
        {busy === 'saving' && !pending && <span style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>Saving…</span>}
        {!busy && note && <span style={{ fontSize: 11.5, color: note === 'Saved' ? 'var(--c-success, #047857)' : 'var(--c-fg-muted)' }}>{note}</span>}
      </div>
      {err && <div style={{ fontSize: 12, color: 'var(--c-danger, #b91c1c)', marginTop: 4 }}>{err}</div>}
      <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 4 }}>
        A tick saves at once. Same list in Manage hotel, the collection editor and Hotel interests.
      </div>
    </div>
  );
}

type GroupedHotel = { hotelId: number; name?: string; group: string };
const GROUPS = ['On the page', 'Load More', 'View More (4–5★ in the destination)'];

/** The collection's hotels plus, when slug is given, its Load More hotels and
 *  the destination's 4–5★ hotels the public View More list shows. */
function useGroupedHotels(hotels: Array<{ hotelId?: number | null; name?: string }>, slug?: string) {
  const [extra, setExtra] = useState<GroupedHotel[]>([]);
  useEffect(() => {
    if (!slug) { setExtra([]); return; }
    let off = false;
    Promise.all(['more', 'viewmore'].map((list, gi) =>
      fetch(`/api/admin/interests?collection=${encodeURIComponent(slug)}&list=${list}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => ((d.hotels || []) as Array<{ hotelId: number; name?: string }>).map((h) => ({ hotelId: Number(h.hotelId), name: h.name, group: GROUPS[gi + 1] })))
        .catch(() => [] as GroupedHotel[])))
      .then((lists) => { if (!off) setExtra(lists.flat()); });
    return () => { off = true; };
  }, [slug]);
  const out: GroupedHotel[] = [];
  const seen = new Set<number>();
  const own = hotels.map((h) => ({ hotelId: Number(h.hotelId), name: h.name, group: GROUPS[0] }));
  for (const h of [...own, ...extra]) {
    if (!Number.isFinite(h.hotelId) || h.hotelId <= 0 || seen.has(h.hotelId)) continue;
    seen.add(h.hotelId); out.push(h);
  }
  return out;
}

const groupHeading = (g: string) => (
  <div key={`g-${g}`} className="c-label" style={{ marginTop: 6 }}>{g}</div>
);

/** Collection editor: AI suggestions for every hotel with no interests yet. */
export function BulkInterestSuggest({ hotels, slug, onSaved }: {
  hotels: Array<{ hotelId?: number | null; name?: string }>;
  slug?: string;
  onSaved?: () => void;
}) {
  const grouped = useGroupedHotels(hotels, slug);
  const [user] = useAuthState(auth);
  const [rows, setRows] = useState<Array<Suggestion & { list: string[]; status?: string; group: string }> | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ids = grouped.map((h) => h.hotelId);
  const nameOf = (id: number) => grouped.find((h) => h.hotelId === id)?.name;
  const groupOf = (id: number) => grouped.find((h) => h.hotelId === id)?.group || GROUPS[0];

  const run = async () => {
    setErr(null); setRows(null);
    const found: Array<Suggestion & { list: string[]; group: string }> = [];
    let skipped = 0;
    try {
      // Small batches: each hotel is one model call (~5s).
      for (let i = 0; i < ids.length; i += 4) {
        setProgress(`Asking AI… ${Math.min(i + 4, ids.length)}/${ids.length}`);
        for (const r of await suggestInterests(ids.slice(i, i + 4), true)) {
          if (r.source === 'skipped') { skipped++; continue; }
          if (r.suggested?.length) found.push({ ...r, name: nameOf(r.hotelId) || r.name, list: r.suggested, group: groupOf(r.hotelId) });
        }
      }
      setRows(found);
      setProgress(`${found.length} hotel${found.length === 1 ? '' : 's'} with suggestions · ${skipped} already have interests (left alone)`);
    } catch (e) {
      setErr((e as Error).message); setProgress(null);
    }
  };

  const toggle = (id: number, key: string) => setRows((prev) => prev && prev.map((r) => r.hotelId !== id ? r
    : { ...r, list: r.list.includes(key) ? r.list.filter((k) => k !== key) : [...r.list, key] }));

  const saveAll = async () => {
    if (!rows) return;
    let ok = 0;
    for (const r of rows) {
      if (r.status === 'Saved' || !r.list.length) continue;
      setRows((prev) => prev && prev.map((x) => x.hotelId === r.hotelId ? { ...x, status: 'Saving…' } : x));
      try {
        await saveInterests(r.hotelId, r.list, user?.email || 'console');
        ok++;
        setRows((prev) => prev && prev.map((x) => x.hotelId === r.hotelId ? { ...x, status: 'Saved' } : x));
      } catch (e) {
        setRows((prev) => prev && prev.map((x) => x.hotelId === r.hotelId ? { ...x, status: (e as Error).message } : x));
      }
    }
    setProgress(`Saved ${ok} hotel${ok === 1 ? '' : 's'}`);
    onSaved?.();
  };

  const running = !!progress && progress.startsWith('Asking');
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="c-btn" onClick={() => void run()} disabled={running || !ids.length}
          title="AI reads each hotel's own description. Hotels that already have interests are left alone. Never suggests Honeymoon.">
          <Sparkles size={13} style={{ marginRight: 5, verticalAlign: -2, color: '#7c3aed' }} />
          Suggest with AI for hotels with no interests (checks all {ids.length}: page, Load More, View More)
        </button>
        {rows && rows.length > 0 && (
          <button type="button" className="c-btn c-btn-primary" onClick={() => void saveAll()}
            disabled={rows.every((r) => r.status === 'Saved')}>Save all suggestions</button>
        )}
        {rows && <button type="button" className="c-btn" onClick={() => { setRows(null); setProgress(null); }}>Close</button>}
        {progress && <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{progress}</span>}
      </div>
      {err && <div style={{ fontSize: 12, color: 'var(--c-danger, #b91c1c)', marginTop: 4 }}>{err}</div>}
      {rows && rows.length > 0 && (
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          <div style={{ fontSize: 11.5, color: '#92400e' }}>Amber = AI suggestion, not saved yet. Untick any that are wrong, then Save all.</div>
          {GROUPS.flatMap((g) => {
            const inG = rows.filter((r) => r.group === g);
            return inG.length ? [groupHeading(g), ...inG.map((r) => (
            <div key={r.hotelId} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13, minWidth: 220 }}>{r.name || `#${r.hotelId}`}</strong>
              <Chips value={r.list} highlight={r.status === 'Saved' ? [] : r.list} disabled={r.status === 'Saved' || r.status === 'Saving…'}
                onToggle={(k) => toggle(r.hotelId, k)} />
              {r.status && <span style={{ fontSize: 11.5, color: r.status === 'Saved' ? 'var(--c-success, #047857)' : 'var(--c-fg-muted)' }}>{r.status}</span>}
            </div>
          ))] : [];
          })}
        </div>
      )}
    </div>
  );
}

/** Collection editor: hotels whose interests the AI set and nobody confirmed. */
export function InterestsReview({ hotels, slug, reloadKey = 0, onChanged }: {
  hotels: Array<{ hotelId?: number | null; name?: string }>;
  slug?: string;
  reloadKey?: number;
  onChanged?: () => void;
}) {
  const grouped = useGroupedHotels(hotels, slug);
  const [user] = useAuthState(auth);
  const [data, setData] = useState<{ saved: Record<string, string[]>; ai: Record<string, string[]> } | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Record<number, string>>({});
  const ids = grouped.map((h) => h.hotelId);
  const idsKey = ids.join(',');

  useEffect(() => {
    if (!idsKey) { setData({ saved: {}, ai: {} }); return; }
    let off = false;
    (async () => {
      const all = idsKey.split(',');
      const saved: Record<string, string[]> = {}; const ai: Record<string, string[]> = {};
      for (let i = 0; i < all.length; i += 200) {
        const d = await fetch(`/api/admin/interests?ids=${all.slice(i, i + 200).join(',')}`, { cache: 'no-store' }).then((r) => r.json());
        Object.assign(saved, d.hotels || {}); Object.assign(ai, d.unconfirmed || {});
      }
      if (!off) setData({ saved, ai });
    })().catch(() => { if (!off) setData({ saved: {}, ai: {} }); });
    return () => { off = true; };
  }, [idsKey, reloadKey]);

  if (!data) return null;
  const waiting = ids.filter((id) => (data.ai[String(id)] || []).length && status[id] !== 'Confirmed');
  const nameOf = (id: number) => grouped.find((h) => h.hotelId === id)?.name || `#${id}`;

  const confirm = async (id: number) => {
    setStatus((s) => ({ ...s, [id]: 'Confirming…' }));
    try {
      await saveInterests(id, data.saved[String(id)] || [], user?.email || 'console');
      setStatus((s) => ({ ...s, [id]: 'Confirmed' }));
    } catch (e) {
      setStatus((s) => ({ ...s, [id]: (e as Error).message }));
    }
  };
  // A tick or untick here saves straight away and confirms the hotel.
  const toggle = async (id: number, key: string) => {
    const cur = data.saved[String(id)] || [];
    const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
    setData((d) => d && { ...d, saved: { ...d.saved, [String(id)]: next } });
    setStatus((s) => ({ ...s, [id]: 'Confirming…' }));
    try {
      const out = await saveInterests(id, next, user?.email || 'console');
      setData((d) => d && { ...d, saved: { ...d.saved, [String(id)]: out } });
      setStatus((s) => ({ ...s, [id]: 'Confirmed' }));
      onChanged?.();
    } catch (e) {
      setData((d) => d && { ...d, saved: { ...d.saved, [String(id)]: cur } });
      setStatus((s) => ({ ...s, [id]: (e as Error).message }));
    }
  };
  const confirmAll = async () => {
    for (const id of waiting) await confirm(id);
    onChanged?.();
  };

  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="c-btn" onClick={() => setOpen((o) => !o)} disabled={!waiting.length}
          style={waiting.length ? { borderColor: '#d97706', color: '#92400e' } : undefined}>
          Needs review ({waiting.length})
        </button>
        {open && waiting.length > 0 && (
          <button type="button" className="c-btn c-btn-primary" onClick={() => void confirmAll()}>Confirm all ({waiting.length})</button>
        )}
        <span style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>
          Interests set by AI are live on the site and marked AI until you confirm them or change them.
        </span>
      </div>
      {open && (
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          {GROUPS.flatMap((g) => {
            const inG = grouped.filter((h) => h.group === g && (data.ai[String(h.hotelId)] || []).length).map((h) => h.hotelId);
            return inG.length ? [groupHeading(`${g} · ${inG.filter((id) => status[id] !== 'Confirmed').length} to review`), ...inG.map((id) => (
            <div key={id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13, minWidth: 220 }}>{nameOf(id)}</strong>
              <Chips value={data.saved[String(id)] || []} aiTag={status[id] === 'Confirmed' ? [] : data.ai[String(id)]}
                disabled={status[id] === 'Confirming…'} onToggle={(k) => void toggle(id, k)} />
              {status[id] === 'Confirmed'
                ? <span style={{ fontSize: 11.5, color: 'var(--c-success, #047857)' }}>Confirmed</span>
                : <button type="button" className="c-btn" onClick={() => void confirm(id).then(() => onChanged?.())}
                    disabled={status[id] === 'Confirming…'}>{status[id] === 'Confirming…' ? 'Confirming…' : 'Confirm'}</button>}
              {status[id] && !['Confirmed', 'Confirming…'].includes(status[id]) && <span style={{ fontSize: 11.5, color: 'var(--c-danger, #b91c1c)' }}>{status[id]}</span>}
            </div>
          ))] : [];
          })}
          <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>Tick or untick right here: it saves at once and confirms that hotel.</div>
        </div>
      )}
    </div>
  );
}
