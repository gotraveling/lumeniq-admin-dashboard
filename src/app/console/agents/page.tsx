'use client';

/**
 * /console/agents: one place to set up each AI agent. Its pages live in
 * FirstClass Memory, so every save is a version and only Tina or Murali can
 * change what is in use. Juno runs on our servers, and "Try it" uses the text as
 * typed, before it is saved. Noa and Sky run on Tina's computer: Tina moves what
 * they learned here, and FirstClass Tools (read_memory) hands it out.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Loader2, Play, Save } from 'lucide-react';
import './agents.css';

type Key = 'guide' | 'knowledge' | 'shared';
type Page = { body: string; version: number };
type Version = Page & { savedBy: string | null; savedAt: string };
type Suggestion = { action: 'ask' | 'answer' | 'leave'; reason: string; missing: string[]; draft: string | null; source: string | null };
type Score = { enquiries: number; withReply: number; accepted: number; changed: number; failed: number };

type Agent = { id: string; name: string; job: string; topic: string; live: boolean };
const AGENTS: Agent[] = [
  { id: 'juno', name: 'Juno', job: 'Drafts replies to new enquiries. A consultant approves each one.', topic: 'enquiries', live: true },
  { id: 'noa', name: 'Noa', job: 'Researches hotels. Runs on Tina\u2019s computer.', topic: 'noa', live: false },
  { id: 'sky', name: 'Sky', job: 'Researches airfares. Runs on Tina\u2019s computer.', topic: 'sky', live: false },
];
type Tab = { key: Key; topic: string; label: string; help: string };
const tabsOf = (a: Agent): Tab[] => [
  { key: 'guide', topic: a.topic, label: 'Instructions', help: a.live ? 'How to reply is the prompt: tone, length and format. Under Rules, write one rule per line, starting with a dash.' : `How ${a.name} should work. Under Rules, write one rule per line, starting with a dash.` },
  { key: 'knowledge', topic: `${a.topic}-knowledge`, label: 'Knowledge', help: a.live ? `Facts ${a.name} may use to answer a client. Start each one with ## and a short title, and put the answer under it.` : `What ${a.name} has learned. Paste it here or add a file. Start each part with ## and a short title.` },
  { key: 'shared', topic: 'shared-knowledge', label: 'Shared knowledge', help: 'Facts every agent may use, such as office hours. Start each one with ## and a short title, and put the answer under it.' },
];
/** Shown for a page nobody has saved yet. */
const blank = (a: Agent, k: Key) => (k === 'guide' ? `# ${a.name}\n\n## How to work\n\n## Rules\n\n## Waiting for approval\n` : `# ${a.name} knowledge\n\n## Waiting for approval\n`);
const MOST = 80_000;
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
  const [agent, setAgent] = useState<Agent>(AGENTS[0]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const a = AGENTS.find((x) => x.id === new URLSearchParams(window.location.search).get('agent'));
    if (a) setAgent(a);
  }, []);
  // Typing is easy to lose by closing the tab.
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);
  const pick = (a: Agent) => { setAgent(a); setDirty(false); window.history.replaceState(null, '', `${window.location.pathname}?agent=${a.id}`); };
  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Agents</h1>
          <p className="c-page-sub">What each AI agent is told and what it knows.</p>
        </div>
      </div>
      <div className="ag-tabs" role="group" aria-label="Agent">
        {AGENTS.map((a) => <button key={a.id} type="button" className={`c-btn${a.id === agent.id ? ' c-btn-primary' : ''}`} aria-pressed={a.id === agent.id} disabled={dirty && a.id !== agent.id} title={dirty && a.id !== agent.id ? 'Save or undo your changes first' : undefined} onClick={() => pick(a)}>{a.name}</button>)}
      </div>
      <AgentSetup key={agent.id} agent={agent} onDirty={setDirty} />
    </>
  );
}

function AgentSetup({ agent, onDirty }: { agent: Agent; onDirty: (v: boolean) => void }) {
  const PAGES = useMemo(() => tabsOf(agent), [agent]);
  const file = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Key>('guide');
  const [pages, setPages] = useState<Partial<Record<Key, Page>>>({});
  const [typed, setTyped] = useState<Partial<Record<Key, string>>>({});
  const [versions, setVersions] = useState<Version[]>([]);
  const [score, setScore] = useState<Score | null>(null);
  const [scoreFailed, setScoreFailed] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [saving, setSaving] = useState(false);
  const [sample, setSample] = useState('');
  const [trying, setTrying] = useState(false);
  const [tryError, setTryError] = useState('');
  const [result, setResult] = useState<Suggestion | null>(null);

  const page = PAGES.find((p) => p.key === tab)!;
  const saved = pages[tab];
  const text = typed[tab] ?? saved?.body ?? '';
  const changed = (k: Key) => typed[k] !== undefined && typed[k] !== pages[k]?.body;
  const unsaved = PAGES.filter((p) => changed(p.key));

  const load = useCallback(async (key: Key) => {
    const { topic } = PAGES.find((p) => p.key === key)!;
    const p = await api<Page>(`memory/${topic}`).catch((e) => { if (e.status === 404) return { body: blank(agent, key), version: 0 }; throw e; });
    setPages((x) => ({ ...x, [key]: p }));
  }, [agent, PAGES]);
  const history = useCallback((topic: string) => api<{ versions: Version[] }>(`memory/${topic}/versions`).then((v) => v.versions), []);

  useEffect(() => {
    Promise.all(PAGES.map((p) => load(p.key))).catch((e) => setError(e.message));
    if (agent.live) api<Score>('agents/juno/score').then(setScore, () => setScoreFailed(true));
  }, [load, agent, PAGES]);
  useEffect(() => {
    let on = true;
    setVersions([]);
    history(page.topic).then((v) => { if (on) setVersions(v); }, () => { /* shown as no earlier versions */ });
    return () => { on = false; };
  }, [page.topic, history]);
  const dirty = unsaved.length > 0;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  const write = (v: string) => { setTyped((t) => ({ ...t, [tab]: v })); setDone(''); };

  async function save() {
    if (!saved) return;
    setSaving(true); setError(''); setDone('');
    try {
      await api(`memory/${page.topic}`, 'PUT', { body: text, version: saved.version });
      await load(tab);
      setTyped((t) => ({ ...t, [tab]: undefined }));
      setVersions(await history(page.topic));
      setDone(agent.live ? `Saved. ${agent.name} uses it within a minute.` : 'Saved.');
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
    const at = text.search(/^## Waiting for approval\s*$/im);
    write(at < 0 ? `${text.trimEnd()}\n\n${part}\n` : `${text.slice(0, at).trimEnd()}\n\n${part}\n\n${text.slice(at)}`);
    setDone(`${f.name} added below. Check it, then save.`);
  }

  async function tryIt() {
    setTrying(true); setTryError(''); setResult(null);
    const id = /^\s*#?(\d{1,9})\s*$/.exec(sample)?.[1];
    try {
      const body: Record<string, unknown> = id ? { id: Number(id) } : { text: sample };
      for (const p of unsaved) body[p.key] = typed[p.key];
      setResult((await api<{ suggestion: Suggestion }>('agents/juno/try', 'POST', body)).suggestion);
    } catch (e) { setTryError((e as Error).message); } finally { setTrying(false); }
  }

  const judged = score ? score.accepted + score.changed : 0;
  return (
    <>
      <div className="c-card ag-card" style={{ marginBottom: 16 }}>
        <h2 className="ag-h">{agent.name}</h2>
        <p className="ag-quiet" style={{ margin: agent.live ? '0 0 10px' : 0 }}>{agent.job}{!agent.live && ` To use these pages, ${agent.name} needs FirstClass Tools connected. Ask it to read the topics "${agent.topic}", "${agent.topic}-knowledge" and "shared-knowledge" first.`}</p>
        {agent.live && <dl className="ag-facts">
          <dt>Can</dt><dd>Read an enquiry in Odoo, ask the client for missing details, send people who are shopping around to our flight search, and answer from the knowledge below.</dd>
          <dt>Cannot</dt><dd>Send anything, change Odoo, quote a price that is not in the knowledge, or promise availability. Refunds, complaints and existing bookings go to a consultant.</dd>
          <dt>30 days</dt><dd>{!score ? (scoreFailed ? 'Numbers did not load.' : 'Loading…') : <>{score.enquiries ? `${score.enquiries} enquiries read, ${score.withReply} replies drafted. ` : 'No enquiries yet. '}{judged > 0 && `Staff used ${score.accepted} of ${judged} as written.`}{score.failed > 0 && ` ${score.failed} failed.`}</>}</dd>
        </dl>}
      </div>
      {error && <div className="c-error" role="alert">{error}</div>}
      <div className={agent.live ? 'ag-grid' : ''}>
        <section className="c-card ag-card" aria-label="Setup">
          <div className="ag-tabs" role="group" aria-label="Page">
            {PAGES.map((p) => (
              <button key={p.key} type="button" className={`c-btn${tab === p.key ? ' c-btn-primary' : ''}`} aria-pressed={tab === p.key} onClick={() => { setTab(p.key); setDone(''); setError(''); }}>
                {p.label}{changed(p.key) ? ' (not saved)' : ''}
              </button>
            ))}
          </div>
          <p className="ag-help" id="ag-help">{page.help}</p>
          {saved ? <textarea className="c-input ag-text" aria-label={page.label} aria-describedby="ag-help" value={text} onChange={(e) => write(e.target.value)} />
            : !error && <div className="c-loading"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
          <div className="ag-row">
            <button type="button" className="c-btn c-btn-primary" disabled={saving || !changed(tab)} onClick={() => void save()}><Save size={13} /> {saving ? 'Saving…' : 'Save'}</button>
            {changed(tab) && <button type="button" className="c-btn" disabled={saving} onClick={() => setTyped((t) => ({ ...t, [tab]: undefined }))}>Undo changes</button>}
            {tab !== 'guide' && saved && <><input ref={file} type="file" accept=".md,.txt,text/plain,text/markdown" hidden onChange={(e) => { void addFile(e.target.files?.[0]); e.target.value = ''; }} /><button type="button" className="c-btn" disabled={saving} onClick={() => file.current?.click()}><FileUp size={13} /> Add a file</button></>}
            <span className="ag-quiet" role="status">{done}</span>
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
        </section>
        {agent.live && <section className="c-card ag-card" aria-label="Try it">
          <h2 className="ag-h">Try it</h2>
          <p className="ag-help">Paste an enquiry, or type the number of a real one. Nothing is saved or sent.</p>
          <textarea className="c-input ag-text" style={{ minHeight: 150 }} aria-label="Enquiry to try" value={sample} maxLength={12000} onChange={(e) => setSample(e.target.value)}
            placeholder="Hi, we are two people looking at business class to Rome in June. What would it cost?" />
          <div className="ag-row">
            <button type="button" className="c-btn c-btn-primary" disabled={trying || !sample.trim()} onClick={() => void tryIt()}><Play size={13} /> {trying ? 'Juno is reading…' : 'Try'}</button>
            {dirty && <span className="ag-quiet">Uses your unsaved changes.</span>}
          </div>
          <div aria-live="polite">
            {tryError && <div className="c-error" role="alert" style={{ marginTop: 10 }}>{tryError}</div>}
            {result && (
              <div style={{ marginTop: 14 }}>
                <h3 className="ag-h">{ACTION[result.action]}</h3>
                <p className="ag-quiet" style={{ margin: 0 }}>{result.reason}{result.source && ` From: ${result.source}.`}{!!result.missing.length && ` Missing: ${result.missing.join(', ')}.`}</p>
                {result.draft && <p className="ag-reply">{result.draft}</p>}
              </div>
            )}
          </div>
        </section>}
      </div>
    </>
  );
}
