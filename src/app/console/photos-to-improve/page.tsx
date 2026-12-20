'use client';

/**
 * /console/photos-to-improve — rooms that need new photos.
 *
 * Hiding a hotel photo also hides it on the rooms, except where it is a room's
 * only photo: that room would have none. Those rooms land here (Tina, 20 Dec
 * 2026: "i should get a list of photo improvements - i shall ask staff to get
 * new photos"). Showing the photo again takes the room off the list.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';

type Row = {
  id: number; hotel_id: number; hotel_name: string | null; city: string | null; country: string | null;
  room_name: string; media_url: string; asked_by: string | null; asked_at: string; done_at: string | null; done_by: string | null;
};
const API = '/api/admin/hotel-content/editorial/photo-requests';
const who = (e: string | null) => (e ? e.split('@')[0] : '');
const day = (s: string) => new Date(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

export default function PhotosToImprovePage() {
  const [user] = useAuthState(auth);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await fetch(`${API}${done ? '?done=1' : ''}`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setRows(d.data);
    } catch (e) { setRows([]); setError((e as Error).message); }
  }, [done]);
  useEffect(() => { setRows(null); void load(); }, [load]);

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
          <p className="c-page-sub">Rooms whose only photo was hidden. The website keeps showing that photo until the room has a better one.</p>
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
          <thead><tr><th>Photo now</th><th>Hotel</th><th>Room</th><th>{done ? 'Done' : 'Hidden'}</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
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
                  <button className="c-btn" disabled={busy === r.id} onClick={() => mark(r)}>{busy === r.id ? '…' : done ? 'Back to the list' : 'Done'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
