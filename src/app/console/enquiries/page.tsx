'use client';

/**
 * Enquiries: Odoo's CRM pipeline, faster. Odoo stays the database; every read
 * and save runs as the signed-in person's own Odoo user (lib/enquiries/odoo).
 * Two views of the same list: Pipeline (Odoo's stages) and Inbox.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Columns3, Inbox, RefreshCw, Search } from 'lucide-react';
import { EnquiryDetail } from './_detail';
import { Card } from './_card';
import { api, type Detail, type Enquiry, type Person, type Setup } from './_types';
import './enquiries.css';

type List = { me: number; enquiries: Enquiry[]; counts: Record<string, { n: number; revenue: number }>; emailOn: boolean } & Partial<Setup>;
type View = 'pipeline' | 'inbox';
type Who = 'all' | 'mine' | 'none' | 'juno';
const PER_COLUMN = 40;
const EMPTY: Setup = { stages: [], consultants: [], tags: {}, canMove: false };
const REFRESH = 60_000;
const VIEW_KEY = 'fc-enquiries-view';

/** Kept while the console is open, so coming back to this page shows the board at once. */
let last: { list: List; setup: Setup } | null = null;

export default function EnquiriesPage() {
  const [list, setList] = useState<List | null>(last?.list || null);
  const [setup, setSetup] = useState<Setup>(last?.setup || EMPTY);
  const [folded, setFolded] = useState<Record<number, Enquiry[] | 'loading'>>({});
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>('pipeline');
  const [who, setWho] = useState<Who>('all');
  const [q, setQ] = useState('');
  const [ready, setReady] = useState<Set<number>>(new Set());
  const [found, setFound] = useState<{ q: string; rows: Enquiry[] } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const threads = useRef(new Map<number, { at: number; p: Promise<Detail> }>());
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSetup = useRef(false);
  const moving = useRef(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const j = await api<List>(`/api/console/enquiries${hasSetup.current ? '' : '?setup=1'}`);
      // A refresh that started before a move would put the card back where it was.
      if (moving.current) return;
      const next: Setup | null = j.stages ? { stages: j.stages, consultants: j.consultants || [], tags: j.tags || {}, canMove: !!j.canMove } : null;
      if (next) { hasSetup.current = true; setSetup(next); }
      last = { list: j, setup: next || last?.setup || EMPTY };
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

  // Which cards have a reply from Juno. The board works without it.
  const loadReady = useCallback(() => { api<{ ready: number[] }>('/api/console/enquiries/ready').then((j) => setReady(new Set(j.ready)), () => {}); }, []);
  useEffect(() => {
    loadReady();
    const t = setInterval(() => { if (!document.hidden) loadReady(); }, 2 * REFRESH);
    return () => clearInterval(t);
  }, [loadReady]);
  const onUsed = useCallback((id: number) => setReady((r) => new Set([...r].filter((x) => x !== id))), []);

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
      api<List>(`/api/console/enquiries?q=${encodeURIComponent(text)}`).then((j) => { if (on) setFound({ q: text, rows: j.enquiries }); }, (e) => { if (on) { setErr(e.message); setFound({ q: text, rows: [] }); } });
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
    if (who === 'juno') r = r.filter((e) => ready.has(e.id));
    return r;
  }, [list, found, term, who, ready]);

  const filtered = who !== 'all' || term.length >= 2;
  // Until Odoo has answered too, "no match" would be wrong.
  const searching = term.length >= 2 && found?.q.toLowerCase() !== term;
  const columns = useMemo(() => {
    const by = new Map<number, Enquiry[]>();
    // An opened folded stage adds its own rows; the list may already hold some of them.
    const seen = new Set(rows.map((e) => e.id));
    const extra = filtered ? [] : Object.values(folded).flatMap((f) => (f === 'loading' ? [] : f)).filter((e) => !seen.has(e.id));
    for (const e of [...rows, ...extra]) if (e.stageId) (by.get(e.stageId) || by.set(e.stageId, []).get(e.stageId)!).push(e);
    return setup.stages
      .map((s) => ({ s, rows: by.get(s.id) || [], total: filtered ? (by.get(s.id) || []).length : list?.counts[s.id]?.n || (by.get(s.id) || []).length, revenue: filtered ? 0 : list?.counts[s.id]?.revenue || 0 }))
      .filter((c) => c.rows.length || !filtered);
  }, [rows, setup.stages, list, filtered, folded]);

  // The pipeline keeps Odoo's order (stars first). The inbox is newest first and leaves out booked trips unless searched for.
  const inbox = useMemo(() => {
    const won = new Set(setup.stages.filter((s) => s.won).map((s) => s.id));
    return rows.filter((e) => term.length >= 2 || !won.has(e.stageId || 0)).sort((a, b) => b.cameIn.localeCompare(a.cameIn));
  }, [rows, setup.stages, term]);

  const stageName = useMemo(() => new Map(setup.stages.map((s) => [s.id, s.name])), [setup.stages]);
  const order = useMemo(() => (view === 'inbox' ? inbox : columns.filter((c) => filtered || !c.s.folded || folded[c.s.id]).flatMap((c) => c.rows.slice(0, PER_COLUMN))).map((e) => e.id), [view, inbox, columns, filtered, folded]);
  const open = openId ? rows.find((e) => e.id === openId) || list?.enquiries.find((e) => e.id === openId) || columns.flatMap((c) => c.rows).find((e) => e.id === openId) || null : null;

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
  const onMove = useCallback(async (e: Enquiry, to: number) => {
    const from = e.stageId;
    if (!from || from === to) return;
    const place = (stageId: number, a: number, b: number) => {
      const set = (x: Enquiry) => (x.id === e.id ? { ...x, stageId } : x);
      setList((l) => {
        if (!l) return l;
        const bump = (id: number, by: number) => ({ n: Math.max(0, (l.counts[id]?.n || 0) + by), revenue: Math.max(0, (l.counts[id]?.revenue || 0) + by * e.revenue) });
        const has = l.enquiries.some((x) => x.id === e.id);
        return { ...l, enquiries: has ? l.enquiries.map(set) : [{ ...e, stageId }, ...l.enquiries], counts: { ...l.counts, [a]: bump(a, -1), [b]: bump(b, 1) } };
      });
      setFound((f) => (f ? { ...f, rows: f.rows.map(set) } : f));
      setFolded((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === 'loading' ? v : v.map(set)])));
    };
    place(to, from, to); setToast(null); moving.current++;
    try {
      await api(`/api/console/enquiries/${e.id}`, { do: 'stage', from, to });
      threads.current.delete(e.id);
      const name = setup.stages.find((s) => s.id === to)?.name;
      setToast({ text: `${e.client || 'Enquiry'} moved to ${name}.`, undo: () => { void onMoveRef.current({ ...e, stageId: to }, from).catch(() => {}); } });
    } catch (x) { place(from, to, from); setToast({ text: `Not moved. ${(x as Error).message}` }); throw x; } finally { moving.current--; }
  }, [setup.stages]);
  const onMoveRef = useRef(onMove);
  useEffect(() => { onMoveRef.current = onMove; }, [onMove]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 8000); return () => clearTimeout(t); }, [toast]);

  const openStage = useCallback((id: number) => {
    setFolded((f) => ({ ...f, [id]: 'loading' }));
    api<{ enquiries: Enquiry[] }>(`/api/console/enquiries?stage=${id}`).then(
      (j) => setFolded((f) => ({ ...f, [id]: j.enquiries })),
      (e) => { setErr(e.message); setFolded(({ [id]: _, ...f }) => f); });
  }, []);
  // Closing puts the keyboard back on the card it came from.
  const close = () => {
    const card = document.querySelector<HTMLElement>(`.enq-card[data-id="${openId}"] .enq-open`);
    setOpenId(null); card?.focus({ preventScroll: true });
  };
  const change = (v: View) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ } };

  const total = setup.stages.filter((s) => !s.won).reduce((a, s) => a + (list?.counts[s.id]?.n || 0), 0);
  const detail = openId ? (
    <EnquiryDetail key={openId} id={openId} enquiry={open} setup={setup} emailOn={!!list?.emailOn}
      load={load} reload={reload} onAssigned={onAssigned} onMove={onMove} onUsed={onUsed} onClose={close} />
  ) : null;

  return (
    <div className={`enq is-${view}${openId ? ' has-open' : ''}`}>
      <div className="enq-bar">
        <h1>Enquiries</h1>
        <div className="enq-seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'pipeline'} onClick={() => change('pipeline')}><Columns3 size={14} /> Pipeline</button>
          <button type="button" aria-pressed={view === 'inbox'} onClick={() => change('inbox')}><Inbox size={14} /> Inbox</button>
        </div>
        <div className="enq-seg" role="group" aria-label="Show">
          {([['all', 'Everyone'], ['mine', 'Mine'], ['none', 'Not assigned'], ['juno', `Juno\u2019s replies${ready.size ? ` (${ready.size})` : ''}`]] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={who === v} onClick={() => setWho(v)}>{label}</button>
          ))}
        </div>
        <label className="enq-search"><Search size={14} /><input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, title, VTO or PNR" aria-label="Search enquiries" /></label>
        <span className="enq-count" role="status">{list && (filtered ? `${view === 'inbox' ? inbox.length : rows.length} shown${searching ? ', searching Odoo…' : ''}` : `${total || rows.length} open`)}</span>
        <button type="button" className="enq-x" aria-label="Refresh" onClick={() => void refresh()}><RefreshCw size={15} className={loading ? 'enq-spin' : ''} /></button>
      </div>
      {err && <div className="c-error enq-err" role="alert">{err}</div>}

      {view === 'pipeline' ? (
        <div className="enq-board">
          {!list && !err && [0, 1, 2, 3].map((i) => <div key={i} className="enq-col"><div className="enq-skel"><i /><i /><i /></div></div>)}
          {columns.map(({ s, rows: r, total: n, revenue }) => (s.folded && !filtered && !folded[s.id] ? (
            <button key={s.id} type="button" className="enq-fold" onClick={() => openStage(s.id)} aria-label={`Open ${s.name}, ${n}`}><span>{s.name}</span><span>{n}</span></button>
          ) : (
            <section key={s.id} className={`enq-col${over === s.id ? ' is-over' : ''}`} aria-label={s.name}
              onDragOver={(ev) => { if (setup.canMove && ev.dataTransfer.types.includes('text/enquiry')) { ev.preventDefault(); setOver(s.id); } }}
              onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setOver(null); }}
              onDrop={(ev) => {
                ev.preventDefault(); setOver(null);
                const e = columns.flatMap((c) => c.rows).find((x) => x.id === Number(ev.dataTransfer.getData('text/enquiry')));
                if (e) void onMove(e, s.id).catch(() => {});
              }}>
              <h2>{s.name}<span title={`${revenue > 0 ? `Expected revenue $${Math.round(revenue).toLocaleString('en-AU')}, ` : ''}${n} enquir${n === 1 ? 'y' : 'ies'}`}>{revenue > 0 && `$${Math.round(revenue).toLocaleString('en-AU')} · `}{n}</span></h2>
              <div className="enq-cards">
                {folded[s.id] === 'loading' && <div className="enq-skel"><i /><i /></div>}
                {r.slice(0, PER_COLUMN).map((e) => <Card key={e.id} e={e} on={e.id === openId} setup={setup} reply={ready.has(e.id)} draggable={setup.canMove} onOpen={setOpenId} onHover={onHover} />)}
                {n > Math.min(r.length, PER_COLUMN) && folded[s.id] !== 'loading' && <p className="enq-quiet">First {Math.min(r.length, PER_COLUMN)} of {n}. Search to find the rest.</p>}
                {!r.length && !n && <p className="enq-quiet">Nothing here.</p>}
              </div>
            </section>
          )))}
          {list && !columns.length && <p className="enq-quiet enq-empty">{searching ? 'Searching Odoo…' : who === 'juno' ? 'No replies from Juno are waiting.' : 'No enquiries match.'}</p>}
          {detail && <div className="enq-drawer">{detail}</div>}
        </div>
      ) : (
        <div className="enq-inbox">
          <div className="enq-list">
            {!list && !err && <div className="enq-skel"><i /><i /><i /><i /><i /></div>}
            {inbox.map((e) => <Card key={e.id} e={e} on={e.id === openId} setup={setup} reply={ready.has(e.id)} stage={stageName.get(e.stageId || 0)} onOpen={setOpenId} onHover={onHover} />)}
            {list && !inbox.length && <p className="enq-quiet enq-empty">{searching ? 'Searching Odoo…' : who === 'juno' ? 'No replies from Juno are waiting.' : 'No enquiries match.'}</p>}
          </div>
          {detail || <div className="enq-pick"><p>Pick an enquiry to read it.</p><p className="enq-quiet"><kbd>j</kbd> next, <kbd>k</kbd> previous, <kbd>/</kbd> search, <kbd>Esc</kbd> close</p></div>}
        </div>
      )}
      {toast && <div className="enq-toast" role="status">{toast.text}{toast.undo && <button type="button" onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</div>}
    </div>
  );
}
