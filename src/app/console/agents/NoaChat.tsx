'use client';

/**
 * Train Noa: chat as a customer would, correct an answer, and put the wording
 * Noa suggests into its pages. Nothing is kept until the page is saved.
 */
import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { missingWords, NEW_ENQUIRY, type Enquiry, type Trip } from './EnquiryForm';

type Room = { room: string; includes: string | null; totalAud: number; freeCancellation: boolean; cancelBy: string | null; moreToPayAtHotel: boolean; payAtHotel: unknown[] };
type Hotel = {
  id: number; name: string; place: string | null; country: string | null; stars: string | null; image: string | null;
  from?: { totalAud: number; nights: number; checkIn: string | null };
  prices?: { checkIn: string; checkOut: string; nights: number; adults: number; childAges: number[]; rooms: Room[] };
};
type Reply = { text: string; hotels: Hotel[]; pills: string[]; enquire: boolean; trip: Trip; missing: string[]; unanswered: boolean; lookedUp: string[]; removed: number; checked?: Array<{ pass: boolean; problems: string[] }> };
type Turn = { role: 'user' | 'noa'; text: string; reply?: Reply };
export type Taught = { kind: 'rule' | 'fact'; title: string; text: string };
type Post = <T>(path: string, method: string, body: unknown) => Promise<T>;

const aud = (n: number) => `A$${n.toLocaleString('en-AU')}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function NoaChat({ typed, post, onTaught, form, onForm, onOpenForm }: { typed: { guide?: string; knowledge?: string; prompt?: string }; post: Post; onTaught: (t: Taught) => void; form: Enquiry; onForm: (e: Enquiry) => void; onOpenForm: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const log = useRef<HTMLDivElement>(null);
  // Start at the newest question, so the reply is read before its hotels.
  useEffect(() => {
    const box = log.current;
    const asked = box?.querySelectorAll<HTMLElement>('.ag-said');
    const newest = asked?.[asked.length - 1];
    if (box && newest) box.scrollTop += newest.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, [turns, busy]);

  // Staff can type in the form while Noa is looking, so the reply joins what is there now.
  const now = useRef(form);
  useEffect(() => { now.current = form; }, [form]);

  async function ask(list: Turn[]) {
    const sent = form.trip;
    setBusy(true); setError(''); setTurns(list);
    try {
      const messages = list.map((t) => ({ role: t.role, text: t.text.slice(0, 2000), hotels: t.reply?.hotels.map((h) => ({ id: h.id, name: h.name })) || [] }));
      const reply = await post<Reply>('agents/noa/chat', 'POST', { messages, ...typed, form: sent, check: true });
      const kept = Object.entries(now.current.trip).filter(([k, v]) => v !== sent[k as keyof Trip]);
      const trip: Trip = { ...reply.trip, ...Object.fromEntries(kept) };
      onForm({ ...now.current, trip, missing: reply.missing.filter((m) => !kept.some(([k, v]) => k === m && v !== undefined)) });
      setTurns([...list, { role: 'noa', text: reply.text, reply }]);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const send = (v: string) => { if (v.trim() && !busy) { setText(''); void ask([...turns, { role: 'user', text: v.trim() }]); } };
  const last = turns[turns.length - 1];

  return (
    <section className="c-card ag-card" aria-label="Chat with Noa">
      <div className="ag-row" style={{ margin: 0, justifyContent: 'space-between' }}>
        <h2 className="ag-h">Chat with Noa</h2>
        {!!turns.length && <button type="button" className="c-link-btn" disabled={busy} onClick={() => { setTurns([]); setError(''); onForm(NEW_ENQUIRY); }}>Start again</button>}
      </div>
      <p className="ag-help">This is what a customer would see. Use Teach Noa under an answer to correct it. Chats are not saved.{Object.keys(typed).length > 0 && ' Your unsaved changes are used here.'}</p>
      <div className="ag-chat" ref={log} role="log" aria-live="polite">
        {turns.map((t, i) => t.role === 'user'
          ? <p key={i} className="ag-said">{t.text}</p>
          : <Answer key={i} turn={t} question={turns[i - 1]?.text || ''} post={post} onTaught={onTaught}
              onAgain={i === turns.length - 1 && !busy ? () => void ask(turns.slice(0, i)) : undefined} />)}
        {busy && <p className="ag-quiet">Noa is looking. Juno checks the answer first. Live prices can take 30 seconds.</p>}
        {error && <div className="c-error" role="alert">{error} {last?.role === 'user' && <button type="button" className="c-link-btn" onClick={() => void ask(turns)}>Try again</button>}</div>}
      </div>
      {!busy && !!last?.reply?.pills.length && <div className="ag-row">{last.reply.pills.map((p) => <button key={p} type="button" className="c-btn" onClick={() => send(p)}>{p}</button>)}</div>}
      {!!last?.reply && !busy && <p className="ag-quiet" style={{ margin: '10px 0 0' }}>{form.missing.length ? `Enquiry form still needs: ${missingWords(form)}.` : 'Enquiry form has all the trip details.'} <button type="button" className="c-link-btn" onClick={onOpenForm}>Open form</button></p>}
      <form className="ag-ask" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea className="c-input ag-text" rows={2} style={{ minHeight: 64 }} aria-label="Message to Noa" value={text} maxLength={2000} placeholder="Hi, thinking of the Maldives in June with our two kids, 6 and 9. What would you suggest?"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
        <button type="submit" className="c-btn c-btn-primary" disabled={busy || !text.trim()}><Send size={13} /> Send</button>
      </form>
    </section>
  );
}

function Answer({ turn, question, post, onTaught, onAgain }: { turn: Turn; question: string; post: Post; onTaught: (t: Taught) => void; onAgain?: () => void }) {
  const r = turn.reply!;
  const [open, setOpen] = useState(false);
  const [correction, setCorrection] = useState('');
  const [idea, setIdea] = useState<(Taught & { private?: boolean }) | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'added'>('');
  const [error, setError] = useState('');
  const fix = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) fix.current?.scrollIntoView({ block: 'nearest' }); }, [open, idea, state, error]);

  async function suggest() {
    setState('busy'); setError(''); setIdea(null);
    try {
      const t = await post<Taught & { private: boolean }>('agents/noa/teach', 'POST', { question: question.slice(0, 2000), answer: turn.text.slice(0, 2000), correction });
      if (t.private) setError('That is about how we buy or a customer\u2019s details, so it cannot go in pages customers get answers from.');
      else setIdea(t);
    } catch (e) { setError((e as Error).message); }
    setState('');
  }
  return (
    <div className="ag-answer">
      <p className="ag-reply" style={{ margin: 0 }}>{turn.text}</p>
      {r.hotels.map((h) => <Card key={h.id} h={h} />)}
      <div className="ag-row" style={{ margin: 0 }}>
        <button type="button" className="c-link-btn" aria-expanded={open} onClick={() => { setOpen(!open); setState(''); }}>Teach Noa</button>
        {onAgain && <button type="button" className="c-link-btn" onClick={onAgain}>Ask again</button>}
      </div>
      {open && (
        <div className="ag-fix" ref={fix}>
          <p className="ag-quiet" style={{ margin: 0 }}>{[
            r.lookedUp.length ? `Looked up: ${r.lookedUp.join('; ')}.` : 'Looked nothing up.',
            r.unanswered && 'It did not have the answer.', r.enquire && 'It would offer the enquiry form here.',
            !!r.checked?.length && (r.checked[0].pass ? 'Juno checked it and found nothing wrong.' : `Juno found a problem first: ${r.checked[0].problems.join(' ')} ${r.checked[r.checked.length - 1].pass ? 'Noa fixed it.' : 'It was still there after a second try, so Noa offered a specialist.'}`),
            r.removed > 0 && `${r.removed} ${r.removed === 1 ? 'sentence' : 'sentences'} removed by the safety checks.`,
          ].filter(Boolean).join(' ')}</p>
          {state === 'added' ? <p className="ag-help" style={{ margin: 0 }}>Added to the page, not saved yet. Press Ask again to check it, then Save.</p> : idea ? (<>
            <label className="ag-quiet" htmlFor={`fix-${question.length}`}>{idea.kind === 'rule' ? 'New rule for Noa' : 'New fact Noa may tell customers'}</label>
            {idea.kind === 'fact' && <input className="c-input" aria-label="Title" value={idea.title} onChange={(e) => setIdea({ ...idea, title: e.target.value })} />}
            <textarea id={`fix-${question.length}`} className="c-input ag-text" style={{ minHeight: 80 }} value={idea.text} onChange={(e) => setIdea({ ...idea, text: e.target.value })} />
            <div className="ag-row" style={{ margin: 0 }}>
              <button type="button" className="c-btn c-btn-primary" disabled={!idea.text.trim() || (idea.kind === 'fact' && !idea.title.trim())} onClick={() => { onTaught(idea); setIdea(null); setCorrection(''); setState('added'); }}>{idea.kind === 'rule' ? 'Add to Instructions' : 'Add to Knowledge'}</button>
              <button type="button" className="c-btn" onClick={() => setIdea({ ...idea, kind: idea.kind === 'rule' ? 'fact' : 'rule' })}>{idea.kind === 'rule' ? 'Make it a fact' : 'Make it a rule'}</button>
              <button type="button" className="c-btn" onClick={() => setIdea(null)}>Back</button>
            </div>
          </>) : (<>
            <textarea className="c-input ag-text" style={{ minHeight: 80 }} aria-label="What should Noa have said?" placeholder="What should Noa have said or done?" maxLength={2000} value={correction} onChange={(e) => setCorrection(e.target.value)} />
            <div><button type="button" className="c-btn" disabled={state === 'busy' || !correction.trim()} onClick={() => void suggest()}>{state === 'busy' ? 'Writing it…' : 'Suggest wording'}</button></div>
          </>)}
          {error && <div className="c-error" role="alert">{error}</div>}
        </div>
      )}
    </div>
  );
}

function Card({ h }: { h: Hotel }) {
  const p = h.prices;
  return (
    <article className="ag-hotel">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {h.image && <img src={h.image} alt="" loading="lazy" />}
      <div style={{ minWidth: 0 }}>
        <h3 className="ag-h" style={{ margin: 0 }}>{h.name}</h3>
        <p className="ag-quiet" style={{ margin: 0 }}>{[h.place, h.country, h.stars && `${h.stars} star`].filter(Boolean).join(', ')}</p>
        {p ? (<>
          <p className="ag-quiet" style={{ margin: '4px 0 0' }}>{day(p.checkIn)} to {day(p.checkOut)}, {p.nights} {p.nights === 1 ? 'night' : 'nights'}, {p.adults} {p.adults === 1 ? 'adult' : 'adults'}{p.childAges.length ? `, children aged ${p.childAges.join(', ')}` : ''}</p>
          {p.rooms.length ? <ul className="ag-saves" style={{ margin: 0 }}>{p.rooms.slice(0, 3).map((r) => (
            <li key={r.room}><span>{r.room}<span className="ag-quiet" style={{ display: 'block' }}>{[r.includes, r.freeCancellation ? (r.cancelBy ? `free cancellation before ${day(r.cancelBy)}` : 'refundable') : 'non-refundable', (r.moreToPayAtHotel || r.payAtHotel.length > 0) && 'more to pay at the hotel'].filter(Boolean).join(', ')}</span></span><strong>{aud(r.totalAud)}</strong></li>
          ))}</ul> : <p className="ag-quiet" style={{ margin: 0 }}>No price came back for these dates.</p>}
        </>) : h.from && <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>From {aud(h.from.totalAud)} for two, {h.from.nights} nights{h.from.checkIn ? `, ${day(h.from.checkIn)}` : ''}</p>}
      </div>
    </article>
  );
}
