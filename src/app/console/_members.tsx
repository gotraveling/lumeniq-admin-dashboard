'use client';

/**
 * Member pricing in the console (engine: /api/admin/members, services/memberPricing).
 *
 *   MembersSection        Pricing rules page: membership levels + member discount rules
 *   HotelMemberDiscounts  Manage hotel drawer: this property's member discount, beside markup
 *   MemberPriceLines      rate list: the member price per level under each sell price
 *
 * A member discount comes off the public sell price (after markup), per level
 * or for every level, as a % or a fixed AUD amount, never below
 * net x (1 + keep-margin %). 0 is an exception that turns it off. It changes
 * nothing about public prices or markup; signed-in members see it on the
 * website while a level is switched on.
 */

import { useEffect, useState } from 'react';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { HotelAutocomplete } from '@/components/ui/HotelAutocomplete';
import { SUPPLIERS, supplierLabel } from '@/lib/pricingRulesMap';

export type MemberLevel = { id: number; name: string; sort_order: number; is_active: boolean };
export type MemberRule = {
  id: number;
  rule_name: string | null;
  level_id: number | null;
  hotel_filter: { hotel_id?: number; hotel_name?: string; canonical_id?: number; supplier?: string } | null;
  room_filter: { roomNameContains?: string } | null;
  discount_type: 'percentage' | 'fixed_amount';
  discount_value: string | number;
  min_margin_percent: string | number | null;
  is_active: boolean;
};

const fmt = (n: number) => n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function discountLabel(r: Pick<MemberRule, 'discount_type' | 'discount_value'>) {
  const v = Number(r.discount_value);
  if (!(v > 0)) return 'No discount';
  return r.discount_type === 'percentage' ? `−${v}%` : `−A$${fmt(v)}`;
}

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/members/${path}`, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.details || j.message || j.error || `HTTP ${r.status}`);
  return j as T;
}

function useMembers(hotelId?: number) {
  const [levels, setLevels] = useState<MemberLevel[]>([]);
  const [rules, setRules] = useState<MemberRule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const refresh = async () => {
    try {
      setBusy(true); setError(null);
      const [l, r] = await Promise.all([
        api<{ data: MemberLevel[] }>('levels'),
        api<{ data: MemberRule[] }>(`rules${hotelId ? `?hotelId=${hotelId}` : ''}`),
      ]);
      setLevels(l.data || []); setRules(r.data || []);
    } catch (e: any) { setError(e?.message || 'Failed to load member pricing'); }
    finally { setBusy(false); }
  };
  useEffect(() => { refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [hotelId]);
  return { levels, rules, error, busy, refresh };
}

const levelName = (levels: MemberLevel[], id: number | null) =>
  id == null ? 'All levels' : (levels.find((l) => l.id === id)?.name || `Level #${id}`);

function scopeLabel(r: MemberRule) {
  const hf = r.hotel_filter || {};
  const phrase = r.room_filter?.roomNameContains;
  const sup = hf.supplier ? `${supplierLabel(hf.supplier)} rates` : '';
  if (hf.hotel_id == null) return sup ? `Every hotel · ${sup}` : 'Every hotel (default)';
  return `${hf.hotel_name || `Hotel ${hf.hotel_id}`}${sup ? ` · ${sup}` : ''}${phrase ? ` · rooms containing "${phrase}"` : ''}`;
}

/* ------------------------- Pricing rules page ------------------------- */

export function MembersSection() {
  const { levels, rules, error, busy, refresh } = useMembers();
  const [editing, setEditing] = useState<MemberRule | 'new' | null>(null);

  return (
    <section style={{ marginTop: 28, marginBottom: 18 }}>
      <div className="c-page-head" style={{ marginBottom: 10 }}>
        <div>
          <h2 className="c-page-title" style={{ fontSize: 18 }}>Members discount</h2>
          <p className="c-page-sub">
            Comes off the public price (after markup) for logged-in members. % or a fixed AUD amount, per level or for
            every level. The most specific rule applies: a room-name exception, then a hotel, then a supplier, then the default.
            0 turns it off. It never goes below the cost plus the &quot;keep margin&quot; you set.
            Shows on the website while &quot;Website: member prices&quot; is on in Settings.
          </p>
        </div>
        <button className="c-btn c-btn-primary" onClick={() => setEditing('new')} disabled={!levels.some((l) => l.is_active)}
                title={levels.some((l) => l.is_active) ? undefined : 'Add a membership level first'}>
          <Plus size={14} /> New member discount
        </button>
      </div>
      {error && <div className="c-error" style={{ marginBottom: 12 }}>{error}</div>}

      <LevelsCard levels={levels} onChanged={refresh} />

      {editing && (
        <MemberRuleForm
          levels={levels}
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await refresh(); }}
        />
      )}

      <div className="c-card">
        {busy && rules.length === 0 ? <div className="c-loading">Loading…</div>
          : rules.length === 0 ? <div className="c-empty" style={{ padding: '20px 16px', fontSize: 13 }}>No member discounts yet.</div>
          : <MemberRulesTable levels={levels} rules={rules} onEdit={setEditing} onChanged={refresh} />}
      </div>
    </section>
  );
}

function LevelsCard({ levels, onChanged }: { levels: MemberLevel[]; onChanged: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const next = levels.length ? Math.max(...levels.map((l) => l.sort_order)) + 1 : 1;
      await api('levels', { method: 'POST', body: JSON.stringify({ name: name.trim(), sort_order: next }) });
      setName(''); await onChanged();
    } catch (err: any) { alert(`Save failed: ${err?.message}`); }
    finally { setSaving(false); }
  };
  const update = async (l: MemberLevel, patch: Partial<MemberLevel>) => {
    try { await api(`levels/${l.id}`, { method: 'PUT', body: JSON.stringify(patch) }); await onChanged(); }
    catch (err: any) { alert(`Save failed: ${err?.message}`); }
  };
  return (
    <div className="c-card" style={{ marginBottom: 14, padding: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Membership levels</div>
      {levels.length > 0 && (
        <table className="c-table" style={{ marginBottom: 10 }}>
          <thead><tr><th>Name</th><th style={{ width: 90 }}>Order</th><th style={{ width: 110 }}>Status</th></tr></thead>
          <tbody>
            {levels.map((l) => (
              <tr key={l.id}>
                <td>
                  <input className="c-input" defaultValue={l.name}
                         onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name) update(l, { name: v }); }} />
                </td>
                <td>
                  <input className="c-input" type="number" defaultValue={l.sort_order} style={{ width: 70 }}
                         onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== l.sort_order) update(l, { sort_order: v }); }} />
                </td>
                <td>
                  <button className={`c-pill ${l.is_active ? 'c-pill-success' : 'c-pill-muted'}`} style={{ cursor: 'pointer', border: 0 }}
                          onClick={() => update(l, { is_active: !l.is_active })} title="Click to switch">
                    {l.is_active ? 'Active' : 'Off'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form onSubmit={add} style={{ display: 'flex', gap: 8 }}>
        <input className="c-input" placeholder="New level, e.g. Silver" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 260 }} />
        <button className="c-btn" type="submit" disabled={saving || !name.trim()}><Plus size={12} /> Add level</button>
      </form>
    </div>
  );
}

function MemberRulesTable({ levels, rules, onEdit, onChanged }: {
  levels: MemberLevel[]; rules: MemberRule[]; onEdit: (r: MemberRule) => void; onChanged: () => Promise<void>;
}) {
  const remove = async (r: MemberRule) => {
    if (!confirm(`Delete member discount "${r.rule_name || r.id}"?`)) return;
    try { await api(`rules/${r.id}`, { method: 'DELETE' }); await onChanged(); }
    catch (err: any) { alert(`Delete failed: ${err?.message}`); }
  };
  return (
    <table className="c-table">
      <thead>
        <tr>
          <th>Applies to</th><th style={{ width: 130 }}>Level</th><th style={{ width: 120 }}>Discount</th>
          <th style={{ width: 110 }}>Keep margin</th><th style={{ width: 80 }}>Status</th><th style={{ width: 90 }}></th>
        </tr>
      </thead>
      <tbody>
        {rules.map((r) => (
          <tr key={r.id}>
            <td>
              <div style={{ fontWeight: 500 }}>{scopeLabel(r)}</div>
              {r.rule_name && <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{r.rule_name}</div>}
            </td>
            <td>{levelName(levels, r.level_id)}</td>
            <td className="c-mono">{discountLabel(r)}</td>
            <td className="c-mono">{r.min_margin_percent != null ? `${Number(r.min_margin_percent)}%` : '—'}</td>
            <td><span className={`c-pill ${r.is_active ? 'c-pill-success' : 'c-pill-muted'}`}>{r.is_active ? 'Active' : 'Off'}</span></td>
            <td>
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <button className="c-btn" style={{ padding: '4px 8px' }} title="Edit" onClick={() => onEdit(r)}><Pencil size={12} /></button>
                <button className="c-btn c-btn-danger" style={{ padding: '4px 8px' }} title="Delete" onClick={() => remove(r)}><Trash2 size={12} /></button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MemberRuleForm({ levels, initial, fixedHotel, onCancel, onSaved }: {
  levels: MemberLevel[];
  initial: MemberRule | null;
  fixedHotel?: { hotel_id: number; name?: string };
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const [levelId, setLevelId] = useState<string>(initial?.level_id != null ? String(initial.level_id) : '');
  const [hotel, setHotel] = useState<{ hotel_id: number; name?: string } | null>(
    fixedHotel || (initial?.hotel_filter?.hotel_id ? { hotel_id: initial.hotel_filter.hotel_id, name: initial.hotel_filter.hotel_name } : null));
  const [hotelInput, setHotelInput] = useState(fixedHotel?.name || initial?.hotel_filter?.hotel_name || '');
  const [phrase, setPhrase] = useState(initial?.room_filter?.roomNameContains || '');
  const [supplier, setSupplier] = useState(initial?.hotel_filter?.supplier || '');
  const [type, setType] = useState<'percentage' | 'fixed_amount'>(initial?.discount_type || 'percentage');
  const [value, setValue] = useState(initial ? String(Number(initial.discount_value)) : '5');
  const [margin, setMargin] = useState(initial?.min_margin_percent != null ? String(Number(initial.min_margin_percent)) : '');
  const [name, setName] = useState(initial?.rule_name || '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        level_id: levelId ? Number(levelId) : null,
        hotel_id: hotel?.hotel_id ?? null,
        hotel_name: hotel?.name || null,
        room_name_contains: hotel && phrase.trim() ? phrase.trim() : null,
        supplier: supplier || null,
        discount_type: type,
        discount_value: Number(value) || 0,
        min_margin_percent: margin === '' ? null : Number(margin),
        rule_name: name.trim() || null,
        is_active: initial?.is_active ?? true,
      };
      await api(initial ? `rules/${initial.id}` : 'rules', { method: initial ? 'PUT' : 'POST', body: JSON.stringify(body) });
      await onSaved();
    } catch (err: any) { alert(`Save failed: ${err?.message || 'unknown'}`); }
    finally { setSaving(false); }
  };

  return (
    <div className="c-card" style={{ marginBottom: 14 }}>
      <div className="c-card-head">
        <h3 className="c-card-title">{initial ? 'Edit member discount' : 'New member discount'}</h3>
      </div>
      <form onSubmit={submit} style={{ padding: 16, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <div>
          <label className="c-label">Level</label>
          <select className="c-select" value={levelId} onChange={(e) => setLevelId(e.target.value)}>
            <option value="">All levels</option>
            {levels.filter((l) => l.is_active || String(l.id) === levelId).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <div>
          <label className="c-label">Discount type</label>
          <select className="c-select" value={type} onChange={(e) => setType(e.target.value as any)}>
            <option value="percentage">Percentage</option>
            <option value="fixed_amount">Fixed amount (AUD)</option>
          </select>
        </div>
        <div>
          <label className="c-label">Discount {type === 'percentage' ? '(% off)' : '(A$ off the stay)'}</label>
          <input className="c-input" type="number" step="0.01" min="0" value={value} onChange={(e) => setValue(e.target.value)} />
          <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>0 = no member discount here</div>
        </div>
        <div>
          <label className="c-label">Keep at least (% margin)</label>
          <input className="c-input" type="number" step="0.1" min="0" value={margin} onChange={(e) => setMargin(e.target.value)} placeholder="e.g. 8" />
          <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>Member price never below cost + this %</div>
        </div>
        {!fixedHotel && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="c-label">Hotel (blank = every hotel)</label>
            <HotelAutocomplete
              value={hotelInput}
              onChange={(v) => { setHotelInput(v); if (!v) setHotel(null); }}
              placeholder="Search a hotel by name…"
              onSelectHotel={(h) => { setHotel({ hotel_id: h.hotel_id, name: h.name }); setHotelInput(h.name); }}
            />
          </div>
        )}
        <div>
          <label className="c-label">Supplier</label>
          <select className="c-select" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">Any supplier</option>
            {SUPPLIERS.map((x) => <option key={x.key} value={x.key}>{x.label} only</option>)}
          </select>
        </div>
        {hotel && (
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="c-label">Only rooms whose name contains (optional)</label>
            <input className="c-input" value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="e.g. canal view" />
          </div>
        )}
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="c-label">Name (optional)</label>
          <input className="c-input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="c-btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="c-btn c-btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------- Manage hotel drawer ------------------------- */

export function HotelMemberDiscounts({ hotelId, hotelName }: { hotelId: number; hotelName?: string }) {
  const { levels, rules, error, refresh } = useMembers(hotelId);
  const [editing, setEditing] = useState<MemberRule | 'new' | null>(null);
  const own = rules.filter((r) => r.hotel_filter?.hotel_id != null);
  const defaults = rules.filter((r) => r.hotel_filter?.hotel_id == null && r.is_active);
  const remove = async (r: MemberRule) => {
    if (!confirm('Delete this member discount?')) return;
    try { await api(`rules/${r.id}`, { method: 'DELETE' }); await refresh(); }
    catch (err: any) { alert(`Delete failed: ${err?.message}`); }
  };
  if (!levels.length && !error) return null; // nothing to set until a level exists

  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Members discount</div>
      {error && <div className="c-error" style={{ fontSize: 12 }}>{error}</div>}
      <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>
        {own.length === 0 && (
          <div>
            {defaults.length
              ? <>Default: {defaults.map((d) => `${levelName(levels, d.level_id)} ${discountLabel(d)}`).join(' · ')}</>
              : 'No member discount set.'}
          </div>
        )}
        {own.map((r) => (
          <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <span>
              {levelName(levels, r.level_id)}: <strong className="c-mono">{discountLabel(r)}</strong>
              {r.room_filter?.roomNameContains ? ` · rooms containing "${r.room_filter.roomNameContains}"` : ''}
              {r.min_margin_percent != null ? ` · keep ${Number(r.min_margin_percent)}%` : ''}
            </span>
            <button className="c-btn" style={{ padding: '2px 6px' }} title="Edit" onClick={() => setEditing(r)}><Pencil size={11} /></button>
            <button className="c-btn c-btn-danger" style={{ padding: '2px 6px' }} title="Delete" onClick={() => remove(r)}><Trash2 size={11} /></button>
          </div>
        ))}
      </div>
      {!editing && (
        <button className="c-btn" style={{ marginTop: 6, padding: '3px 8px', fontSize: 12 }} onClick={() => setEditing('new')}>
          <Plus size={11} /> Member discount for this hotel
        </button>
      )}
      {editing && (
        <div style={{ marginTop: 8 }}>
          <MemberRuleForm
            levels={levels}
            initial={editing === 'new' ? null : editing}
            fixedHotel={{ hotel_id: hotelId, name: hotelName }}
            onCancel={() => setEditing(null)}
            onSaved={async () => { setEditing(null); await refresh(); }}
          />
        </div>
      )}
    </div>
  );
}

/* ------------------------- Rate list ------------------------- */

/**
 * Member price per level under a rate's sell price. Reads the engine's
 * presentation.members block (members=1), no maths here.
 */
export function MemberPriceLines({ members, rateKey }: { members: any; rateKey?: string | null }) {
  if (!members || !rateKey) return null;
  const entry = members.rates?.[rateKey];
  if (!entry) return null;
  const lines = (members.levels || [])
    .map((l: any) => ({ l, p: entry.levels?.[l.id] }))
    .filter((x: any) => x.p && x.p.discount > 0);
  if (!lines.length) return null;
  return (
    <div style={{ marginTop: 3 }}>
      {lines.map(({ l, p }: any) => (
        <div key={l.id} style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--c-success)', whiteSpace: 'nowrap' }}
             title={`Member price for ${l.name}: ${fmt(p.discount)} AUD off${p.floored ? ', held at the keep-margin floor' : ''}. Signed-in members see this on the website.`}>
          {l.name}: {fmt(p.memberSell)} AUD{p.floored ? ' (floor)' : ''}
        </div>
      ))}
    </div>
  );
}
