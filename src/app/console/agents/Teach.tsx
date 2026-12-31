'use client';

/** Tell Noa something in plain words. Noa suggests the wording and where it belongs; staff check it and save. */
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Where } from './text';

export type Taught = { kind: 'rule' | 'fact'; where?: Where; title: string; text: string };
export const WHERE: Record<Where, string> = { both: 'Chat and emails', chat: 'Chat only', email: 'Emails only' };

export function WhereSelect({ value, onChange }: { value: Where; onChange: (w: Where) => void }) {
  return (
    <label className="ag-field"><span className="ag-label">Use it in</span>
      <select className="c-input" value={value} onChange={(e) => onChange(e.target.value as Where)}>{(Object.keys(WHERE) as Where[]).map((w) => <option key={w} value={w}>{WHERE[w]}</option>)}</select>
    </label>
  );
}

export function Teach({ label, placeholder, question = '', answer = '', saved, onSave, onSite }: { label: string; placeholder: string; question?: string; answer?: string; saved: string; onSave: (t: Taught) => Promise<void>; onSite?: (link: string, useFor: string) => void }) {
  const [words, setWords] = useState('');
  const [idea, setIdea] = useState<Taught | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (idea || error) box.current?.scrollIntoView({ block: 'nearest' }); }, [idea, error]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); setDone(false);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const suggest = () => {
    const link = /https?:\/\/\S+/.exec(words)?.[0];
    if (link && onSite) { onSite(link, words.replace(link, '').trim()); setWords(''); return; }
    void run(async () => {
      const t = await api<Taught & { private: boolean }>('agents/noa/teach', 'POST', { question: question.slice(0, 2000), answer: answer.slice(0, 2000), correction: words });
      if (t.private) throw new Error('That is about how we buy or a customer\u2019s details. Clients could be told it, so it cannot go here.');
      setIdea(t);
    });
  };
  return (
    <div className="ag-teach" ref={box}>
      {idea ? (<>
        {idea.kind === 'fact' && <label className="ag-field"><span className="ag-label">Fact</span><input className="c-input" value={idea.title} maxLength={120} onChange={(e) => setIdea({ ...idea, title: e.target.value })} /></label>}
        <label className="ag-field"><span className="ag-label">{idea.kind === 'rule' ? 'Rule' : 'What Noa may say'}</span><textarea className="c-input ag-text" rows={3} value={idea.text} onChange={(e) => setIdea({ ...idea, text: e.target.value })} /></label>
        {idea.kind === 'rule' && <WhereSelect value={idea.where || 'both'} onChange={(where) => setIdea({ ...idea, where })} />}
        <div className="ag-row">
          <button type="button" className="c-btn c-btn-primary" disabled={busy || !idea.text.trim() || (idea.kind === 'fact' && !idea.title.trim())} onClick={() => void run(async () => { await onSave(idea); setIdea(null); setWords(''); setDone(true); })}>{busy ? 'Saving\u2026' : 'Save'}</button>
          <button type="button" className="c-btn" disabled={busy} onClick={() => setIdea(null)}>Back</button>
          <button type="button" className="c-link-btn" disabled={busy} onClick={() => setIdea({ ...idea, kind: idea.kind === 'rule' ? 'fact' : 'rule' })}>{idea.kind === 'rule' ? 'Save as a fact instead' : 'Save as a rule instead'}</button>
        </div>
      </>) : (<>
        <label className="ag-field"><span className="ag-label">{label}</span><textarea className="c-input ag-text" rows={2} maxLength={2000} placeholder={placeholder} value={words} onChange={(e) => { setWords(e.target.value); setDone(false); }} /></label>
        <div className="ag-row">
          <button type="button" className="c-btn" disabled={busy || !words.trim()} onClick={suggest}>{busy ? 'Reading\u2026' : 'Continue'}</button>
          <span className="ag-quiet" role="status">{done && saved}</span>
        </div>
      </>)}
      {error && <div className="c-error" role="alert">{error}</div>}
    </div>
  );
}
