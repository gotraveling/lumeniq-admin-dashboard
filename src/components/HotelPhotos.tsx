'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { viaResizer } from '@/lib/imageUrl';
import { hideNote } from '@/lib/hideNote';

/** hotel-api lib/hotelPhotos.js photoState */
type Gallery = { url: string; hidden: boolean; uploaded?: boolean };
type State = {
  picked: boolean; photos: string[]; notListed: string[]; broken: { url: string; copy: string | null }[]; gallery: Gallery[]; max: number;
  lastChange: { by: string | null; at: string } | null;
};
type Action = 'add' | 'remove' | 'main' | 'earlier' | 'later' | 'hide' | 'show' | 'reset' | 'undo';
type Change = { id: number; action: Action; url?: string; historyId?: number };

const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const UPLOAD_MAX_MB = 10;
const WAS: Partial<Record<Action, string>> = {
  add: 'added', remove: 'removed', main: 'made the thumbnail', earlier: 'moved', later: 'moved', hide: 'hidden', show: 'showing again', reset: 'reset', undo: 'undone',
};

/** Same matching as hotel-api lib/hiddenImages.js: one photo at any size. */
const photoKey = (url: string) => url.trim().replace(/[?#].*$/, '').replace(/^https?:\/\//i, '').toLowerCase().replace(/\/t\/[^/]+\//, '/t/{size}/');

/** What the screen shows while a change is on its way; the reply replaces it. */
function preview(s: State, c: Change): State {
  const k = c.url ? photoKey(c.url) : '';
  const at = s.photos.findIndex((u) => photoKey(u) === k);
  const without = s.photos.filter((u) => photoKey(u) !== k);
  const mark = (hidden: boolean) => s.gallery.map((g) => (photoKey(g.url) === k ? { ...g, hidden } : g));
  const photos = (list: string[]) => ({ ...s, picked: true, photos: list });
  switch (c.action) {
    case 'add': return at < 0 ? photos([...s.photos, c.url!]) : s;
    case 'remove': return photos(without);
    case 'main': return photos([c.url!, ...without]);
    case 'earlier':
    case 'later': {
      const to = at + (c.action === 'earlier' ? -1 : 1);
      if (at < 0 || to < 0 || to >= s.photos.length) return s;
      const l = [...s.photos]; [l[at], l[to]] = [l[to], l[at]];
      return photos(l);
    }
    case 'hide': return { ...s, photos: without, gallery: mark(true) };
    case 'show': return { ...s, gallery: mark(false) };
    default: return s;
  }
}

/**
 * The photos on a hotel's card. They belong to the hotel, so they are the same
 * in every collection, View More, search and first on the hotel page. Each click
 * is one change, saved at once; if it fails the screen goes back and says why.
 *
 * The photos on the card are always listed first, in order, also when the
 * supplier no longer has them: Niyama's card held six photos that were not in
 * its gallery, so they could not be seen here and the next pick became number 8
 * (Tina, 20 Dec 2026: "i dont see yr photos").
 */
export default function HotelPhotos({ hotelId, startOpen = false, onChange }: {
  hotelId: number; startOpen?: boolean; onChange?: (photos: string[], picked: boolean) => void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [pending, setPending] = useState<Change[]>([]);
  const [open, setOpen] = useState(startOpen);
  const [saved, setSaved] = useState<{ text: string; historyId: number | null } | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [uploading, setUploading] = useState(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const nextId = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const api = `/api/admin/editorial/photos?hotelId=${hotelId}`;

  const load = useCallback(async () => {
    try {
      const r = await fetch(api, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok || !d.data) throw new Error();
      setState(d.data);
    } catch { setError('Could not load the photos. Reload the page to try again.'); }
  }, [api]);
  useEffect(() => { setState(null); setSaved(null); setError(''); setNote(''); void load(); }, [load]);

  const send = async (c: Change) => {
    try {
      const r = await fetch(api, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: c.action, url: c.url, historyId: c.historyId }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.data) throw new Error(d.error || `HTTP ${r.status}`);
      setState(d.data);
      setSaved({ text: `Saved: ${c.action === 'reset' ? 'back to the hotel’s own photos' : `photo ${WAS[c.action]}`}`, historyId: c.action === 'undo' ? null : d.historyId });
      if (c.action === 'hide') setNote(hideNote(d));
      onChange?.(d.data.photos, d.data.picked);
    } catch (e) {
      setSaved(null);
      setError(`Not saved: ${e instanceof TypeError ? 'no connection. Try again.' : (e as Error).message}`);
    } finally { setPending((p) => p.filter((x) => x.id !== c.id)); }
  };
  // One after the other, so quick clicks are saved in the order they were made.
  const change = (action: Action, url?: string, historyId?: number) => {
    const c: Change = { id: ++nextId.current, action, url, historyId };
    setError(''); setNote(''); setSaved(null);
    setPending((p) => [...p, c]);
    queue.current = queue.current.then(() => send(c));
  };

  const upload = async (files: File[]) => {
    setUploading(true); setError('');
    const skipped: string[] = [];
    for (const f of files) {
      if (!UPLOAD_TYPES.includes(f.type)) { skipped.push(`${f.name} (not JPEG, PNG or WebP)`); continue; }
      if (f.size > UPLOAD_MAX_MB * 1024 * 1024) { skipped.push(`${f.name} (over ${UPLOAD_MAX_MB} MB)`); continue; }
      try {
        const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': f.type }, body: f });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d?.data?.url) skipped.push(`${f.name} (${d.error || `HTTP ${r.status}`})`);
      } catch { skipped.push(`${f.name} (no connection)`); }
    }
    await load();
    if (skipped.length) setError(`Not uploaded: ${skipped.join(', ')}`);
    setUploading(false);
    if (file.current) file.current.value = '';
  };
  const deleteUpload = async (url: string) => {
    if (!confirm('Delete this uploaded photo?')) return;
    setError('');
    const r = await fetch(`${api}&media_url=${encodeURIComponent(url)}`, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) setError('Not deleted. Try again.');
    await load();
  };

  if (!state) return <div style={{ fontSize: 12, color: error ? 'var(--c-danger)' : 'var(--c-fg-muted)' }}>{error || 'Loading photos…'}</div>;
  const s = pending.reduce(preview, state);
  const pos = (url: string) => s.photos.findIndex((u) => photoKey(u) === photoKey(url));
  const full = s.photos.length >= s.max;
  const toggle = (url: string) => {
    if (pos(url) >= 0) change('remove', url);
    else if (full) setError(`A card holds ${s.max} photos. Remove one in the row above first.`);
    else change('add', url);
  };
  const addLink = () => {
    const u = link.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) { setError('That is not a photo link.'); return; }
    if (pos(u) < 0) toggle(u);
    setLink('');
  };
  const src = (url: string, w: number) => {
    const b = s.broken.find((x) => x.url === url);
    return viaResizer((b && b.copy) || url, w) || url;
  };
  const badge = { position: 'absolute', left: 4, top: 4, fontSize: 12, fontWeight: 700, background: 'var(--c-accent, #7a6a45)', color: '#fff' } as const;
  const small = { padding: '1px 7px', fontSize: 11, background: 'var(--c-bg)' } as const;

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="c-label" style={{ margin: 0 }}>Card photos ({s.photos.length} of {s.max})</span>
        <button type="button" className="c-btn" onClick={() => setOpen(!open)}>{open ? 'Close gallery' : 'Add or change photos'}</button>
        {s.picked && <button type="button" className="c-btn" disabled={!!pending.length} onClick={() => change('reset')}>Reset to default</button>}
        <span role="status" style={{ fontSize: 12, color: pending.length ? 'var(--c-fg-muted)' : 'var(--c-success)' }}>{pending.length ? 'Saving…' : saved?.text}</span>
        {!pending.length && saved?.historyId && (
          <button type="button" className="c-btn" style={small} onClick={() => change('undo', undefined, saved.historyId!)}>Undo</button>
        )}
      </div>
      {s.photos.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, padding: 10, background: 'var(--c-bg-soft, #faf8f3)', border: '1px solid var(--c-line)', borderRadius: 6 }}>
          {s.photos.map((url, i) => {
            const broken = s.broken.find((x) => x.url === url);
            return (
              <div key={url} style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
                <div style={{ position: 'relative' }}>
                  <img src={src(url, 400)} alt={`Card photo ${i + 1}`} style={{ width: '100%', height: 100, objectFit: 'cover', display: 'block', borderRadius: 4, background: 'var(--c-line)' }} />
                  <span className="c-pill" style={badge}>{i + 1}{i === 0 ? ' · thumbnail' : ''}</span>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="c-btn" style={small} disabled={i === 0} aria-label={`Move photo ${i + 1} earlier`} onClick={() => change('earlier', url)}>‹</button>
                  <button type="button" className="c-btn" style={small} disabled={i === s.photos.length - 1} aria-label={`Move photo ${i + 1} later`} onClick={() => change('later', url)}>›</button>
                  {i > 0 && <button type="button" className="c-btn" style={small} onClick={() => change('main', url)}>Main</button>}
                  <button type="button" className="c-btn" style={{ ...small, marginLeft: 'auto' }} disabled={s.photos.length < 2} aria-label={`Remove photo ${i + 1}`} onClick={() => change('remove', url)}>Remove</button>
                </div>
                {broken && !broken.copy
                  ? <span style={{ fontSize: 11, color: 'var(--c-danger)' }}>This photo no longer loads, so the website skips it</span>
                  : s.notListed.includes(url) && <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>No longer in the supplier’s list</span>}
              </div>
            );
          })}
        </div>
      )}
      <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>
        {s.picked ? (s.photos.length > 1 ? 'These show in this order wherever this hotel appears.' : 'This one shows first wherever this hotel appears, then the hotel’s own photos.') : 'Nobody has chosen photos for this hotel, so it shows its first ones.'} Each change is saved straight away.
        {s.lastChange && ` Last change${s.lastChange.by ? ` by ${s.lastChange.by.split('@')[0]}` : ''}, ${new Date(s.lastChange.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`}
      </div>
      {error && <div role="alert" style={{ color: 'var(--c-danger)', fontSize: 12 }}>{error}</div>}
      {note && <div role="status" style={{ fontSize: 12 }}>{note}</div>}
      {open && (
        <>
          <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>
            {s.gallery.length
              ? <>Click a photo to add it to the card or take it off. Hide takes a photo off this hotel everywhere; Show brings it back. The rooms hide it too, but a room&apos;s only photo stays and the room goes on the <a href="/console/photos-to-improve" target="_blank" rel="noreferrer">Photos to improve</a> list.</>
              : 'This hotel has no photos of its own. Upload one or paste a link.'}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxWidth: 640 }}>
            <input ref={file} type="file" accept={UPLOAD_TYPES.join(',')} multiple hidden aria-label="Upload photos"
              onChange={(e) => { const f = Array.from(e.target.files || []); if (f.length) void upload(f); }} />
            <button type="button" className="c-btn" disabled={uploading} onClick={() => file.current?.click()}>{uploading ? 'Uploading…' : 'Upload photos'}</button>
            <input className="c-input" style={{ flex: 1, minWidth: 180 }} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Or paste a photo link" aria-label="Photo link" />
            <button type="button" className="c-btn" disabled={!link.trim()} onClick={addLink}>Add</button>
          </div>
          {/* Big enough to judge a photo (Tina, 15 Dec 2026: "the photos are so small"). */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
            {s.gallery.map(({ url, hidden, uploaded }) => {
              const n = hidden ? -1 : pos(url);
              return (
                <div key={url} style={{ position: 'relative' }}>
                  <button type="button" onClick={() => toggle(url)} disabled={hidden}
                    title={hidden ? 'Hidden. Show it to use it.' : n >= 0 ? 'On the card. Click to take it off.' : 'Click to add it to the card'}
                    style={{ padding: 0, width: '100%', border: n >= 0 ? '3px solid var(--c-accent, #7a6a45)' : '1px solid var(--c-line)', borderRadius: 4, cursor: hidden ? 'default' : 'pointer', background: 'none', opacity: hidden ? 0.35 : 1 }}>
                    <img src={src(url, 800)} alt="" loading="lazy" style={{ width: '100%', height: 160, objectFit: 'cover', display: 'block', borderRadius: 3 }} />
                  </button>
                  {n >= 0 ? <span className="c-pill" style={badge}>{n + 1}{n === 0 ? ' · thumbnail' : ''}</span>
                    : uploaded && <span className="c-pill" style={{ ...badge, background: 'var(--c-fg-soft, #555)' }}>Uploaded</span>}
                  <span style={{ position: 'absolute', right: 4, top: 4, display: 'flex', gap: 4 }}>
                    {uploaded && <button type="button" className="c-btn" style={small} onClick={() => deleteUpload(url)}>Delete</button>}
                    <button type="button" className="c-btn" style={small} onClick={() => change(hidden ? 'show' : 'hide', url)}>{hidden ? 'Show' : 'Hide'}</button>
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
