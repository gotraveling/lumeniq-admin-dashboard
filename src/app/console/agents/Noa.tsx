'use client';

/**
 * Noa's page: try it on one side, everything it has been told on the other. The
 * chat and enquiry emails share it. Each item is changed where it is read, and
 * every save can be undone.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { TryNoa } from './TryNoa';
import { Teach, WHERE, WhereSelect, type Taught } from './Teach';
import { factsIn, rulesIn, sitesIn, toneIn, waitingIn, withFacts, withoutWaiting, withRules, withSites, withTone, type Fact, type Page, type Rule, type Site, type Where } from './text';

const GUIDE = 'noa-customers'; const FACTS = 'noa-customers-knowledge'; const SITES = 'noa-sources';
const TOPICS = [GUIDE, FACTS, SITES];
/** Memory adds who suggested a rule: "Mention transfer times (tanmay)". */
const BY = / \(([\w.+-]+)\)$/;
const TONE: Array<[Where, string]> = [['both', 'Everywhere'], ['chat', 'In the chat'], ['email', 'In emails']];
type Save = (topic: string, change: (body: string) => string) => Promise<void>;
const swap = <T,>(list: T[], i: number, v: T | null) => (v === null ? list.filter((_, n) => n !== i) : i < 0 ? [...list, v] : list.map((x, n) => (n === i ? v : x)));

export function Noa({ onAdvanced }: { onAdvanced: () => void }) {
  const [pages, setPages] = useState<Record<string, Page>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [undo, setUndo] = useState<{ topic: string; body: string } | null>(null);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (topic: string) => {
    const p = await api<Page>(`memory/${topic}`).catch((e) => { if (e instanceof ApiError && e.status === 404) return { body: '', version: 0 }; throw e; });
    setPages((x) => ({ ...x, [topic]: p }));
  }, []);
  useEffect(() => { Promise.all(TOPICS.map(load)).catch((e) => setError(e.message)); }, [load]);

  const save: Save = async (topic, change) => {
    const was = pages[topic];
    try { await api(`memory/${topic}`, 'PUT', { body: change(was.body), version: was.version }); }
    catch (e) { if (e instanceof ApiError && e.status === 409) await load(topic); throw e; }
    await load(topic);
    setUndo(was.body ? { topic, body: was.body } : null); setSaid('Saved.'); setEditing(null); setError('');
  };
  async function takeBack() {
    if (!undo) return;
    try { await save(undo.topic, () => undo.body); setUndo(null); setSaid('Changed back.'); } catch (e) { setError((e as Error).message); }
  }
  const quick = (work: Promise<void>) => { work.catch((e) => setError((e as Error).message)); };
  const taught = (t: Taught) => (t.kind === 'rule'
    ? save(GUIDE, (b) => withRules(b, [...rulesIn(b), { text: t.text, where: t.where || 'both' }]))
    : save(FACTS, (b) => withFacts(b, [...factsIn(b), { title: t.title, text: t.text }])));

  const ready = TOPICS.every((t) => pages[t]);
  const guide = pages[GUIDE]?.body || '';
  const rules = rulesIn(guide); const facts = factsIn(pages[FACTS]?.body || ''); const sites = sitesIn(pages[SITES]?.body || ''); const waiting = waitingIn(guide);
  const row = (id: string, view: ReactNode, form: ReactNode, name: string) => (
    <li key={id}>{editing === id ? form : <><div className="ag-item-text">{view}</div><button type="button" className="c-link-btn" aria-label={`Edit ${name}`} onClick={() => setEditing(id)}>Edit</button></>}</li>
  );
  const cancel = () => setEditing(null);

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Noa</h1>
          <p className="c-page-sub">Answers customers and drafts enquiry emails from what you tell it here. A consultant approves every email.</p>
        </div>
      </div>
      <div className="ag-grid">
        <TryNoa knows={{ guide: pages[GUIDE]?.body || undefined, knowledge: pages[FACTS]?.body || undefined, sources: pages[SITES]?.body || undefined }} onTaught={taught} />
        <section className="ag-knows" aria-labelledby="ag-knows">
          <h2 className="ag-h" id="ag-knows">What Noa knows</h2>
          {error && <div className="c-error" role="alert">{error}</div>}
          {!ready ? !error && <p className="ag-quiet">Loading…</p> : <>
            {site ? <SiteForm value={site} onCancel={() => setSite(null)} onSave={async (v) => { await save(SITES, (b) => withSites(b, [...sitesIn(b), v!])); setSite(null); }} />
              : <Teach label="Tell Noa something new" placeholder="A rule, a fact, or a link to a website it should read" saved="" onSave={taught} onSite={(link, useFor) => setSite({ name: '', link, useFor })} />}
            <p className="ag-quiet" role="status">{said}{undo && <> <button type="button" className="c-link-btn" onClick={() => void takeBack()}>Undo</button></>}</p>

            {!!waiting.length && <Group title="Suggested by staff, not used yet">{waiting.map((w) => (
              <li key={w}><div className="ag-item-text"><span>{w.replace(BY, '')}</span>{BY.test(w) && <span className="ag-quiet">From {BY.exec(w)![1]}</span>}</div><span className="ag-pair">
                <button type="button" className="c-link-btn" onClick={() => quick(save(GUIDE, (b) => withRules(withoutWaiting(b, w), [...rulesIn(b), { text: w.replace(BY, ''), where: 'both' }])))}>Use it</button>
                <button type="button" className="c-link-btn" onClick={() => quick(save(GUIDE, (b) => withoutWaiting(b, w)))}>Remove</button></span></li>
            ))}</Group>}

            <Group title="Facts" empty="None yet, so Noa leaves questions like opening hours or deposits to a consultant.">{facts.map((f, i) => row(`f${i}`, <><strong>{f.title}</strong><span>{f.text}</span></>,
              <FactForm value={f} onCancel={cancel} onSave={(v) => save(FACTS, (b) => withFacts(b, swap(factsIn(b), i, v)))} />, f.title))}</Group>

            <Group title="Rules" empty="None yet.">{rules.map((x, i) => row(`r${i}`, <><span>{x.text}</span>{x.where !== 'both' && <span className="ag-quiet">{WHERE[x.where]}</span>}</>,
              <RuleForm value={x} onCancel={cancel} onSave={(v) => save(GUIDE, (b) => withRules(b, swap(rulesIn(b), i, v)))} />, `rule ${i + 1}`))}</Group>

            <Group title="Websites it reads" empty="None yet.">{sites.map((x, i) => row(`s${i}`, <><a href={x.link} target="_blank" rel="noreferrer">{x.name}</a><span>{x.useFor}</span></>,
              <SiteForm value={x} old onCancel={cancel} onSave={(v) => save(SITES, (b) => withSites(b, swap(sitesIn(b), i, v)))} />, x.name))}</Group>

            <Group title="How it writes">{TONE.map(([where, label]) => row(`t${where}`, <><strong>{label}</strong><span>{toneIn(guide, where) || 'Nothing set.'}</span></>,
              <ToneForm label={label} value={toneIn(guide, where)} onCancel={cancel} onSave={(v) => save(GUIDE, (b) => withTone(b, where, v))} />, `how it writes ${label.toLowerCase()}`))}</Group>
          </>}
          <button type="button" className="c-link-btn ag-advanced" onClick={onAdvanced}>Advanced: system prompts and other pages</button>
        </section>
      </div>
    </>
  );
}

function Group({ title, empty, children }: { title: string; empty?: string; children: ReactNode[] }) {
  return <div className="ag-group"><h3>{title}</h3>{children.length ? <ul>{children}</ul> : <p className="ag-quiet">{empty}</p>}</div>;
}

/** Save, Cancel and Remove under any item being changed. */
function Actions({ ok, label = 'Save', onSave, onCancel, onRemove }: { ok: boolean; label?: string; onSave: () => Promise<void>; onCancel: () => void; onRemove?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work(); } catch (e) { setError((e as Error).message); setBusy(false); } };
  return (<>
    {error && <div className="c-error" role="alert">{error}</div>}
    <div className="ag-row">
      <button type="button" className="c-btn c-btn-primary" disabled={busy || !ok} onClick={() => void run(onSave)}>{busy ? 'Saving…' : label}</button>
      <button type="button" className="c-btn" disabled={busy} onClick={onCancel}>Cancel</button>
      {onRemove && <button type="button" className="c-link-btn" disabled={busy} onClick={() => void run(onRemove)}>Remove</button>}
    </div>
  </>);
}
type FormOf<T> = { value: T; onSave: (v: T | null) => Promise<void>; onCancel: () => void };

function FactForm({ value, onSave, onCancel }: FormOf<Fact>) {
  const [v, set] = useState(value);
  return (
    <div className="ag-form">
      <label className="ag-field"><span className="ag-label">Fact</span><input className="c-input" maxLength={120} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></label>
      <label className="ag-field"><span className="ag-label">What Noa may say</span><textarea className="c-input ag-text" rows={4} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} /></label>
      <Actions ok={!!v.title.trim() && !!v.text.trim()} onSave={() => onSave(v)} onCancel={onCancel} onRemove={() => onSave(null)} />
    </div>
  );
}
function RuleForm({ value, onSave, onCancel }: FormOf<Rule>) {
  const [v, set] = useState(value);
  return (
    <div className="ag-form">
      <label className="ag-field"><span className="ag-label">Rule</span><textarea className="c-input ag-text" rows={3} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} /></label>
      <WhereSelect value={v.where} onChange={(where) => set({ ...v, where })} />
      <Actions ok={!!v.text.trim()} onSave={() => onSave(v)} onCancel={onCancel} onRemove={() => onSave(null)} />
    </div>
  );
}
function ToneForm({ label, value, onSave, onCancel }: { label: string; value: string; onSave: (v: string) => Promise<void>; onCancel: () => void }) {
  const [v, set] = useState(value);
  return (
    <div className="ag-form">
      <label className="ag-field"><span className="ag-label">{label}</span><textarea className="c-input ag-text" rows={6} value={v} onChange={(e) => set(e.target.value)} /></label>
      <Actions ok onSave={() => onSave(v)} onCancel={onCancel} />
    </div>
  );
}
/** A website is read before it is saved: many official sites turn programs away. */
function SiteForm({ value, old, onSave, onCancel }: FormOf<Site> & { old?: boolean }) {
  const [v, set] = useState(value);
  async function check() {
    if (!old || v.link !== value.link) {
      const d = await api<{ why?: string }>('agents/noa/source', 'POST', { link: v.link.trim(), question: v.useFor });
      if (d.why) throw new Error(`${d.why} Noa cannot use it. You can save what the page says as a fact instead.`);
    }
    await onSave(v);
  }
  return (
    <div className="ag-form">
      <label className="ag-field"><span className="ag-label">Website link</span><input className="c-input" type="url" value={v.link} onChange={(e) => set({ ...v, link: e.target.value })} /></label>
      <label className="ag-field"><span className="ag-label">Name</span><input className="c-input" maxLength={80} placeholder="Maldives Immigration" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></label>
      <label className="ag-field"><span className="ag-label">What should Noa use it for?</span><textarea className="c-input ag-text" rows={2} maxLength={300} placeholder="Maldives entry rules for Australian passports" value={v.useFor} onChange={(e) => set({ ...v, useFor: e.target.value })} /></label>
      <Actions label="Check and save" ok={!!v.link.trim() && !!v.name.trim() && !!v.useFor.trim()} onSave={check} onCancel={onCancel} onRemove={old ? () => onSave(null) : undefined} />
    </div>
  );
}
