'use client';

/**
 * One property of our own supplier (Go Travel): details and photos, rooms and
 * rate plans, the rates calendar, and the bookings holding its units.
 *
 * Saving a live property updates the hotel catalogue and search straight away
 * (hotel-api lib/directSync.js). Rates and units are read live at search and
 * booking time, so calendar changes need no sync.
 */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadPhotos, smallNote } from '@/lib/photoUpload';
import RatesCalendar from './RatesCalendar';
import RoomsEditor from './RoomsEditor';
import { api, jsonInit, type Property } from './directApi';
import { useCrumbNames } from '@/lib/consoleCrumbs';

type Sync = { hotelId?: number | null; status?: string; error?: string; public?: boolean } | null;
type Hold = {
  id: number; reference: string; status: 'held' | 'confirmed' | 'released'; units: number; net_total: number;
  currency: string; guest_name: string | null; check_in: string; check_out: string; room_name: string;
  plan_name: string; is_test: boolean; created_at: string;
};

const DETAIL_FIELDS = [
  'name', 'property_type', 'address_line', 'city', 'region', 'postcode', 'country', 'latitude', 'longitude',
  'star_rating', 'description', 'amenities', 'check_in_time', 'check_out_time', 'contact_email', 'contact_phone', 'linked_hotel_id',
] as const;

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Google address search (Places API, key CONSOLE_PLACES_KEY: works only from
// the console). Picking a suggestion fills the address and the map position,
// so nobody has to copy numbers out of Google Maps (Tina, 23 Dec 2026).
const PLACES_KEY = process.env.NEXT_PUBLIC_GOOGLE_PLACES_KEY || '';
type Suggestion = { id: string; text: string };

function AddressSearch({ onPick }: { onPick: (patch: Record<string, string>) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<Suggestion[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const picked = useRef('');
  const [session] = useState(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())));
  useEffect(() => {
    if (q.trim().length < 4 || q === picked.current) { setList([]); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': PLACES_KEY },
          body: JSON.stringify({ input: q, sessionToken: session }),
        });
        const d = await r.json();
        if (!r.ok) { setMsg(d?.error?.message || 'Address search is not working.'); return; }
        setMsg(null);
        setList((d.suggestions || []).filter((x: any) => x.placePrediction)
          .map((x: any) => ({ id: x.placePrediction.placeId, text: x.placePrediction.text.text })).slice(0, 5));
      } catch { setMsg('Address search is not working.'); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, session]);

  const pick = async (s: Suggestion) => {
    picked.current = s.text; setList([]); setQ(s.text);
    try {
      const r = await fetch(`https://places.googleapis.com/v1/places/${s.id}?sessionToken=${session}`, {
        headers: { 'X-Goog-Api-Key': PLACES_KEY, 'X-Goog-FieldMask': 'location,addressComponents' },
      });
      const d = await r.json();
      if (!r.ok || !d.location) { setMsg(d?.error?.message || 'Could not read that address.'); return; }
      const part = (type: string, short = false) => {
        const c = (d.addressComponents || []).find((x: any) => x.types?.includes(type));
        return c ? (short ? c.shortText : c.longText) : '';
      };
      const street = [part('subpremise'), part('street_number')].filter(Boolean).join('/');
      onPick({
        address_line: [street, part('route')].filter(Boolean).join(' '),
        city: part('locality') || part('postal_town') || part('administrative_area_level_2'),
        region: part('administrative_area_level_1', true),
        postcode: part('postal_code'),
        country: part('country'),
        latitude: String(d.location.latitude),
        longitude: String(d.location.longitude),
      });
      setMsg('Address and map position filled in. Check them, then Save details.');
    } catch { setMsg('Could not read that address.'); }
  };

  if (!PLACES_KEY) return null;
  return (
    <div style={{ position: 'relative' }}>
      <label className="c-label" htmlFor="p-find">Find the address</label>
      <input id="p-find" name="fc-find" className="c-input" autoComplete="off" placeholder="Start typing the building address, e.g. 1 Sutherland St Cremorne"
        value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%' }} />
      {list.length > 0 && (
        <ul role="listbox" style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, margin: 0, padding: 4, listStyle: 'none', background: 'var(--c-surface, #fff)', border: '1px solid var(--c-border, #ddd)', borderRadius: 6, boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }}>
          {list.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => void pick(s)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', background: 'none', border: 0, cursor: 'pointer', fontSize: 14 }}>{s.text}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="c-field-help" style={{ marginTop: 4 }}>{msg || 'Pick the address to fill the street, suburb, postcode and map position.'}</div>
    </div>
  );
}

export default function PropertyPage() {
  const { id, pid } = useParams<{ id: string; pid: string }>();
  const [prop, setProp] = useState<Property | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [sync, setSync] = useState<Sync>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useCrumbNames(prop ? {
    [`/console/suppliers/${id}`]: prop.supplier_name,
    [`/console/suppliers/${id}/properties`]: null,
    [`/console/suppliers/${id}/properties/${pid}`]: prop.name,
  } : null);

  // dirty: details typed but not saved yet. Other saves (Go live, photos)
  // return the property too, and used to reset the form from it, which wiped
  // an unsaved description (Tina, 23 Dec 2026). Now only a load or a details
  // save refills the form.
  const [dirty, setDirty] = useState(false);
  // Boxes whose value could not be saved, with the reason. The rest of the
  // details still save, so one wrong box never throws away the description.
  const [bad, setBad] = useState<Record<string, string>>({});
  const draftKey = `fc-property-draft-${pid}`;
  const edit = (patch: Record<string, any>) => {
    setForm((f) => ({ ...f, ...patch })); setDirty(true);
    setBad((b) => { const n = { ...b }; for (const k of Object.keys(patch)) delete n[k]; return n; });
  };
  const fromServer = (p: Property) => Object.fromEntries(DETAIL_FIELDS.map((k) => [k, k === 'amenities' ? (p.amenities || []).join(', ') : (p as any)[k] ?? '']));
  /** keep: typed values to put back over the saved ones (the boxes that did not save). */
  const take = (p: Property, refill = true, keep: Record<string, any> = {}) => {
    setProp(p);
    if (!refill) return;
    setForm({ ...fromServer(p), ...keep });
    const still = Object.keys(keep).length > 0;
    setDirty(still);
    if (!still) { try { localStorage.removeItem(draftKey); } catch { /* private mode */ } }
  };

  // Draft copy in this browser while typing. If a save fails, the tab closes
  // or the computer restarts, the typing comes back on the next visit.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => { try { localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), form })); } catch { /* full or private */ } }, 500);
    return () => clearTimeout(t);
  }, [dirty, form, draftKey]);
  const [restored, setRestored] = useState<number | null>(null);
  const discardDraft = () => {
    try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
    if (prop) { setForm(fromServer(prop)); setDirty(false); setBad({}); }
    setRestored(null);
  };
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const load = useCallback(async () => {
    try {
      const [p, h] = await Promise.all([api(`properties/${pid}`), api(`holds?propertyId=${pid}`)]);
      // Read the draft before take(), which clears it.
      let saved: any = null;
      try { saved = JSON.parse(localStorage.getItem(`fc-property-draft-${pid}`) || 'null'); } catch { /* no draft */ }
      take(p); setHolds(h);
      try {
        const server = fromServer(p);
        if (saved?.form && DETAIL_FIELDS.some((k) => String(saved.form[k] ?? '') !== String(server[k] ?? ''))) {
          setForm({ ...server, ...saved.form }); setDirty(true); setRestored(saved.at || Date.now());
        }
      } catch { /* no draft */ }
    } catch (e: any) { setErr(e.message); }
  }, [pid]);
  useEffect(() => { void load(); }, [load]);

  // "Find in search" opens on the first stay that can be sold, so staff land on
  // rates rather than an empty result for the search page's default dates.
  const [firstStay, setFirstStay] = useState<{ checkIn: string; checkOut: string } | null>(null);
  const firstRoomId = prop?.rooms.find((r) => r.active && r.plans.length)?.id;
  useEffect(() => {
    if (!firstRoomId) { setFirstStay(null); return; }
    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    api(`rooms/${firstRoomId}/calendar?from=${from}&to=${to}`).then((c) => {
      const d = (c.days as any[]).find((x) => x.set && !x.closed && x.free > 0 && Object.values(x.prices || {}).some((v) => v != null));
      if (!d) { setFirstStay(null); return; }
      const nights = Math.max(1, Number(d.minStay) || 1);
      const out = new Date(Date.parse(`${d.day}T00:00:00Z`) + nights * 86400000).toISOString().slice(0, 10);
      setFirstStay({ checkIn: d.day, checkOut: out });
    }).catch(() => setFirstStay(null));
  }, [firstRoomId, prop?.status]);

  /** Saves, then shows what the catalogue sync said. */
  const save = async (body: Record<string, unknown>, done: string, refill = false, keep: Record<string, any> = {}): Promise<boolean> => {
    setBusy(true); setErr(null); setNote(null);
    try {
      const d = await api(`properties/${pid}`, jsonInit('PUT', body));
      take(d.property, refill, keep); setSync(d.sync);
      if (refill) setRestored(null);
      if (d.sync?.error) setErr(`Saved, but search was not updated: ${d.sync.error}`);
      else setNote(done);
      return true;
    } catch (e: any) { setErr(`Not saved: ${e.message}. Your typing is still here and kept in this browser.`); return false; } finally { setBusy(false); }
  };

  /** The details as the API wants them. A wrong box is left out (and listed
   *  in wrong) so everything else still saves. */
  const detailsBody = () => {
    const body: Record<string, unknown> = {};
    const wrong: Record<string, string> = {};
    for (const k of DETAIL_FIELDS) {
      const v = typeof form[k] === 'string' ? form[k].trim() : form[k];
      body[k] = k === 'amenities' ? String(v || '').split(',').map((s) => s.trim()).filter(Boolean) : v === '' ? null : v;
    }
    for (const [k, max, label] of [['latitude', 90, 'Latitude'], ['longitude', 180, 'Longitude']] as const) {
      if (body[k] == null) continue;
      const n = Number(body[k]);
      if (!Number.isFinite(n) || Math.abs(n) > max) {
        wrong[k] = `${label} should be a number between -${max} and ${max}, for example ${k === 'latitude' ? '-33.8268' : '151.2176'}. Use Find the address, or paste the pair Google Maps copies.`;
        delete body[k];
      } else body[k] = n;
    }
    return { body, wrong };
  };

  const saveDetails = async () => {
    const { body, wrong } = detailsBody();
    const keep = Object.fromEntries(Object.keys(wrong).map((k) => [k, form[k]]));
    const n = Object.keys(wrong).length;
    const ok = await save(body, n ? `Saved everything except the ${Object.keys(wrong).join(' and ')}. Fix the red box and save again.` : 'Details saved.', true, keep);
    if (ok) setBad(wrong);
    return ok && !n;
  };

  // Go live saves the typed details first, so a refusal to go live never
  // loses them.
  const setStatus = async (status: 'draft' | 'live') => {
    if (dirty && !(await saveDetails())) return;
    void save({ status }, status === 'live' ? 'Live: it is in the hotel catalogue and console search now.' : 'Back to draft: removed from search.');
  };

  // Google Maps copies "-33.82688, 151.21768". Pasted into either box, it
  // fills both.
  const coord = (k: 'latitude' | 'longitude', v: string) => {
    const pair = v.match(/^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/);
    if (pair) edit({ latitude: pair[1], longitude: pair[2] });
    else edit({ [k]: v });
  };

  const onPhotos = async (files: FileList | null, roomId?: number) => {
    if (!files?.length || !prop) return;
    setBusy(true); setErr(null); setNote(null);
    const endpoint = roomId ? `/api/admin/direct/rooms/${roomId}/photos` : `/api/admin/direct/properties/${pid}/photos`;
    const { done, skipped } = await uploadPhotos(Array.from(files), endpoint);
    setBusy(false);
    if (skipped.length) setErr(`Not uploaded: ${skipped.join(', ')}`);
    if (!done.length) return;
    const small = smallNote(done);
    if (roomId) {
      const room = prop.rooms.find((r) => r.id === roomId);
      const d = await api(`rooms/${roomId}`, jsonInit('PUT', { images: [...(room?.images || []), ...done.map((u) => ({ url: u.url }))] })).catch((e) => { setErr(e.message); return null; });
      if (d) { take(d.property, false); setNote(small || 'Photos added.'); }
    } else {
      await save({ images: [...prop.images, ...done.map((u) => ({ url: u.url }))] }, small || 'Photos added.');
    }
  };

  const movePhoto = (i: number, to: number) => {
    if (!prop) return;
    const list = [...prop.images];
    const [it] = list.splice(i, 1);
    list.splice(to, 0, it);
    void save({ images: list }, to === 0 ? 'Cover photo changed.' : 'Photo moved.');
  };
  const removePhoto = (i: number) => {
    if (!prop) return;
    void save({ images: prop.images.filter((_, n) => n !== i) }, 'Photo removed.');
  };

  if (!prop) {
    return err ? <div className="c-error">{err}</div> : <div className="c-loading">Loading…</div>;
  }

  const text = (k: string, label: string, opts: { type?: string; placeholder?: string; help?: string; inputMode?: 'decimal' } = {}) => (
    <div>
      <label className="c-label" htmlFor={`p-${k}`}>{label}</label>
      <input id={`p-${k}`} name={`fc-${k}`} className="c-input" type={opts.type || 'text'} placeholder={opts.placeholder}
        autoComplete="off" inputMode={opts.inputMode}
        aria-invalid={bad[k] ? true : undefined}
        value={form[k] ?? ''} onChange={(e) => (k === 'latitude' || k === 'longitude') ? coord(k, e.target.value) : edit({ [k]: e.target.value })}
        style={{ width: '100%', ...(bad[k] ? { borderColor: 'var(--c-danger, #c0392b)', boxShadow: '0 0 0 1px var(--c-danger, #c0392b)' } : {}) }} />
      {bad[k] && <div className="c-field-help" style={{ marginTop: 4, color: 'var(--c-danger, #c0392b)' }}>{bad[k]}</div>}
      {opts.help && !bad[k] && <div className="c-field-help" style={{ marginTop: 4 }}>{opts.help}</div>}
    </div>
  );

  const live = prop.status === 'live';
  const mapLink = form.latitude && form.longitude ? `https://www.google.com/maps?q=${form.latitude},${form.longitude}` : null;

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">{prop.name}</h1>
          <p className="c-page-sub">
            {live ? 'Live' : 'Draft'}
            {prop.hotel_id ? <> · hotel ID <span className="c-mono">{prop.hotel_id}</span></> : null}
            {live && !prop.supplier_public ? ' · staff only, not on the public website' : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {live && prop.hotel_id && (
            <Link className="c-btn" href={`/console/hotels/search?hotelId=${prop.hotel_id}${firstStay ? `&checkIn=${firstStay.checkIn}&checkOut=${firstStay.checkOut}&adults=2` : ''}`}>Find in search</Link>
          )}
          {live
            ? <button className="c-btn" disabled={busy} onClick={() => void setStatus('draft')}>Set to draft</button>
            : <button className="c-btn c-btn-primary" disabled={busy} onClick={() => void setStatus('live')}>Go live</button>}
        </div>
      </div>

      {restored && (
        <div role="status" className="c-card" style={{ marginBottom: 16, padding: '10px 14px', fontSize: 13.5, display: 'flex', gap: 12, alignItems: 'center' }}>
          <span>Your unsaved changes from {new Date(restored).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} are back in the form. Click Save details to keep them.</span>
          <button className="c-btn c-btn-ghost" onClick={discardDraft}>Discard them</button>
        </div>
      )}
      {err && <div className="c-error" style={{ marginBottom: 16 }}>{err}</div>}
      {note && <div role="status" style={{ marginBottom: 16, fontSize: 13.5, color: 'var(--c-success)' }}>{note}</div>}
      {prop.sync_error && !err && <div className="c-error" style={{ marginBottom: 16 }}>Not in search: {prop.sync_error}</div>}

      <div className="c-card" style={{ marginBottom: 24 }}>
        <div className="c-card-head"><h2 className="c-card-title">Details</h2></div>
        <div className="c-settings" style={{ padding: 16 }}>
          <div className="c-settings-pair">
            {text('name', 'Name')}
            <div className="c-settings-pair">
              <div>
                <label className="c-label" htmlFor="p-type">Type</label>
                <select id="p-type" className="c-select" value={form.property_type} onChange={(e) => edit({ property_type: e.target.value })} style={{ width: '100%' }}>
                  <option value="apartment">Apartment</option>
                  <option value="hotel">Hotel</option>
                </select>
              </div>
              <div>
                <label className="c-label" htmlFor="p-stars">Stars</label>
                <select id="p-stars" className="c-select" value={form.star_rating ? String(Number(form.star_rating)) : ''} onChange={(e) => edit({ star_rating: e.target.value })} style={{ width: '100%' }}>
                  <option value="">None</option>
                  {['3', '3.5', '4', '4.5', '5'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
          </div>
          <AddressSearch onPick={edit} />
          {text('address_line', 'Street address')}
          <div className="c-settings-pair">
            {text('city', 'City or town')}
            {text('region', 'State or region')}
          </div>
          <div className="c-settings-pair">
            {text('postcode', 'Postcode')}
            {text('country', 'Country')}
          </div>
          <div className="c-settings-pair">
            {text('latitude', 'Latitude', { inputMode: 'decimal', placeholder: '-33.8688' })}
            {text('longitude', 'Longitude', { inputMode: 'decimal', placeholder: '151.2093', help: 'Right-click the place in Google Maps, click the two numbers at the top to copy them, and paste into either box.' })}
          </div>
          {mapLink && <a href={mapLink} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: 'var(--c-accent)', textDecoration: 'underline', width: 'fit-content' }}>Check this position on Google Maps</a>}
          <div>
            <label className="c-label" htmlFor="p-desc">Description</label>
            <textarea id="p-desc" name="fc-description" className="c-input" rows={6} autoComplete="off" value={form.description ?? ''} onChange={(e) => edit({ description: e.target.value })} style={{ width: '100%' }} />
          </div>
          {text('amenities', 'Facilities', { placeholder: 'Pool, Wi-Fi, Parking, Kitchen', help: 'Separate with commas.' })}
          <div className="c-settings-pair">
            {text('check_in_time', 'Check-in from', { placeholder: '14:00' })}
            {text('check_out_time', 'Check-out by', { placeholder: '10:00' })}
          </div>
          <div className="c-settings-pair">
            {text('contact_email', 'Property email', { type: 'email' })}
            {text('contact_phone', 'Property phone', { type: 'tel' })}
          </div>
          {text('linked_hotel_id', 'Same place as hotel ID', { type: 'number', help: 'Only if we already list this property from another supplier. Search then shows both suppliers\u2019 rates on one hotel.' })}
          <div><button className="c-btn c-btn-primary" disabled={busy} onClick={() => void saveDetails()}>Save details</button>{dirty && <span style={{ marginLeft: 12, fontSize: 13, color: 'var(--c-fg-soft)' }}>Unsaved changes</span>}</div>
        </div>
      </div>

      <div className="c-card" style={{ marginBottom: 24 }}>
        <div className="c-card-head">
          <h2 className="c-card-title">Photos</h2>
          <label className="c-btn" style={{ cursor: 'pointer' }}>
            Upload photos
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { void onPhotos(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
        <div style={{ padding: 16 }}>
          {prop.images.length === 0
            ? <p style={{ margin: 0, fontSize: 13.5, color: 'var(--c-fg-soft)' }}>No photos yet. The first photo is the cover on cards and the hotel page.</p>
            : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 12 }}>
                {prop.images.map((im, i) => (
                  <figure key={im.url} style={{ margin: 0 }}>
                    <img src={im.url} alt="" style={{ width: '100%', aspectRatio: '3 / 2', objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                    <figcaption style={{ display: 'flex', gap: 4, marginTop: 6, alignItems: 'center' }}>
                      {i === 0
                        ? <span className="c-pill c-pill-muted">Cover</span>
                        : <button className="c-btn c-btn-ghost" style={{ padding: '3px 6px' }} disabled={busy} onClick={() => movePhoto(i, 0)}>Make cover</button>}
                      <span style={{ flex: 1 }} />
                      <button className="c-btn c-btn-ghost c-btn-danger" style={{ padding: '3px 6px' }} disabled={busy} onClick={() => removePhoto(i)}>Remove</button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
        </div>
      </div>

      <RoomsEditor prop={prop} busy={busy} onChange={(p) => take(p, false)} onError={setErr} onNote={setNote} onPhotos={onPhotos} />

      <RatesCalendar prop={prop} onError={setErr} />

      <div className="c-card">
        <div className="c-card-head"><h2 className="c-card-title">Bookings</h2></div>
        {holds.length === 0
          ? <p style={{ margin: 0, padding: 16, fontSize: 13.5, color: 'var(--c-fg-soft)' }}>No bookings yet. Requests show on the bookings page, where you confirm or decline them.</p>
          : (
            <table className="c-table">
              <thead><tr><th>Booking</th><th>Stay</th><th>Room</th><th>Net</th><th>Status</th></tr></thead>
              <tbody>
                {holds.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <Link className="c-mono" href="/console/bookings">{h.reference}</Link>
                      {h.is_test && <span className="c-pill c-pill-muted" style={{ marginLeft: 6 }}>Test</span>}
                      {h.guest_name && <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)' }}>{h.guest_name}</div>}
                    </td>
                    <td>{fmtDay(h.check_in)} to {fmtDay(h.check_out)}</td>
                    <td>{h.units > 1 ? `${h.units} × ` : ''}{h.room_name}<div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)' }}>{h.plan_name}</div></td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{h.currency} {Number(h.net_total).toLocaleString('en-AU', { minimumFractionDigits: 2 })}</td>
                    <td>
                      {h.status === 'held' && <span className="c-pill c-pill-warn">Waiting for you to confirm</span>}
                      {h.status === 'confirmed' && <span className="c-pill c-pill-success"><span className="dot" />Confirmed</span>}
                      {h.status === 'released' && <span className="c-pill c-pill-muted">Cancelled</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </>
  );
}
