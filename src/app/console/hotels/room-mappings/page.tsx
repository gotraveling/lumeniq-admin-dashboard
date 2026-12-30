'use client';

/**
 * /console/hotels/room-mappings — match the same room across Hummingbird and RateHawk
 * for each hotel both sell (room_mappings table, hotel_data DB).
 *
 * Reads + writes both go through /api/admin/room-mappings/* so the
 * COLLECTIONS_ADMIN_KEY stays server-side (same convention as collections).
 *
 * A matched pair (auto_high, auto_med, confirmed, manual) makes B2B Search
 * show the two rates as one room. The page is the queue for the rest: pick a
 * hotel (most to check first), then say whether each suggested pair is the
 * same room, and pick the partner for rooms with none from the supplier's own
 * room list. hotel-api re-runs the matching weekly for new hotels and rooms.
 */
import { useEffect, useMemo, useState, useCallback } from 'react';
import { useConsoleRole } from '@/lib/useConsoleRole';
import Link from 'next/link';
import { viaResizer } from '@/lib/imageUrl';
import { roomNameDiff } from '@/lib/roomNameDiff';
import { roomSiteNote, type SiteCheck } from '@/lib/roomSiteNote';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';
import { Link2, Check, X, Save, RefreshCw, Search, ExternalLink, Undo2 } from 'lucide-react';

interface HotelRow {
  hotel_id: number;
  name: string | null;
  city: string | null;
  country: string | null;
  suppliers: string[];
  total: number;
  needs_review: number;
  to_check: number;
  not_sure?: number;
  no_match: number;
  matched: number;
}
interface MappingRow {
  id: number;
  canonical_id: number | null;
  hotel_id: number;
  room_key: string | null;
  hb_room_name: string | null;
  rh_room_name: string | null;
  confidence: number | string | null;
  status: string;
  /** Why the reviewer was not sure (status 'unsure'). */
  review_note?: string | null;
  /** Which supplier's room name the site shows for a matched pair; null = Hummingbird's. */
  display_name?: 'hummingbird' | 'ratehawk' | null;
  /** A name staff typed; shown instead of either supplier's. */
  custom_name?: string | null;
  /** What the AI recommends, and why. */
  suggested_name?: string | null;
  suggestion_reason?: string | null;
  /** What the AI saw in both suppliers' photos of this pair (hotel-api lib/roomPhotoCheck). */
  photo_check?: { verdict: string; hb: string; rh: string; why?: string | null; hbName?: string; rhName?: string; site?: SiteCheck | null } | null;
  updated_at?: string;
  updated_by?: string | null;
}
/** What a save sends; reason is kept in FirstClass Memory, for the AI to learn from. */
type Patch = Partial<MappingRow> & { reason?: string };
type Supplier = 'hummingbird' | 'ratehawk';
type Rooms = {
  hummingbird?: string[];
  ratehawk?: string[];
  /** Room photos by supplier, then room name. */
  photos?: Record<string, Record<string, string[]>>;
};

const MATCHED = new Set(['auto_high', 'auto_med', 'confirmed', 'manual']);
const SUPPLIER_LABEL: Record<string, string> = { hummingbird: 'Hummingbird', ratehawk: 'RateHawk' };

// Who matched a pair, in words.
function matchedBy(row: MappingRow): string {
  if (row.status === 'auto_high' || row.status === 'auto_med') return 'Same name';
  const who = row.updated_by && !['console', 'seed', 'match_rooms'].includes(row.updated_by)
    ? row.updated_by.split('@')[0] : null;
  return row.status === 'confirmed' ? `Confirmed${who ? ` by ${who}` : ''}` : `Picked${who ? ` by ${who}` : ''}`;
}

export default function RoomMappingsPage() {
  const [user] = useAuthState(auth);
  const [hotels, setHotels] = useState<HotelRow[]>([]);
  const [loadingHotels, setLoadingHotels] = useState(true);
  const [filter, setFilter] = useState('');
  const [onlyWork, setOnlyWork] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [rows, setRows] = useState<MappingRow[]>([]);
  const [rooms, setRooms] = useState<Rooms>({});
  const [loadingRows, setLoadingRows] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<RoomContent>({ rooms: {} });

  const loadHotels = useCallback(async () => {
    setLoadingHotels(true); setError(null);
    try {
      const r = await fetch('/api/admin/room-mappings/hotels', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      // API already sorts most to check first; keep its order.
      setHotels(Array.isArray(d) ? d : []);
    } catch (e) { setError((e as Error).message); }
    finally { setLoadingHotels(false); }
  }, []);

  const loadRows = useCallback(async (hotelId: number) => {
    setLoadingRows(true); setError(null);
    try {
      const [r, rr, rc] = await Promise.all([
        fetch(`/api/admin/room-mappings?hotelId=${hotelId}`, { cache: 'no-store' }),
        fetch(`/api/admin/room-mappings/rooms?hotelId=${hotelId}`, { cache: 'no-store' }),
        fetch(`/api/admin/room-mappings/content?hotelId=${hotelId}`, { cache: 'no-store' }),
      ]);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setRows(Array.isArray(d) ? d : []);
      setRooms(rr.ok ? await rr.json() : {});
      setContent(rc.ok ? await rc.json() : { rooms: {} });
    } catch (e) { setError((e as Error).message); }
    finally { setLoadingRows(false); }
  }, []);

  // Whether the AI may confirm pairs by itself yet.
  const [auto, setAuto] = useState<Auto | null>(null);
  // The rules and score from FirstClass Memory (topic room-matching).
  const [learned, setLearned] = useState<Learned | null>(null);
  const loadLearned = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/memory/room-matching', { cache: 'no-store' });
      if (r.ok) setLearned(await r.json());
      const a = await fetch('/api/admin/room-mappings/auto', { cache: 'no-store' });
      if (a.ok) setAuto(await a.json());
    } catch { /* the page works without it */ }
  }, []);
  useEffect(() => { loadHotels(); loadLearned(); }, [loadHotels, loadLearned]);

  const [asking, setAsking] = useState(false);
  async function suggestAgain() {
    if (selected == null) return;
    setAsking(true); setError(null);
    try {
      const r = await fetch('/api/admin/room-mappings/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hotelId: selected }) });
      const d = await r.json();
      if (!r.ok || d.failed) throw new Error('The AI did not answer. Try again in a minute.');
      await loadRows(selected); loadHotels();
    } catch (e) { setError((e as Error).message); }
    finally { setAsking(false); }
  }

  function pickHotel(hotelId: number) {
    setSelected(hotelId);
    loadRows(hotelId);
    // Keep the hotel in the address so the page can be linked straight to it.
    const sp = new URLSearchParams(window.location.search);
    sp.set('hotelId', String(hotelId));
    window.history.replaceState(null, '', `${window.location.pathname}?${sp.toString()}`);
  }

  // Opened from a link (?hotelId=…, any supplier id of the hotel): go straight
  // to that hotel, no searching (Tina, 25 Nov 2026).
  useEffect(() => {
    const id = parseInt(new URLSearchParams(window.location.search).get('hotelId') || '', 10);
    if (Number.isInteger(id)) pickHotel(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A person writes a room's description (or clears it).
  async function saveDescription(roomName: string, description: string) {
    if (selected == null) return;
    setError(null);
    try {
      const r = await fetch('/api/admin/room-mappings/content', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hotelId: selected, room_name: roomName, description, updated_by: user?.email || 'console' }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      const rc = await fetch(`/api/admin/room-mappings/content?hotelId=${selected}`, { cache: 'no-store' });
      if (rc.ok) setContent(await rc.json());
    } catch (e) { setError((e as Error).message); }
  }

  // PUT a single row. Patch carries only the changed keys; the API bumps
  // updated_at itself. The returned row replaces the local one and the hotel
  // counts refresh, since a change moves rooms between sections.
  async function saveRow(id: number, patch: Patch) {
    setError(null);
    try {
      const r = await fetch(`/api/admin/room-mappings/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, updated_by: user?.email || 'console' }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...d } : row)));
      loadHotels();
      loadLearned();
    } catch (e) { setError((e as Error).message); }
  }

  // Picking the name to show also says the two rooms are the same, so a pair
  // takes one click (Tanmay, 29 Dec 2026). null = Hummingbird's name.
  const sameRoom = (id: number, which: Supplier) =>
    saveRow(id, { status: 'confirmed', display_name: which === 'hummingbird' ? null : which });
  // A full name: one of the two suppliers' as it is, or our own wording.
  const pickName = (row: MappingRow, name: string) => {
    const n = name.replace(/\s+/g, ' ').trim();
    const status = MATCHED.has(row.status) ? row.status : 'confirmed';
    if (n === row.hb_room_name) return saveRow(row.id, { status, display_name: null });
    if (n === row.rh_room_name) return saveRow(row.id, { status, display_name: 'ratehawk' });
    return saveRow(row.id, { status, custom_name: n });
  };

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return hotels.filter((h) =>
      (!onlyWork || h.to_check + h.no_match > 0)
      && (!q || [h.name, h.city, h.country].some((v) => v?.toLowerCase().includes(q))));
  }, [hotels, filter, onlyWork]);

  const hotel = hotels.find((h) => h.hotel_id === selected)
    || hotels.find((h) => rows.some((r) => r.hotel_id === h.hotel_id));
  const toCheck = rows.filter((r) => r.status === 'review_low');
  // A row whose room the supplier no longer lists (renamed or removed since the
  // match run) has no photos and nothing to match; it goes in its own list.
  const isOld = (r: MappingRow) => (r.status === 'hb_only' && !!r.hb_room_name && !!rooms.hummingbird && !rooms.hummingbird.includes(r.hb_room_name))
    || (r.status === 'rh_only' && !!r.rh_room_name && !!rooms.ratehawk && !rooms.ratehawk.some((n) => r.rh_room_name!.startsWith(n)));
  const unmatched = rows.filter((r) => r.status === 'hb_only' || r.status === 'rh_only');
  const noMatch = unmatched.filter((r) => !isOld(r));
  const oldNames = unmatched.filter(isOld);
  const matched = rows.filter((r) => MATCHED.has(r.status));
  const notSame = rows.filter((r) => r.status === 'rejected');
  const unsure = rows.filter((r) => r.status === 'unsure');
  // RateHawk rooms nobody has paired yet go first in the pick list.
  const usedRh = new Set(rows.filter((r) => MATCHED.has(r.status) || r.status === 'review_low').map((r) => r.rh_room_name));
  const rhOptions = [...(rooms.ratehawk || [])].sort((a, b) => Number(usedRh.has(a)) - Number(usedRh.has(b)));
  const totals = hotels.reduce((t, h) => ({ check: t.check + h.to_check, none: t.none + h.no_match }), { check: 0, none: 0 });

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">
            <Link2 size={20} style={{ verticalAlign: '-3px', marginRight: 6 }} />Room matching
          </h1>
          <p className="c-page-sub" style={{ maxWidth: 720 }}>
            Hummingbird and RateHawk both sell these hotels but name the same room differently.
            Once two rooms are matched, B2B Search shows them as one room with both prices.
            New hotels and rooms are matched every Monday; anything unsure lands here.
          </p>
        </div>
        <button className="c-btn" disabled={loadingHotels} onClick={() => loadHotels()}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <div className="c-error">Error: {error}</div>}
      {learned && <LearnedCard learned={learned} auto={auto} onChanged={loadLearned} />}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start', marginTop: 8 }}>
        {/* Hotel list, most to check first */}
        <div className="c-card" style={{ padding: 12, flex: '1 1 300px', maxWidth: 380 }}>
          <div className="c-label" style={{ marginBottom: 4 }}>
            {hotels.length} hotels · {totals.check} to check · {totals.none} with no match
          </div>
          <div style={{ position: 'relative', margin: '8px 0' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--c-fg-muted)' }} />
            <input
              className="c-input"
              style={{ paddingLeft: 30, width: '100%' }}
              placeholder="Hotel, city or country"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, marginBottom: 8 }}>
            <input type="checkbox" checked={onlyWork} onChange={(e) => setOnlyWork(e.target.checked)} />
            Only hotels with rooms to sort out
          </label>
          {loadingHotels ? (
            <div className="c-loading">Loading…</div>
          ) : shown.length === 0 ? (
            <div className="c-empty">No hotels here.</div>
          ) : (
            <div style={{ display: 'grid', gap: 4, maxHeight: '70vh', overflowY: 'auto' }}>
              {shown.map((h) => (
                <button
                  key={h.hotel_id}
                  className="c-btn"
                  style={{
                    display: 'block', textAlign: 'left', height: 'auto', padding: '8px 10px',
                    ...(selected === h.hotel_id
                      ? { background: 'var(--c-accent-soft)', borderColor: 'var(--c-accent)' }
                      : {}),
                  }}
                  onClick={() => pickHotel(h.hotel_id)}
                >
                  <div style={{ fontWeight: 600 }}>{h.name || `Hotel #${h.hotel_id}`}</div>
                  <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>
                    {[h.city, h.country].filter(Boolean).join(', ')}
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                    {h.to_check > 0 && <span className="c-pill c-pill-warn">{h.to_check} to check</span>}
                    {(h.not_sure || 0) > 0 && <span className="c-pill c-pill-warn">{h.not_sure} not sure</span>}
                    {h.no_match > 0 && <span className="c-pill c-pill-muted">{h.no_match} no match</span>}
                    {h.to_check + h.no_match === 0 && <span className="c-pill c-pill-success">done</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Selected hotel */}
        <div style={{ flex: '3 1 480px', minWidth: 0 }}>
          {selected == null ? (
            <div className="c-empty">Pick a hotel to see its rooms.</div>
          ) : (
            <>
              <div className="c-card" style={{ padding: 14, marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 600 }}>{hotel?.name || content.hotel?.name || `Hotel #${selected}`}</div>
                    <div className="c-page-sub">
                      {[hotel?.city || content.hotel?.city, hotel?.country || content.hotel?.country].filter(Boolean).join(', ')}
                      {hotel?.suppliers?.length ? ` · sold by ${hotel.suppliers.map((s) => SUPPLIER_LABEL[s] || s).join(' and ')}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {toCheck.length + noMatch.length > 0 && (
                      <button className="c-btn" disabled={asking || loadingRows} onClick={suggestAgain}>
                        <RefreshCw size={13} className={asking ? 'animate-spin' : undefined} /> {asking ? 'Asking the AI…' : 'Suggest again'}
                      </button>
                    )}
                    <Link className="c-btn" href={`/console/hotels/search?hotelId=${selected}`}>
                      <ExternalLink size={13} /> Open in B2B Search
                    </Link>
                  </div>
                </div>
              </div>

              {loadingRows ? (
                <div className="c-loading">Loading rooms…</div>
              ) : (
                <>
                  {rows.length === 0 && <div className="c-empty" style={{ marginBottom: 14 }}>No rooms to match for this hotel.</div>}
                  <Section
                    title={`To check (${toCheck.length})`}
                    hint="Same room? Click Use this name on the name to show, or type your own; that matches them. If not, say why: the AI learns from it."
                    rows={toCheck}
                    render={(row) => (
                      <PairRow key={row.id} row={row} photos={rooms.photos} onUseName={(which) => sameRoom(row.id, which)} onName={(n) => pickName(row, n)}>
                        <NotSameButton onSave={(reason) => saveRow(row.id, { status: 'rejected', reason })} />
                        <NotSureButton onSave={(why) => saveRow(row.id, { status: 'unsure', review_note: why })} />
                      </PairRow>
                    )}
                  />
                  {unsure.length > 0 && (
                    <Section
                      title={`Not sure (${unsure.length})`}
                      hint="Someone wasn't sure. Kept apart in search until decided. Use this name matches them."
                      rows={unsure}
                      render={(row) => (
                        <PairRow key={row.id} row={row} note={row.review_note ? `Why: ${row.review_note}` : undefined} photos={rooms.photos}
                                 onUseName={(which) => sameRoom(row.id, which)} onName={(n) => pickName(row, n)}>
                          <NotSameButton onSave={(reason) => saveRow(row.id, { status: 'rejected', reason })} />
                        </PairRow>
                      )}
                    />
                  )}
                  <Section
                    title={`No match yet (${noMatch.length})`}
                    hint="Pick the other supplier's room, then the name to show. Leave it if they don't sell it."
                    rows={noMatch}
                    render={(row) => (
                      <PickRow key={row.id} row={row} rhOptions={rhOptions} hbOptions={rooms.hummingbird || []}
                               used={usedRh} onSave={saveRow} photos={rooms.photos} />
                    )}
                  />
                  <Section
                    title={`Matched (${matched.length})`}
                    hint="Shown as one room in search."
                    rows={matched}
                    render={(row) => (
                      <PairRow key={row.id} row={row} note={matchedBy(row)} photos={rooms.photos} matched
                               onUseName={(which) => saveRow(row.id, { display_name: which === 'hummingbird' ? null : which })} onName={(n) => pickName(row, n)}>
                        <NotSameButton onSave={(reason) => saveRow(row.id, { status: 'rejected', reason })} />
                      </PairRow>
                    )}
                  />
                  <Section
                    title={`Not the same (${notSame.length})`}
                    hint="Kept apart in search. Restore puts the pair back in To check. Or pick a different room."
                    rows={notSame}
                    render={(row) => (
                      <PickRow key={row.id} row={row} rhOptions={rhOptions} hbOptions={rooms.hummingbird || []}
                               used={usedRh} onSave={saveRow} photos={rooms.photos} />
                    )}
                  />
                  {oldNames.length > 0 && (
                    <details className="c-card" style={{ padding: 14, marginBottom: 14 }}>
                      <summary style={{ fontWeight: 600, cursor: 'pointer' }}>Old room names ({oldNames.length})</summary>
                      <div className="c-page-sub" style={{ margin: '6px 0 10px' }}>
                        The supplier has renamed or removed these rooms since they were matched, so they have no photos. Nothing to do here.
                      </div>
                      <div style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                        {oldNames.map((r) => <div key={r.id}>{r.hb_room_name || r.rh_room_name}</div>)}
                      </div>
                    </details>
                  )}
                  <Descriptions rooms={rooms} content={content} onSave={saveDescription} />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function Section({ title, hint, rows, render }: {
  title: string; hint: string; rows: MappingRow[]; render: (row: MappingRow) => React.ReactNode;
}) {
  if (!rows.length) return null;
  return (
    <div className="c-card" style={{ padding: 14, marginBottom: 14 }}>
      <div style={{ fontWeight: 600 }}>{title}</div>
      <div className="c-page-sub" style={{ marginBottom: 10 }}>{hint}</div>
      <div style={{ display: 'grid', gap: 8 }}>{rows.map(render)}</div>
    </div>
  );
}

type Photos = Rooms['photos'];

type RoomContent = {
  rooms: Record<string, { description: string; source: string }>;
  hotel?: { name?: string; city?: string; country?: string } | null;
};
const SOURCE_LABEL: Record<string, string> = { hummingbird: 'From Hummingbird', ratehawk: 'From RateHawk', manual: 'Written by us' };

// Every room the suppliers list, with the description the hotel page shows
// when the live supplier sends none. A matched room shares its partner's text.
// Rooms with no text are listed first: those are the ones to write.
function Descriptions({ rooms, content, onSave }: {
  rooms: Rooms; content: RoomContent; onSave: (roomName: string, description: string) => Promise<void>;
}) {
  const list = [
    ...(rooms.hummingbird || []).map((n) => ({ n, s: 'Hummingbird' })),
    ...(rooms.ratehawk || []).map((n) => ({ n, s: 'RateHawk' })),
  ].sort((a, b) => Number(!!content.rooms[a.n]) - Number(!!content.rooms[b.n]));
  if (!list.length) return null;
  const missing = list.filter((x) => !content.rooms[x.n]).length;
  return (
    <div className="c-card" style={{ padding: 14, marginBottom: 14 }}>
      <div style={{ fontWeight: 600 }}>Room descriptions ({missing} without)</div>
      <div className="c-page-sub" style={{ marginBottom: 10 }}>
        Shown on the hotel page when the supplier sends none. Matching a room above gives it the other supplier&apos;s text.
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        {list.map(({ n, s }) => <DescriptionRow key={`${s}:${n}`} name={n} supplier={s} current={content.rooms[n]} onSave={onSave} />)}
      </div>
    </div>
  );
}

function DescriptionRow({ name, supplier, current, onSave }: {
  name: string; supplier: string; current?: { description: string; source: string };
  onSave: (roomName: string, description: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(current?.description || '');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!editing) setText(current?.description || ''); }, [current, editing]);
  return (
    <div style={{ borderTop: '1px solid var(--c-line)', paddingTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <div>
          <span style={{ fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'uppercase', letterSpacing: 0.4, marginRight: 8 }}>{supplier}</span>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{name}</span>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {current && <span className="c-pill c-pill-muted">{SOURCE_LABEL[current.source] || current.source}</span>}
          {!current && <span className="c-pill c-pill-warn">No description</span>}
          {!editing && <button className="c-btn" onClick={() => setEditing(true)}>{current ? 'Edit' : 'Write one'}</button>}
        </div>
      </div>
      {editing ? (
        <div style={{ marginTop: 6 }}>
          <textarea className="c-input" rows={4} style={{ width: '100%' }} value={text} onChange={(e) => setText(e.target.value)} />
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <button className="c-btn c-btn-primary" disabled={saving} onClick={async () => {
              setSaving(true); await onSave(name, text); setSaving(false); setEditing(false);
            }}><Save size={13} /> Save</button>
            <button className="c-btn" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : current ? (
        <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', marginTop: 4, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {current.description.replace(/<[^>]+>/g, ' ')}
        </div>
      ) : null}
    </div>
  );
}

// Exact room name first. RateHawk rate names can add a bed note to the room
// name ("… (full double bed) (bed type is subject to availability)"), so fall
// back to the longest room name the matched name starts with.
function photosFor(bySupplier: Record<string, string[]> | undefined, name: string): string[] | undefined {
  if (!bySupplier) return undefined;
  if (bySupplier[name]) return bySupplier[name];
  const key = Object.keys(bySupplier)
    .filter((k) => name.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? bySupplier[key] : undefined;
}

// Up to six of the supplier's own photos for this room, so the two rooms can be
// compared by eye before saying they are the same. Click opens the full photo.
function RoomPhotos({ urls, supplier }: { urls?: string[]; supplier?: string }) {
  if (!urls?.length) return <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 4 }}>{supplier ? `${supplier} has no photo of this room` : 'No photos'}</div>;
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viaResizer(u, 400)} alt="" loading="lazy"
               style={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 4, background: 'var(--c-line)' }} />
        </a>
      ))}
    </div>
  );
}

function RoomName({ supplier, name, photos, fallback, nameChoice }: {
  supplier: string; name: string | null; photos?: Photos;
  /** A matched partner's photos, shown when this supplier has none for the room. */
  fallback?: { label: string; urls?: string[] };
  /** Matched pairs: whether this name is the one shown, and how to pick it. */
  nameChoice?: { shown: boolean; onUse: () => void };
}) {
  const key = supplier === 'Hummingbird' ? 'hummingbird' : 'ratehawk';
  const own = photos && name ? photosFor(photos[key], name) : undefined;
  return (
    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
      <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'uppercase', letterSpacing: 0.4 }}>{supplier}</div>
      <div style={{ fontSize: 13.5 }}>{name || '—'}</div>
      {nameChoice && (nameChoice.shown
        ? <div style={{ fontSize: 12, color: 'var(--c-accent)', fontWeight: 600, marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Check size={12} /> Name shown</div>
        : <button className="c-btn" style={{ marginTop: 4, height: 26, fontSize: 12 }} onClick={nameChoice.onUse}>Use this name</button>)}
      {photos && name ? (
        own?.length || !fallback?.urls?.length
          ? <RoomPhotos urls={own} supplier={supplier} />
          : <>
              <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 4 }}>No photos from {supplier}. {fallback.label} photos:</div>
              <RoomPhotos urls={fallback.urls} />
            </>
      ) : null}
    </div>
  );
}

// What the AI saw in the photos, in words. Nothing until it has looked at this pair.
function photoNote(row: MappingRow): string | null {
  const p = row.photo_check;
  if (!p || p.hbName !== row.hb_room_name || p.rhName !== row.rh_room_name) return null;
  if (p.hb === 'none' || p.rh === 'none') return p.site ? null : 'a supplier has none, the hotel website has not been checked yet';
  if (p.verdict === 'same' && p.hb === 'room' && p.rh === 'room') return `look like the same room${p.why ? `. ${p.why}` : ''}`;
  if (p.verdict === 'different') return `look different${p.why ? `. ${p.why}` : ''}`;
  if (p.hb === 'outside' || p.rh === 'outside') return `${[p.hb === 'outside' && 'Hummingbird', p.rh === 'outside' && 'RateHawk'].filter(Boolean).join(' and ')} shows only the view or outside, not the room`;
  return 'do not show enough to tell';
}

// The name to show, in full: the AI's suggestion (one click) or our own wording.
function NameLine({ row, matched, onName }: { row: MappingRow; matched?: boolean; onName: (name: string) => void }) {
  const [typing, setTyping] = useState(false);
  const current = row.custom_name || row.suggested_name || row.hb_room_name || '';
  const [text, setText] = useState(current);
  const suggestion = !matched ? row.suggested_name : null;
  const nameDiff = roomNameDiff(row.hb_room_name, row.rh_room_name);
  const seen = row.photo_check;
  const site = seen && seen.hbName === row.hb_room_name && seen.rhName === row.rh_room_name ? roomSiteNote(seen.site) : null;
  const save = () => { if (text.trim()) { onName(text); setTyping(false); } };
  return (
    <div style={{ flex: '1 1 100%', fontSize: 13.5, display: 'grid', gap: 6 }}>
      {!matched && row.suggestion_reason && <div style={{ color: 'var(--c-fg-soft)' }}>AI: {row.suggestion_reason}</div>}
      {!matched && nameDiff && <div style={{ color: 'var(--c-fg)' }}>Check: {nameDiff}</div>}
      {!matched && photoNote(row) && <div style={{ color: 'var(--c-fg-soft)' }}>Photos: {photoNote(row)}</div>}
      {!matched && site && (
        <div style={{ color: 'var(--c-fg-soft)' }}>
          Hotel website: {site.text}{site.url && <> · <a href={site.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>Open</a></>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {typing ? (
          <>
            <input className="c-input" autoFocus aria-label="Room name to show" maxLength={160} value={text} style={{ flex: '1 1 260px', maxWidth: 520 }}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setTyping(false); }} />
            <button className="c-btn c-btn-primary" disabled={!text.trim()} onClick={save}>Use this name</button>
            <button className="c-btn" onClick={() => setTyping(false)}>Cancel</button>
          </>
        ) : (
          <>
            {matched && row.custom_name && <span><Check size={12} /> Name shown: <strong>{row.custom_name}</strong></span>}
            {suggestion && <><span>Suggested name: <strong>{suggestion}</strong></span>
              <button className="c-btn c-btn-primary" onClick={() => onName(suggestion)}>Use this name</button></>}
            <button className="c-btn" onClick={() => { setText(current); setTyping(true); }}>{matched ? 'Change name' : 'Type a name'}</button>
          </>
        )}
      </div>
    </div>
  );
}

// "Not the same": one more click says what differs, which is what the AI learns from.
const DIFFERENT = ['View', 'Size or bedrooms', 'Pool', 'Beds', 'Building or area', 'Room level'];
function NotSameButton({ onSave }: { onSave: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState('');
  if (!open) return <button className="c-btn" onClick={() => setOpen(true)}><X size={13} /> Not the same</button>;
  return (
    <span role="group" aria-label="What is different?" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={{ fontSize: 13 }}>What is different?</span>
      {DIFFERENT.map((d) => <button key={d} className="c-btn" onClick={() => onSave(`Different ${d.toLowerCase()}`)}>{d}</button>)}
      <input className="c-input" aria-label="Something else" placeholder="Something else" value={other} onChange={(e) => setOther(e.target.value)} style={{ width: 170 }}
        onKeyDown={(e) => { if (e.key === 'Enter' && other.trim()) onSave(other.trim()); if (e.key === 'Escape') setOpen(false); }} />
      {other.trim() && <button className="c-btn c-btn-primary" onClick={() => onSave(other.trim())}>Save</button>}
      <button className="c-btn" onClick={() => setOpen(false)}>Cancel</button>
    </span>
  );
}

type Learned = {
  rules: string[]; waiting: string[];
  score: { judged: number; accepted: number; rightPct: number | null };
};
type Auto = { on: boolean; judged: number; kept: number; keptPct: number | null; ready: boolean };
// What the AI follows on this page, and a box to teach it something new.
function LearnedCard({ learned, auto, onChanged }: { learned: Learned; auto: Auto | null; onChanged: () => void }) {
  const { isAdmin } = useConsoleRole();
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true); setSaid('');
    try {
      const r = await fetch('/api/admin/memory/room-matching', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Not saved. Try again.');
      setText(''); onChanged();
      setSaid(d.status === 'in use' ? 'Saved. The AI uses it from the next suggestion.' : d.status === 'waiting for approval' ? 'Saved. Tina needs to approve it first.' : `It is ${d.status}.`);
    } catch (e) { setSaid((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <details className="c-card" style={{ padding: 14, marginTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        What the AI has learned{learned.score.judged ? `: staff kept ${learned.score.accepted} of ${learned.score.judged} suggestions (${learned.score.rightPct}%)` : ''}
      </summary>
      {auto?.on && (
        <div style={{ fontSize: 13.5, marginTop: 10 }}>
          {auto.ready
            ? 'The AI now confirms a pair by itself when the names and both photos agree. They show as “Confirmed by AI” under Matched; click Not the same to undo one. One pair in ten still comes to you.'
            : `The AI confirms pairs by itself once staff keep 95% of the pairs where the names and both photos agree. Now ${auto.kept} of the last ${auto.judged}${auto.keptPct == null ? '' : ` (${auto.keptPct}%)`}.`}
        </div>
      )}
      <ul style={{ margin: '10px 0', paddingLeft: 18, fontSize: 13.5, display: 'grid', gap: 4, listStyle: 'disc' }}>
        {learned.rules.map((x) => <li key={x}>{x}</li>)}
        {learned.waiting.map((x) => <li key={`w${x}`} style={{ color: 'var(--c-fg-soft)' }}>{x} <span className="c-pill c-pill-warn">waiting for approval</span></li>)}
      </ul>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="c-input" aria-label="Teach the AI a rule" placeholder="Teach it a rule, e.g. Honeymoon rooms are their own category" value={text} maxLength={400}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim().length > 4 && !busy) void add(); }} style={{ flex: '1 1 300px' }} />
        <button className="c-btn" disabled={busy || text.trim().length < 5} onClick={add}>Add rule</button>
        {isAdmin && <Link className="c-btn" href="/console/memory?topic=room-matching">Edit rules</Link>}
      </div>
      {said && <div className="c-page-sub" role="status" style={{ marginTop: 6 }}>{said}</div>}
    </details>
  );
}

// "Not sure": opens a box to say why, so whoever decides later knows what to check.
function NotSureButton({ onSave }: { onSave: (why: string) => void }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  if (!open) return <button className="c-btn" onClick={() => setOpen(true)}>Not sure</button>;
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input className="c-input" autoFocus placeholder="Why?" value={why} onChange={(e) => setWhy(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && why.trim()) onSave(why.trim()); if (e.key === 'Escape') setOpen(false); }}
        style={{ width: 220 }} />
      <button className="c-btn c-btn-primary" disabled={!why.trim()} onClick={() => onSave(why.trim())}>Save</button>
      <button className="c-btn" onClick={() => setOpen(false)}>Cancel</button>
    </span>
  );
}

function PairRow({ row, note, photos, matched, onUseName, onName, children }: {
  row: MappingRow; note?: string; photos?: Photos; children: React.ReactNode;
  /** A pair people trust: each side may lend its photos to the other. */
  matched?: boolean;
  onUseName?: (which: 'hummingbird' | 'ratehawk') => void;
  /** Use a full name: the AI's suggestion, or one typed here. */
  onName?: (name: string) => void;
}) {
  const hb = photos && row.hb_room_name ? photosFor(photos.hummingbird, row.hb_room_name) : undefined;
  const rh = photos && row.rh_room_name ? photosFor(photos.ratehawk, row.rh_room_name) : undefined;
  // Only a matched pair shows a name; before that both sides offer the choice.
  const shown = !matched || row.custom_name ? null : row.display_name === 'ratehawk' ? 'ratehawk' : 'hummingbird';
  const choice = (which: 'hummingbird' | 'ratehawk') =>
    onUseName && row.hb_room_name && row.rh_room_name ? { shown: shown === which, onUse: () => onUseName(which) } : undefined;
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap', borderTop: '1px solid var(--c-line)', paddingTop: 8 }}>
      <RoomName supplier="Hummingbird" name={row.hb_room_name} photos={photos}
                fallback={matched ? { label: 'RateHawk', urls: rh } : undefined} nameChoice={choice('hummingbird')} />
      <RoomName supplier="RateHawk" name={row.rh_room_name} photos={photos}
                fallback={matched ? { label: 'Hummingbird', urls: hb } : undefined} nameChoice={choice('ratehawk')} />
      {note && <span className="c-pill c-pill-muted">{note}</span>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{children}</div>
      {onName && row.hb_room_name && row.rh_room_name && <NameLine row={row} matched={matched} onName={onName} />}
    </div>
  );
}

// A room without a partner: choose one from the other supplier's list. Saving
// stores the pair as picked by hand (manual), which search trusts.
function PickRow({ row, rhOptions, hbOptions, used, onSave, photos }: {
  row: MappingRow; rhOptions: string[]; hbOptions: string[]; used: Set<string | null>; photos?: Photos;
  onSave: (id: number, patch: Patch) => void;
}) {
  const pickRh = !!row.hb_room_name;            // usual case: HB room needs a RateHawk partner
  const options = pickRh ? rhOptions : hbOptions;
  const [choice, setChoice] = useState('');
  // Same as a suggested pair: the name to show is picked and the rooms matched in one click.
  const match = (which: Supplier) => onSave(row.id, {
    ...(pickRh ? { rh_room_name: choice } : { hb_room_name: choice }),
    status: 'manual', display_name: which === 'hummingbird' ? null : which,
  });
  const nameChoice = (which: Supplier) => (choice ? { shown: false, onUse: () => match(which) } : undefined);
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap', borderTop: '1px solid var(--c-line)', paddingTop: 8 }}>
      {pickRh ? <RoomName supplier="Hummingbird" name={row.hb_room_name} photos={photos} nameChoice={nameChoice('hummingbird')} /> : null}
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
          {pickRh ? 'RateHawk' : 'Hummingbird'}
        </div>
        <select className="c-select" style={{ width: '100%' }} value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">
            {row.status === 'rejected' && row.rh_room_name ? `Not: ${row.rh_room_name}` : 'Pick the matching room…'}
          </option>
          {options.map((n) => (
            <option key={n} value={n}>{n}{pickRh && used.has(n) ? ' (already matched)' : ''}</option>
          ))}
        </select>
        {choice && (
          <button className="c-btn" style={{ marginTop: 4, height: 26, fontSize: 12 }} onClick={() => match(pickRh ? 'ratehawk' : 'hummingbird')}>Use this name</button>
        )}
        {choice && photos ? <RoomPhotos urls={photosFor(photos[pickRh ? 'ratehawk' : 'hummingbird'], choice)} /> : null}
      </div>
      {!pickRh ? <RoomName supplier="RateHawk" name={row.rh_room_name} photos={photos} nameChoice={nameChoice('ratehawk')} /> : null}
      {row.status === 'rejected' && row.review_note && <span className="c-pill c-pill-muted">{row.review_note}</span>}
      {/* Ticked "Not the same" by mistake: back to To check, to decide again. */}
      {row.status === 'rejected' && row.hb_room_name && row.rh_room_name && (
        <button className="c-btn" onClick={() => onSave(row.id, { status: 'review_low' })}>
          <Undo2 size={13} /> Restore
        </button>
      )}
    </div>
  );
}
