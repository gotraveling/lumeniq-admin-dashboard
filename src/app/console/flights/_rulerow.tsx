'use client';

/**
 * One rule on one line, like MCRE's list: order, name and labels, the route
 * it covers, what it does, dates, switch and actions. Click the line to open
 * the full When / Does underneath; the pencil opens the editor.
 */
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Pencil, Trash2 } from 'lucide-react';
import { useNamer } from './_codes';
import { describeDoes } from './_describe';
import { useProfiles } from './_profiles';
import { SourceTag } from './_searches';

const CABIN_LETTER: Record<string, string> = { economy: 'Y', premium_economy: 'W', business: 'J', first: 'F' };
const shortDate = (d?: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export function CompactRow({ r, i, total, pending, open, onOpen, onMove, onToggle, onEdit, onCopy, onRemove, children }: {
  r: any; i: number; total: number; pending: boolean; open: boolean;
  onOpen: () => void; onMove: (d: -1 | 1) => void; onToggle: () => void; onEdit: () => void; onCopy: () => void; onRemove: () => void;
  children: ReactNode;
}) {
  const name = useNamer();
  const profiles = useProfiles();
  const c = r.conditions || {};
  const today = new Date().toISOString().slice(0, 10);
  const ended = c.validUntil && c.validUntil < today;
  const places = (l?: string[]) => (l?.length ? l.map((x) => name(x, 'place')).join(', ') : 'Anywhere');
  const route = `${places(c.origins)} → ${places(c.destinations)}`;
  const extras = [
    c.cabins?.length ? c.cabins.map((x: string) => CABIN_LETTER[x] || x).join('') : '',
    c.audience === 'b2c' ? 'Web' : c.audience === 'cug' ? 'Consultants' : '',
    c.passengerTypes?.includes('senior') ? 'Senior' : '',
    c.carriers?.length ? c.carriers.join(' ') : '',
  ].filter(Boolean);
  const searches: any[] = r.action?.searches || [];
  const counts = new Map<string, number>();
  for (const s of searches) counts.set(s.profile, (counts.get(s.profile) || 0) + 1);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div data-rule={r.id} className={`c-rulerow${r.active ? '' : ' off'}${open ? ' open' : ''}`} style={{ opacity: pending ? 0.6 : 1 }}>
      <div className="line" onClick={onOpen}>
        <span className="order" onClick={stop}>
          <button className="c-icon-btn" aria-label={`Move ${r.name} up`} disabled={i === 0 || pending} onClick={() => onMove(-1)}><ArrowUp size={12} /></button>
          <span className="n">{i + 1}</span>
          <button className="c-icon-btn" aria-label={`Move ${r.name} down`} disabled={i === total - 1 || pending} onClick={() => onMove(1)}><ArrowDown size={12} /></button>
        </span>
        <span className="name">
          <button type="button" className="chev" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} details of ${r.name}`} onClick={(e) => { stop(e); onOpen(); }}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
          <span className="txt" title={r.name}>{r.name}</span>
          {(r.tags || []).map((t: string) => <span key={t} className="c-label-tag">{t}</span>)}
          {ended && <span className="c-pill c-pill-muted" style={{ fontSize: 10 }}>Ended</span>}
          {r.shadowedBy && <span className="c-pill c-pill-warn" style={{ fontSize: 10 }} title={`"${r.shadowedBy.name}" above catches every fare this would`}>Never used</span>}
        </span>
        <span className="route" title={route}>{route}{extras.length ? <span className="x"> · {extras.join(' · ')}</span> : null}</span>
        <span className="does">
          {searches.length
            ? [...counts].map(([p, n]) => (
                <span key={p} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 4 }}>
                  <SourceTag profile={p} system={profiles.find((x) => x.key === p)?.system} />{n > 1 && <span className="mult">×{n}</span>}
                </span>
              ))
            : <span className="txt" title={describeDoes(r.type, r.action || {}, name)}>{describeDoes(r.type, r.action || {}, name) || '—'}</span>}
        </span>
        <span className="dates">{c.validUntil ? `to ${shortDate(c.validUntil)}` : ''}</span>
        <span onClick={stop}>
          <button className="c-switch" role="switch" aria-checked={r.active} aria-label={`${r.name}: ${r.active ? 'on' : 'off'}`} disabled={pending} onClick={onToggle} />
        </span>
        <span className="acts" onClick={stop}>
          <button className="c-icon-btn" aria-label={`Edit ${r.name}`} title="Edit" onClick={onEdit}><Pencil size={12} /></button>
          <button className="c-icon-btn" aria-label={`Duplicate ${r.name}`} title="Duplicate" onClick={onCopy}><Copy size={12} /></button>
          <button className="c-icon-btn c-btn-danger" aria-label={`Delete ${r.name}`} title="Delete" disabled={pending} onClick={onRemove}><Trash2 size={12} /></button>
        </span>
      </div>
      {open && <div className="more">{children}</div>}
    </div>
  );
}
