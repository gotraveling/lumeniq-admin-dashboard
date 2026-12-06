'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  MessageSquareQuote, Sparkles, Link2, Activity, Receipt, ScanSearch, CircleAlert,
  CheckCircle2, MoreHorizontal, ChevronDown, ChevronRight, ArrowRight,
} from 'lucide-react';

/**
 * "Needs attention": what is waiting for a person, from /api/console/tasks
 * (sources in src/lib/consoleTasks.ts). Dismiss hides a task until it grows or
 * changes; snooze hides it for a day or a week.
 */

type TaskItem = { key: string; label: string; why?: string; fp?: string; href?: string };
type TaskGroup = { key: string; icon: string; title: string; why: string; count: number; href: string; items?: TaskItem[] };

const ICONS: Record<string, any> = {
  review: MessageSquareQuote, sparkles: Sparkles, link: Link2, activity: Activity,
  receipt: Receipt, search: ScanSearch,
};

// One fetch shared by the nav badge and the box; a dismiss refreshes both.
const EVENT = 'console-tasks-changed';
let inflight: Promise<TaskGroup[]> | null = null;
function loadTasks(force = false): Promise<TaskGroup[]> {
  if (!inflight || force) {
    inflight = fetch('/api/console/tasks', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { groups: [] }))
      .then((d) => (d.groups || []) as TaskGroup[])
      .catch(() => { inflight = null; return [] as TaskGroup[]; });
  }
  return inflight;
}

export function useConsoleTasks() {
  const [groups, setGroups] = useState<TaskGroup[] | null>(null);
  useEffect(() => {
    let live = true;
    const pull = (force: boolean) => loadTasks(force).then((g) => { if (live) setGroups(g); });
    pull(false);
    const onChange = () => pull(false);
    window.addEventListener(EVENT, onChange);
    return () => { live = false; window.removeEventListener(EVENT, onChange); };
  }, []);
  return groups;
}

async function dismissTask(body: { task_key: string; count?: number; fingerprint?: string; snooze_days?: number }) {
  const r = await fetch('/api/console/tasks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('Could not save that. Try again.');
  await loadTasks(true);
  window.dispatchEvent(new Event(EVENT));
}

/** Nav badge: total open tasks, nothing when zero. */
export function TaskCountBadge() {
  const groups = useConsoleTasks();
  const n = (groups || []).reduce((s, g) => s + g.count, 0);
  if (!n) return null;
  return (
    <span style={{
      marginLeft: 'auto', fontSize: 11, fontWeight: 600, lineHeight: '18px', minWidth: 18, padding: '0 6px',
      borderRadius: 9, textAlign: 'center', background: 'var(--c-accent-soft)', color: 'var(--c-accent-hover)',
    }}>{n > 99 ? '99+' : n}</span>
  );
}

function DismissMenu({ onPick, label }: { onPick: (days?: number) => Promise<void>; label: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const pick = async (days?: number) => {
    setBusy(true);
    try { await onPick(days); } catch (e: any) { alert(e.message); } finally { setBusy(false); setOpen(false); }
  };
  const opt: React.CSSProperties = {
    display: 'block', width: '100%', textAlign: 'left', padding: '7px 12px', fontSize: 13,
    background: 'transparent', border: 0, cursor: 'pointer', color: 'var(--c-fg)',
  };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="c-btn c-btn-ghost" aria-label={`Dismiss or snooze ${label}`}
        disabled={busy} onClick={() => setOpen((o) => !o)} style={{ padding: '4px 6px' }}>
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div role="menu" style={{
          position: 'absolute', right: 0, top: '100%', zIndex: 20, minWidth: 150, marginTop: 4, padding: '4px 0',
          background: 'var(--c-bg)', border: '1px solid var(--c-line)', borderRadius: 8, boxShadow: '0 6px 20px rgba(0,0,0,0.08)',
        }}>
          <button type="button" role="menuitem" style={opt} onClick={() => pick()}>Dismiss</button>
          <button type="button" role="menuitem" style={opt} onClick={() => pick(1)}>Snooze 1 day</button>
          <button type="button" role="menuitem" style={opt} onClick={() => pick(7)}>Snooze 7 days</button>
        </div>
      )}
    </div>
  );
}

function GroupRow({ g }: { g: TaskGroup }) {
  const [open, setOpen] = useState(false);
  const Icon = ICONS[g.icon] || CircleAlert;
  const dismissGroup = useCallback((days?: number) =>
    dismissTask({ task_key: g.key, count: g.count, snooze_days: days }), [g.key, g.count]);
  return (
    <li style={{ borderTop: '1px solid var(--c-line-soft)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px' }}>
        <Icon size={16} style={{ color: 'var(--c-accent)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{g.title}</span>
            <span className="c-pill c-pill-warn">{g.count}</span>
            {g.items && (
              <button type="button" onClick={() => setOpen((o) => !o)}
                style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer', fontSize: 12,
                  color: 'var(--c-fg-soft)', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {open ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
          <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', marginTop: 2 }}>{g.why}</div>
        </div>
        <Link href={g.href} className="c-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}>
          Open <ArrowRight size={13} />
        </Link>
        <DismissMenu label={g.title} onPick={dismissGroup} />
      </div>
      {open && g.items && (
        <ul style={{ listStyle: 'none', margin: 0, padding: '0 16px 10px 44px' }}>
          {g.items.map((it) => (
            <li key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0', fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                {it.href ? <Link href={it.href}>{it.label}</Link> : it.label}{it.why && <span style={{ color: 'var(--c-fg-soft)' }}> · {it.why}</span>}
              </span>
              <DismissMenu label={it.label}
                onPick={(days) => dismissTask({ task_key: it.key, fingerprint: it.fp, snooze_days: days })} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The box at the top of the Overview page. Renders nothing for a login with no tasks to see. */
export function NeedsAttention({ show }: { show: boolean }) {
  const groups = useConsoleTasks();
  if (!show) return null;
  return (
    <section id="needs-attention" className="c-card" style={{ padding: 0, marginBottom: 20, overflow: 'visible' }}>
      <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 600 }}>Needs attention</span>
      </div>
      {groups === null ? (
        <div className="c-loading" style={{ padding: '4px 16px 14px' }}>Checking…</div>
      ) : groups.length === 0 ? (
        <div style={{ padding: '0 16px 14px', fontSize: 13, color: 'var(--c-fg-soft)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <CheckCircle2 size={15} style={{ color: 'var(--c-success)' }} /> All clear.
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {groups.map((g) => <GroupRow key={g.key} g={g} />)}
        </ul>
      )}
    </section>
  );
}
