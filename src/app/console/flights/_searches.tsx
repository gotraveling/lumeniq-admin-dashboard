'use client';

/**
 * A query rule's searches: up to 10, each on one profile with its own
 * settings, all sent at once and merged. Same as MCRE's "Standard Actions".
 */
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { CodePicker } from './_codes';
import { CABIN_LABEL } from './_shared';
import { useProfiles } from './_profiles';

export type Search = {
  profile: string; label?: string; results?: number; active?: boolean;
  onlyCarriers?: string[]; excludeCarriers?: string[]; preferCarriers?: string[];
  cabins?: string[]; fareTypes?: string[]; corporateCode?: string;
  airlineDiversity?: boolean; bagsOnly?: boolean; timeoutSeconds?: number;
  maxStops?: number; avoidVia?: string[];
  origins?: string[]; destinations?: string[];
  maxElapsedMinutes?: number; brandNames?: string[];
};

export const MAX_SEARCHES = 10;
const CABINS = ['economy', 'premium_economy', 'business', 'first'];

/** The key facts of a search in a few words, airline codes not names. */
export function searchFacts(s: Search): string[] {
  const codes = (l: string[], max = 6) => (l.length > max ? `${l.slice(0, max).join(' ')} +${l.length - max}` : l.join(' '));
  const out: string[] = [];
  if (s.onlyCarriers?.length) out.push(`only ${codes(s.onlyCarriers)}`);
  if (s.excludeCarriers?.length) out.push(`not ${codes(s.excludeCarriers, 4)}`);
  if (s.cabins?.length) out.push(s.cabins.map((c) => CABIN_LABEL[c] || c).join(' + '));
  if (s.origins?.length || s.destinations?.length) out.push(`only ${s.origins?.length ? `from ${s.origins.join(' ')}` : ''}${s.destinations?.length ? ` to ${s.destinations.join(' ')}` : ''}`.replace('only  ', 'only '));
  if (s.corporateCode) out.push(`corp ${s.corporateCode}`);
  if (s.airlineDiversity) out.push('airline mix');
  if (s.bagsOnly) out.push('with bags');
  if (s.timeoutSeconds) out.push(`${s.timeoutSeconds}s`);
  return out;
}

export function SourceTag({ profile, system }: { profile: string; system?: string }) {
  return <span className={`c-src c-src-${system || 'missing'}`} title={system ? undefined : 'No such profile'}>{profile}</span>;
}

/** The rules list: one tinted line per search, first few shown, rest on click. */
export function SearchesSummary({ searches }: { searches: Search[] }) {
  const profiles = useProfiles();
  const [all, setAll] = useState(false);
  const SHOW = 4;
  const shown = all ? searches : searches.slice(0, SHOW);
  return (
    <div className="c-searchlist">
      {shown.map((s, i) => {
        const facts = searchFacts(s);
        return (
          <div key={i} className={`c-searchrow${s.active === false ? ' off' : ''}`}>
            <span className="n">{i + 1}</span>
            <SourceTag profile={s.profile} system={profiles.find((p) => p.key === s.profile)?.system} />
            <span className="what">
              <b>{s.results ?? 200}</b>{facts.length ? ` · ${facts.join(' · ')}` : ' · open search'}
            </span>
          </div>
        );
      })}
      {searches.length > SHOW && (
        <button type="button" className="c-btn c-btn-ghost" style={{ justifySelf: 'start', padding: '2px 6px', fontSize: 12 }} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `+${searches.length - SHOW} more searches`}
        </button>
      )}
    </div>
  );
}

export function SearchesEditor({ value, onChange }: { value: Search[]; onChange: (v: Search[]) => void }) {
  const profiles = useProfiles();
  const list = value || [];
  const [open, setOpen] = useState<number | null>(list.length === 1 ? 0 : null);
  const set = (i: number, patch: Partial<Search>) => onChange(list.map((s, j) => (j === i ? clean({ ...s, ...patch }) : s)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...list]; const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    if (open === i) setOpen(j); else if (open === j) setOpen(i);
  };
  const add = (s: Search) => { if (list.length < MAX_SEARCHES) { onChange([...list, s]); setOpen(list.length); } };

  return (
    <div style={{ gridColumn: '1 / -1' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
        <span className="c-label" style={{ margin: 0 }}>Searches ({list.length} of {MAX_SEARCHES})</span>
        <span className="c-field-help">All sent at once; results merged. Each search costs one look against look-to-book.</span>
      </div>
      {list.length === 0 && <div className="c-field-help" style={{ marginBottom: 8 }}>No searches: this rule only sets options on the standard search.</div>}
      {list.map((s, i) => {
        const prof = profiles.find((p) => p.key === s.profile);
        return (
          <div key={i} className={`c-searchcard${open === i ? ' open' : ''}`} style={{ opacity: s.active === false ? 0.6 : 1 }}>
            <div className="head" onClick={() => setOpen(open === i ? null : i)}>
              <button type="button" className="c-icon-btn" aria-expanded={open === i} aria-label={`${open === i ? 'Close' : 'Edit'} search ${i + 1}`} style={{ border: 0, background: 'transparent' }}>
                {open === i ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <strong style={{ fontVariantNumeric: 'tabular-nums', width: 18 }}>{i + 1}</strong>
              {open === i ? (
                <select aria-label={`Search ${i + 1} profile`} className="c-select" style={{ width: 'auto' }} value={s.profile} onClick={(e) => e.stopPropagation()} onChange={(e) => set(i, { profile: e.target.value })}>
                  {!prof && <option value={s.profile}>{s.profile} (not set up)</option>}
                  {profiles.map((p) => <option key={p.key} value={p.key}>{p.key} · {p.name}</option>)}
                </select>
              ) : <SourceTag profile={s.profile} system={prof?.system} />}
              {open === i ? (
                <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12.5 }} onClick={(e) => e.stopPropagation()}>
                  Results <input className="c-input" style={{ width: 64 }} inputMode="numeric" value={s.results ?? ''} placeholder="200" onChange={(e) => set(i, { results: e.target.value ? Math.min(250, Number(e.target.value)) : undefined })} />
                </label>
              ) : (
                <span style={{ fontSize: 12.5, color: 'var(--c-fg-soft)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <b style={{ color: 'var(--c-fg)', fontFamily: 'var(--c-mono)' }}>{s.results ?? 200}</b> · {searchFacts(s).join(' · ') || 'open search'}
                </span>
              )}
              <span style={{ flex: 1 }} />
              <span style={{ display: 'flex', gap: 4, alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12.5, marginRight: 4 }}>
                  <input type="checkbox" checked={s.active !== false} onChange={(e) => set(i, { active: e.target.checked ? undefined : false })} /> On
                </label>
                <button type="button" className="c-icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                <button type="button" className="c-icon-btn" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                <button type="button" className="c-icon-btn" aria-label="Copy search" title="Copy" disabled={list.length >= MAX_SEARCHES} onClick={() => add(structuredClone(s))}><Copy size={13} /></button>
                <button type="button" className="c-icon-btn c-btn-danger" aria-label="Delete search" onClick={() => { onChange(list.filter((_, j) => j !== i)); setOpen(null); }}><Trash2 size={13} /></button>
              </span>
            </div>
            {open === i && <div className="body">
            {prof?.carriers.length ? <div className="c-field-help" style={{ marginTop: -6, marginBottom: 8 }}>{prof.key} only returns {prof.carriers.join(' ')}.</div> : null}
            {prof?.system === 'google' ? <div className="c-field-help" style={{ marginTop: -6, marginBottom: 8 }}>Price guide only: shown beside our fares, never sold.</div> : null}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
              <div>
                <label className="c-label" htmlFor={`s${i}-inc`}>Only these airlines</label>
                <CodePicker id={`s${i}-inc`} kind="airline" value={s.onlyCarriers} onChange={(v) => set(i, { onlyCarriers: v })} placeholder="Blank: any" />
              </div>
              <div>
                <label className="c-label" htmlFor={`s${i}-exc`}>Exclude airlines</label>
                <CodePicker id={`s${i}-exc`} kind="airline" value={s.excludeCarriers} onChange={(v) => set(i, { excludeCarriers: v })} />
              </div>
              <fieldset style={{ border: 0, padding: 0, margin: 0, gridColumn: '1 / -1' }}>
                <legend className="c-label">Cabin</legend>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13 }}>
                  <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                    <input type="checkbox" checked={!s.cabins?.length} onChange={() => set(i, { cabins: undefined })} /> From the search
                  </label>
                  {CABINS.map((c) => (
                    <label key={c} style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                      <input type="checkbox" checked={!!s.cabins?.includes(c)} onChange={(e) => {
                        const next = new Set(s.cabins || []);
                        if (e.target.checked) next.add(c); else next.delete(c);
                        set(i, { cabins: next.size ? CABINS.filter((x) => next.has(x)) : undefined });
                      }} /> {CABIN_LABEL[c]}
                    </label>
                  ))}
                </div>
                {s.cabins && s.cabins.length > 1 && <div className="c-field-help">One search per cabin ticked.</div>}
              </fieldset>
              <div>
                <label className="c-label" htmlFor={`s${i}-corp`}>Corporate code</label>
                <input id={`s${i}-corp`} className="c-input" value={s.corporateCode || ''} style={{ fontFamily: 'var(--c-mono)' }} onChange={(e) => set(i, { corporateCode: e.target.value.trim() || undefined })} />
              </div>
              <div>
                <label className="c-label" htmlFor={`s${i}-to`}>Wait up to (seconds)</label>
                <input id={`s${i}-to`} className="c-input" inputMode="numeric" value={s.timeoutSeconds ?? ''} placeholder={prof ? `${prof.timeoutSeconds} (profile)` : ''} onChange={(e) => set(i, { timeoutSeconds: e.target.value ? Number(e.target.value) : undefined })} />
              </div>
              <div>
                <label className="c-label" htmlFor={`s${i}-orig`}>Only when the trip starts in</label>
                <CodePicker id={`s${i}-orig`} kind="place" value={s.origins} onChange={(v) => set(i, { origins: v })} placeholder="Blank: anywhere the rule covers" />
              </div>
              <div>
                <label className="c-label" htmlFor={`s${i}-dest`}>Only when it goes to</label>
                <CodePicker id={`s${i}-dest`} kind="place" value={s.destinations} onChange={(v) => set(i, { destinations: v })} />
              </div>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={!!s.airlineDiversity} onChange={(e) => set(i, { airlineDiversity: e.target.checked || undefined })} /> Airline mix (no airline takes most of the results)
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={!!s.bagsOnly} onChange={(e) => set(i, { bagsOnly: e.target.checked || undefined })} /> Only fares with a checked bag
              </label>
              {(s.maxElapsedMinutes || s.brandNames?.length) ? (
                <div className="c-field-help" style={{ gridColumn: '1 / -1' }}>
                  From MCRE, not used yet: {[s.maxElapsedMinutes ? `max elapsed flight time ${s.maxElapsedMinutes}` : '', s.brandNames?.length ? `brands ${s.brandNames.join(', ')}` : ''].filter(Boolean).join('; ')}.
                </div>
              ) : null}
            </div>
            </div>}
          </div>
        );
      })}
      <button type="button" className="c-btn" disabled={list.length >= MAX_SEARCHES || !profiles.length} onClick={() => add({ profile: profiles.find((p) => p.key === 'AMA')?.key || profiles[0]?.key, results: 200 })} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
        <Plus size={14} /> Add search
      </button>
    </div>
  );
}

/** Drop empty fields so the stored rule stays readable. */
function clean(s: Search): Search {
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    out[k] = v;
  }
  return out;
}
