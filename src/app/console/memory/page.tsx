'use client';

/**
 * /console/memory — what staff have taught the AI, one plain text page per topic.
 * Rules under "## Rules" are used; lines under "## Waiting for approval" are not
 * until someone moves them up. Every save is kept as a version.
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';

type Score = { judged: number; accepted: number; changed: number; refused: number; rightPct: number | null };
type Topic = { topic: string; rules: number; waiting: number; decisions: number; score: Score };
type Decision = { about: string; outcome: string; reason: string | null; by: string; at: string };
type Page = { topic: string; body: string; version: number; savedBy?: string; savedAt?: string; rules: string[]; waiting: string[]; score: Score; last30Days: Score; decisions: Decision[] };

const title = (t: string) => t[0].toUpperCase() + t.slice(1).replace(/-/g, ' ');
const OUTCOME: Record<string, string> = { accepted: 'Kept the suggestion', changed: 'Changed it', refused: 'Said no', unsure: 'Not sure', added: 'Found it themselves' };
const day = (v?: string) => (v ? new Date(v).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' }) : '');

async function call(path: string, init?: RequestInit) {
  const r = await fetch(`/api/admin/memory${path}`, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || d.message || 'Something went wrong. Try again.');
  return d;
}

export default function MemoryPage() {
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const open = useCallback(async (topic: string) => {
    setError(''); setDone('');
    try {
      const p: Page = await call(`/${topic}`);
      setPage(p); setText(p.body);
      window.history.replaceState(null, '', `${window.location.pathname}?topic=${topic}`);
    } catch (e) { setError((e as Error).message); }
  }, []);
  const load = useCallback(() => call('').then((d) => { setTopics(d.topics); return d.topics as Topic[]; }), []);
  useEffect(() => {
    load().then((t) => {
      const asked = new URLSearchParams(window.location.search).get('topic');
      const first = t.find((x) => x.topic === asked) || t[0];
      if (first) void open(first.topic);
    }).catch((e) => { setTopics([]); setError(e.message); });
  }, [load, open]);

  const save = async () => {
    if (!page) return;
    setBusy(true); setError(''); setDone('');
    try {
      await call(`/${page.topic}`, { method: 'PUT', body: JSON.stringify({ body: text, version: page.version }) });
      await open(page.topic); void load(); setDone('Saved. New suggestions use these rules.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">FirstClass Memory</h1>
          <p className="c-page-sub" style={{ maxWidth: 720 }}>
            What staff have taught the AI. It follows the lines under Rules. Lines under Waiting for approval are not used until you move them up to Rules, or delete them.
          </p>
        </div>
      </div>
      {error && <div className="c-error" role="alert">{error}</div>}
      {topics === null ? <div className="c-loading"><Loader2 size={14} className="animate-spin" /> Loading…</div> : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {topics.map((t) => (
            <button key={t.topic} className={`c-btn${page?.topic === t.topic ? ' c-btn-primary' : ''}`} onClick={() => open(t.topic)}>
              {title(t.topic)}{t.waiting ? ` (${t.waiting} waiting)` : ''}
            </button>
          ))}
        </div>
      )}
      {page && (
        <>
          <div className="c-card" style={{ padding: 14, marginBottom: 14 }}>
            <label htmlFor="memory-text" style={{ fontWeight: 600, display: 'block', marginBottom: 8 }}>{title(page.topic)}</label>
            <textarea id="memory-text" className="c-input" style={{ width: '100%', minHeight: 300, lineHeight: 1.6, height: 'auto' }} value={text} onChange={(e) => { setText(e.target.value); setDone(''); }} />
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
              <button className="c-btn c-btn-primary" disabled={busy || text === page.body} onClick={save}><Save size={13} /> Save</button>
              <span className="c-page-sub" role="status">{done || (page.savedAt ? `Last saved ${day(page.savedAt)}${page.savedBy?.includes('@') ? ` by ${page.savedBy.split('@')[0]}` : ''}` : '')}</span>
            </div>
          </div>
          <div className="c-card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 600 }}>
              {page.score.judged ? `Staff kept ${page.score.accepted} of ${page.score.judged} suggestions (${page.score.rightPct}%)` : 'No decisions yet'}
            </div>
            {page.last30Days.judged > 0 && <div className="c-page-sub">Last 30 days: {page.last30Days.accepted} of {page.last30Days.judged} ({page.last30Days.rightPct}%)</div>}
            <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
              {page.decisions.map((d, i) => (
                <div key={i} style={{ borderTop: '1px solid var(--c-line)', paddingTop: 8, fontSize: 13.5, overflowWrap: 'anywhere' }}>
                  <div>{d.about}</div>
                  <div className="c-page-sub">{OUTCOME[d.outcome] || d.outcome}{d.reason ? `: ${d.reason}` : ''} · {d.by.split('@')[0]}, {day(d.at)}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}
