'use client';

/** Correct something Noa wrote, in plain words. Noa suggests the wording; it is kept only when the page is saved. */
import { useEffect, useRef, useState } from 'react';

type Where = 'both' | 'chat' | 'email';
export type Taught = { kind: 'rule' | 'fact'; where?: Where; title: string; text: string };
export type Post = <T>(path: string, method: string, body: unknown) => Promise<T>;

export function Teach({ question, answer, about, again, post, onTaught }: { question: string; answer: string; about?: string; again: string; post: Post; onTaught: (t: Taught) => void }) {
  const [correction, setCorrection] = useState('');
  const [idea, setIdea] = useState<Taught | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'added'>('');
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, [idea, state, error]);

  async function suggest() {
    setState('busy'); setError(''); setIdea(null);
    try {
      const t = await post<Taught & { private: boolean }>('agents/noa/teach', 'POST', { question: question.slice(0, 2000), answer: answer.slice(0, 2000), correction });
      if (t.private) setError('That is about how we buy or a customer\u2019s details, so it cannot go in pages customers get answers from.');
      else setIdea(t);
    } catch (e) { setError((e as Error).message); }
    setState('');
  }
  return (
    <div className="ag-fix" ref={box}>
      {about && <p className="ag-quiet" style={{ margin: 0 }}>{about}</p>}
      {state === 'added' ? <p className="ag-help" style={{ margin: 0 }}>Added to the page, not saved yet. Press {again} to check it, then Save.</p> : idea ? (<>
        <span className="ag-quiet">{idea.kind === 'rule' ? 'New rule for Noa' : 'New fact Noa may tell customers'}</span>
        {idea.kind === 'fact' && <input className="c-input" aria-label="Title" value={idea.title} onChange={(e) => setIdea({ ...idea, title: e.target.value })} />}
        <textarea className="c-input ag-text" style={{ minHeight: 80 }} aria-label="Wording" value={idea.text} onChange={(e) => setIdea({ ...idea, text: e.target.value })} />
        {idea.kind === 'rule' && (
          <label className="ag-quiet">Use it in{' '}
            <select className="c-input" value={idea.where || 'both'} onChange={(e) => setIdea({ ...idea, where: e.target.value as Where })}>
              <option value="both">Chat and enquiry emails</option><option value="chat">Chat only</option><option value="email">Enquiry emails only</option>
            </select>
          </label>
        )}
        <div className="ag-row" style={{ margin: 0 }}>
          <button type="button" className="c-btn c-btn-primary" disabled={!idea.text.trim() || (idea.kind === 'fact' && !idea.title.trim())} onClick={() => { onTaught(idea); setIdea(null); setCorrection(''); setState('added'); }}>Add it</button>
          <button type="button" className="c-btn" onClick={() => setIdea({ ...idea, kind: idea.kind === 'rule' ? 'fact' : 'rule' })}>{idea.kind === 'rule' ? 'Make it a fact' : 'Make it a rule'}</button>
          <button type="button" className="c-btn" onClick={() => setIdea(null)}>Back</button>
        </div>
      </>) : (<>
        <textarea className="c-input ag-text" style={{ minHeight: 80 }} aria-label="What should Noa have said?" placeholder="What should Noa have said or done?" maxLength={2000} value={correction} onChange={(e) => setCorrection(e.target.value)} />
        <div><button type="button" className="c-btn" disabled={state === 'busy' || !correction.trim()} onClick={() => void suggest()}>{state === 'busy' ? 'Writing it\u2026' : 'Suggest wording'}</button></div>
      </>)}
      {error && <div className="c-error" role="alert">{error}</div>}
    </div>
  );
}
