'use client';

/**
 * Names for codes. Staff type "Emirates" or "EK" and see "Emirates (EK)";
 * rules still store the code, so the engine and the audit log are unchanged.
 * Groups (Europe, Star Alliance, Low-cost carriers) are stored as one token
 * and expanded by the engine when rules run.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { api } from './_shared';

export type RefKind = 'airline' | 'airline-single' | 'place' | 'airport' | 'country';

type Ref = {
  airlines: [string, string, string | null][];
  airports: [string, string, string, string][];
  cities: [string, string, string][];
  countries: [string, string][];
  regions: [string, string, string[]][];
  airlineGroups: [string, string, string[]][];
};
type Option = { code: string; name: string; sub: string; group?: boolean; rank: number };
type Index = { byCode: Map<string, Option>; list: Option[] };

let cache: Promise<Ref> | null = null;
const loadRef = () => (cache ??= api('/reference').then((j) => j.data as Ref).catch((e) => { cache = null; throw e; }));
const listeners = new Set<(r: Ref) => void>();
/** Reload names after a group is edited, so every picker shows the new list. */
export async function refreshRef() {
  cache = null;
  const r = await loadRef();
  listeners.forEach((fn) => fn(r));
}

function build(ref: Ref, kind: RefKind): Index {
  const list: Option[] = [];
  if (kind.startsWith('airline')) {
    if (kind === 'airline') for (const [c, n, codes] of ref.airlineGroups) list.push({ code: c, name: n, sub: `group · ${codes.length} airlines`, group: true, rank: 0 });
    for (const [c, n, al] of ref.airlines) list.push({ code: c, name: n, sub: al ? `airline · ${al}` : 'airline', rank: 1 });
  } else if (kind === 'country') {
    for (const [c, n] of ref.countries) list.push({ code: c, name: n, sub: 'country', rank: 1 });
  } else {
    const country = new Map(ref.countries);
    if (kind === 'place') {
      for (const [c, n, cs] of ref.regions) list.push({ code: c, name: n, sub: `region · ${cs.length} countries`, group: true, rank: 0 });
      for (const [c, n] of ref.countries) list.push({ code: c, name: n, sub: 'country', rank: 1 });
    }
    for (const [c, n, cc] of ref.cities) list.push({ code: c, name: n, sub: `city · ${country.get(cc) || cc}`, rank: 2 });
    for (const [c, n, city, cc] of ref.airports) if (c !== city) list.push({ code: c, name: n, sub: `airport · ${country.get(cc) || cc}`, rank: 3 });
  }
  const byCode = new Map<string, Option>();
  for (const o of list) if (!byCode.has(o.code)) byCode.set(o.code, o);
  return { byCode, list };
}

export function useRefIndex(kind: RefKind) {
  const [ref, setRef] = useState<Ref | null>(null);
  useEffect(() => {
    loadRef().then(setRef).catch(() => {});
    listeners.add(setRef);
    return () => { listeners.delete(setRef); };
  }, []);
  return useMemo(() => (ref ? build(ref, kind) : null), [ref, kind]);
}

/** "Emirates (EK)" for display; the bare code until names load or when unknown. */
export function RefLabel({ code, kind }: { code: string; kind: RefKind }) {
  const idx = useRefIndex(kind);
  const o = idx?.byCode.get(code);
  if (!o) return <span className="c-code">{code}</span>;
  return (
    <span className={`c-ref${o.group ? ' c-ref-group' : ''}`} title={o.sub}>
      {o.name}{!o.group && <span className="c-ref-code">{code}</span>}
    </span>
  );
}

function search(idx: Index, q: string, taken: Set<string>): Option[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const up = s.toUpperCase();
  const scored: [number, Option][] = [];
  for (const o of idx.list) {
    if (taken.has(o.code)) continue;
    const n = o.name.toLowerCase();
    let score = -1;
    if (o.code === up) score = 0;
    else if (n.startsWith(s)) score = 1;
    else if (n.split(/[\s-]+/).some((w) => w.startsWith(s))) score = 2;
    else if (s.length >= 3 && n.includes(s)) score = 3;
    if (score >= 0) scored.push([score * 10 + o.rank, o]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name));
  return scored.slice(0, 8).map(([, o]) => o);
}

export function CodePicker({ id, value, onChange, kind, placeholder }: {
  id: string; value?: string[]; onChange: (v: string[] | undefined) => void; kind: RefKind; placeholder?: string;
}) {
  const idx = useRefIndex(kind);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const vals = useMemo(() => value || [], [value]);
  const matches = useMemo(() => (idx ? search(idx, q, new Set(vals)) : []), [idx, q, vals]);

  const add = (code: string) => {
    const c = code.trim().toUpperCase();
    if (c && !vals.includes(c)) onChange([...vals, c]);
    setQ(''); setHi(0); input.current?.focus();
  };
  const remove = (c: string) => { const next = vals.filter((x) => x !== c); onChange(next.length ? next : undefined); };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' || e.key === ',' || e.key === 'Tab') {
      if (!q.trim()) return;
      if (e.key !== 'Tab' || matches.length) e.preventDefault();
      // A highlighted match, else a typed code we have no name for (kept as typed).
      if (matches[hi]) add(matches[hi].code);
      else if (/^[A-Z0-9]{2,3}$/i.test(q.trim())) add(q);
    } else if (e.key === 'Backspace' && !q && vals.length) remove(vals[vals.length - 1]);
    else if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); }
  };

  const listId = `${id}-list`;
  return (
    <div className="c-picker" onClick={() => input.current?.focus()}>
      {vals.map((c) => (
        <span key={c} className="c-picker-chip">
          <RefLabel code={c} kind={kind} />
          <button type="button" aria-label={`Remove ${idx?.byCode.get(c)?.name || c}`} onClick={(e) => { e.stopPropagation(); remove(c); }}><X size={12} /></button>
        </span>
      ))}
      <input
        ref={input} id={id} value={q} placeholder={vals.length ? '' : placeholder}
        role="combobox" aria-expanded={open && matches.length > 0} aria-controls={listId} aria-autocomplete="list"
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKey}
      />
      {open && matches.length > 0 && (
        <ul id={listId} role="listbox" className="c-picker-list">
          {matches.map((o, i) => (
            <li key={o.code} role="option" aria-selected={i === hi}
              onMouseDown={(e) => { e.preventDefault(); add(o.code); }} onMouseEnter={() => setHi(i)}>
              <span>{o.name}{!o.group && <span className="c-ref-code">{o.code}</span>}</span>
              <span className="c-field-help">{o.sub}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Emirates (EK)" as plain text, for sentences. Falls back to the bare code. */
export function useNamer() {
  const air = useRefIndex('airline');
  const place = useRefIndex('place');
  return (code: string, kind: 'airline' | 'place' = 'place') => {
    const o = (kind === 'airline' ? air : place)?.byCode.get(code);
    if (!o) return code;
    return o.group ? o.name : `${o.name} (${code})`;
  };
}
