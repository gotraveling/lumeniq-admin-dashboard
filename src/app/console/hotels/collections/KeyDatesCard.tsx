'use client';

/**
 * Key dates for a collection page (Tina, 18 Dec 2026): "Important dates"
 * (Valentine's Day, Christmas & New Year, a festival) and "Conference dates"
 * (WTM, a luxury travel show). The website lists them under the travel
 * window; a click shows every hotel's best stay for that event. Saved with
 * the collection (hotel-api collections.key_dates, migration 068).
 */
import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';

export interface KeyDate {
  id: string;
  kind: 'important' | 'conference';
  name: string;
  from: string;
  to: string;
  /** null = the collection's usual package length. */
  minNights: number | null;
  maxNights: number | null;
  mustInclude: string | null;
}

const newId = () => `kd${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** What is wrong with a row, in words, or null. Mirrors the hotel-api check. */
export function keyDateProblem(k: KeyDate): string | null {
  if (!k.name.trim()) return 'Add a name.';
  if (!k.from || !k.to) return 'Pick the stay from and to dates.';
  if (k.from > k.to) return 'Stay from is after stay to.';
  if (k.minNights != null && !(k.minNights >= 1 && k.minNights <= 30)) return 'Min nights must be 1 to 30.';
  if (k.maxNights != null && (k.maxNights < (k.minNights ?? 1) || k.maxNights > 30)) return `Max nights must be ${k.minNights ?? 1} to 30.`;
  if (k.mustInclude && (k.mustInclude < k.from || k.mustInclude >= k.to)) return 'The “must include” night has to fall inside the stay dates.';
  return null;
}

export function KeyDatesCard({ value, onChange }: { value: KeyDate[]; onChange: (v: KeyDate[]) => void }) {
  const [open, setOpen] = useState(false);
  const edit = (i: number, patch: Partial<KeyDate>) => onChange(value.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const add = (kind: KeyDate['kind']) => {
    onChange([...value, { id: newId(), kind, name: '', from: '', to: '', minNights: kind === 'conference' ? 2 : null, maxNights: null, mustInclude: null }]);
    setOpen(true);
  };
  const today = new Date().toISOString().slice(0, 10);
  const important = value.filter((k) => k.kind !== 'conference').length;
  const conference = value.length - important;
  const num = (s: string) => (s === '' ? null : Math.round(Number(s)));
  const small: React.CSSProperties = { fontSize: 12, color: 'var(--c-fg-soft)' };

  return (
    <div style={{ border: '1px solid var(--c-line)', borderRadius: 6 }}>
      <div role="button" tabIndex={0} aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', cursor: 'pointer', background: 'var(--c-bg-soft, #f6f4ef)', borderRadius: 6 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <strong style={{ fontSize: 13 }}>Key dates</strong>
          <span style={{ ...small, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {value.length
              ? `${important} important, ${conference} conference — listed under the travel window`
              : 'Important dates and conference dates, listed under the travel window'}
          </span>
        </span>
        <span style={{ color: 'var(--c-fg-muted)', display: 'inline-flex', flex: 'none' }}>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </span>
      </div>

      {open && (
        <div style={{ padding: 12, display: 'grid', gap: 12 }}>
          <p className="c-field-help" style={{ margin: 0 }}>
            A guest clicks one and every hotel shows its best stay inside those dates; hotels with nothing to book are left out.
            Leave min nights empty to use this page’s usual package length (Maldives: 4 nights). Examples: Christmas &amp; New Year,
            stay 15 Dec to 31 Jan. Valentine’s Day, stay 11–18 Feb, must include the night of 14 Feb. Granada festival, stay
            22–29 May, 2 nights. With min nights set, no max means exactly that many. Past dates drop off the website by
            themselves, so put in the new year’s dates when one passes. Save the collection to publish.
          </p>

          {value.map((k, i) => {
            const problem = keyDateProblem(k);
            return (
              <div key={k.id} style={{ border: '1px solid var(--c-line-soft, #eee)', borderRadius: 6, padding: 10, display: 'grid', gap: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr auto', gap: 8, alignItems: 'end' }}>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>List</span>
                    <select className="c-input" value={k.kind} onChange={(e) => edit(i, { kind: e.target.value as KeyDate['kind'] })}>
                      <option value="important">Important date</option>
                      <option value="conference">Conference</option>
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>Name</span>
                    <input className="c-input" value={k.name} maxLength={80} placeholder={k.kind === 'conference' ? 'WTM London' : 'Valentine’s Day'}
                      onChange={(e) => edit(i, { name: e.target.value })} />
                  </label>
                  <button type="button" className="c-btn" title="Remove" aria-label={`Remove ${k.name || 'key date'}`}
                    onClick={() => onChange(value.filter((_, j) => j !== i))}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>Stay from</span>
                    <input className="c-input" type="date" value={k.from} onChange={(e) => edit(i, { from: e.target.value })} />
                  </label>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>Stay to</span>
                    <input className="c-input" type="date" value={k.to} min={k.from || undefined} onChange={(e) => edit(i, { to: e.target.value })} />
                  </label>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>Min nights (empty = usual)</span>
                    <input className="c-input" type="number" min={1} max={30} value={k.minNights ?? ''} placeholder="Usual"
                      onChange={(e) => edit(i, { minNights: num(e.target.value) })} />
                  </label>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>Max nights (optional)</span>
                    <input className="c-input" type="number" min={k.minNights ?? 1} max={30} value={k.maxNights ?? ''}
                      onChange={(e) => edit(i, { maxNights: num(e.target.value) })} />
                  </label>
                  <label style={{ display: 'grid', gap: 3 }}>
                    <span style={small}>Must include night of (optional)</span>
                    <input className="c-input" type="date" value={k.mustInclude || ''} min={k.from || undefined} max={k.to || undefined}
                      onChange={(e) => edit(i, { mustInclude: e.target.value || null })} />
                  </label>
                </div>
                {!problem && k.to < today && (
                  <span style={small}>These dates have passed, so the website no longer shows them. Put in the next dates to bring it back.</span>
                )}
                {problem && <span style={{ fontSize: 12, color: 'var(--c-danger, #b42318)' }}>{problem}</span>}
              </div>
            );
          })}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="c-btn" onClick={() => add('important')}><Plus size={14} /> Important date</button>
            <button type="button" className="c-btn" onClick={() => add('conference')}><Plus size={14} /> Conference date</button>
          </div>
        </div>
      )}
    </div>
  );
}
