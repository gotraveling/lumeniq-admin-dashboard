'use client';

/**
 * Add with AI: describe a rule in plain words, Gemini drafts it, keep
 * chatting to adjust it, then open it in the normal editor to check, try and
 * save. Nothing is saved from here.
 */
import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, RotateCcw, ArrowRight, Plus } from 'lucide-react';
import { Drawer, api, stageOf, type Rule } from './_shared';
import { useNamer } from './_codes';
import { describeRule } from './_describe';
import { SearchesSummary } from './_searches';

type Msg = { role: 'user' | 'model'; text: string; questions?: string[]; dropped?: string[] };
type Draft = Pick<Rule, 'type' | 'name' | 'conditions' | 'action'> & { tags?: string[]; note?: string };

/** Starting points, one per kind of rule, in Alex's words. */
export const AI_EXAMPLES: { label: string; text: string }[] = [
  { label: 'Searches for a route', text: 'Australia to Europe business on the website: search Qatar and Emirates on NDC, plus Amadeus with 200 results, no Jetstar' },
  { label: 'Avoid a region', text: 'Never show fares that connect through the Middle East unless they are at least $800 cheaper' },
  { label: 'Markup', text: 'Add 6% markup on business class to London for website customers, plus $50 per person' },
  { label: 'Order the results', text: 'Put Qantas and Singapore Airlines at the top for trips to Asia' },
  { label: 'Seniors', text: 'For travellers over 60 flying to Europe, also look for Qatar senior fares' },
  { label: 'Too close to departure', text: 'Block fares leaving in the next 48 hours and tell customers to call us' },
  { label: 'Full cabin first', text: 'Drop part-economy fares when the same airline has the whole trip in business' },
  { label: 'Corporate code', text: 'Sydney to London first class for consultants: Amadeus, British Airways only, corporate code 011670, 50 results' },
];

const REFINE_HINTS = ['make it 100 results', 'consultants only', 'add Singapore Airlines', 'only until the end of 2027'];

export function AiRuleDrawer({ start = '', onClose, onUse, onAdded }: { start?: string; onClose: () => void; onUse: (d: Draft) => void; onAdded: (r: Rule) => void }) {
  const namer = useNamer();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs, busy]);

  const send = async (say = text) => {
    const t = say.trim();
    if (!t || busy) return;
    if (draft && /^(looks good|yes|yep|ok(ay)?|good|perfect|great|add( it)?( to (the )?rules?)?|save( it)?)[.! ]*$/i.test(t)) { setText(''); add(); return; }
    const next: Msg[] = [...msgs, { role: 'user', text: t }];
    setMsgs(next); setText(''); setBusy(true); setErr(null);
    try {
      const j = await api('/ai/draft', { method: 'POST', body: JSON.stringify({ messages: next.map(({ role, text: x }) => ({ role, text: x })), draft }) });
      const d = j.data;
      if (d.rule) setDraft(d.rule);
      setMsgs([...next, { role: 'model', text: d.reply || (d.rule ? 'Here is a draft.' : 'I could not make a rule from that.'), questions: d.questions, dropped: d.dropped }]);
    } catch (e: any) {
      setErr(e.message);
      setMsgs(msgs);
      setText(t);
    } finally { setBusy(false); box.current?.focus(); }
  };
  // Save the draft as a new rule, switched off, and hand it back to the list.
  const [saving, setSaving] = useState(false);
  const add = async () => {
    if (!draft || saving) return;
    setSaving(true); setErr(null);
    try {
      const j = await api('', { method: 'POST', body: JSON.stringify({ type: draft.type, name: draft.name, note: draft.note || '', tags: draft.tags || [], conditions: draft.conditions || {}, action: draft.action || {}, example: false, order: 1000, active: false }) });
      onAdded(j.data);
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };
  const reset = () => { setMsgs([]); setDraft(null); setErr(null); setText(''); box.current?.focus(); };
  const st = draft ? stageOf(draft.type) : null;
  const StIcon = st?.icon;

  return (
    <Drawer width={720} icon={<Sparkles size={16} />} title="Add with AI"
      subtitle="Say what the rule should do. Gemini drafts it; change it by chatting, then add it."
      onClose={onClose}
      actions={<>
        {msgs.length > 0 && <button className="c-btn" onClick={reset} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><RotateCcw size={13} /> Start over</button>}
      </>}>
      <div className="c-ai">
        {msgs.length === 0 && (
          <div className="c-ai-examples">
            <div className="c-label">Try one of these, or write your own</div>
            <div className="list">
              {AI_EXAMPLES.map((e) => (
                <button key={e.label} type="button" onClick={() => { setText(e.text); box.current?.focus(); }}>
                  <span className="k">{e.label}</span>
                  <span className="t">{e.text}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {msgs.length > 0 && (
          <div className="c-ai-chat" aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                <div className="bubble">{m.text}</div>
                {m.questions?.length ? <ul className="qs">{m.questions.map((q) => <li key={q}>{q}</li>)}</ul> : null}
                {m.dropped?.length ? <div className="dropped">Left out (not a real setting): {m.dropped.join('; ')}</div> : null}
              </div>
            ))}
            {busy && <div className="msg model"><div className="bubble typing" aria-label="Gemini is drafting"><span /><span /><span /></div></div>}
            <div ref={end} />
          </div>
        )}

        {draft && (
          <section className="c-ai-draft" aria-label="Draft rule">
            <div className="head">
              {StIcon && <span className="c-stage-icon" aria-hidden><StIcon size={14} /></span>}
              <div style={{ minWidth: 0 }}>
                <div className="name">{draft.name}</div>
                <div className="c-field-help">{st?.label} · draft, not added yet</div>
              </div>
            </div>
            <p className="sentence">{describeRule(draft.type, draft.conditions || {}, draft.action || {}, namer)}</p>
            {draft.action?.searches?.length ? <SearchesSummary searches={draft.action.searches} /> : null}
            {draft.tags?.length ? <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>{draft.tags.map((t) => <span key={t} className="c-label-tag">{t}</span>)}</div> : null}
            <div className="actions">
              <button type="button" className="c-btn c-btn-primary" onClick={add} disabled={saving || busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <Plus size={14} /> {saving ? 'Adding…' : 'Add this rule'}
              </button>
              <button type="button" className="c-btn" onClick={() => onUse(draft)} disabled={saving || busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                Edit every field first <ArrowRight size={13} />
              </button>
              <span className="c-field-help">Added switched off. Turn it on in the list.</span>
            </div>
          </section>
        )}

        {err && <div className="c-error" role="alert">{err}</div>}

        <form className="c-ai-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label className="sr-only" htmlFor="ai-say">{draft ? 'Change the draft' : 'Describe the rule'}</label>
          <textarea id="ai-say" ref={box} autoFocus rows={3} value={text} maxLength={2000}
            placeholder={draft ? 'Change it, e.g. "make it 100 results", or say "add it"' : 'e.g. Australia to Europe business: search Qatar and Emirates on NDC, plus Amadeus with 200 results'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <div className="row">
            {draft
              ? <div className="hints">{REFINE_HINTS.map((h) => <button key={h} type="button" onClick={() => send(h)} disabled={busy}>{h}</button>)}</div>
              : <span className="c-field-help">Enter to send · Shift+Enter for a new line</span>}
            <button type="submit" className="c-btn c-btn-primary" disabled={!text.trim() || busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <Send size={13} /> {busy ? 'Drafting…' : draft ? 'Update' : 'Draft it'}
            </button>
          </div>
        </form>
      </div>
    </Drawer>
  );
}
