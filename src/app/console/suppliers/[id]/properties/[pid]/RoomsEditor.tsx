'use client';

/** Rooms (or apartment units) and their rate plans. */

import { useState } from 'react';
import { api, jsonInit, type Plan, type Property, type Room } from './directApi';

const MEALS: Record<string, string> = {
  room_only: 'Room only', breakfast: 'Breakfast', half_board: 'Half board', full_board: 'Full board', all_inclusive: 'All inclusive',
};

type Props = {
  prop: Property;
  busy: boolean;
  onChange: (p: Property) => void;
  onError: (m: string | null) => void;
  onNote: (m: string | null) => void;
  onPhotos: (files: FileList | null, roomId?: number) => Promise<void>;
};

const blankRoom = { name: '', description: '', max_adults: '2', max_children: '0', max_occupancy: '', bedrooms: '1', bedding: '', size_sqm: '', amenities: '', total_units: '1' };
const blankPlan = { name: '', meal_plan: 'room_only', cancellation_type: 'free_until', free_cancel_days: '7' };

function roomBody(f: Record<string, string>) {
  const n = (v: string) => (v === '' ? null : Number(v));
  return {
    name: f.name.trim(), description: f.description || null, max_adults: n(f.max_adults), max_children: n(f.max_children) ?? 0,
    max_occupancy: n(f.max_occupancy), bedrooms: n(f.bedrooms), bedding: f.bedding || null, size_sqm: n(f.size_sqm),
    amenities: f.amenities.split(',').map((s) => s.trim()).filter(Boolean), total_units: n(f.total_units) ?? 1,
  };
}

function roomForm(r: Room): Record<string, string> {
  const s = (v: unknown) => (v == null ? '' : String(v));
  return {
    name: r.name, description: s(r.description), max_adults: s(r.max_adults), max_children: s(r.max_children),
    max_occupancy: s(r.max_occupancy), bedrooms: s(r.bedrooms), bedding: s(r.bedding), size_sqm: s(r.size_sqm ? Number(r.size_sqm) : ''),
    amenities: (r.amenities || []).join(', '), total_units: s(r.total_units),
  };
}

function RoomFields({ f, set, idp }: { f: Record<string, string>; set: (f: Record<string, string>) => void; idp: string }) {
  const input = (k: string, label: string, type = 'text', placeholder = '') => (
    <div>
      <label className="c-label" htmlFor={`${idp}-${k}`}>{label}</label>
      <input id={`${idp}-${k}`} className="c-input" type={type} placeholder={placeholder} value={f[k]} min={type === 'number' ? 0 : undefined}
        onChange={(e) => set({ ...f, [k]: e.target.value })} style={{ width: '100%' }} />
    </div>
  );
  return (
    <div className="c-settings">
      <div className="c-settings-pair">
        {input('name', 'Room name', 'text', 'One Bedroom Apartment')}
        {input('total_units', 'How many of this room', 'number')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        {input('max_adults', 'Adults', 'number')}
        {input('max_children', 'Children', 'number')}
        {input('max_occupancy', 'Most guests', 'number', 'Adults + children')}
        {input('bedrooms', 'Bedrooms', 'number')}
      </div>
      <div className="c-settings-pair">
        {input('bedding', 'Beds', 'text', '1 King, 1 Sofa bed')}
        {input('size_sqm', 'Size (m²)', 'number')}
      </div>
      <div>
        <label className="c-label" htmlFor={`${idp}-desc`}>Description</label>
        <textarea id={`${idp}-desc`} className="c-input" rows={3} value={f.description} onChange={(e) => set({ ...f, description: e.target.value })} style={{ width: '100%' }} />
      </div>
      {input('amenities', 'Room facilities', 'text', 'Balcony, Washing machine, Air conditioning')}
    </div>
  );
}

function planText(p: Plan) {
  const cancel = p.cancellation_type === 'non_refundable'
    ? 'Non-refundable'
    : `Free cancellation until ${p.free_cancel_days ?? 0} day${p.free_cancel_days === 1 ? '' : 's'} before check-in`;
  return `${MEALS[p.meal_plan] || p.meal_plan} · ${cancel}`;
}

function PlanForm({ f, set, idp }: { f: Record<string, string>; set: (f: Record<string, string>) => void; idp: string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1.4fr 1fr', gap: 10, alignItems: 'end' }}>
      <div>
        <label className="c-label" htmlFor={`${idp}-pn`}>Rate plan name</label>
        <input id={`${idp}-pn`} className="c-input" placeholder="Flexible, breakfast included" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} style={{ width: '100%' }} />
      </div>
      <div>
        <label className="c-label" htmlFor={`${idp}-pm`}>Meals</label>
        <select id={`${idp}-pm`} className="c-select" value={f.meal_plan} onChange={(e) => set({ ...f, meal_plan: e.target.value })} style={{ width: '100%' }}>
          {Object.entries(MEALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="c-label" htmlFor={`${idp}-pc`}>Cancellation</label>
        <select id={`${idp}-pc`} className="c-select" value={f.cancellation_type} onChange={(e) => set({ ...f, cancellation_type: e.target.value })} style={{ width: '100%' }}>
          <option value="free_until">Free until a set time</option>
          <option value="non_refundable">Non-refundable</option>
        </select>
      </div>
      <div>
        <label className="c-label" htmlFor={`${idp}-pd`}>Days before</label>
        <input id={`${idp}-pd`} className="c-input" type="number" min={0} disabled={f.cancellation_type === 'non_refundable'}
          value={f.cancellation_type === 'non_refundable' ? '' : f.free_cancel_days} onChange={(e) => set({ ...f, free_cancel_days: e.target.value })} style={{ width: '100%' }} />
      </div>
    </div>
  );
}

const planBody = (f: Record<string, string>) => ({
  name: f.name.trim(), meal_plan: f.meal_plan, cancellation_type: f.cancellation_type,
  free_cancel_days: f.cancellation_type === 'non_refundable' ? null : Number(f.free_cancel_days || 0),
});

export default function RoomsEditor({ prop, busy, onChange, onError, onNote, onPhotos }: Props) {
  const [adding, setAdding] = useState(false);
  const [newRoom, setNewRoom] = useState<Record<string, string>>(blankRoom);
  const [editing, setEditing] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<Record<string, string>>(blankRoom);
  const [planFor, setPlanFor] = useState<number | null>(null);
  const [newPlan, setNewPlan] = useState<Record<string, string>>(blankPlan);
  const [working, setWorking] = useState(false);

  const run = async (fn: () => Promise<any>, note: string) => {
    setWorking(true); onError(null); onNote(null);
    try {
      const d = await fn();
      onChange(d.property || d);
      onNote(note);
      return true;
    } catch (e: any) { onError(e.message); return false; } finally { setWorking(false); }
  };

  const disabled = busy || working;

  return (
    <div className="c-card" style={{ marginBottom: 24 }}>
      <div className="c-card-head">
        <h2 className="c-card-title">Rooms and rate plans</h2>
        {!adding && <button className="c-btn" onClick={() => { setAdding(true); setNewRoom(blankRoom); }}>Add room</button>}
      </div>

      {prop.rooms.length === 0 && !adding && (
        <p style={{ margin: 0, padding: 16, fontSize: 13.5, color: 'var(--c-fg-soft)' }}>
          No rooms yet. Add each kind of room or apartment, then give it at least one rate plan.
        </p>
      )}

      {prop.rooms.map((r) => (
        <section key={r.id} style={{ padding: 16, borderBottom: '1px solid var(--c-line-soft)', opacity: r.active ? 1 : 0.6 }}>
          {editing === r.id ? (
            <>
              <RoomFields f={editForm} set={setEditForm} idp={`r${r.id}`} />
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="c-btn c-btn-primary" disabled={disabled || !editForm.name.trim()}
                  onClick={async () => { if (await run(() => api(`rooms/${r.id}`, jsonInit('PUT', roomBody(editForm))), 'Room saved.')) setEditing(null); }}>Save room</button>
                <button className="c-btn" onClick={() => setEditing(null)}>Cancel</button>
                <span style={{ flex: 1 }} />
                <button className="c-btn c-btn-ghost c-btn-danger" disabled={disabled}
                  onClick={async () => { if (await run(() => api(`rooms/${r.id}`, { method: 'DELETE' }), 'Room removed.')) setEditing(null); }}>Remove room</button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              {r.images[0]
                ? <img src={r.images[0].url} alt="" width={96} height={64} style={{ objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
                : <div style={{ width: 96, height: 64, borderRadius: 6, background: 'var(--c-bg-soft)', flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>
                  {r.name}{!r.active && <span className="c-pill c-pill-muted" style={{ marginLeft: 8 }}>Switched off</span>}
                </div>
                <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', marginTop: 2 }}>
                  {[
                    `${r.total_units} unit${r.total_units === 1 ? '' : 's'}`,
                    `up to ${r.max_adults} adult${r.max_adults === 1 ? '' : 's'}${r.max_children ? ` and ${r.max_children} child${r.max_children === 1 ? '' : 'ren'}` : ''}`,
                    r.bedrooms != null ? `${r.bedrooms} bedroom${r.bedrooms === 1 ? '' : 's'}` : null,
                    r.bedding, r.size_sqm ? `${Number(r.size_sqm)} m²` : null,
                    r.images.length ? `${r.images.length} photo${r.images.length === 1 ? '' : 's'}` : 'no photos',
                  ].filter(Boolean).join(' · ')}
                </div>
                <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 6 }}>
                  {r.plans.length === 0 && <li style={{ fontSize: 13, color: 'var(--c-warn)' }}>No rate plan yet, so this room cannot be booked.</li>}
                  {r.plans.map((p) => (
                    <li key={p.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5 }}>
                      <span style={{ fontWeight: 500 }}>{p.name}</span>
                      <span style={{ color: 'var(--c-fg-soft)' }}>{planText(p)}</span>
                      {!p.active && <span className="c-pill c-pill-muted">Switched off</span>}
                      <span style={{ flex: 1 }} />
                      <button className="c-btn c-btn-ghost c-btn-danger" style={{ padding: '3px 6px' }} disabled={disabled}
                        onClick={() => void run(() => api(`plans/${p.id}`, { method: 'DELETE' }), 'Rate plan removed.')}>Remove</button>
                    </li>
                  ))}
                </ul>
                {planFor === r.id ? (
                  <div style={{ marginTop: 12, padding: 12, background: 'var(--c-bg-soft)', borderRadius: 8 }}>
                    <PlanForm f={newPlan} set={setNewPlan} idp={`np${r.id}`} />
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <button className="c-btn c-btn-primary" disabled={disabled || !newPlan.name.trim()}
                        onClick={async () => { if (await run(() => api(`rooms/${r.id}/plans`, jsonInit('POST', planBody(newPlan))), 'Rate plan added. Set its prices in the calendar below.')) setPlanFor(null); }}>Add rate plan</button>
                      <button className="c-btn" onClick={() => setPlanFor(null)}>Cancel</button>
                    </div>
                  </div>
                ) : null}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                <button className="c-btn" onClick={() => { setEditing(r.id); setEditForm(roomForm(r)); }}>Edit room</button>
                <button className="c-btn" onClick={() => { setPlanFor(r.id); setNewPlan(blankPlan); }}>Add rate plan</button>
                <label className="c-btn" style={{ cursor: 'pointer', textAlign: 'center' }}>
                  Add photos
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { void onPhotos(e.target.files, r.id); e.target.value = ''; }} />
                </label>
              </div>
            </div>
          )}
        </section>
      ))}

      {adding && (
        <section style={{ padding: 16 }}>
          <RoomFields f={newRoom} set={setNewRoom} idp="new" />
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="c-btn c-btn-primary" disabled={disabled || !newRoom.name.trim()}
              onClick={async () => { if (await run(() => api(`properties/${prop.id}/rooms`, jsonInit('POST', roomBody(newRoom))), 'Room added. Now add a rate plan.')) setAdding(false); }}>Add room</button>
            <button className="c-btn" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </section>
      )}
    </div>
  );
}
