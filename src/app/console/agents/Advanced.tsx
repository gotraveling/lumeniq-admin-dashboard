'use client';

/** The pages staff rarely open, as plain text: system prompts, and rules other tools read. */
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Save } from 'lucide-react';
import { api, ApiError, when, who } from './api';
import type { Page } from './text';

type Decision = { about: string; outcome: string; reason: string | null; by: string; at: string };
type Full = Page & { score?: { judged: number; accepted: number; rightPct: number | null }; decisions?: Decision[] };
const RULES = 'One rule on each line under Rules, starting with a dash. Lines under Waiting for approval are not used.';
const FACTS = 'Start each fact with ## and a short title.';
const KNOWN: Array<{ topic: string; group: string; label: string; help: string }> = [
  { topic: 'noa-customers-prompt', group: 'System prompts', label: 'Noa in the chat', help: 'Who Noa is and what it must never do. Used within a minute of saving.' },
  { topic: 'noa-enquiries-prompt', group: 'System prompts', label: 'Noa in enquiry emails', help: 'What Noa must decide, and never write, in an email. Used within a minute of saving.' },
  { topic: 'juno-prompt', group: 'System prompts', label: 'Juno, who checks Noa', help: 'What Juno looks for in everything Noa writes. Juno also reads Noa\u2019s rules.' },
  { topic: 'shared-knowledge', group: 'Other pages', label: 'Facts for every agent', help: `Noa uses these too. ${FACTS}` },
  { topic: 'noa', group: 'Other pages', label: 'Price check rules', help: `How staff check prices and set markups. Noa never sees this page. ${RULES}` },
  { topic: 'noa-knowledge', group: 'Other pages', label: 'Price check notes', help: `For staff only. Noa never sees this page. ${FACTS}` },
  { topic: 'sky', group: 'Other pages', label: 'Airfare research (Sky)', help: `Sky runs on Tina\u2019s computer and reads this through FirstClass Tools. ${RULES}` },
  { topic: 'sky-knowledge', group: 'Other pages', label: 'Airfare research notes', help: `What Sky has learned. ${FACTS}` },
];
/** Shown on Noa's own page, or joined into it in December 2026. */
const ELSEWHERE = ['noa-customers', 'noa-customers-knowledge', 'noa-sources', 'enquiries', 'enquiries-knowledge'];
const OUTCOME: Record<string, string> = { accepted: 'Kept the suggestion', changed: 'Changed it', refused: 'Said no', unsure: 'Not sure', added: 'Found it themselves' };

export function Advanced({ first, onBack }: { first?: string; onBack: () => void }) {
  const [topic, setTopic] = useState(first || KNOWN[0].topic);
  const [others, setOthers] = useState<string[]>(first && !KNOWN.some((k) => k.topic === first) ? [first] : []);
  const [page, setPage] = useState<Full | null>(null);
  const [versions, setVersions] = useState<Page[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const name = (t: string) => KNOWN.find((k) => k.topic === t)?.label || t[0].toUpperCase() + t.slice(1).replace(/-/g, ' ');

  const load = useCallback(async (t: string) => {
    const [p, v] = await Promise.all([
      api<Full>(`memory/${t}`).catch((e) => { if (e instanceof ApiError && e.status === 404) return { body: '', version: 0 }; throw e; }),
      api<{ versions: Page[] }>(`memory/${t}/versions`).catch(() => ({ versions: [] })),
    ]);
    return { p, v: v.versions };
  }, []);
  useEffect(() => {
    let on = true;
    load(topic).then(({ p, v }) => { if (on) { setPage(p); setText(p.body); setVersions(v); } }, (e) => { if (on) setError(e.message); });
    return () => { on = false; };
  }, [topic, load]);
  useEffect(() => { api<{ topics: Array<{ topic: string }> }>('memory').then((d) => setOthers((o) => [...new Set([...o, ...d.topics.map((t) => t.topic)])].filter((t) => !ELSEWHERE.includes(t) && !KNOWN.some((k) => k.topic === t))), () => { /* the known pages still open */ }); }, []);
  const dirty = !!page && text !== page.body;
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  async function save() {
    setBusy(true); setError(''); setDone('');
    try {
      await api(`memory/${topic}`, 'PUT', { body: text, version: page!.version });
      const { p, v } = await load(topic);
      setPage(p); setText(p.body); setVersions(v); setDone('Saved.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const old = versions.filter((v) => v.version !== page?.version);
  return (
    <div className="ag-adv">
      <button type="button" className="c-link-btn ag-back" disabled={dirty} onClick={onBack}><ArrowLeft size={13} /> Back to Noa</button>
      <h1 className="c-page-title">Advanced</h1>
      <label className="ag-field"><span className="ag-label">Page</span>
        <select className="c-input" value={topic} disabled={dirty} onChange={(e) => { setPage(null); setError(''); setDone(''); setTopic(e.target.value); }}>
          {['System prompts', 'Other pages'].map((g) => <optgroup key={g} label={g}>{KNOWN.filter((k) => k.group === g).map((k) => <option key={k.topic} value={k.topic}>{k.label}</option>)}{g === 'Other pages' && others.map((t) => <option key={t} value={t}>{name(t)}</option>)}</optgroup>)}
        </select>
      </label>
      <p className="ag-help">{KNOWN.find((k) => k.topic === topic)?.help || RULES}</p>
      {error && <div className="c-error" role="alert">{error}</div>}
      {page ? <textarea className="c-input ag-text ag-long" aria-label={name(topic)} value={text} onChange={(e) => { setText(e.target.value); setDone(''); }} /> : !error && <p className="ag-quiet">Loading…</p>}
      <div className="ag-row">
        <button type="button" className="c-btn c-btn-primary" disabled={busy || !dirty} onClick={() => void save()}><Save size={13} /> {busy ? 'Saving…' : 'Save'}</button>
        {dirty && <button type="button" className="c-btn" disabled={busy} onClick={() => setText(page!.body)}>Undo changes</button>}
        <span className="ag-quiet" role="status">{done || (dirty ? 'Not saved yet.' : page?.savedAt ? `Last saved ${when(page.savedAt)}, ${who(page.savedBy)}` : '')}</span>
      </div>
      {!!old.length && <details className="ag-more"><summary>Earlier versions</summary>
        <ul className="ag-saves">{old.map((v) => <li key={v.version}><span>{v.savedAt && when(v.savedAt)}, {who(v.savedBy)}</span><button type="button" className="c-link-btn" onClick={() => setText(v.body)}>Bring back</button></li>)}</ul></details>}
      {!!page?.score?.judged && <details className="ag-more"><summary>Staff kept {page.score.accepted} of {page.score.judged} suggestions ({page.score.rightPct}%)</summary>
        <ul className="ag-saves">{(page.decisions || []).map((d, i) => <li key={i} style={{ display: 'block' }}>{d.about}<div className="ag-quiet">{OUTCOME[d.outcome] || d.outcome}{d.reason ? `: ${d.reason}` : ''}. {d.by.split('@')[0]}, {when(d.at)}</div></li>)}</ul></details>}
    </div>
  );
}
