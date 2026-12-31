'use client';

/**
 * /console/agents: one place to set up each AI agent. Its pages live in
 * FirstClass Memory, so every save is a version and only Tina or Murali can
 * change what is in use. Rules for a console feature (room matching) and topics
 * staff start through FirstClass Tools are listed under Shared. Noa runs on our
 * servers and has two parts: the chat (trained by chatting with it) and enquiry
 * emails ("Try it"). Both use the text as typed, before it is saved. Juno checks both. Price check rules (topic noa) hold markups, so Noa
 * never reads them. Those and Sky run on Tina's computer: Tina moves what
 * they learned here, and FirstClass Tools (read_memory) hands it out.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Loader2, Play, Save } from 'lucide-react';
import { NoaChat } from './NoaChat';
import { Sources } from './Sources';
import { Teach, type Taught } from './Teach';
import { EnquiryForm, NEW_ENQUIRY } from './EnquiryForm';
import './agents.css';

type Page = { body: string; version: number; savedBy?: string | null; savedAt?: string; decisions?: Decision[]; score?: Judged };
type Decision = { about: string; outcome: string; reason: string | null; by: string; at: string };
type Judged = { judged: number; accepted: number; rightPct: number | null };
type Version = Page & { savedBy: string | null; savedAt: string };
type Suggestion = { trip?: Record<string, string | null> | null; action: 'ask' | 'answer' | 'leave'; reason: string; missing: string[]; draft: string | null; source: string | null };
type Score = { enquiries: number; withReply: number; accepted: number; changed: number; failed: number };

/** One page of text. `as` is what Try it and the chat call it. */
type Tab = { topic: string; label: string; help: string; as?: 'guide' | 'knowledge' | 'prompt' | 'sources'; blank: string; file?: boolean };
type Item = { id: string; name: string; short: string; job: string; shared?: boolean; connect?: boolean; live?: boolean; chat?: boolean; checks?: boolean; part?: string; tabs: Tab[] };

const RULES = 'Under Rules, write one rule per line, starting with a dash. Lines under Waiting for approval are not used until you move them up.';
const PARTS = 'Start each part with ## and a short title. Text under Waiting for approval is not used.';
const agent = (id: string, name: string, short: string, job: string, topic: string, live: boolean): Item => ({
  id, name, short, job, live,
  tabs: [
    { topic, label: 'Instructions', as: 'guide', help: `${live ? 'How to reply is the prompt: tone, length and format.' : `How ${name === 'Price check rules' ? 'price checks' : name} should work.`} ${RULES}`, blank: `# ${name}\n\n## How to work\n\n## Rules\n\n## Waiting for approval\n` },
    { topic: `${topic}-knowledge`, label: 'Knowledge', as: 'knowledge', file: true, help: `${live ? `Facts ${name} may use to answer a client.` : `What ${name} has learned. Paste it here or add a file.`} ${PARTS}`, blank: `# ${name} knowledge\n\n` },
  ],
});
/** The chat and enquiry emails use the same three pages, so a thing is written once. */
const NOA: Tab[] = [
  { topic: 'noa-customers', label: 'Instructions', as: 'guide', help: `How Noa talks to clients, in the chat and in enquiry emails. ${RULES} Put something under In the chat or In enquiry emails only when it is not for both.`, blank: '# Noa\n\n## How to reply\n\n## Rules\n\n## In the chat\n\n## In enquiry emails\n\n## Waiting for approval\n' },
  { topic: 'noa-customers-knowledge', label: 'Knowledge', as: 'knowledge', file: true, help: `Facts Noa may tell clients, such as our opening hours. Never put markups or supplier details here. ${PARTS}`, blank: '# Noa knowledge\n\n## Waiting for approval\n' },
  { topic: 'noa-sources', label: 'Websites', as: 'sources', help: 'Websites Noa reads when a question needs them, such as an official visa page. Use official sites, and check whose passport the page is about. Some sites do not let programs read them, so press Test first.', blank: '# Websites Noa may read\n\n## Waiting for approval\n' },
];
const AGENTS: Item[] = [
  {
    id: 'noa', name: 'Noa', short: 'Chat and enquiry emails', chat: true, job: 'Answers customers\u2019 hotel questions with our hotels and live prices. Juno checks each answer. Only staff can use the chat for now.',
    tabs: [...NOA, { topic: 'noa-customers-prompt', label: 'System prompt', as: 'prompt', help: 'For the chat only: who Noa is and what it must never do. Noa reads this first, then Instructions. Try a change in the chat before you save it. Our code still removes prices it did not look up, supplier names and promises, whatever is written here.', blank: '' }],
  },
  {
    // The same Noa, shown as a second part of its page and not as another agent.
    id: 'noa-emails', part: 'noa', name: 'Noa', short: '', live: true, job: 'Writes the reply to each new enquiry. Juno checks it, then a consultant approves it.',
    tabs: [...NOA, { topic: 'noa-enquiries-prompt', label: 'System prompt', as: 'prompt', help: 'For enquiry emails only: what Noa must decide and never write. Noa reads this first, then Instructions. Use Try it before you save a change. Our code still throws away a draft with a price or link we did not approve, whatever is written here.', blank: '' }],
  },
  {
    id: 'juno', name: 'Juno', short: 'Checks Noa', checks: true, job: 'Reads everything Noa writes, in the chat and in enquiry emails, before you see it.',
    tabs: [{ topic: 'juno-prompt', label: 'System prompt', help: 'Juno\u2019s system prompt: what it looks for. Juno also reads Noa\u2019s Instructions, so a rule only needs writing once. If Noa cannot fix a problem, the enquiry is left to a consultant.', blank: '' }],
  },
  agent('sky', 'Sky', 'Airfare research', 'Researches airfares. Runs on Tina\u2019s computer.', 'sky', false),
];
/** Tina's notes for Claude. Kept apart from Noa, because they hold markups. */
const PRICE_CHECKS: Item = {
  ...agent('price-checks', 'Price check rules', 'Checking prices and markups', 'How we check hotel prices and set markups. For staff only: Claude follows it through FirstClass Tools, and Noa never sees it.', 'noa', false),
  shared: true, connect: true,
};
const SHARED: Item = {
  id: 'shared', name: 'Shared knowledge', short: 'For every agent', shared: true, job: 'Facts every agent may use, such as office hours.',
  tabs: [{ topic: 'shared-knowledge', label: 'Knowledge', file: true, help: PARTS, blank: '# Shared knowledge\n\n' }],
};
const JOB: Record<string, string> = { 'room-matching': 'Rules the console follows when it suggests which supplier rooms are the same.' };
/** Rules that belong to a console feature or a topic staff started, not to an agent. */
const other = (topic: string): Item => {
  const name = topic[0].toUpperCase() + topic.slice(1).replace(/-/g, ' ');
  return { id: topic, name, short: 'Rules', shared: true, job: JOB[topic] || 'Rules staff have taught the AI.', tabs: [{ topic, label: 'Rules', help: RULES, blank: '' }] };
};
const OUTCOME: Record<string, string> = { accepted: 'Kept the suggestion', changed: 'Changed it', refused: 'Said no', unsure: 'Not sure', added: 'Found it themselves' };
/** Joined into Noa's pages in December 2026. Kept in Memory as a record. */
const RETIRED = ['enquiries', 'enquiries-knowledge'];
const PART = { both: 'Rules', chat: 'In the chat', email: 'In enquiry emails' } as const;
const MOST = 80_000;
/** Adds text above "Waiting for approval", so it is in use once saved. */
const above = (text: string, part: string) => {
  const end = text.search(/^## Waiting for approval\s*$/im);
  return end < 0 ? `${text.trimEnd()}\n\n${part}\n` : `${text.slice(0, end).trimEnd()}\n\n${part}\n\n${text.slice(end)}`;
};
/** Adds one line at the end of the Rules part, or of the part for one job. */
const withRule = (text: string, rule: string, part: string) => {
  const line = `- ${rule.replace(/\s+/g, ' ').trim()}`;
  const at = new RegExp(`^## ${part}[ \\t]*$`, 'im').exec(text);
  if (!at) return above(text, `## ${part}\n${line}`);
  const from = at.index + at[0].length;
  const next = text.slice(from).search(/^## /m);
  const end = next < 0 ? text.length : from + next;
  return `${text.slice(0, end).trimEnd()}\n${line}\n${next < 0 ? '' : `\n${text.slice(end)}`}`;
};
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ACTION = { ask: 'Replies to the client', answer: 'Answers from your knowledge', leave: 'Leaves it for a consultant' } as const;
const when = (v: string) => new Date(v).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' });
const who = (v: string | null) => (v?.includes('@') ? v.split('@')[0] : 'first setup');

class ApiError extends Error { constructor(m: string, readonly status: number) { super(m); } }
async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`/api/admin/${path}`, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error || j.message || 'Something went wrong. Try again.', r.status);
  return j;
}

export default function AgentsPage() {
  const [topics, setTopics] = useState<Array<{ topic: string; waiting: number }>>([]);
  const [asked, setAsked] = useState<{ item: string; topic?: string }>({ item: 'noa' });
  const [dirty, setDirty] = useState(false);
  const items = useMemo(() => {
    const known = [...AGENTS, SHARED, PRICE_CHECKS];
    const taken = new Set([...RETIRED, ...known.flatMap((i) => i.tabs.map((t) => t.topic))]);
    return [...known, ...topics.filter((t) => !taken.has(t.topic)).map((t) => other(t.topic))];
  }, [topics]);
  const loadTopics = useCallback(() => {
    api<{ topics: Array<{ topic: string; waiting: number }> }>('memory').then((d) => setTopics(d.topics), () => { /* the agents still open */ });
  }, []);
  useEffect(() => {
    loadTopics();
    const q = new URLSearchParams(window.location.search);
    const topic = q.get('topic') || undefined;
    if (topic) setAsked({ item: [...AGENTS, SHARED, PRICE_CHECKS].find((i) => i.tabs.some((t) => t.topic === topic))?.id || topic, topic });
    else if (q.get('agent')) setAsked({ item: q.get('agent')! });
  }, [loadTopics]);
  // Typing is easy to lose by closing the tab.
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const open = items.find((i) => i.id === asked.item) || items[0];
  const waiting = (i: Item) => [...new Set([i, ...items.filter((x) => x.part === i.id)].flatMap((x) => x.tabs.map((t) => t.topic)))].reduce((n, t) => n + (topics.find((x) => x.topic === t)?.waiting || 0), 0);
  const pick = (i: Item) => { setAsked({ item: i.id }); setDirty(false); window.history.replaceState(null, '', `${window.location.pathname}?agent=${i.id}`); };
  const group = (label: string, list: Item[]) => (
    <div className="ag-group">
      <h2 className="ag-group-h">{label}</h2>
      {list.map((i) => (
        <button key={i.id} type="button" className={`ag-item${i.id === (open.part || open.id) ? ' is-on' : ''}`} aria-current={i.id === (open.part || open.id) ? 'page' : undefined} disabled={dirty && i.id !== open.id} onClick={() => pick(i)}>
          <span className="ag-item-name">{i.name}</span>
          <span className="ag-item-job">{waiting(i) ? `${waiting(i)} waiting for approval` : i.short}</span>
        </button>
      ))}
    </div>
  );
  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Agents</h1>
          <p className="c-page-sub">What each AI agent is told and what it knows.</p>
        </div>
      </div>
      <div className="ag-page">
        <nav className="ag-list" aria-label="Agents">
          {group('Agents', items.filter((i) => !i.shared && !i.part))}
          {group('Shared', items.filter((i) => i.shared))}
          {dirty && <p className="ag-quiet">Save or undo your changes to open another.</p>}
        </nav>
        <Setup key={`${open.id} ${asked.topic || ''}`} item={open} first={asked.topic} onDirty={setDirty} onSaved={loadTopics} onPart={(id) => pick(items.find((i) => i.id === id)!)} />
      </div>
    </>
  );
}

function Setup({ item, first, onDirty, onSaved, onPart }: { item: Item; first?: string; onDirty: (v: boolean) => void; onSaved: () => void; onPart: (id: string) => void }) {
  // The list is rebuilt when topics load; the pages of one item never change.
  const tabs = useRef(item.tabs).current;
  const file = useRef<HTMLInputElement>(null);
  const [at, setAt] = useState(() => (tabs.some((t) => t.topic === first) ? first! : tabs[0].topic));
  const [about, setAbout] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [enquiry, setEnquiry] = useState(NEW_ENQUIRY);
  const card = useRef<HTMLElement>(null);
  const [pages, setPages] = useState<Record<string, Page | undefined>>({});
  const [typed, setTyped] = useState<Record<string, string | undefined>>({});
  const [versions, setVersions] = useState<Version[]>([]);
  const [score, setScore] = useState<Score | null>(null);
  const [scoreFailed, setScoreFailed] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [saving, setSaving] = useState(false);
  const [sample, setSample] = useState('');
  const [asked, setAsked] = useState('');
  const [trying, setTrying] = useState(false);
  const [tryError, setTryError] = useState('');
  const [result, setResult] = useState<Suggestion | null>(null);

  const tab = tabs.find((t) => t.topic === at)!;
  const saved = pages[at];
  const text = typed[at] ?? saved?.body ?? '';
  const changed = (topic: string) => typed[topic] !== undefined && typed[topic] !== pages[topic]?.body;
  const unsaved = tabs.filter((t) => changed(t.topic));

  const load = useCallback(async (t: Tab) => {
    const p = await api<Page>(`memory/${t.topic}`).catch((e) => { if (e.status === 404) return { body: t.blank, version: 0 }; throw e; });
    setPages((x) => ({ ...x, [t.topic]: p }));
  }, []);
  const history = useCallback((topic: string) => api<{ versions: Version[] }>(`memory/${topic}/versions`).then((v) => v.versions), []);

  useEffect(() => {
    Promise.all(tabs.map(load)).catch((e) => setError(e.message));
    if (item.live) api<Score>('agents/juno/score').then(setScore, () => setScoreFailed(true));
  }, [load, tabs, item.live]);
  useEffect(() => {
    let on = true;
    setVersions([]);
    history(at).then((v) => { if (on) setVersions(v); }, () => { /* shown as no earlier versions */ });
    return () => { on = false; };
  }, [at, history]);
  const dirty = unsaved.length > 0;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  const write = (v: string) => { setTyped((t) => ({ ...t, [at]: v })); setDone(''); };
  const show = (topic: string | null) => { setAbout(topic === null); setFormOpen(false); if (topic) setAt(topic); setDone(''); setError(''); };

  async function save() {
    if (!saved) return;
    setSaving(true); setError(''); setDone('');
    try {
      await api(`memory/${at}`, 'PUT', { body: text, version: saved.version });
      await load(tab);
      setTyped((t) => ({ ...t, [at]: undefined }));
      setVersions(await history(at));
      setDone(item.live || item.chat || item.checks ? `Saved. ${item.name} uses it within a minute.` : 'Saved.');
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  /** A text file goes above "Waiting for approval", so it is in use once saved. */
  async function addFile(f: File | undefined) {
    if (!f) return;
    setError('');
    const more = (await f.text()).trim();
    if (more.includes('\u0000')) { setError('That file is not plain text. Save it as .txt or .md first.'); return; }
    if (!more || text.length + more.length > MOST) { setError(more ? 'That file is too long for one page (80,000 characters).' : 'That file is empty.'); return; }
    const part = /^##\s/m.test(more) ? more : `## ${f.name.replace(/\.[^.]+$/, '')}\n${more}`;
    write(above(text, part));
    setDone(`${f.name} added below. Check it, then save.`);
  }

  /** A correction from the chat goes into the page as unsaved text, so it can be tried first. */
  function taught(t: Taught) {
    const to = tabs.find((x) => x.as === (t.kind === 'rule' ? 'guide' : 'knowledge'))!;
    const now = typed[to.topic] ?? pages[to.topic]?.body ?? to.blank;
    const title = t.title.replace(/^#+|\s+/g, ' ').trim();
    const body = t.text.replace(/^#+\s*/gm, '').trim();
    show(to.topic);
    setTyped((x) => ({ ...x, [to.topic]: t.kind === 'rule' ? withRule(now, body, PART[t.where || 'both']) : above(now, `## ${title}\n${body}`) }));
  }

  async function tryIt() {
    setAsked(sample); setTrying(true); setTryError(''); setResult(null);
    const id = /^\s*#?(\d{1,9})\s*$/.exec(sample)?.[1];
    try {
      const body: Record<string, unknown> = id ? { id: Number(id) } : { text: sample };
      for (const t of unsaved) if (t.as) body[t.as] = typed[t.topic];
      setResult((await api<{ suggestion: Suggestion }>('agents/juno/try', 'POST', body)).suggestion);
    } catch (e) { setTryError((e as Error).message); } finally { setTrying(false); }
  }

  const judged = score ? score.accepted + score.changed : 0;
  const decided = saved?.score?.judged ? saved : null;
  return (
    <div className={item.live || item.chat ? 'ag-grid' : 'ag-one'}>
      <section ref={card} className="c-card ag-card" aria-labelledby="ag-name">
        <div className="ag-row" style={{ margin: 0, justifyContent: 'space-between' }}>
          <h2 className="ag-h" id="ag-name">{item.name}</h2>
          {(item.part || item.id) === 'noa' && (
            <div className="ag-parts" role="group" aria-label="What Noa is doing">
              {([['noa', 'Chat'], ['noa-emails', 'Enquiry emails']] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={item.id === id} disabled={dirty && item.id !== id} title={dirty && item.id !== id ? 'Save or undo your changes first' : undefined} onClick={() => { if (item.id !== id) onPart(id); }}>{label}</button>
              ))}
            </div>
          )}
        </div>
        <p className="ag-quiet" style={{ margin: 0 }}>{item.job}</p>
        {item.live && <p className="ag-quiet" style={{ margin: '2px 0 0' }}>{!score ? (scoreFailed ? 'Numbers did not load.' : 'Loading numbers…') : `${count(score.enquiries, 'enquiry', 'enquiries')} read, ${count(score.withReply, 'reply', 'replies')} drafted in the last 30 days.${judged ? ` Staff used ${score.accepted} of ${judged} as written.` : ''}${score.failed ? ` ${score.failed} failed.` : ''}`} Never sends anything itself.</p>}
        {(tabs.length > 1 || item.live) && (
          <div className="c-tabs ag-tabs" role="group" aria-label={`${item.name} setup`}>
            {tabs.map((t) => (
              <button key={t.topic} type="button" className={`c-tab ag-tab${!about && !formOpen && at === t.topic ? ' is-active' : ''}`} aria-pressed={!about && !formOpen && at === t.topic} onClick={() => show(t.topic)}>
                {t.label}{changed(t.topic) ? ' (not saved)' : ''}
              </button>
            ))}
            {item.chat && <button type="button" className={`c-tab ag-tab${formOpen ? ' is-active' : ''}`} aria-pressed={formOpen} onClick={() => setFormOpen(true)}>Enquiry form</button>}
            {(item.connect || !item.shared) && !item.live && !item.chat && <button type="button" className={`c-tab ag-tab${about ? ' is-active' : ''}`} aria-pressed={about} onClick={() => show(null)}>Connect</button>}
          </div>
        )}
        {error && <div className="c-error" role="alert">{error}</div>}
        {formOpen ? <EnquiryForm value={enquiry} onChange={setEnquiry} /> : about ? (
          <p className="ag-help" style={{ margin: 0 }}>{item.connect ? 'Claude' : item.name} reads these pages through FirstClass Tools, so connect that first. Then ask {item.connect ? 'Claude' : item.name} to read the topics &ldquo;{tabs[0].topic}&rdquo;, &ldquo;{tabs[1].topic}&rdquo; and &ldquo;shared-knowledge&rdquo; before it starts.</p>
        ) : (<>
          <p className="ag-help" id="ag-help" style={tabs.length > 1 ? undefined : { marginTop: 12 }}>{tab.help}</p>
          {saved && tab.as === 'sources' ? <Sources body={text} onChange={write} post={api} /> : saved ? <textarea className="c-input ag-text" aria-label={`${item.name}: ${tab.label}`} aria-describedby="ag-help" value={text} onChange={(e) => write(e.target.value)} />
            : !error && <div className="c-loading"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
          <div className="ag-row">
            <button type="button" className="c-btn c-btn-primary" disabled={saving || !changed(at)} onClick={() => void save()}><Save size={13} /> {saving ? 'Saving…' : 'Save'}</button>
            {changed(at) && <button type="button" className="c-btn" disabled={saving} onClick={() => setTyped((t) => ({ ...t, [at]: undefined }))}>Undo changes</button>}
            {tab.file && saved && <><input ref={file} type="file" accept=".md,.txt,text/plain,text/markdown" hidden onChange={(e) => { void addFile(e.target.files?.[0]); e.target.value = ''; }} /><button type="button" className="c-btn" disabled={saving} onClick={() => file.current?.click()}><FileUp size={13} /> Add a file</button></>}
            <span className="ag-quiet" role="status">{done || (saved?.savedAt ? `Last saved ${when(saved.savedAt)}, ${who(saved.savedBy ?? null)}` : '')}</span>
          </div>
          {versions.length > 1 && (
            <details style={{ marginTop: 14 }}>
              <summary className="ag-quiet" style={{ cursor: 'pointer' }}>Earlier versions</summary>
              <ul className="ag-saves">
                {versions.filter((v) => v.version !== saved?.version).map((v) => (
                  <li key={v.version}><span>{when(v.savedAt)}, {who(v.savedBy)}</span><button type="button" className="c-link-btn" onClick={() => write(v.body)}>Bring back</button></li>
                ))}
              </ul>
              <p className="ag-quiet">Bring back puts the old text in the box. It is used after you press Save.</p>
            </details>
          )}
          {decided && (
            <details style={{ marginTop: 14 }}>
              <summary className="ag-quiet" style={{ cursor: 'pointer' }}>Staff kept {decided.score!.accepted} of {decided.score!.judged} suggestions ({decided.score!.rightPct}%)</summary>
              <ul className="ag-saves">
                {(decided.decisions || []).map((d, i) => (
                  <li key={i} style={{ display: 'block', overflowWrap: 'anywhere' }}>{d.about}<div className="ag-quiet">{OUTCOME[d.outcome] || d.outcome}{d.reason ? `: ${d.reason}` : ''}. {d.by.split('@')[0]}, {when(d.at)}</div></li>
                ))}
              </ul>
            </details>
          )}
        </>)}
      </section>
      {item.chat && <NoaChat post={api} onTaught={taught} form={enquiry} onForm={setEnquiry} onOpenForm={() => { setFormOpen(true); card.current?.scrollIntoView({ block: 'nearest' }); }} typed={Object.fromEntries(unsaved.map((t) => [t.as, typed[t.topic]]))} />}
      {item.live && <section className="c-card ag-card" aria-label="Try it">
          <h2 className="ag-h">Try it</h2>
          <p className="ag-help">Paste an enquiry, or type the number of a real one. Nothing is saved or sent.</p>
          <textarea className="c-input ag-text" style={{ minHeight: 150 }} aria-label="Enquiry to try" value={sample} maxLength={12000} onChange={(e) => setSample(e.target.value)}
            placeholder="Hi, we are two people looking at business class to Rome in June. What would it cost?" />
          <div className="ag-row">
            <button type="button" className="c-btn c-btn-primary" disabled={trying || !sample.trim()} onClick={() => void tryIt()}><Play size={13} /> {trying ? `${item.name} is reading…` : 'Try'}</button>
            {dirty && <span className="ag-quiet">Uses your unsaved changes.</span>}
          </div>
          <div aria-live="polite">
            {tryError && <div className="c-error" role="alert" style={{ marginTop: 10 }}>{tryError}</div>}
            {result && (
              <div style={{ marginTop: 14 }}>
                <h3 className="ag-h">{ACTION[result.action]}</h3>
                <p className="ag-quiet" style={{ margin: 0 }}>{result.reason}{result.source && ` From: ${result.source}.`}{!!result.missing.length && Object.values(result.trip || {}).some(Boolean) && ` Missing: ${result.missing.join(', ')}.`}</p>
                {result.draft && <p className="ag-reply">{result.draft}</p>}
                <Teach key={`${asked} ${result.draft || result.reason}`} question={/^\s*#?\d{1,9}\s*$/.test(asked) ? 'A new enquiry' : asked} answer={result.draft || `Left it for a consultant: ${result.reason}`} about="Not right? Tell Noa what to do differently." again="Try" post={api} onTaught={taught} />
              </div>
            )}
          </div>
        </section>}
    </div>
  );
}
