'use client';

/**
 * Enquiries: Odoo's CRM pipeline, faster. Odoo stays the database; every read
 * and save runs as the signed-in person's own Odoo user (lib/enquiries/odoo).
 * Two views of the same list: Pipeline (Odoo's stages) and Inbox.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Columns3, Inbox, RefreshCw, Search } from 'lucide-react';
import { EnquiryDetail } from './_detail';
import { ago, api, day, type Detail, type Enquiry, type Person, type Stage } from './_types';
import './enquiries.css';

type List = { me: number; enquiries: Enquiry[]; counts: Record<string, number>; emailOn: boolean; stages?: Stage[]; consultants?: Person[] };
type View = 'pipeline' | 'inbox';
type Who = 'all' | 'mine' | 'none';
const PER_COLUMN = 40;
const REFRESH = 60_000;
const VIEW_KEY = 'fc-enquiries-view';

function Card({ e, on, inbox, onOpen, onHover }: { e: Enquiry; on: boolean; inbox?: string; onOpen: (id: number) => void; onHover: (id: number | null) => void }) {
  return (
    <button type="button" className={`enq-card${on ? ' is-on' : ''}`} data-id={e.id} aria-current={on || undefined}
      onClick={() => onOpen(e.id)} onPointerEnter={() => onHover(e.id)} onPointerLeave={() => onHover(null)}>
      <span className="enq-row"><b>{e.client || 'No client name'}</b><time dateTime={e.cameIn} title={new Date(e.cameIn).toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}>{ago(e.cameIn)}</time></span>
      <span className="enq-t">{e.title}</span>
      <span className="enq-meta">
        <span className={e.consultant ? '' : 'enq-none'}>{e.consultant || 'Not assigned'}</span>
        {e.departs && <span>Departs {day(e.departs)}</span>}
        {inbox && <span>{inbox}</span>}
        {e.archived && <span>Archived</span>}
      </span>
    </button>
  );
}

export default function EnquiriesPage() {
  const [list, setList] = useState<List | null>(null);
  const [setup, setSetup] = useState<{ stages: Stage[]; people: Person[] }>({ stages: [], people: [] });
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>('pipeline');
  const [who, setWho] = useState<Who>('all');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; rows: Enquiry[] } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const threads = useRef(new Map<number, { at: number; p: Promise<Detail> }>());
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSetup = useRef(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const j = await api<List>(`/api/console/enquiries${hasSetup.current ? '' : '?setup=1'}`);
      if (j.stages) { hasSetup.current = true; setSetup({ stages: j.stages, people: j.consultants || [] }); }
      setList(j); setErr(null);
    } catch (e) { setErr((e as Error).message); } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (/^\d+$/.test(p.get('id') || '')) setOpenId(Number(p.get('id')));
    try { const v = localStorage.getItem(VIEW_KEY); if (v === 'inbox' || v === 'pipeline') setView(v); } catch { /* private window */ }
    void refresh();
    const t = setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH);
    return () => clearInterval(t);
  }, [refresh]);

  // The open enquiry is in the address, so it can be shared or reloaded.
  useEffect(() => {
    const u = new URL(window.location.href);
    if (openId) u.searchParams.set('id', String(openId)); else u.searchParams.delete('id');
    window.history.replaceState(window.history.state, '', u);
  }, [openId]);

  // Loaded rows filter as you type; Odoo is also asked, which reaches archived and booked ones.
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setFound(null); return; }
    let on = true;
    const t = setTimeout(() => {
      api<List>(`/api/console/enquiries?q=${encodeURIComponent(text)}`).then((j) => { if (on) setFound({ q: text, rows: j.enquiries }); }, (e) => { if (on) setErr(e.message); });
    }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [q]);

  const reload = useCallback((id: number) => {
    const p = api<Detail>(`/api/console/enquiries/${id}`);
    threads.current.set(id, { at: Date.now(), p });
    p.catch(() => threads.current.delete(id));
    return p;
  }, []);
  const load = useCallback((id: number) => {
    const c = threads.current.get(id);
    return c && Date.now() - c.at < REFRESH ? c.p : reload(id);
  }, [reload]);
  // Resting on a card fetches it, so it opens at once.
  const onHover = useCallback((id: number | null) => {
    if (hover.current) clearTimeout(hover.current);
    if (id) hover.current = setTimeout(() => { load(id).catch(() => {}); }, 150);
  }, [load]);

  const term = useDeferredValue(q.trim().toLowerCase());
  const rows = useMemo(() => {
    let r = list?.enquiries || [];
    if (term.length >= 2) {
      const local = r.filter((e) => `${e.client} ${e.title} ${e.consultant}`.toLowerCase().includes(term));
      const ids = new Set(local.map((e) => e.id));
      r = [...local, ...(found && found.q.toLowerCase() === term ? found.rows.filter((e) => !ids.has(e.id)) : [])];
    }
    if (who === 'mine') r = r.filter((e) => e.consultantId === list?.me);
    if (who === 'none') r = r.filter((e) => !e.consultantId);
    return r;
  }, [list, found, term, who]);

  const filtered = who !== 'all' || term.length >= 2;
  const columns = useMemo(() => {
    const by = new Map<number, Enquiry[]>();
    for (const e of rows) if (e.stageId) (by.get(e.stageId) || by.set(e.stageId, []).get(e.stageId)!).push(e);
    return setup.stages
      .map((s) => ({ s, rows: by.get(s.id) || [], total: filtered ? (by.get(s.id) || []).length : list?.counts[s.id] || (by.get(s.id) || []).length }))
      .filter((c) => (c.s.won ? c.rows.length : c.rows.length || !filtered));
  }, [rows, setup.stages, list, filtered]);

  const stageName = useMemo(() => new Map(setup.stages.map((s) => [s.id, s.name])), [setup.stages]);
  const order = useMemo(() => (view === 'inbox' ? rows : columns.flatMap((c) => c.rows.slice(0, PER_COLUMN))).map((e) => e.id), [view, rows, columns]);
  const open = openId ? rows.find((e) => e.id === openId) || list?.enquiries.find((e) => e.id === openId) || null : null;

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
      if (ev.key === 'Escape') { if (typing) t.blur(); else setOpenId(null); return; }
      if (typing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === '/') { ev.preventDefault(); searchRef.current?.focus(); return; }
      if (ev.key !== 'j' && ev.key !== 'k') return;
      const i = openId ? order.indexOf(openId) : -1;
      const next = order[i < 0 ? 0 : i + (ev.key === 'j' ? 1 : -1)];
      if (!next) return;
      setOpenId(next);
      document.querySelector(`.enq-card[data-id="${next}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order, openId]);

  const onAssigned = useCallback((id: number, p: Person | null) => {
    const set = (e: Enquiry) => (e.id === id ? { ...e, consultantId: p?.id ?? null, consultant: p?.name ?? null } : e);
    setList((l) => (l ? { ...l, enquiries: l.enquiries.map(set) } : l));
    setFound((f) => (f ? { ...f, rows: f.rows.map(set) } : f));
  }, []);
  const change = (v: View) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ } };

  const total = list ? Object.values(list.counts).reduce((a, b) => a + b, 0) : 0;
  const detail = openId ? (
    <EnquiryDetail key={openId} id={openId} enquiry={open} stages={setup.stages} people={setup.people} emailOn={!!list?.emailOn}
      load={load} reload={reload} onAssigned={onAssigned} onClose={() => setOpenId(null)} />
  ) : null;

  return (
    <div className={`enq is-${view}${openId ? ' has-open' : ''}`}>
      <div className="enq-bar">
        <h1>Enquiries</h1>
        <div className="enq-seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'pipeline'} onClick={() => change('pipeline')}><Columns3 size={14} /> Pipeline</button>
          <button type="button" aria-pressed={view === 'inbox'} onClick={() => change('inbox')}><Inbox size={14} /> Inbox</button>
        </div>
        <div className="enq-seg" role="group" aria-label="Whose">
          {([['all', 'Everyone'], ['mine', 'Mine'], ['none', 'Not assigned']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={who === v} onClick={() => setWho(v)}>{label}</button>
          ))}
        </div>
        <label className="enq-search"><Search size={14} /><input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, title, VTO or PNR" aria-label="Search enquiries" /></label>
        <span className="enq-count">{list && (filtered ? `${rows.length} shown` : `${total || rows.length} open`)}</span>
        <button type="button" className="enq-x" aria-label="Refresh" onClick={() => void refresh()}><RefreshCw size={15} className={loading ? 'enq-spin' : ''} /></button>
      </div>
      {err && <div className="c-error enq-err" role="alert">{err}</div>}

      {view === 'pipeline' ? (
        <div className="enq-board">
          {!list && !err && [0, 1, 2, 3].map((i) => <div key={i} className="enq-col"><div className="enq-skel"><i /><i /><i /></div></div>)}
          {columns.map(({ s, rows: r, total: n }) => (
            <section key={s.id} className="enq-col" aria-label={s.name}>
              <h2>{s.name}<span>{n}</span></h2>
              <div className="enq-cards">
                {r.slice(0, PER_COLUMN).map((e) => <Card key={e.id} e={e} on={e.id === openId} onOpen={setOpenId} onHover={onHover} />)}
                {n > Math.min(r.length, PER_COLUMN) && <p className="enq-quiet">Newest {Math.min(r.length, PER_COLUMN)} of {n}. Search to find older ones.</p>}
                {!r.length && !n && <p className="enq-quiet">Nothing here.</p>}
              </div>
            </section>
          ))}
          {list && !columns.length && <p className="enq-quiet enq-empty">No enquiries match.</p>}
          {detail && <div className="enq-drawer">{detail}</div>}
        </div>
      ) : (
        <div className="enq-inbox">
          <div className="enq-list">
            {!list && !err && <div className="enq-skel"><i /><i /><i /><i /><i /></div>}
            {rows.map((e) => <Card key={e.id} e={e} on={e.id === openId} inbox={stageName.get(e.stageId || 0)} onOpen={setOpenId} onHover={onHover} />)}
            {list && !rows.length && <p className="enq-quiet enq-empty">No enquiries match.</p>}
          </div>
          {detail || <div className="enq-pick"><p>Pick an enquiry to read it.</p><p className="enq-quiet"><kbd>j</kbd> next, <kbd>k</kbd> previous, <kbd>/</kbd> search, <kbd>Esc</kbd> close</p></div>}
        </div>
      )}
    </div>
  );
}
