'use client';

/**
 * One box to try Noa. Send answers as the customer chat does; Draft email writes
 * the reply a consultant would approve. Nothing here is kept or sent.
 */
import { useEffect, useRef, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { api } from './api';
import { Teach, type Taught } from './Teach';
import { EnquiryForm, missingWords, NEW_ENQUIRY, type Enquiry, type Trip } from './EnquiryForm';

type Room = { room: string; includes: string | null; totalAud: number; freeCancellation: boolean; cancelBy: string | null; moreToPayAtHotel: boolean; payAtHotel: unknown[] };
type Hotel = {
  id: number; name: string; place: string | null; country: string | null; stars: string | null; image: string | null;
  from?: { totalAud: number; nights: number; checkIn: string | null };
  prices?: { checkIn: string; checkOut: string; nights: number; adults: number; childAges: number[]; rooms: Room[] };
};
type Reply = { text: string; hotels: Hotel[]; pills: string[]; enquire: boolean; trip: Trip; missing: string[]; unanswered: boolean; lookedUp: string[]; sources?: Array<{ name: string; link: string }>; removed: number; checked?: Array<{ pass: boolean; problems: string[] }> };
type Draft = { action: 'ask' | 'answer' | 'leave'; reason: string; draft: string | null };
type Kind = 'chat' | 'email';
type Turn = { role: 'user' | 'noa'; kind: Kind; text: string; reply?: Reply; draft?: Draft };
/** The pages as they are on screen: a save reaches Noa's own copy within a minute. */
export type Knows = { guide?: string; knowledge?: string; sources?: string };

const EXAMPLES: Array<[string, Kind]> = [
  ['Which Maldives resort would you choose for a honeymoon?', 'chat'],
  ['Do Australians need a visa for the Maldives?', 'chat'],
  ['Hi, two of us would like to fly business class from Sydney to Rome in September.', 'email'],
];
const NUMBER = /^\s*#?(\d{1,9})\s*$/;
const aud = (n: number) => `A$${n.toLocaleString('en-AU')}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function TryNoa({ knows, onTaught }: { knows: Knows; onTaught: (t: Taught) => Promise<void> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Enquiry>(NEW_ENQUIRY);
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

  async function chat(list: Turn[]): Promise<Turn> {
    const sent = form.trip;
    const messages = list.filter((t) => t.kind === 'chat').map((t) => ({ role: t.role, text: t.text.slice(0, 2000), hotels: t.reply?.hotels.map((h) => ({ id: h.id, name: h.name })) || [] }));
    const reply = await api<Reply>('agents/noa/chat', 'POST', { messages, ...knows, form: sent, check: true });
    const kept = Object.entries(now.current.trip).filter(([k, v]) => v !== sent[k as keyof Trip]);
    setForm({ ...now.current, trip: { ...reply.trip, ...Object.fromEntries(kept) }, missing: reply.missing.filter((m) => !kept.some(([k, v]) => k === m && v !== undefined)) });
    return { role: 'noa', kind: 'chat', text: reply.text, reply };
  }
  async function email(asked: string): Promise<Turn> {
    const id = NUMBER.exec(asked)?.[1];
    const { suggestion } = await api<{ suggestion: Draft }>('agents/juno/try', 'POST', { ...(id ? { id: Number(id) } : { text: asked }), ...knows });
    return { role: 'noa', kind: 'email', text: suggestion.draft || `Left for a consultant. ${suggestion.reason}`, draft: suggestion };
  }
  async function ask(list: Turn[]) {
    const last = list[list.length - 1];
    setBusy(last.kind); setError(''); setTurns(list);
    try { const answer = last.kind === 'chat' ? await chat(list) : await email(last.text); setTurns([...list, answer]); }
    catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  const send = (v: string, kind: Kind) => {
    const t = v.trim();
    if (!t || busy) return;
    setText('');
    // A number on its own is an enquiry, whichever button is pressed.
    void ask([...turns, { role: 'user', kind: NUMBER.test(t) ? 'email' : kind, text: t }]);
  };
  const last = turns[turns.length - 1];
  const chatted = turns.some((t) => t.reply);

  return (
    <section className="c-card ag-card" aria-labelledby="ag-try">
      <div className="ag-head">
        <h2 className="ag-h" id="ag-try">Try Noa</h2>
        {!!turns.length && <button type="button" className="c-link-btn" disabled={!!busy} onClick={() => { setTurns([]); setError(''); setForm(NEW_ENQUIRY); }}>Start again</button>}
      </div>
      {turns.length ? (
        <div className="ag-chat" ref={log} role="log" aria-live="polite">
          {turns.map((t, i) => t.role === 'user'
            ? <p key={i} className="ag-said">{t.kind === 'email' && NUMBER.test(t.text) ? `Enquiry ${t.text.replace('#', '').trim()}` : t.text}</p>
            : <Answer key={i} turn={t} question={turns[i - 1]?.text || ''} onTaught={onTaught} onAgain={i === turns.length - 1 && !busy ? () => void ask(turns.slice(0, i)) : undefined} />)}
          {busy && <p className="ag-quiet">{busy === 'chat' ? 'Noa is looking. Live prices can take 30 seconds.' : 'Noa is writing the email.'}</p>}
          {error && <div className="c-error" role="alert">{error} {last?.role === 'user' && <button type="button" className="c-link-btn" onClick={() => void ask(turns)}>Try again</button>}</div>}
        </div>
      ) : (
        <div className="ag-start">
          <p className="ag-help">Ask what a customer would ask, or paste an enquiry. If the answer is wrong, correct it underneath. Nothing you try here is sent to anyone.</p>
          <ul>{EXAMPLES.map(([t, kind]) => <li key={t}><button type="button" className="c-btn" onClick={() => send(t, kind)}>{kind === 'email' && <Mail size={13} />} {t}</button></li>)}</ul>
        </div>
      )}
      {!busy && !!last?.reply?.pills.length && <div className="ag-row">{last.reply.pills.map((p) => <button key={p} type="button" className="c-btn" onClick={() => send(p, 'chat')}>{p}</button>)}</div>}
      <form className="ag-ask" onSubmit={(e) => { e.preventDefault(); send(text, 'chat'); }}>
        <textarea className="c-input ag-text" rows={3} aria-label="Question or enquiry" value={text} maxLength={12000} placeholder="A customer&rsquo;s question, an enquiry, or an enquiry number"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text, 'chat'); } }} />
        <div className="ag-row">
          <button type="submit" className="c-btn c-btn-primary" disabled={!!busy || !text.trim()}><Send size={13} /> Ask</button>
          <button type="button" className="c-btn" disabled={!!busy || !text.trim()} onClick={() => send(text, 'email')}><Mail size={13} /> Draft an email</button>
        </div>
      </form>
      {chatted && (
        <details className="ag-more">
          <summary>Enquiry form{form.missing.length ? `, still needs ${missingWords(form)}` : ', all trip details filled in'}</summary>
          <EnquiryForm value={form} onChange={setForm} />
        </details>
      )}
    </section>
  );
}

function Answer({ turn, question, onTaught, onAgain }: { turn: Turn; question: string; onTaught: (t: Taught) => Promise<void>; onAgain?: () => void }) {
  const r = turn.reply;
  const [open, setOpen] = useState(false);
  const checked = r?.checked;
  const about = r ? [
    r.lookedUp.length ? `Looked up: ${r.lookedUp.join('; ')}.` : 'Looked nothing up.',
    r.unanswered && 'It did not have the answer.', r.enquire && 'It would offer the enquiry form here.',
    !!checked?.length && (checked[0].pass ? 'Juno checked it and found nothing wrong.' : `Juno found a problem first: ${checked[0].problems.join(' ')} ${checked[checked.length - 1].pass ? 'Noa fixed it.' : 'It was still there after a second try, so Noa offered a specialist.'}`),
    r.removed > 0 && `${r.removed} ${r.removed === 1 ? 'sentence' : 'sentences'} removed by the safety checks.`,
  ].filter(Boolean).join(' ') : turn.draft?.draft ? turn.draft.reason : undefined;
  return (
    <div className="ag-answer">
      {turn.draft && <p className="ag-quiet ag-kind"><Mail size={13} /> {turn.draft.draft ? 'Email draft, for a consultant to approve' : 'No email drafted'}</p>}
      <p className="ag-reply">{turn.text}</p>
      {!!r?.sources?.length && <p className="ag-quiet">Read: {r.sources.map((x, i) => <span key={x.link}>{i > 0 && ', '}<a href={x.link} target="_blank" rel="noreferrer">{x.name}</a></span>)}</p>}
      {r?.hotels.map((h) => <Card key={h.id} h={h} />)}
      <div className="ag-row">
        <button type="button" className="c-link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>Correct this</button>
        {onAgain && <button type="button" className="c-link-btn" onClick={onAgain}>Ask again</button>}
      </div>
      {open && <>
        {about && <p className="ag-quiet">{about}</p>}
        <Teach label="What should Noa have said or done?" placeholder="It should have mentioned the seaplane transfer" question={turn.kind === 'email' && NUMBER.test(question) ? 'A new enquiry' : question} answer={turn.text} saved="Saved. Press Ask again to see the new answer." onSave={onTaught} />
      </>}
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
