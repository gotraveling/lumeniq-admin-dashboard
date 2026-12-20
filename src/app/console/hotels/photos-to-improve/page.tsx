'use client';

/**
 * /console/hotels/photos-to-improve — rooms that need new photos.
 *
 * Hiding a hotel photo also hides it on the rooms, except where it is a room's
 * only photo: that room would have none. Those rooms land here (Tina, 20 Dec
 * 2026: "i should get a list of photo improvements - i shall ask staff to get
 * new photos"). Staff add the new photo right here; the row then moves to Done by
 * itself. Showing the photo again takes the room off the list.
 *
 * Below it: photos staff added to a room the supplier has since renamed or
 * dropped. They never guess a room, so someone says which one it is now.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';
import HotelPhotos from '@/components/HotelPhotos';
import RoomPhotos from '@/components/RoomPhotos';
import { viaResizer } from '@/lib/imageUrl';

type Row = {
  id: number; hotel_id: number; hotel_name: string | null; city: string | null; country: string | null;
  room_name: string; media_url: string; asked_by: string | null; asked_at: string; done_at: string | null; done_by: string | null;
};
type Lost = { id: number; hotelId: number; hotel: string | null; room: string; photos: string[]; rooms: string[] };
const ROOM_API = '/api/admin/editorial/room-photos';
// hotel-api lib/photoFiles.js: the hotel's own card photo, not a room's.
const isCardPhoto = (r: Row) => r.room_name.startsWith('Hotel card photo');
const API = '/api/admin/hotel-content/editorial/photo-requests';
const who = (e: string | null) => (e ? e.split('@')[0] : '');
const day = (s: string) => new Date(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

export default function PhotosToImprovePage() {
  const [user] = useAuthState(auth);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [has, setHas] = useState<Record<number, boolean>>({}); // changed while open: the room has a photo now, or not

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await fetch(`${API}${done ? '?done=1' : ''}`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setRows(d.data);
    } catch (e) { setRows([]); setError((e as Error).message); }
  }, [done]);
  useEffect(() => { setRows(null); setOpen(null); setHas({}); void load(); }, [load]);
  // A row whose editor is closed goes to where it now belongs.
  const toggle = (id: number) => {
    const next = open === id ? null : id;
    setRows((x) => (x || []).filter((r) => r.id === next || has[r.id] === undefined || has[r.id] === done));
    setOpen(next);
  };

  const mark = async (row: Row) => {
    setBusy(row.id); setError('');
    try {
      const r = await fetch(`${API}/${row.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ done: !done, updated_by: user?.email || 'console' }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setRows((x) => (x || []).filter((y) => y.id !== row.id));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Photos to improve</h1>
          <p className="c-page-sub">Rooms whose only photo was hidden. The website keeps showing that photo until you add a better one here. Then the old photo is gone and the room moves to Done.</p>
        </div>
        <div className="c-seg" role="group" aria-label="Show">
          <button aria-pressed={!done} onClick={() => setDone(false)}>To do</button>
          <button aria-pressed={done} onClick={() => setDone(true)}>Done</button>
        </div>
      </div>
      {error && <div className="c-error">{error}</div>}
      {!rows ? <div className="c-loading">Loading…</div> : !rows.length ? (
        !error && <div className="c-empty">{done ? 'Nothing done yet.' : 'No rooms need new photos.'}</div>
      ) : (
        <table className="c-table">
          <thead><tr><th>{done ? 'Old photo' : 'Photo now'}</th><th>Hotel</th><th>Room</th><th>{done ? 'Done' : 'Hidden'}</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.id}>
              <tr>
                <td><a href={r.media_url} target="_blank" rel="noreferrer">
                  <img src={r.media_url} alt={`Current photo of ${r.room_name}`} loading="lazy" style={{ width: 160, height: 106, objectFit: 'cover', borderRadius: 4, display: 'block' }} />
                </a></td>
                <td>
                  <a href={`https://www.firstclass.com.au/luxury-hotels/${r.hotel_id}?access=firstclass2025`} target="_blank" rel="noreferrer">{r.hotel_name || r.hotel_id}</a>
                  <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>{[r.city, r.country].filter(Boolean).join(', ')}</div>
                </td>
                <td>{r.room_name}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {done ? [who(r.done_by), r.done_at && day(r.done_at)].filter(Boolean).join(', ') : [who(r.asked_by), day(r.asked_at)].filter(Boolean).join(', ')}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className={`c-btn${done ? '' : ' c-btn-primary'}`} aria-expanded={open === r.id} onClick={() => toggle(r.id)}>{open === r.id ? 'Close' : done ? 'Photos' : 'Add photo'}</button>
                  <button className="c-btn" disabled={busy === r.id} onClick={() => mark(r)}>{busy === r.id ? '…' : done ? 'Back to the list' : 'Done'}</button>
                  </div>
                  {has[r.id] !== undefined && has[r.id] !== done && (
                    <div role="status" style={{ marginTop: 6, fontSize: 12, color: has[r.id] ? 'var(--c-success)' : 'var(--c-fg-soft)' }}>{has[r.id] ? 'Moved to Done' : 'Back on the to do list'}</div>
                  )}
                </td>
              </tr>
              {open === r.id && (
                <tr><td colSpan={5} style={{ background: 'var(--c-bg)' }}>
                  {isCardPhoto(r) ? <HotelPhotos hotelId={r.hotel_id} startOpen />
                    : <RoomPhotos hotelId={r.hotel_id} room={r.room_name} onChange={(h) => setHas((x) => ({ ...x, [r.id]: h }))} />}
                </td></tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      <LostPhotos />
    </>
  );
}

/** Photos whose room name is not in the supplier's list any more. Nothing is shown when there are none. */
function LostPhotos() {
  const [lost, setLost] = useState<Lost[]>([]);
  const [to, setTo] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(0);
  const [saved, setSaved] = useState<{ text: string; hotelId: number; historyId: number } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await fetch(`${ROOM_API}?lost=1`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setLost(d.data);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (hotelId: number, body: { action: string; id?: number; room?: string; historyId?: number }, text: string) => {
    setBusy(body.id || -1); setError(''); setSaved(null);
    try {
      const r = await fetch(`${ROOM_API}?hotelId=${hotelId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      await load();
      if (body.action !== 'undo') setSaved({ text, hotelId, historyId: d.historyId });
    } catch (e) { setError(`Not saved: ${(e as Error).message}`); }
    finally { setBusy(0); }
  };

  if (!lost.length && !saved && !error) return null;
  return (
    <section style={{ marginTop: 36 }}>
      <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Photos without a room</h2>
      <p className="c-page-sub">The supplier renamed or removed these rooms, so our photos are not showing. Choose the room they belong to now.</p>
      {error && <div className="c-error">{error}</div>}
      {saved && (
        <div role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0', fontSize: 13, color: 'var(--c-success)' }}>
          {saved.text}<button className="c-btn" disabled={!!busy} onClick={() => save(saved.hotelId, { action: 'undo', historyId: saved.historyId }, '')}>Undo</button>
        </div>
      )}
      {lost.length > 0 && (
        <table className="c-table">
          <thead><tr><th>Our photos</th><th>Hotel</th><th>Room name before</th><th>Room now</th><th></th></tr></thead>
          <tbody>
            {lost.map((x) => (
              <tr key={x.id}>
                <td><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {x.photos.slice(0, 3).map((u) => <img key={u} src={viaResizer(u, 400)} alt="" loading="lazy" style={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 4 }} />)}
                </div></td>
                <td>{x.hotel || x.hotelId}</td>
                <td>{x.room}</td>
                <td>
                  <select className="c-input" aria-label={`Room for the photos of ${x.room}`} value={to[x.id] || ''} onChange={(e) => setTo({ ...to, [x.id]: e.target.value })}>
                    <option value="">{x.rooms.length ? 'Choose a room' : 'No rooms listed'}</option>
                    {x.rooms.map((n) => <option key={n}>{n}</option>)}
                  </select>
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <button className="c-btn c-btn-primary" disabled={!to[x.id] || !!busy} onClick={() => save(x.hotelId, { action: 'move', id: x.id, room: to[x.id] }, `Saved: now on ${to[x.id]}`)}>Move</button>{' '}
                  <button className="c-btn" disabled={!!busy} onClick={() => save(x.hotelId, { action: 'clear', id: x.id }, 'Saved: photos taken off')}>Take off</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
