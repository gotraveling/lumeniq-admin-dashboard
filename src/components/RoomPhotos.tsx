'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { viaResizer } from '@/lib/imageUrl';
import { smallNote, uploadPhotos, UPLOAD_TYPES } from '@/lib/photoUpload';

/** hotel-api lib/roomPhotos.js roomPhotoState */
type Photo = { url: string; small: boolean; size: { width: number; height: number } | null; hidden: boolean };
type Room = {
  hotelId: number; name: string; source: string; also: string[]; linked: boolean; photos: Photo[];
  supplier: { url: string; hidden: boolean }[]; lastChange: { by: string | null; at: string } | null;
};
type State = { rooms: Room[]; choices: { url: string; room: string | null }[]; max: number; linked: boolean };
type Action = 'add' | 'remove' | 'main' | 'earlier' | 'later' | 'undo';

const WAS: Record<Action, string> = { add: 'added', remove: 'removed', main: 'set as main', earlier: 'moved', later: 'moved', undo: 'undone' };
const small = { padding: '1px 7px', fontSize: 11, background: 'var(--c-bg)' } as const;
const grid = (w: number) => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${w}px, 1fr))`, gap: 10 });
const photo = (h: number) => ({ width: '100%', height: h, objectFit: 'cover', display: 'block', borderRadius: 4, background: 'var(--c-line)' }) as const;
const visible = (r: Room) => r.photos.filter((p) => !p.hidden).length;

/**
 * Photos on a hotel's rooms: upload, or choose from the hotel's own. They belong
 * to the hotel and the room, so they show wherever the room does, before the
 * supplier's. Each click is one change, saved at once, with Undo.
 *
 * With `room`, that room only (Photos to improve); without, a list to pick from.
 */
export default function RoomPhotos({ hotelId, room, onChange }: {
  hotelId: number; room?: string; onChange?: (hasPhoto: boolean) => void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState('');
  const [saved, setSaved] = useState<{ text: string; historyId: number | null; hotelId: number } | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const api = (id: number) => `/api/admin/editorial/room-photos?hotelId=${id}`;

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/editorial/room-photos?hotelId=${hotelId}`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok || !d.data) throw new Error(d.error);
      setState(d.data);
    } catch (e) { setError((e as Error).message || 'Could not load the room photos. Reload the page to try again.'); }
  }, [hotelId]);
  useEffect(() => { void load(); }, [load]);

  const id = (r: Room) => `${r.hotelId}:${r.name}`;
  const key = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const find = (s: State | null) => s?.rooms.find((r) => (room ? r.hotelId === hotelId && key(r.name) === key(room) : id(r) === chosen));
  const now = find(state);

  const change = async (action: Action, urls: string[] = [], historyId?: number) => {
    const at = now || null;
    if (!at) return;
    setBusy('Saving…'); setError(''); setSaved(null);
    if (action !== 'add') setNote('');
    try {
      const owner = historyId && saved ? saved.hotelId : at.hotelId;
      const r = await fetch(api(owner), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, room: at.name, urls, historyId }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.data) throw new Error(d.error || `HTTP ${r.status}`);
      // The reply lists the rooms from the changed record's side; read our own side again when that differs.
      if (owner === hotelId) setState(d.data); else await load();
      setSaved({ text: d.historyId ? `Saved: photo${urls.length > 1 ? 's' : ''} ${WAS[action]}` : 'Already on this room', historyId: action === 'undo' ? null : d.historyId, hotelId: owner });
      const after = (d.data as State).rooms.find((x) => x.hotelId === at.hotelId && x.name === at.name);
      if (after) onChange?.(visible(after) > 0);
      if (action === 'add') { setTicked([]); setPicking(false); }
    } catch (e) {
      setError(`Not saved: ${e instanceof TypeError ? 'no connection. Try again.' : (e as Error).message}`);
    } finally { setBusy(''); }
  };

  const upload = async (files: File[]) => {
    if (!now || !files.length || busy) return;
    const left = (state?.max || 8) - now.photos.length;
    if (files.length > left) { setError(`A room holds ${state?.max} photos of ours, so ${left ? `${left} more fit` : 'remove one first'}.`); return; }
    setBusy(`Uploading ${files.length} photo${files.length > 1 ? 's' : ''}…`); setError(''); setNote('');
    const { done, skipped } = await uploadPhotos(files, api(now.hotelId));
    setNote(smallNote(done));
    if (file.current) file.current.value = '';
    if (done.length) await change('add', done.map((u) => u.url));
    setBusy('');
    if (skipped.length) setError((e) => [e, `Not uploaded: ${skipped.join(', ')}`].filter(Boolean).join(' '));
  };

  if (!state) return <div style={{ fontSize: 12, color: error ? 'var(--c-danger)' : 'var(--c-fg-muted)' }}>{error || 'Loading room photos…'}</div>;

  const list = !room && (
    <label style={{ display: 'grid', gap: 4, maxWidth: 560 }}>
      <span className="c-label" style={{ margin: 0 }}>Room</span>
      <select className="c-input" value={chosen} onChange={(e) => { setChosen(e.target.value); setSaved(null); setError(''); setNote(''); setPicking(false); setTicked([]); }}>
        <option value="">{state.rooms.length ? 'Choose a room' : 'The supplier lists no rooms for this hotel'}</option>
        {state.rooms.map((r) => (
          <option key={id(r)} value={id(r)}>
            {r.name}{r.photos.length ? ` · ${r.photos.length} of ours` : !r.supplier.length ? ' · no photo' : r.supplier.every((p) => p.hidden) ? ' · needs a photo' : ''}
          </option>
        ))}
      </select>
    </label>
  );
  if (!now) {
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        {list}
        {room && <div style={{ fontSize: 12 }}>The supplier no longer lists a room called “{room}” for this hotel. Put the photo on one of the hotel’s current rooms instead:</div>}
        {room && <RoomPhotos hotelId={hotelId} />}
      </div>
    );
  }

  const shown = now.supplier.filter((p) => !p.hidden);
  const full = now.photos.length >= state.max;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {list}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="c-label" style={{ margin: 0 }}>Our photos of this room ({now.photos.length} of {state.max})</span>
        <span role="status" style={{ fontSize: 12, color: busy ? 'var(--c-fg-muted)' : 'var(--c-success)' }}>{busy || saved?.text}</span>
        {!busy && saved?.historyId && <button type="button" className="c-btn" style={small} onClick={() => change('undo', [], saved.historyId!)}>Undo</button>}
      </div>
      {now.photos.length > 0 && (
        <div style={grid(170)}>
          {now.photos.map((p, i) => (
            <div key={p.url} style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
              <div style={{ position: 'relative' }}>
                <a href={p.url} target="_blank" rel="noreferrer"><img src={viaResizer(p.url, 400)} alt={`Room photo ${i + 1}`} style={{ ...photo(115), opacity: p.hidden ? 0.35 : 1 }} /></a>
                <span className="c-pill" style={{ position: 'absolute', left: 4, top: 4, fontSize: 12, fontWeight: 700, background: 'var(--c-accent, #7a6a45)', color: '#fff' }}>{i + 1}{i === 0 ? ' · main' : ''}</span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="c-btn" style={small} disabled={!!busy || i === 0} aria-label={`Move room photo ${i + 1} earlier`} onClick={() => change('earlier', [p.url])}>‹</button>
                <button type="button" className="c-btn" style={small} disabled={!!busy || i === now.photos.length - 1} aria-label={`Move room photo ${i + 1} later`} onClick={() => change('later', [p.url])}>›</button>
                {i > 0 && <button type="button" className="c-btn" style={small} disabled={!!busy} onClick={() => change('main', [p.url])}>Main</button>}
                <button type="button" className="c-btn" style={{ ...small, marginLeft: 'auto' }} disabled={!!busy} aria-label={`Remove room photo ${i + 1}`} onClick={() => change('remove', [p.url])}>Remove</button>
              </div>
              {p.hidden ? <span style={{ fontSize: 11, color: 'var(--c-danger)' }}>Hidden on this hotel, so the website skips it</span>
                : p.small && p.size && <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>Small photo ({p.size.width} × {p.size.height})</span>}
            </div>
          ))}
        </div>
      )}
      {error && <div role="alert" style={{ color: 'var(--c-danger)', fontSize: 12 }}>{error}</div>}
      {note && <div style={{ fontSize: 12 }}>{note}</div>}
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void upload(Array.from(e.dataTransfer.files)); }}
        style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: 14, borderRadius: 6, border: `1px dashed ${over ? 'var(--c-accent, #7a6a45)' : 'var(--c-line)'}`, background: over ? 'var(--c-bg-soft, #faf8f3)' : 'none' }}>
        <input ref={file} type="file" accept={UPLOAD_TYPES.join(',')} multiple hidden aria-label="Upload room photos" onChange={(e) => void upload(Array.from(e.target.files || []))} />
        <button type="button" className="c-btn" disabled={!!busy || full} onClick={() => file.current?.click()}>Upload photos</button>
        <button type="button" className="c-btn" disabled={!!busy || full} aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Close the hotel’s photos' : 'Choose from the hotel’s photos'}</button>
        <span style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>{full ? 'The room is full. Remove a photo to add another.' : 'Or drag photos here. JPEG, PNG or WebP, up to 10 MB each.'}</span>
      </div>
      {picking && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>{state.choices.length ? 'Click the photos that show this room. Hidden photos are left out.' : 'This hotel has no other photos. Upload one.'}</span>
            <button type="button" className="c-btn c-btn-primary" disabled={!ticked.length || !!busy} onClick={() => change('add', ticked)}>Add {ticked.length || ''} to this room</button>
          </div>
          <div style={{ ...grid(200), maxHeight: 560, overflowY: 'auto' }}>
            {state.choices.map((c) => {
              const on = ticked.includes(c.url);
              return (
                <button key={c.url} type="button" aria-pressed={on} title={c.room || 'Hotel photo'}
                  onClick={() => setTicked(on ? ticked.filter((u) => u !== c.url) : [...ticked, c.url].slice(0, state.max - now.photos.length))}
                  style={{ padding: 0, textAlign: 'left', background: 'none', cursor: 'pointer', borderRadius: 4, border: on ? '3px solid var(--c-accent, #7a6a45)' : '1px solid var(--c-line)' }}>
                  <img src={viaResizer(c.url, 400)} alt="" loading="lazy" style={photo(135)} />
                  <span style={{ display: 'block', padding: '3px 6px', fontSize: 11, color: 'var(--c-fg-soft)' }}>{c.room ? `Room: ${c.room}` : 'Hotel photo'}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {shown.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, color: 'var(--c-fg-soft)' }}>
          {now.photos.length ? 'After these, the supplier’s:' : 'The website shows the supplier’s:'}
          {shown.slice(0, 8).map((p) => <img key={p.url} src={viaResizer(p.url, 400)} alt="" loading="lazy" style={{ ...photo(48), width: 72 }} />)}
          {shown.length > 8 && `and ${shown.length - 8} more`}
        </div>
      )}
      <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>
        These show first wherever this room appears. Each change is saved straight away; an open hotel page can take up to an hour to show it.
        {now.also.length > 0 && ` The other supplier calls this room “${now.also.join('”, “')}”; it shows the same photos.`}
        {state.linked && !now.linked && <> The other supplier of this hotel has no room linked to this one, so these photos do not show on its rooms. Link them in <a href="/console/hotels/room-mappings" target="_blank" rel="noreferrer">Room Mappings</a> if they are the same room.</>}
        {now.lastChange && ` Last change${now.lastChange.by ? ` by ${now.lastChange.by.split('@')[0]}` : ''}, ${new Date(now.lastChange.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`}
      </div>
    </div>
  );
}
