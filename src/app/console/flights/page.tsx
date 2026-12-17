'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown, Play, AlertTriangle, History, Plane } from 'lucide-react';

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

const STAGES: { type: string; label: string; blurb: string }[] = [
  { type: 'expand', label: '1. Extra searches', blurb: 'Also search other airports, cities or cabins. Each extra search counts toward look-to-book.' },
  { type: 'source', label: '2. Channels', blurb: 'Which channel an airline may be sold through: NDC or classic GDS (EDIFACT).' },
  { type: 'window', label: '3. Booking window', blurb: 'Minimum time before departure.' },
  { type: 'filter', label: '4. Filters', blurb: 'Remove fares: airlines, stops, connection and journey times, overnight layovers.' },
  { type: 'ndc', label: '5. NDC vs GDS', blurb: 'Same flights on both channels: which one to keep.' },
  { type: 'markup', label: '6. Markup', blurb: 'The first matching rule (top to bottom) sets the markup.' },
  { type: 'rank', label: '7. Ranking', blurb: 'Preferred airlines up, others down, full cabin above mixed cabin.' },
  { type: 'display', label: '8. Display', blurb: 'Rounding and presentation.' },
];

type Field = { key: string; label: string; kind: 'codes' | 'number' | 'bool' | 'text' | 'select' | 'multi'; options?: string[]; hint?: string; hours?: boolean };

const CONDITION_FIELDS: Field[] = [
  { key: 'origins', label: 'From', kind: 'codes', hint: 'Airport, city or country codes: SYD, MEL, AU' },
  { key: 'destinations', label: 'To', kind: 'codes', hint: 'LHR, LON, JP, BUE' },
  { key: 'carriers', label: 'Airlines', kind: 'codes', hint: 'QF, EK, SQ' },
  { key: 'cabins', label: 'Cabins', kind: 'multi', options: ['economy', 'premium_economy', 'business', 'first'] },
  { key: 'channels', label: 'Channels', kind: 'multi', options: ['NDC', 'EDIFACT'] },
  { key: 'audience', label: 'Applies to', kind: 'select', options: ['', 'b2c', 'cug'], hint: 'blank = website and consultants' },
];

const ACTION_FIELDS: Record<string, Field[]> = {
  expand: [
    { key: 'altOrigins', label: 'Also search from', kind: 'codes' },
    { key: 'altDestinations', label: 'Also search to', kind: 'codes', hint: 'e.g. LON, PAR' },
    { key: 'altCabins', label: 'Also search cabins', kind: 'multi', options: ['premium_economy', 'business', 'first'] },
  ],
  source: [{ key: 'allowChannels', label: 'Allowed channels', kind: 'multi', options: ['NDC', 'EDIFACT'] }],
  window: [
    { key: 'minHoursBeforeDeparture', label: 'Minimum hours before departure', kind: 'number' },
    { key: 'message', label: 'Message to customer', kind: 'text' },
  ],
  filter: [
    { key: 'excludeCarriers', label: 'Exclude airlines (any leg)', kind: 'codes' },
    { key: 'includeOnlyCarriers', label: 'Only these airlines', kind: 'codes' },
    { key: 'maxStops', label: 'Max stops per direction', kind: 'number' },
    { key: 'minConnectionMinutes', label: 'Min connection (minutes)', kind: 'number' },
    { key: 'maxConnectionMinutes', label: 'Max connection (minutes)', kind: 'number' },
    { key: 'maxJourneyMinutes', label: 'Max journey (hours)', kind: 'number', hours: true },
    { key: 'noOvernightLayover', label: 'No overnight layovers', kind: 'bool' },
    { key: 'noAirportChange', label: 'No airport changes', kind: 'bool' },
    { key: 'premiumCabinOnly', label: 'Remove mixed-cabin fares', kind: 'bool' },
    { key: 'directMeansNonStop', label: '"Direct" means truly non-stop', kind: 'bool' },
  ],
  ndc: [
    { key: 'prefer', label: 'Prefer', kind: 'select', options: ['NDC', 'EDIFACT', 'cheapest'] },
    { key: 'thresholdPct', label: 'Unless dearer by more than (%)', kind: 'number' },
  ],
  markup: [
    { key: 'percent', label: 'Percent of base fare', kind: 'number' },
    { key: 'perPerson', label: 'Per person (AUD)', kind: 'number' },
    { key: 'perBooking', label: 'Per booking (AUD)', kind: 'number' },
    { key: 'onTaxes', label: 'Percent on fare + taxes', kind: 'bool' },
  ],
  rank: [
    { key: 'preferCarriers', label: 'Preferred airlines', kind: 'codes' },
    { key: 'demoteCarriers', label: 'Move to bottom', kind: 'codes' },
    { key: 'boost', label: 'Strength', kind: 'number', hint: 'default 100' },
    { key: 'fullCabinAboveMixed', label: 'Full cabin above mixed cabin', kind: 'bool' },
  ],
  display: [{ key: 'roundTo', label: 'Round sell price up to (AUD)', kind: 'number', hint: '1 = whole dollars' }],
};

function summarise(obj: Record<string, any>, fields: Field[]): string {
  const parts: string[] = [];
  for (const f of fields) {
    const v = obj?.[f.key];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || v === false) continue;
    if (f.kind === 'bool') parts.push(f.label);
    else if (Array.isArray(v)) parts.push(`${f.label}: ${v.join(', ')}`);
    else parts.push(`${f.label}: ${f.hours ? Math.round(Number(v) / 60) : v}`);
  }
  return parts.join(' · ');
}

async function api(path: string, init?: RequestInit) {
  const r = await fetch(`${API}${path}`, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`);
  return j;
}

export default function FlightRulesPage() {
  const [tab, setTab] = useState<'rules' | 'test' | 'audit'>('rules');
  const [rules, setRules] = useState<Rule[]>([]);
  const [durable, setDurable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [editing, setEditing] = useState<Rule | { type: string } | null>(null);

  const load = async () => {
    try {
      setBusy(true); setError(null);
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

  const toggle = async (r: Rule) => { try { await api(`/${r.id}`, { method: 'PUT', body: JSON.stringify({ active: !r.active }) }); load(); } catch (e: any) { setError(e.message); } };
  const remove = async (r: Rule) => {
    if (!window.confirm(`Delete "${r.name}"? Switching it off keeps it for later.`)) return;
    try { await api(`/${r.id}`, { method: 'DELETE' }); load(); } catch (e: any) { setError(e.message); }
  };
  const move = async (type: string, idx: number, dir: -1 | 1) => {
    const list = [...(byType[type] || [])];
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    [list[idx], list[j]] = [list[j], list[idx]];
    try { await api('/reorder', { method: 'POST', body: JSON.stringify({ type, ids: list.map((r) => r.id) }) }); load(); } catch (e: any) { setError(e.message); }
  };

  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Flight rules</h1>
          <p className="c-page-sub">
            How the flight engine searches, filters, prices and ranks fares. Rules run in the stage order below, top to bottom within a stage.
            Testing runs on <strong>simulation data</strong>: real Google Flights results with GDS details filled in. The same rules will apply to Amadeus, HitchHiker or NDC once connected.
          </p>
        </div>
      </div>

      {error && <div className="c-error" style={{ marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}><AlertTriangle size={16} /> {error}</div>}
      {!durable && <div className="c-error" style={{ marginBottom: 16 }}>The engine is storing rules in memory: changes will be lost on restart.</div>}

      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        <button className={`c-btn ${tab === 'rules' ? 'c-btn-primary' : ''}`} onClick={() => setTab('rules')}>Rules</button>
        <button className={`c-btn ${tab === 'test' ? 'c-btn-primary' : ''}`} onClick={() => setTab('test')}><Play size={14} /> Test search</button>
        <button className={`c-btn ${tab === 'audit' ? 'c-btn-primary' : ''}`} onClick={() => setTab('audit')}><History size={14} /> Change log</button>
      </div>

      {tab === 'rules' && (busy ? <div className="c-loading">Loading…</div> : STAGES.map((s) => (
        <div key={s.type} className="c-card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px' }}>
            <div>
              <div style={{ fontWeight: 600 }}>{s.label}</div>
              <div style={{ fontSize: 13, opacity: 0.7 }}>{s.blurb}</div>
            </div>
            <button className="c-btn" onClick={() => setEditing({ type: s.type })}><Plus size={14} /> Add</button>
          </div>
          {(byType[s.type] || []).length === 0 ? (
            <div className="c-empty" style={{ padding: '12px 16px', fontSize: 13 }}>No rules.</div>
          ) : (
            <table className="c-table">
              <thead><tr><th style={{ width: 70 }}>Order</th><th>Rule</th><th>When</th><th>Does</th><th style={{ width: 80 }}>On</th><th style={{ width: 120 }} /></tr></thead>
              <tbody>
                {(byType[s.type] || []).map((r, i) => (
                  <tr key={r.id} style={{ opacity: r.active ? 1 : 0.5 }}>
                    <td>
                      <button className="c-btn" style={{ padding: '2px 6px' }} title="Move up" onClick={() => move(s.type, i, -1)}><ArrowUp size={12} /></button>{' '}
                      <button className="c-btn" style={{ padding: '2px 6px' }} title="Move down" onClick={() => move(s.type, i, 1)}><ArrowDown size={12} /></button>
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{r.name}</div>
                      {r.note && <div style={{ fontSize: 12, opacity: 0.65 }}>{r.note}</div>}
                    </td>
                    <td style={{ fontSize: 13 }}>{summarise(r.conditions, CONDITION_FIELDS) || 'All fares'}</td>
                    <td style={{ fontSize: 13 }}>{summarise(r.action, ACTION_FIELDS[r.type] || [])}</td>
                    <td><input type="checkbox" checked={r.active} onChange={() => toggle(r)} /></td>
                    <td>
                      <button className="c-btn" style={{ padding: '4px 8px' }} title="Edit" onClick={() => setEditing(r)}><Pencil size={14} /></button>{' '}
                      <button className="c-btn c-btn-danger" style={{ padding: '4px 8px' }} title="Delete" onClick={() => remove(r)}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )))}

      {tab === 'test' && <TestSearch />}
      {tab === 'audit' && <AuditLog />}

      {editing && <RuleEditor initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function FieldInput({ f, value, onChange }: { f: Field; value: any; onChange: (v: any) => void }) {
  if (f.kind === 'bool') return <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked || undefined)} /> {f.label}</label>;
  if (f.kind === 'multi') return (
    <div>
      <label className="c-label">{f.label}</label>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {f.options!.map((o) => (
          <label key={o} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={(value || []).includes(o)} onChange={(e) => {
              const next = new Set<string>(value || []);
              if (e.target.checked) next.add(o); else next.delete(o);
              onChange(next.size ? [...next] : undefined);
            }} /> {o.replace('_', ' ')}
          </label>
        ))}
      </div>
    </div>
  );
  if (f.kind === 'select') return (
    <div>
      <label className="c-label">{f.label}</label>
      <select className="c-select" value={value || ''} onChange={(e) => onChange(e.target.value || undefined)}>
        {f.options!.map((o) => <option key={o} value={o}>{o || '—'}</option>)}
      </select>
      {f.hint && <div style={{ fontSize: 12, opacity: 0.6 }}>{f.hint}</div>}
    </div>
  );
  const shown = f.kind === 'codes' ? (value || []).join(', ') : f.hours && value ? Math.round(value / 60) : value ?? '';
  return (
    <div>
      <label className="c-label">{f.label}</label>
      <input className="c-input" value={shown} placeholder={f.hint || ''}
        onChange={(e) => {
          const raw = e.target.value;
          if (f.kind === 'codes') onChange(raw.trim() ? raw.toUpperCase().split(/[\s,]+/).filter(Boolean) : undefined);
          else if (f.kind === 'number') onChange(raw === '' ? undefined : (f.hours ? Number(raw) * 60 : Number(raw)));
          else onChange(raw || undefined);
        }} />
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
  const type = initial.type;
  const stage = STAGES.find((s) => s.type === type);

  const save = async () => {
    try {
      const body = JSON.stringify({ type, name, note, conditions, action, ...(existing ? {} : { order: 1000 }) });
      if (existing) await api(`/${existing.id}`, { method: 'PUT', body });
      else await api('', { method: 'POST', body });
      onSaved();
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }} onClick={onClose}>
      <div className="c-card" style={{ width: 640, maxHeight: '90vh', overflow: 'auto', padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <h2 style={{ marginTop: 0 }}>{existing ? 'Edit rule' : 'New rule'} · {stage?.label}</h2>
        {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
        <label className="c-label">Name</label>
        <input className="c-input" value={name} onChange={(e) => setName(e.target.value)} style={{ marginBottom: 12 }} />
        <h3 style={{ fontSize: 14, margin: '8px 0' }}>When (leave blank for all fares)</h3>
        <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
          {CONDITION_FIELDS.filter((f) => !(type === 'expand' && (f.key === 'carriers' || f.key === 'channels'))).map((f) => (
            <FieldInput key={f.key} f={f} value={conditions[f.key]} onChange={(v) => setConditions({ ...conditions, [f.key]: v })} />
          ))}
        </div>
        <h3 style={{ fontSize: 14, margin: '8px 0' }}>Does</h3>
        <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
          {(ACTION_FIELDS[type] || []).map((f) => (
            <FieldInput key={f.key} f={f} value={action[f.key]} onChange={(v) => setAction({ ...action, [f.key]: v })} />
          ))}
        </div>
        <label className="c-label">Note (why this rule exists)</label>
        <textarea className="c-input" rows={2} value={note || ''} onChange={(e) => setNote(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="c-btn" onClick={onClose}>Cancel</button>
          <button className="c-btn c-btn-primary" disabled={!name.trim()} onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}

const fmt = (n?: number) => (typeof n === 'number' ? n.toLocaleString('en-AU', { maximumFractionDigits: 2 }) : '—');
const segLine = (o: any) => (o.slices || []).map((s: any) => s.segments.map((g: any) =>
  `${g.marketingAirline?.code}${g.flightNumber} ${g.origin?.code}-${g.destination?.code}${g.cabin && g.cabin !== o.cabin ? ` (${g.cabin.replace('_', ' ')})` : ''}`).join(' · ')).join('  ⟲  ');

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
  // One click per thing worth trying: each one shows a rule at work.
  const EXAMPLES: { label: string; q: Partial<typeof q> }[] = [
    { label: 'Japan: JL/QF/NH first', q: { origin: 'SYD', destination: 'HND', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'London first: NDC vs GDS', q: { origin: 'SYD', destination: 'LHR', cabin: 'first', departDate: '2027-07-07', returnDate: '2027-07-21' } },
    { label: 'Buenos Aires: LATAM +$495', q: { origin: 'SYD', destination: 'BUE', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'Rome: long connections removed', q: { origin: 'MEL', destination: 'FCO', cabin: 'business', departDate: '2027-05-12', returnDate: '2027-05-26' } },
    { label: 'Inside 48 hours: blocked', q: { origin: 'SYD', destination: 'SIN', cabin: 'business', departDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), returnDate: new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10) } },
  ];
  const routes = [...new Set(coverage.map((r) => `${r.origin}-${r.destination}`))].sort();

  return (
    <div>
      <div style={{ fontSize: 13, marginBottom: 10 }}>
        Prices are Google Flights samples, not our Amadeus or consolidator fares. They're there so you can see what each rule does.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={{ fontSize: 13, alignSelf: 'center', opacity: 0.7 }}>Try:</span>
        {EXAMPLES.map((e) => (
          <button key={e.label} className="c-btn" onClick={() => { const next = { ...q, tripType: 'RT', adults: 1, ...e.q }; setQ(next); run(next); }}>{e.label}</button>
        ))}
      </div>
      <div className="c-card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0,1fr))', gap: 10, alignItems: 'end' }}>
          <div><label className="c-label">From</label><input className="c-input" value={q.origin} onChange={(e) => set('origin', e.target.value.toUpperCase())} /></div>
          <div><label className="c-label">To</label><input className="c-input" value={q.destination} onChange={(e) => set('destination', e.target.value.toUpperCase())} /></div>
          <div><label className="c-label">Depart</label><input className="c-input" type="date" value={q.departDate} onChange={(e) => set('departDate', e.target.value)} /></div>
          <div><label className="c-label">Return</label><input className="c-input" type="date" value={q.returnDate} disabled={q.tripType !== 'RT'} onChange={(e) => set('returnDate', e.target.value)} /></div>
          <div><label className="c-label">Cabin</label>
            <select className="c-select" value={q.cabin} onChange={(e) => set('cabin', e.target.value)}>
              {['economy', 'premium_economy', 'business', 'first'].map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
            </select></div>
          <div><label className="c-label">Trip</label>
            <select className="c-select" value={q.tripType} onChange={(e) => set('tripType', e.target.value)}><option value="RT">Return</option><option value="OW">One way</option></select></div>
          <div><label className="c-label">Adults</label><input className="c-input" type="number" min={1} max={9} value={q.adults} onChange={(e) => set('adults', Number(e.target.value))} /></div>
          <div><label className="c-label">As</label>
            <select className="c-select" value={q.audience} onChange={(e) => set('audience', e.target.value)}><option value="b2c">Website</option><option value="cug">Consultant</option></select></div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
          <div style={{ fontSize: 12, opacity: 0.65 }}>Simulation routes: {routes.length ? routes.join(', ') : 'loading…'}</div>
          <button className="c-btn c-btn-primary" onClick={() => run()} disabled={busy}><Play size={14} /> {busy ? 'Searching…' : 'Search'}</button>
        </div>
      </div>
      {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
      {res && (
        <>
          <div className="c-card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', fontSize: 13 }}>
              <div><strong>Source:</strong> {res.simulated ? 'Simulation (Google Flights data)' : res.supplier}</div>
              <div><strong>Searches run:</strong> {res.searches.length} ({res.searches.map((s: any) => `${s.reason}: ${s.offers}`).join(' · ')})</div>
              <div><strong>Fares shown:</strong> {res.offers.length} · <strong>removed:</strong> {res.removed.length}</div>
              <div><strong>Searches today:</strong> {res.lookToBook.searches} (limits: Amadeus {res.lookToBook.limits.amadeus}, HH {res.lookToBook.limits.hitchhiker})</div>
            </div>
            {res.warnings?.length > 0 && <div className="c-error" style={{ marginTop: 10 }}>{res.warnings.join(' ')}</div>}
            <h3 style={{ fontSize: 14, margin: '14px 0 6px' }}>Rules that fired</h3>
            {res.trace.length === 0 ? <div style={{ fontSize: 13, opacity: 0.6 }}>None.</div> : (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                {res.trace.map((t: any, i: number) => <li key={i}><span className="c-mono">{t.stage}</span> · {t.rule}: {t.effect}</li>)}
              </ul>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button className={`c-btn ${view === 'staff' ? 'c-btn-primary' : ''}`} onClick={() => setView('staff')}>Staff view</button>
            <button className={`c-btn ${view === 'customer' ? 'c-btn-primary' : ''}`} onClick={() => setView('customer')}>What the customer sees</button>
          </div>

          <div className="c-card" style={{ marginBottom: 16 }}>
            <table className="c-table">
              <thead><tr><th>#</th><th>Airline</th><th>Flights</th><th>Cabin</th>{view === 'staff' && <><th>Channel</th><th>Fare</th><th>Net</th><th>Markup</th></>}<th>Price</th>{view === 'staff' && <th>Why</th>}</tr></thead>
              <tbody>
                {(view === 'staff' ? res.offers : res.b2cOffers).map((o: any, i: number) => (
                  <tr key={o.id}>
                    <td>{i + 1}</td>
                    <td><Plane size={12} /> {o.validatingCarrier?.name || o.validatingCarrier?.code}</td>
                    <td style={{ fontSize: 12 }}>{segLine(o)}</td>
                    <td style={{ fontSize: 12 }}>{o.cabin?.replace('_', ' ')}{o.mixedCabin ? ' (mixed)' : ''}</td>
                    {view === 'staff' && <>
                      <td className="c-mono">{o.channel}</td>
                      <td style={{ fontSize: 12 }}>{o.fareType}{o.slices?.[0]?.segments?.[0]?.fareBasis ? ` · ${o.slices[0].segments[0].fareBasis}` : ''}</td>
                      <td className="c-mono">{fmt(o.pricing?.net)}</td>
                      <td className="c-mono">{fmt(o.pricing?.markup)}</td>
                    </>}
                    <td className="c-mono"><strong>{fmt(o.price?.total?.amount)}</strong>{q.adults > 1 ? <div style={{ fontSize: 11, opacity: 0.7 }}>{fmt(o.price?.perPassenger?.amount)} per adult</div> : null}</td>
                    {view === 'staff' && <td style={{ fontSize: 12 }}>{(o.appliedRules || []).map((r: any) => r.effect).join(' · ')}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {view === 'staff' && res.removed.length > 0 && (
            <div className="c-card">
              <div style={{ padding: '12px 16px', fontWeight: 600 }}>Removed by rules</div>
              <table className="c-table">
                <thead><tr><th>Airline</th><th>Channel</th><th>Rule</th><th>Why</th></tr></thead>
                <tbody>{res.removed.map((r: any, i: number) => <tr key={i}><td>{r.carrier}</td><td className="c-mono">{r.channel}</td><td>{r.rule}</td><td style={{ fontSize: 12 }}>{r.why}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function AuditLog() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api('/audit').then((j) => setRows(j.data)).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="c-error">{err}</div>;
  if (!rows) return <div className="c-loading">Loading…</div>;
  return (
    <div className="c-card">
      <table className="c-table">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Rule</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={4} className="c-empty">No changes yet.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="c-mono">{new Date(r.at).toLocaleString('en-AU')}</td>
              <td>{r.actor}</td>
              <td>{r.action}</td>
              <td>{(r.after || r.before)?.name} <span className="c-mono">#{r.ruleId}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
