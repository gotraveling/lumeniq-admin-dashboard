// Shared by Flight rules and Flight search.
import { useEffect, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import {
  Route, Network, Clock, Filter, GitCompareArrows, BadgePercent, ListOrdered, Eye, X, SlidersHorizontal,
} from 'lucide-react';

export const API = '/api/flights/rules';

export type Rule = {
  id: number; type: string; name: string; active: boolean; order: number;
  conditions: Record<string, any>; action: Record<string, any>; note?: string | null;
  /** Written by us as a starting point; cleared the first time someone saves it. */
  example?: boolean;
  /** Set by the engine: an active rule above this one catches every fare it would, so this one never runs. */
  shadowedBy?: { id: number; name: string };
  updatedBy?: string | null; updatedAt?: string | null;
};

export type Stage = { type: string; label: string; blurb: string; icon: any };
export const STAGES: Stage[] = [
  { type: 'query', label: 'Query options', icon: SlidersHorizontal, blurb: 'Per route: the searches to send, each to a profile (Amadeus, an airline NDC, web fares), with its airlines, cabin and result count. All of a rule\'s searches go at once and their results are merged. The first matching rule, top to bottom, is used.' },
  { type: 'expand', label: 'Extra searches', icon: Route, blurb: 'Send more searches than the standard one: other airports or cabins, one search per connection point or airline, and each direction one-way then paired. Results are merged and duplicates removed. Each search counts toward look-to-book.' },
  { type: 'source', label: 'Sources', icon: Network, blurb: 'Every search goes to Amadeus (GDS) and NDC at once. Set which channel an airline may be sold through, and how long to wait for a source before showing what came back.' },
  { type: 'window', label: 'Booking window', icon: Clock, blurb: 'Minimum time before departure.' },
  { type: 'filter', label: 'Filters', icon: Filter, blurb: 'Remove fares: airlines, stops, connection and journey times, overnight layovers.' },
  { type: 'ndc', label: 'NDC vs GDS', icon: GitCompareArrows, blurb: 'Same flights on both channels: which one to keep.' },
  { type: 'markup', label: 'Markup', icon: BadgePercent, blurb: 'The first matching rule, top to bottom, sets the markup.' },
  { type: 'rank', label: 'Ranking', icon: ListOrdered, blurb: 'Preferred airlines up, others down, full cabin above mixed cabin.' },
  { type: 'display', label: 'Display', icon: Eye, blurb: 'Rounding and presentation.' },
];
export const stageOf = (type: string) => STAGES.find((s) => s.type === type);

export const CABIN_LABEL: Record<string, string> = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };
export async function api(path: string, init?: RequestInit) {
  const r = await fetch(`${API}${path}`, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message || j?.error || `Request failed (HTTP ${r.status})`);
  return j;
}


/**
 * Right-hand drawer, the console's editing pattern (Collections, B2B Search):
 * dimmed page behind, sticky header with the actions, Escape or the backdrop
 * closes it.
 */
export function Drawer({ title, subtitle, icon, actions, onClose, width = 640, children }: {
  title: ReactNode; subtitle?: ReactNode; icon?: ReactNode; actions?: ReactNode;
  onClose: () => void; width?: number; children: ReactNode;
}) {
  // Parents pass a fresh onClose each render; keep the latest in a ref so the
  // effect runs once (re-running it would capture 'hidden' as the overflow to restore).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, []);
  // Drag the left edge to resize; the width is remembered per drawer size.
  const store = `fc-drawer-w-${width}`;
  const [w, setW] = useState(width);
  useEffect(() => { const v = Number(localStorage.getItem(store)); if (v >= 420) setW(v); }, [store]);
  const startDrag = (e: RPointerEvent) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => setW(Math.max(420, Math.min(window.innerWidth - 40, window.innerWidth - ev.clientX)));
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setW((cur) => { localStorage.setItem(store, String(Math.round(cur))); return cur; });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const nudge = (d: number) => setW((cur) => { const n = Math.max(420, Math.min(window.innerWidth - 40, cur + d)); localStorage.setItem(store, String(n)); return n; });
  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.32)', zIndex: 99 }} />
      <div role="separator" aria-orientation="vertical" aria-label="Resize panel" tabIndex={0} title="Drag to resize"
        onPointerDown={startDrag}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') nudge(40); if (e.key === 'ArrowRight') nudge(-40); }}
        className="c-drawer-grip"
        style={{ position: 'fixed', top: 0, bottom: 0, right: `min(${w}px, 100vw)`, width: 8, marginRight: -4, cursor: 'col-resize', zIndex: 101 }} />
      <div role="dialog" aria-modal="true" aria-labelledby="drawer-title" style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, width: `min(${w}px, 100vw)`,
        background: 'var(--c-bg)', borderLeft: '1px solid var(--c-line)',
        boxShadow: '-12px 0 32px rgba(0,0,0,0.18)', zIndex: 100, overflowY: 'auto',
      }}>
        <div style={{ position: 'sticky', top: 0, zIndex: 3, background: 'var(--c-bg)', borderBottom: '1px solid var(--c-line)',
          padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 10 }}>
          {icon && <span className="c-stage-icon" aria-hidden>{icon}</span>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="drawer-title" style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
            {subtitle && <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>{subtitle}</div>}
          </div>
          {actions}
          <button className="c-btn" onClick={onClose} aria-label="Close" style={{ padding: '4px 6px' }}><X size={16} /></button>
        </div>
        <div style={{ padding: 18 }}>{children}</div>
      </div>
    </>
  );
}
