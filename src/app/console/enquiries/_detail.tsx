'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { CopyLine, Stars, Tags } from './_card';
import { MessageView } from './_message';
import { api, day, due, when, type Detail, type Drafted, type Enquiry, type Person, type Setup } from './_types';

const LABEL = { ask: 'reply to the client', answer: 'answer from your knowledge', leave: 'one for a consultant' } as const;
const TRIP = [['from', 'From'], ['to', 'To'], ['dates', 'Dates'], ['travellers', 'Travellers'], ['cabin', 'Cabin'], ['budget', 'Budget']] as const;

/** One enquiry: the thread, what the AI suggests, and saving to Odoo. Keyed by id, so state never leaks between clients. */
export function EnquiryDetail({ enquiry: row, id, setup, emailOn, load, reload, onAssigned, onMove, onUsed, onClose }: {
  enquiry: Enquiry | null; id: number; setup: Setup; emailOn: boolean;
  load: (id: number) => Promise<Detail>; reload: (id: number) => Promise<Detail>;
  onAssigned: (id: number, p: Person | null) => void; onMove: (e: Enquiry, to: number) => Promise<void>; onUsed: (id: number) => void; onClose: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ai, setAi] = useState<Drafted | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const [thinking, setThinking] = useState(true);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const typed = useRef(false);
  // On a laptop the reply matters more than details the email already shows.
  const [roomy] = useState(() => window.innerHeight > 860);
  const stepsRef = useRef<HTMLOListElement>(null);
  const people = setup.consultants;
  // Opened from a link or an old search, it may not be on the board; its own details then stand in.
  const enquiry = row || detail?.card || null;

  const think = useCallback(async (force: boolean) => {
    setThinking(true); setAiErr(null);
    try {
      const d = await api<Drafted>(`/api/console/enquiries/${id}/draft`, { force });
      setAi(d);
      // Never overwrite what the person has started writing.
      if (!typed.current) setText(d.suggestion?.draft || '');
    } catch (e) { setAiErr((e as Error).message); } finally { setThinking(false); }
  }, [id]);

  // On a phone the stages scroll sideways; start at the one this enquiry is in.
  const stageId = enquiry?.stageId;
  useEffect(() => {
    const list = stepsRef.current;
    const now = list?.querySelector<HTMLElement>('[aria-current]');
    if (list && now) list.scrollLeft = now.offsetLeft - (list.clientWidth - now.offsetWidth) / 2;
  }, [stageId]);

  const again = () => { setErr(null); reload(id).then(setDetail, (e) => setErr(e.message)); };

  useEffect(() => {
    let on = true;
    load(id).then((d) => { if (on) setDetail(d); }, (e) => { if (on) setErr(e.message); });
    // Skimming past an enquiry should not cost an AI call.
    const t = setTimeout(() => { if (on) void think(false); }, 400);
    return () => { on = false; clearTimeout(t); };
  }, [id, load, think]);

  async function save(kind: 'note' | 'email') {
    setBusy(kind); setSaveErr(null); setNotice(null); setConfirming(false);
    const draft = ai?.suggestion?.draft || null;
    try {
      await api(`/api/console/enquiries/${id}`, {
        do: kind, text, partnerId: detail?.replyGoesTo?.partnerId,
        ai: draft ? ai?.suggestion?.action : null, edited: draft ? text.trim() !== draft.trim() : null, draftId: draft ? ai?.draftId : undefined,
      });
      setNotice(kind === 'note' ? 'Saved in Odoo as a note. Nothing went to the client.' : `Emailed to ${detail?.replyGoesTo?.email}.`);
      setText(''); typed.current = false; setAi(null); onUsed(id);
      setDetail(await reload(id));
    } catch (e) { setSaveErr((e as Error).message); } finally { setBusy(null); }
  }

  async function pick(v: string) {
    const p = people.find((x) => x.id === Number(v)) || null;
    setBusy('assign'); setSaveErr(null);
    try { await api(`/api/console/enquiries/${id}`, { do: 'assign', userId: p ? p.id : false }); onAssigned(id, p); if (!row) setDetail(await reload(id)); }
    catch (e) { setSaveErr((e as Error).message); } finally { setBusy(null); }
  }

  const s = ai?.suggestion;
  const client = detail?.client?.trim() || enquiry?.client || 'No client name';
  const steps = setup.stages.filter((x) => !x.folded || x.id === enquiry?.stageId);
  // Emails, notes and history in one line of time, newest first, as Odoo shows them.
  const feed = detail ? [
    ...detail.messages.map((m) => ({ at: m.date, key: `m${m.id}`, m, h: null })),
    ...detail.history.map((h) => ({ at: h.date, key: `h${h.id}`, m: null, h })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)) : [];

  async function move(to: number) {
    if (!enquiry || to === enquiry.stageId) return;
    setBusy('move'); setSaveErr(null);
    try { await onMove(enquiry, to); setDetail(await reload(id)); } catch { /* the page shows why */ } finally { setBusy(null); }
  }

  return (
    <article className="enq-detail" aria-label={`Enquiry from ${client}`}>
      <header className="enq-dhead">
        <div className="enq-dtitle">
          <h2>{client}</h2>
          {enquiry?.title && <p>{enquiry.title}</p>}
          {enquiry?.note && <p className="enq-dnote">{enquiry.note}</p>}
          {enquiry && <div className="enq-dline"><Stars n={enquiry.stars} /><Tags ids={enquiry.tagIds} setup={setup} />{enquiry.member.map((m) => <span key={m} className="enq-tag t9">{m}</span>)}</div>}
          {(enquiry?.phone || enquiry?.email) && <div className="enq-dline">{enquiry.phone && <CopyLine icon="phone" text={enquiry.phone} />}{enquiry.email && <CopyLine icon="email" text={enquiry.email} />}</div>}
        </div>
        <div className="enq-dtools">
          {enquiry && (
            <select className="c-select" aria-label="Consultant" value={enquiry.consultantId ?? ''} disabled={busy === 'assign'} onChange={(e) => void pick(e.target.value)}>
              <option value="">Not assigned</option>
              {enquiry.consultantId && !people.some((p) => p.id === enquiry.consultantId) && <option value={enquiry.consultantId}>{enquiry.consultant}</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          {detail && <a className="c-btn" href={detail.odooUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Odoo</a>}
        </div>
        <button type="button" className="enq-x" aria-label="Close enquiry" onClick={onClose}><X size={18} /></button>
      </header>

      {enquiry && (
        <ol ref={stepsRef} className="enq-steps" aria-label="Stage" title={setup.canMove ? undefined : 'Change the stage in Odoo'}>
          {steps.map((x) => (
            <li key={x.id}>
              <button type="button" aria-current={x.id === enquiry.stageId ? 'step' : undefined} disabled={!setup.canMove || !!busy} onClick={() => void move(x.id)}>{x.name}</button>
            </li>
          ))}
        </ol>
      )}

      <div className="enq-dbody">
        <section className="enq-thread" aria-label="Emails and notes">
          {err && <div className="c-error" role="alert">{err} <button type="button" className="enq-link" onClick={again}>Try again</button></div>}
          {!detail && !err && <div className="enq-skel" aria-label="Loading"><i /><i /><i /><i /></div>}
          {detail && !!detail.duplicates.length && (
            <p className="enq-dupes">Same client may also be in: {detail.duplicates.map((d, i) => (
              <span key={d.id}>{i > 0 && ', '}<a href={detail.odooUrl.replace(/\d+$/, String(d.id))} target="_blank" rel="noreferrer">{d.title}</a></span>
            ))}</p>
          )}
          {detail && !detail.messages.length && <p className="enq-quiet">Odoo has no emails or notes on this one.</p>}
          {!!detail?.facts.length && <dl className="enq-facts">{detail.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {detail?.activities ? !!detail.activities.length && (
            <div className="enq-acts">
              <h3>Planned</h3>
              {detail.activities.map((a) => <p key={a.id}><b className={`is-${a.state}`}>{due(a.due)}</b> {a.summary || a.type} <span>{a.user}, {day(a.due)}</span></p>)}
            </div>
          ) : detail?.card.todo && (
            <div className="enq-acts"><h3>Next planned</h3><p><b className={`is-${detail.card.todo.state}`}>{due(detail.card.todo.due)}</b> {detail.card.todo.summary || 'To-do'} <span>{day(detail.card.todo.due)}</span></p></div>
          )}
          {feed.map((f) => (f.m ? <MessageView key={f.key} m={f.m} /> : (
            <p key={f.key} className="enq-hist"><span>{f.h!.text}</span><span>{f.h!.by && `${f.h!.by} · `}{when(f.h!.date)}</span></p>
          )))}
        </section>

        <aside className="enq-side" aria-label="Reply">
          <div aria-live="polite">
            {thinking && <p className="enq-quiet">Juno is reading the enquiry…</p>}
            {aiErr && <p className="enq-bad">Juno could not read this one. {aiErr} <button type="button" className="enq-link" onClick={() => void think(false)}>Try again</button></p>}
            {!thinking && ai?.answeredBy && !s && (
              <p className="enq-quiet">{ai.answeredBy} has already worked on this, so Juno has not drafted a reply. <button type="button" className="enq-link" onClick={() => void think(true)}>Ask Juno for one</button></p>
            )}
            {!thinking && s && (
              <div className="enq-ai">
                <h3>Juno: {LABEL[s.action]}</h3>
                <p>{s.reason}</p>
                {s.source && <p className="enq-quiet">Source: {s.source}</p>}
                {!!s.missing.length && s.trip && Object.values(s.trip).some(Boolean) && <p className="enq-missing">Missing: {s.missing.join(', ')}</p>}
                {s.trip && Object.values(s.trip).some(Boolean) && (
                  <details className="enq-trip" open={roomy}>
                    <summary>Trip details</summary>
                    <dl>{TRIP.map(([k, label]) => (s.trip![k] ? <div key={k}><dt>{label}</dt><dd>{s.trip![k]}</dd></div> : null))}</dl>
                  </details>
                )}
                {ai?.draftId && <button type="button" className="enq-link enq-again" disabled={!!busy} onClick={() => void think(true)}>Regenerate</button>}
                {ai?.draftId && typed.current && <p className="enq-quiet">Your own wording below stays as it is.</p>}
              </div>
            )}
          </div>

          <label className="enq-replylabel" htmlFor="enq-reply">{s?.draft ? 'Juno\u2019s reply. Check it and change anything.' : 'Reply'}</label>
          <textarea id="enq-reply" className="c-input enq-reply" value={text} maxLength={4900} placeholder="Write a reply"
            onChange={(e) => { typed.current = true; setText(e.target.value); setConfirming(false); }} />
          <div className="enq-finish">
          {saveErr && <p className="enq-bad" role="alert">{saveErr}</p>}
          {notice && <p className="enq-ok" role="status">{notice}</p>}
          <div className="enq-actions">
            <button type="button" className={`c-btn${emailOn ? '' : ' c-btn-primary'}`} disabled={!text.trim() || !!busy} onClick={() => void save('note')}>
              {busy === 'note' ? 'Saving…' : 'Approve and save in Odoo'}
            </button>
            {emailOn && detail?.replyGoesTo && (confirming
              ? <button type="button" className="c-btn c-btn-primary" disabled={!!busy} onClick={() => void save('email')}>Yes, email {detail.replyGoesTo.email}</button>
              : <button type="button" className="c-btn c-btn-primary" disabled={!text.trim() || !!busy} onClick={() => setConfirming(true)}>{busy === 'email' ? 'Sending…' : 'Email client'}</button>)}
          </div>
          <p className="enq-quiet">
            {!emailOn ? 'Saves a staff note in Odoo. Emailing clients from here is off for now.'
              : detail && !detail.replyGoesTo ? 'No client email on this enquiry, so it can only be saved as a note.' : 'A note is for staff only.'}
          </p>
          </div>
        </aside>
      </div>
    </article>
  );
}
