'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Plus, Pencil, Trash2, ArrowUp, ArrowDown, Play, AlertTriangle, History, Plane, ListChecks,
  Route, Network, Clock, Filter, GitCompareArrows, BadgePercent, ListOrdered, Eye,
  CircleCheck, CircleX, Info, Users, Briefcase,
} from 'lucide-react';

// Fare rules for the flight engine. Same idea as HitchHiker's rule engine:
// an ordered list per stage, every effect traced. Runs against the simulation
// (real Google Flights results) until a live Amadeus / HH / NDC source is wired;
// the rules don't change when the source does.
const API = '/api/flights/rules';

type Rule = {
  id: number; type: string; name: string; active: boolean; order: number;
  conditions: Record<string, any>; action: Record<string, any>; note?: string | null;
  updatedBy?: string | null; updatedAt?: string | null;
};

type Stage = { type: string; label: string; blurb: string; icon: any };
const STAGES: Stage[] = [
  { type: 'expand', label: 'Extra searches', icon: Route, blurb: 'Also search other airports, cities or cabins. Each extra search counts toward look-to-book.' },
  { type: 'source', label: 'Channels', icon: Network, blurb: 'Which channel an airline may be sold through: NDC or classic GDS (EDIFACT).' },
  { type: 'window', label: 'Booking window', icon: Clock, blurb: 'Minimum time before departure.' },
  { type: 'filter', label: 'Filters', icon: Filter, blurb: 'Remove fares: airlines, stops, connection and journey times, overnight layovers.' },
  { type: 'ndc', label: 'NDC vs GDS', icon: GitCompareArrows, blurb: 'Same flights on both channels: which one to keep.' },
  { type: 'markup', label: 'Markup', icon: BadgePercent, blurb: 'The first matching rule, top to bottom, sets the markup.' },
  { type: 'rank', label: 'Ranking', icon: ListOrdered, blurb: 'Preferred airlines up, others down, full cabin above mixed cabin.' },
  { type: 'display', label: 'Display', icon: Eye, blurb: 'Rounding and presentation.' },
];
const stageOf = (type: string) => STAGES.find((s) => s.type === type);

type Field = { key: string; label: string; kind: 'codes' | 'number' | 'bool' | 'text' | 'select' | 'multi'; options?: string[]; hint?: string; hours?: boolean; unit?: string };

const CABIN_LABEL: Record<string, string> = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };
const AUDIENCE_LABEL: Record<string, string> = { b2c: 'Website', cug: 'Consultants' };

const CONDITION_FIELDS: Field[] = [
  { key: 'origins', label: 'From', kind: 'codes', hint: 'Airport, city or country codes: SYD, MEL, AU' },
  { key: 'destinations', label: 'To', kind: 'codes', hint: 'LHR, LON, JP, BUE' },
  { key: 'carriers', label: 'Airlines', kind: 'codes', hint: 'QF, EK, SQ' },
  { key: 'cabins', label: 'Cabins', kind: 'multi', options: ['economy', 'premium_economy', 'business', 'first'] },
  { key: 'channels', label: 'Channels', kind: 'multi', options: ['NDC', 'EDIFACT'] },
  { key: 'audience', label: 'Applies to', kind: 'select', options: ['', 'b2c', 'cug'], hint: 'Blank means website and consultants' },
];

const ACTION_FIELDS: Record<string, Field[]> = {
  expand: [
    { key: 'altOrigins', label: 'Also search from', kind: 'codes' },
    { key: 'altDestinations', label: 'Also search to', kind: 'codes', hint: 'e.g. LON, PAR' },
    { key: 'altCabins', label: 'Also search cabins', kind: 'multi', options: ['premium_economy', 'business', 'first'] },
  ],
  source: [{ key: 'allowChannels', label: 'Allowed channels', kind: 'multi', options: ['NDC', 'EDIFACT'] }],
  window: [
    { key: 'minHoursBeforeDeparture', label: 'Minimum before departure', kind: 'number', unit: 'h' },
    { key: 'message', label: 'Message to customer', kind: 'text' },
  ],
  filter: [
    { key: 'excludeCarriers', label: 'Exclude airlines (any leg)', kind: 'codes' },
    { key: 'includeOnlyCarriers', label: 'Only these airlines', kind: 'codes' },
    { key: 'maxStops', label: 'Max stops per direction', kind: 'number' },
    { key: 'minConnectionMinutes', label: 'Min connection', kind: 'number', unit: 'min' },
    { key: 'maxConnectionMinutes', label: 'Max connection', kind: 'number', unit: 'min' },
    { key: 'maxJourneyMinutes', label: 'Max journey', kind: 'number', hours: true, unit: 'h' },
    { key: 'noOvernightLayover', label: 'No overnight layovers', kind: 'bool' },
    { key: 'noAirportChange', label: 'No airport changes', kind: 'bool' },
    { key: 'premiumCabinOnly', label: 'Remove mixed-cabin fares', kind: 'bool' },
    { key: 'directMeansNonStop', label: '"Direct" means truly non-stop', kind: 'bool' },
  ],
  ndc: [
    { key: 'prefer', label: 'Prefer', kind: 'select', options: ['NDC', 'EDIFACT', 'cheapest'] },
    { key: 'thresholdPct', label: 'Unless dearer by more than', kind: 'number', unit: '%' },
  ],
  markup: [
    { key: 'percent', label: 'Percent of base fare', kind: 'number', unit: '%' },
    { key: 'perPerson', label: 'Per person', kind: 'number', unit: 'AUD' },
    { key: 'perBooking', label: 'Per booking', kind: 'number', unit: 'AUD' },
    { key: 'onTaxes', label: 'Percent on fare + taxes', kind: 'bool' },
  ],
  rank: [
    { key: 'preferCarriers', label: 'Preferred airlines', kind: 'codes' },
    { key: 'demoteCarriers', label: 'Move to bottom', kind: 'codes' },
    { key: 'boost', label: 'Strength', kind: 'number', hint: 'Default 100' },
    { key: 'fullCabinAboveMixed', label: 'Full cabin above mixed cabin', kind: 'bool' },
  ],
  display: [{ key: 'roundTo', label: 'Round sell price up to', kind: 'number', unit: 'AUD', hint: '1 = whole dollars' }],
};

const isEmpty = (v: any) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
const optLabel = (o: string) => CABIN_LABEL[o] || AUDIENCE_LABEL[o] || o;

/** A rule's conditions or action, as labelled chips. */
function Summary({ obj, fields, empty }: { obj: Record<string, any>; fields: Field[]; empty?: string }) {
  const parts: ReactNode[] = [];
  for (const f of fields) {
    const v = obj?.[f.key];
    if (isEmpty(v)) continue;
    if (f.kind === 'bool') {
      parts.push(<span key={f.key} className="c-pill c-pill-muted">{f.label}</span>);
    } else if (f.kind === 'codes') {
      parts.push(
        <span key={f.key} className="c-chip-group">
          <span className="c-chip-label">{f.label}</span>
          {(v as string[]).map((c) => <span key={c} className="c-code">{c}</span>)}
        </span>
      );
    } else if (Array.isArray(v)) {
      parts.push(
        <span key={f.key} className="c-chip-group">
          <span className="c-chip-label">{f.label}</span>
          {v.map((c: string) => <span key={c} className={`c-pill ${c === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{optLabel(c)}</span>)}
        </span>
      );
    } else {
      const shown = f.hours ? Math.round(Number(v) / 60) : v;
      const unit = f.unit === 'AUD' ? `$${shown}` : f.unit ? `${shown}${f.unit === '%' ? '%' : ` ${f.unit}`}` : String(optLabel(String(shown)));
      parts.push(
        <span key={f.key} className="c-chip-group">
          <span className="c-chip-label">{f.label}</span>
          <strong style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{unit}</strong>
        </span>
      );
    }
  }
  if (!parts.length) return <span className="c-chip-label">{empty || '—'}</span>;
  return <div className="c-chips">{parts}</div>;
}

async function api(path: string, init?: RequestInit) {
  const r = await fetch(`${API}${path}`, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message || j?.error || `Request failed (HTTP ${r.status})`);
  return j;
}

export default function FlightRulesPage() {
  const [tab, setTab] = useState<'rules' | 'test' | 'audit'>('rules');
  const [rules, setRules] = useState<Rule[]>([]);
  const [durable, setDurable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [editing, setEditing] = useState<Rule | { type: string } | null>(null);
  const [pending, setPending] = useState<number | null>(null);

  const load = async () => {
    try {
      setError(null);
      const j = await api('');
      setRules(j.data.rules); setDurable(j.data.durable);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  useEffect(() => { load(); }, []);

  const byType = useMemo(() => {
    const m: Record<string, Rule[]> = {};
    for (const r of rules) (m[r.type] ||= []).push(r);
    for (const k of Object.keys(m)) m[k].sort((a, b) => a.order - b.order);
    return m;
  }, [rules]);

  const act = async (id: number, fn: () => Promise<unknown>) => {
    setPending(id);
    try { await fn(); await load(); } catch (e: any) { setError(e.message); } finally { setPending(null); }
  };
  const toggle = (r: Rule) => act(r.id, () => api(`/${r.id}`, { method: 'PUT', body: JSON.stringify({ active: !r.active }) }));
  const remove = (r: Rule) => {
    if (!window.confirm(`Delete "${r.name}"? Switching it off keeps it for later.`)) return;
    act(r.id, () => api(`/${r.id}`, { method: 'DELETE' }));
  };
  const move = (type: string, idx: number, dir: -1 | 1) => {
    const list = [...(byType[type] || [])];
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    [list[idx], list[j]] = [list[j], list[idx]];
    act(list[j].id, () => api('/reorder', { method: 'POST', body: JSON.stringify({ type, ids: list.map((r) => r.id) }) }));
  };

  const onCount = rules.filter((r) => r.active).length;

  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Flight rules</h1>
          <p className="c-page-sub" style={{ maxWidth: '78ch' }}>
            How the flight engine searches, filters, prices and ranks fares. Stages run in the order below, and rules run top to bottom within a stage.
            The same rules will apply to Amadeus, HitchHiker or NDC once connected.
          </p>
        </div>
        <div className="c-seg" role="tablist" aria-label="Flight rules views">
          <button role="tab" aria-pressed={tab === 'rules'} aria-selected={tab === 'rules'} onClick={() => setTab('rules')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <ListChecks size={14} /> Rules {!busy && <span>{onCount} on</span>}
          </button>
          <button role="tab" aria-pressed={tab === 'test'} aria-selected={tab === 'test'} onClick={() => setTab('test')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <Play size={14} /> Test search
          </button>
          <button role="tab" aria-pressed={tab === 'audit'} aria-selected={tab === 'audit'} onClick={() => setTab('audit')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <History size={14} /> Change log
          </button>
        </div>
      </div>

      {error && <div className="c-error" role="alert" style={{ marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}><AlertTriangle size={16} /> {error}</div>}
      {!durable && <div className="c-error" style={{ marginBottom: 16 }}>The engine is storing rules in memory, so changes will be lost on restart.</div>}

      {tab === 'rules' && (busy ? <div className="c-loading">Loading rules…</div> : STAGES.map((s, si) => {
        const list = byType[s.type] || [];
        const Icon = s.icon;
        const active = list.filter((r) => r.active).length;
        return (
          <section key={s.type} className="c-card" style={{ marginBottom: 16 }} aria-labelledby={`stage-${s.type}`}>
            <div className="c-card-head" style={{ gap: 12 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                <span className="c-stage-icon" aria-hidden><Icon size={16} /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 id={`stage-${s.type}`} style={{ margin: 0, fontSize: 14.5, fontWeight: 650, display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ color: 'var(--c-fg-soft)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>Step {si + 1}</span>
                    {s.label}
                    {list.length > 0 && (
                      <span className={`c-pill ${active ? 'c-pill-success' : 'c-pill-muted'}`}>
                        {active} of {list.length} on
                      </span>
                    )}
                  </h2>
                  <div className="c-field-help" style={{ marginTop: 2 }}>{s.blurb}</div>
                </div>
              </div>
              <button className="c-btn" onClick={() => setEditing({ type: s.type })} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                <Plus size={14} /> Add rule
              </button>
            </div>
            {list.length === 0 ? (
              <div style={{ padding: '14px 16px', fontSize: 13, color: 'var(--c-fg-soft)' }}>No rules in this step yet. Fares pass through unchanged.</div>
            ) : (
              <table className="c-table">
                <thead>
                  <tr>
                    <th style={{ width: 76 }}>Order</th>
                    <th style={{ width: '28%' }}>Rule</th>
                    <th>When</th>
                    <th>Does</th>
                    <th style={{ width: 64 }}>On</th>
                    <th style={{ width: 76 }}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r, i) => (
                    <tr key={r.id} style={{ opacity: pending === r.id ? 0.6 : 1 }}>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="c-icon-btn" aria-label={`Move ${r.name} up`} disabled={i === 0 || pending !== null} onClick={() => move(s.type, i, -1)}><ArrowUp size={13} /></button>
                          <button className="c-icon-btn" aria-label={`Move ${r.name} down`} disabled={i === list.length - 1 || pending !== null} onClick={() => move(s.type, i, 1)}><ArrowDown size={13} /></button>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: r.active ? 'var(--c-fg)' : 'var(--c-fg-soft)' }}>{r.name}</div>
                        {r.note && <div className="c-field-help" style={{ marginTop: 2 }}>{r.note}</div>}
                      </td>
                      <td style={{ opacity: r.active ? 1 : 0.55 }}><Summary obj={r.conditions} fields={CONDITION_FIELDS} empty="All fares" /></td>
                      <td style={{ opacity: r.active ? 1 : 0.55 }}><Summary obj={r.action} fields={ACTION_FIELDS[r.type] || []} /></td>
                      <td>
                        <button
                          className="c-switch" role="switch" aria-checked={r.active}
                          aria-label={`${r.name}: ${r.active ? 'on' : 'off'}`}
                          disabled={pending !== null}
                          onClick={() => toggle(r)}
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="c-icon-btn" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setEditing(r)}><Pencil size={13} /></button>
                          <button className="c-icon-btn c-btn-danger" aria-label={`Delete ${r.name}`} title="Delete" disabled={pending !== null} onClick={() => remove(r)}><Trash2 size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      }))}

      {tab === 'test' && <TestSearch />}
      {tab === 'audit' && <AuditLog />}

      {editing && <RuleEditor initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function FieldInput({ f, value, onChange }: { f: Field; value: any; onChange: (v: any) => void }) {
  const id = `f-${f.key}`;
  if (f.kind === 'bool') return (
    <label htmlFor={id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
      <input id={id} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked || undefined)} /> {f.label}
    </label>
  );
  if (f.kind === 'multi') return (
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="c-label">{f.label}</legend>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        {f.options!.map((o) => (
          <label key={o} style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 13.5 }}>
            <input type="checkbox" checked={(value || []).includes(o)} onChange={(e) => {
              const next = new Set<string>(value || []);
              if (e.target.checked) next.add(o); else next.delete(o);
              onChange(next.size ? [...next] : undefined);
            }} /> {optLabel(o)}
          </label>
        ))}
      </div>
    </fieldset>
  );
  if (f.kind === 'select') return (
    <div>
      <label className="c-label" htmlFor={id}>{f.label}</label>
      <select id={id} className="c-select" value={value || ''} onChange={(e) => onChange(e.target.value || undefined)}>
        {f.options!.map((o) => <option key={o} value={o}>{o ? optLabel(o) : 'Website and consultants'}</option>)}
      </select>
      {f.hint && <div className="c-field-help">{f.hint}</div>}
    </div>
  );
  const shown = f.kind === 'codes' ? (value || []).join(', ') : f.hours && value ? Math.round(value / 60) : value ?? '';
  return (
    <div>
      <label className="c-label" htmlFor={id}>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
      <input id={id} className="c-input" value={shown} placeholder={f.hint || ''}
        inputMode={f.kind === 'number' ? 'decimal' : undefined}
        style={f.kind === 'codes' ? { fontFamily: 'var(--c-mono)', textTransform: 'uppercase' } : undefined}
        onChange={(e) => {
          const raw = e.target.value;
          if (f.kind === 'codes') onChange(raw.trim() ? raw.toUpperCase().split(/[\s,]+/).filter(Boolean) : undefined);
          else if (f.kind === 'number') onChange(raw === '' ? undefined : (f.hours ? Number(raw) * 60 : Number(raw)));
          else onChange(raw || undefined);
        }} />
      {f.kind === 'codes' && f.hint && <div className="c-field-help">{f.hint}</div>}
    </div>
  );
}

function RuleEditor({ initial, onClose, onSaved }: { initial: Rule | { type: string }; onClose: () => void; onSaved: () => void }) {
  const existing = 'id' in initial ? initial : null;
  const [name, setName] = useState(existing?.name || '');
  const [note, setNote] = useState(existing?.note || '');
  const [conditions, setConditions] = useState<Record<string, any>>(existing?.conditions || {});
  const [action, setAction] = useState<Record<string, any>>(existing?.action || {});
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const type = initial.type;
  const stage = stageOf(type);
  const Icon = stage?.icon || ListChecks;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    setSaving(true);
    try {
      const body = JSON.stringify({ type, name, note, conditions, action, ...(existing ? {} : { order: 1000 }) });
      if (existing) await api(`/${existing.id}`, { method: 'PUT', body });
      else await api('', { method: 'POST', body });
      onSaved();
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(5,5,5,.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }} onClick={onClose}>
      <div className="c-card" role="dialog" aria-modal="true" aria-labelledby="rule-editor-title"
        style={{ width: 640, maxWidth: '100%', maxHeight: '90vh', overflow: 'auto', padding: 22, boxShadow: '0 12px 40px rgba(0,0,0,.18)' }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 16 }}>
          <span className="c-stage-icon" aria-hidden><Icon size={16} /></span>
          <h2 id="rule-editor-title" style={{ margin: 0, fontSize: 17, fontWeight: 650 }}>
            {existing ? 'Edit rule' : 'New rule'} <span style={{ color: 'var(--c-fg-soft)', fontWeight: 500 }}>· {stage?.label}</span>
          </h2>
        </div>
        {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
        <label className="c-label" htmlFor="rule-name">Name</label>
        <input id="rule-name" className="c-input" value={name} autoFocus placeholder="e.g. QF/EK: NDC unless dearer" onChange={(e) => setName(e.target.value)} style={{ marginBottom: 18, width: '100%' }} />

        <h3 style={{ fontSize: 13.5, margin: '0 0 4px', fontWeight: 650 }}>When</h3>
        <div className="c-field-help" style={{ marginBottom: 10 }}>Leave everything blank to apply to all fares.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12, marginBottom: 20 }}>
          {CONDITION_FIELDS.filter((f) => !(type === 'expand' && (f.key === 'carriers' || f.key === 'channels'))).map((f) => (
            <div key={f.key} style={f.kind === 'multi' ? { gridColumn: '1 / -1' } : undefined}>
              <FieldInput f={f} value={conditions[f.key]} onChange={(v) => setConditions({ ...conditions, [f.key]: v })} />
            </div>
          ))}
        </div>

        <h3 style={{ fontSize: 13.5, margin: '0 0 10px', fontWeight: 650 }}>Does</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12, marginBottom: 20 }}>
          {(ACTION_FIELDS[type] || []).map((f) => (
            <div key={f.key} style={f.kind === 'multi' || f.kind === 'text' ? { gridColumn: '1 / -1' } : undefined}>
              <FieldInput f={f} value={action[f.key]} onChange={(v) => setAction({ ...action, [f.key]: v })} />
            </div>
          ))}
        </div>

        <label className="c-label" htmlFor="rule-note">Why this rule exists</label>
        <textarea id="rule-note" className="c-input" rows={2} value={note || ''} placeholder="Who asked, and when" onChange={(e) => setNote(e.target.value)} style={{ width: '100%' }} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 18 }}>
          <button className="c-btn" onClick={onClose}>Cancel</button>
          <button className="c-btn c-btn-primary" disabled={!name.trim() || saving} onClick={save}>{saving ? 'Saving…' : existing ? 'Save changes' : 'Add rule'}</button>
        </div>
      </div>
    </div>
  );
}

const money = (n?: number) => (typeof n === 'number' ? `$${n.toLocaleString('en-AU', { maximumFractionDigits: 0 })}` : '—');

function Itinerary({ o }: { o: any }) {
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      {(o.slices || []).map((s: any, si: number) => (
        <div key={si} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
          <span className="c-chip-label" style={{ width: 34 }}>{si === 0 ? 'Out' : 'Back'}</span>
          {s.segments.map((g: any, gi: number) => (
            <span key={gi} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              {gi > 0 && <span aria-hidden style={{ color: 'var(--c-fg-muted)' }}>›</span>}
              <span className="c-code">{g.marketingAirline?.code}{g.flightNumber}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{g.origin?.code}–{g.destination?.code}</span>
              {g.cabin && g.cabin !== o.cabin && <span className="c-pill c-pill-warn">{CABIN_LABEL[g.cabin] || g.cabin}</span>}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

const WHY_ICON: Record<string, any> = { ndc: GitCompareArrows, markup: BadgePercent, rank: ListOrdered, display: Eye, filter: Filter, source: Network, window: Clock };

function TestSearch() {
  const [q, setQ] = useState({ origin: 'SYD', destination: 'HND', departDate: '2027-04-10', returnDate: '2027-04-24', cabin: 'business', tripType: 'RT', adults: 1, audience: 'b2c' });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'staff' | 'customer'>('staff');
  const [coverage, setCoverage] = useState<any[]>([]);

  useEffect(() => { api('/coverage').then((j) => setCoverage(j.data.routes || [])).catch(() => {}); }, []);
  const run = async (query = q) => {
    try { setBusy(true); setErr(null); const j = await api('/search', { method: 'POST', body: JSON.stringify(query) }); setRes(j.data); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const set = (k: string, v: any) => setQ({ ...q, [k]: v });
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  // One click per thing worth trying: each one shows a rule at work.
  const EXAMPLES: { label: string; q: Partial<typeof q> }[] = [
    { label: 'Japan: JL / QF / NH first', q: { origin: 'SYD', destination: 'HND', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'London first: NDC vs GDS', q: { origin: 'SYD', destination: 'LHR', cabin: 'first', departDate: '2027-07-07', returnDate: '2027-07-21' } },
    { label: 'Buenos Aires: LATAM +$495', q: { origin: 'SYD', destination: 'BUE', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'Rome: long connections removed', q: { origin: 'MEL', destination: 'FCO', cabin: 'business', departDate: '2027-05-12', returnDate: '2027-05-26' } },
    { label: 'Inside 48 hours: blocked', q: { origin: 'SYD', destination: 'SIN', cabin: 'business', departDate: day(1), returnDate: day(8) } },
  ];
  const routes = [...new Set(coverage.map((r) => `${r.origin}–${r.destination}`))].sort();
  const offers = res ? (view === 'staff' ? res.offers : res.b2cOffers) : [];

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: 'var(--c-fg-soft)', marginBottom: 12 }}>
        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>Prices are Google Flights samples, not our Amadeus or consolidator fares. They are here so you can see what each rule does.</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <span className="c-chip-label">Try an example:</span>
        {EXAMPLES.map((e) => (
          <button key={e.label} className="c-btn" disabled={busy} onClick={() => { const next = { ...q, tripType: 'RT', adults: 1, ...e.q }; setQ(next); run(next); }}>{e.label}</button>
        ))}
      </div>

      <div className="c-card" style={{ padding: 16, marginBottom: 16 }}>
        <form onSubmit={(e) => { e.preventDefault(); run(); }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(118px, 1fr))', gap: 10, alignItems: 'end' }}>
            <div><label className="c-label" htmlFor="t-from">From</label><input id="t-from" className="c-input" style={{ fontFamily: 'var(--c-mono)' }} value={q.origin} maxLength={3} onChange={(e) => set('origin', e.target.value.toUpperCase())} /></div>
            <div><label className="c-label" htmlFor="t-to">To</label><input id="t-to" className="c-input" style={{ fontFamily: 'var(--c-mono)' }} value={q.destination} maxLength={3} onChange={(e) => set('destination', e.target.value.toUpperCase())} /></div>
            <div><label className="c-label" htmlFor="t-dep">Depart</label><input id="t-dep" className="c-input" type="date" value={q.departDate} onChange={(e) => set('departDate', e.target.value)} /></div>
            <div><label className="c-label" htmlFor="t-ret">Return</label><input id="t-ret" className="c-input" type="date" value={q.returnDate} disabled={q.tripType !== 'RT'} onChange={(e) => set('returnDate', e.target.value)} /></div>
            <div><label className="c-label" htmlFor="t-cab">Cabin</label>
              <select id="t-cab" className="c-select" value={q.cabin} onChange={(e) => set('cabin', e.target.value)}>
                {['economy', 'premium_economy', 'business', 'first'].map((c) => <option key={c} value={c}>{CABIN_LABEL[c]}</option>)}
              </select></div>
            <div><label className="c-label" htmlFor="t-trip">Trip</label>
              <select id="t-trip" className="c-select" value={q.tripType} onChange={(e) => set('tripType', e.target.value)}><option value="RT">Return</option><option value="OW">One way</option></select></div>
            <div><label className="c-label" htmlFor="t-ad">Adults</label><input id="t-ad" className="c-input" type="number" min={1} max={9} value={q.adults} onChange={(e) => set('adults', Number(e.target.value))} /></div>
            <div><label className="c-label" htmlFor="t-as">Search as</label>
              <select id="t-as" className="c-select" value={q.audience} onChange={(e) => set('audience', e.target.value)}><option value="b2c">Website</option><option value="cug">Consultant</option></select></div>
            <button type="submit" className="c-btn c-btn-primary" disabled={busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
              <Play size={14} /> {busy ? 'Searching…' : 'Search'}
            </button>
          </div>
        </form>
        <div className="c-field-help" style={{ marginTop: 10 }}>
          <strong style={{ fontWeight: 600 }}>Routes with sample data:</strong> {routes.length ? routes.join(', ') : 'loading…'}
        </div>
      </div>

      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {res && (
        <>
          <div className="c-card" style={{ marginBottom: 16 }}>
            <div className="c-card-head" style={{ flexWrap: 'wrap', gap: 12, justifyContent: 'flex-start' }}>
              <span className="c-pill c-pill-muted"><Plane size={12} /> {res.simulated ? 'Simulation (Google Flights data)' : res.supplier}</span>
              <span className="c-pill c-pill-muted">{res.searches.length} {res.searches.length === 1 ? 'search' : 'searches'} run</span>
              <span className="c-pill c-pill-success"><CircleCheck size={12} /> {res.offers.length} fares shown</span>
              <span className={`c-pill ${res.removed.length ? 'c-pill-danger' : 'c-pill-muted'}`}><CircleX size={12} /> {res.removed.length} removed</span>
              <span className="c-chip-label">Searches today: {res.lookToBook.searches} · limits Amadeus {res.lookToBook.limits.amadeus}, HitchHiker {res.lookToBook.limits.hitchhiker}</span>
            </div>
            {res.warnings?.length > 0 && <div className="c-error" style={{ margin: '12px 16px 0' }}>{res.warnings.join(' ')}</div>}
            <div style={{ padding: '12px 16px 14px' }}>
              <h3 style={{ fontSize: 13, margin: '0 0 8px', fontWeight: 650 }}>Rules that fired</h3>
              {res.trace.length === 0 ? <div className="c-field-help">None.</div> : (
                <ul className="c-why" style={{ fontSize: 13 }}>
                  {res.trace.map((t: any, i: number) => {
                    const st = stageOf(t.stage); const I = st?.icon || ListChecks;
                    return <li key={i}><I size={14} aria-hidden /><span><strong style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{st?.label}</strong> · {t.rule}: {t.effect}</span></li>;
                  })}
                </ul>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 12, flexWrap: 'wrap' }}>
            <div className="c-seg" role="tablist" aria-label="Result view">
              <button role="tab" aria-pressed={view === 'staff'} aria-selected={view === 'staff'} onClick={() => setView('staff')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Briefcase size={14} /> Staff view</button>
              <button role="tab" aria-pressed={view === 'customer'} aria-selected={view === 'customer'} onClick={() => setView('customer')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Users size={14} /> What the customer sees</button>
            </div>
            {view === 'customer' && <span className="c-field-help">No net, markup, channel or fare type is sent to customers.</span>}
          </div>

          <div className="c-card" style={{ marginBottom: 16, overflowX: 'auto' }}>
            {offers.length === 0 ? (
              <div style={{ padding: '16px', fontSize: 13, color: 'var(--c-fg-soft)' }}>No fares left after the rules. See what was removed below.</div>
            ) : (
              <table className="c-table">
                <thead>
                  <tr>
                    <th className="num" style={{ width: 36 }}>#</th>
                    <th>Airline</th>
                    <th>Flights</th>
                    <th>Cabin</th>
                    {view === 'staff' && <><th>Channel</th><th>Fare</th><th className="num">Net</th><th className="num">Markup</th></>}
                    <th className="num">Price</th>
                    {view === 'staff' && <th style={{ minWidth: 220 }}>Why it's here</th>}
                  </tr>
                </thead>
                <tbody>
                  {offers.map((o: any, i: number) => {
                    const fb = o.slices?.[0]?.segments?.[0]?.fareBasis;
                    return (
                      <tr key={o.id}>
                        <td className="num" style={{ color: 'var(--c-fg-soft)' }}>{i + 1}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <span className="c-code">{o.validatingCarrier?.code}</span>
                            <span style={{ fontSize: 13 }}>{o.validatingCarrier?.name}</span>
                          </div>
                        </td>
                        <td><Itinerary o={o} /></td>
                        <td>
                          <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                            <span className="c-pill c-pill-muted">{CABIN_LABEL[o.cabin] || o.cabin}</span>
                            {o.mixedCabin && <span className="c-pill c-pill-warn">Mixed cabin</span>}
                          </div>
                        </td>
                        {view === 'staff' && <>
                          <td><span className={`c-pill ${o.channel === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{o.channel === 'EDIFACT' ? 'GDS (EDIFACT)' : o.channel}</span></td>
                          <td>
                            <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                              <span className={`c-pill ${o.fareType === 'published' ? 'c-pill-muted' : 'c-pill-success'}`} style={{ textTransform: 'capitalize' }}>{o.fareType}</span>
                              {fb && <span className="c-code" title="Fare basis">{fb}</span>}
                            </div>
                          </td>
                          <td className="num">{money(o.pricing?.net)}</td>
                          <td className="num">+{money(o.pricing?.markup)}</td>
                        </>}
                        <td className="num">
                          <strong style={{ fontSize: 14 }}>{money(o.price?.total?.amount)}</strong>
                          {q.adults > 1 && <div className="c-field-help">{money(o.price?.perPassenger?.amount)} per adult</div>}
                        </td>
                        {view === 'staff' && (
                          <td>
                            <ul className="c-why">
                              {(o.appliedRules || []).map((r: any, k: number) => {
                                const I = WHY_ICON[r.type] || CircleCheck;
                                return <li key={k}><I size={13} aria-hidden /><span>{r.effect}</span></li>;
                              })}
                            </ul>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {view === 'staff' && res.removed.length > 0 && (
            <section className="c-card" aria-labelledby="removed-title">
              <div className="c-card-head" style={{ justifyContent: 'flex-start', gap: 8 }}>
                <CircleX size={15} style={{ color: 'var(--c-danger)' }} aria-hidden />
                <h3 id="removed-title" className="c-card-title" style={{ fontSize: 13.5 }}>Removed by rules ({res.removed.length})</h3>
              </div>
              <table className="c-table">
                <thead><tr><th>Airline</th><th>Channel</th><th>Rule</th><th>Why</th></tr></thead>
                <tbody>{res.removed.map((r: any, i: number) => (
                  <tr key={i}>
                    <td><span className="c-code">{r.carrier}</span></td>
                    <td><span className={`c-pill ${r.channel === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{r.channel === 'EDIFACT' ? 'GDS (EDIFACT)' : r.channel}</span></td>
                    <td style={{ fontWeight: 500 }}>{r.rule}</td>
                    <td className="c-field-help" style={{ fontSize: 12.5 }}>{r.why}</td>
                  </tr>
                ))}</tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}

const AUDIT_ACTION: Record<string, { label: string; cls: string }> = {
  create: { label: 'Added', cls: 'c-pill-success' },
  update: { label: 'Changed', cls: 'c-pill-accent' },
  delete: { label: 'Deleted', cls: 'c-pill-danger' },
  reorder: { label: 'Reordered', cls: 'c-pill-muted' },
};

function AuditLog() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api('/audit').then((j) => setRows(j.data)).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="c-error" role="alert">{err}</div>;
  if (!rows) return <div className="c-loading">Loading changes…</div>;
  return (
    <div className="c-card">
      <table className="c-table">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Rule</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--c-fg-soft)' }}>No changes yet. Every add, edit, switch and reorder is recorded here with who made it.</td></tr>}
          {rows.map((r) => {
            const a = AUDIT_ACTION[r.action] || { label: r.action, cls: 'c-pill-muted' };
            const rule = r.after || r.before;
            const st = rule ? stageOf(rule.type) : null;
            return (
              <tr key={r.id}>
                <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{new Date(r.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td>{r.actor}</td>
                <td><span className={`c-pill ${a.cls}`}>{a.label}</span></td>
                <td>{rule?.name || `Rule ${r.ruleId}`}{st && <span className="c-field-help"> · {st.label}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
