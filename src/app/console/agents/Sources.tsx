'use client';

/** Websites Noa may read. The page is kept as text ("## name", "Use for:", "Link:"), like every other page. */
import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Post } from './Teach';

export type Source = { name: string; useFor: string; link: string };
const line = (v: string) => v.replace(/\s+/g, ' ');
const WAITING = /^## Waiting for approval\s*$/im;

export function sourcesIn(body: string): Source[] {
  const end = body.search(WAITING);
  return (end < 0 ? body : body.slice(0, end)).split(/^## ?/m).slice(1).map((part) => {
    const [name, ...rest] = part.split('\n');
    const of = (k: string) => (rest.find((l) => l.toLowerCase().startsWith(`${k}:`)) || '').slice(k.length + 1).replace(/^ /, '');
    return { name, useFor: of('use for'), link: of('link') };
  });
}
export function withSources(body: string, list: Source[]): string {
  const end = body.search(WAITING);
  const top = body.split(/^## ?/m)[0].trimEnd() || '# Websites Noa may read';
  const parts = list.map((s) => `## ${line(s.name)}\nUse for: ${line(s.useFor)}\nLink: ${line(s.link).trim()}`);
  return `${[top, ...parts, end < 0 ? '## Waiting for approval' : body.slice(end).trimEnd()].join('\n\n')}\n`;
}

type Found = { busy?: boolean; text?: string; link?: string; error?: string };

export function Sources({ body, onChange, post }: { body: string; onChange: (v: string) => void; post: Post }) {
  const list = sourcesIn(body);
  const [ask, setAsk] = useState<Record<number, string>>({});
  const [found, setFound] = useState<Record<number, Found | undefined>>({});
  const set = (i: number, part: Partial<Source>) => { onChange(withSources(body, list.map((s, n) => (n === i ? { ...s, ...part } : s)))); if (part.link !== undefined) setFound((f) => ({ ...f, [i]: undefined })); };

  async function test(i: number, s: Source) {
    setFound((f) => ({ ...f, [i]: { busy: true } }));
    let r: Found;
    try {
      const d = await post<{ text?: string; link?: string; why?: string }>('agents/noa/source', 'POST', { link: s.link.trim(), question: ask[i]?.trim() || s.useFor });
      r = d.why ? { error: d.why } : { text: d.text || '', link: d.link };
    } catch (e) { r = { error: (e as Error).message }; }
    setFound((f) => ({ ...f, [i]: r }));
  }
  return (
    <div className="ag-sources">
      {list.map((s, i) => {
        const f = found[i];
        return (
          <fieldset key={i} className="ag-source">
            <legend className="sr-only">{s.name || 'New website'}</legend>
            <label>Name<input className="c-input" value={s.name} maxLength={80} placeholder="Japan embassy" onChange={(e) => set(i, { name: e.target.value })} /></label>
            <label>Link<input className="c-input" type="url" inputMode="url" value={s.link} placeholder="https://" onChange={(e) => set(i, { link: e.target.value })} /></label>
            <label className="is-wide">What should Noa use it for?<input className="c-input" value={s.useFor} maxLength={300} placeholder="Visas and entry rules for Japan, for Australian passports" onChange={(e) => set(i, { useFor: e.target.value })} /></label>
            <label className="is-wide">Try a question<input className="c-input" value={ask[i] || ''} maxLength={200} placeholder="Do Australians need a visa for two weeks?" onChange={(e) => setAsk((a) => ({ ...a, [i]: e.target.value }))} /></label>
            <div className="ag-row is-wide" style={{ margin: 0 }}>
              <button type="button" className="c-btn" disabled={f?.busy || !s.link.trim() || !(ask[i]?.trim() || s.useFor.trim())} onClick={() => void test(i, s)}>{f?.busy ? 'Reading\u2026' : 'Test'}</button>
              <button type="button" className="c-link-btn" onClick={() => { onChange(withSources(body, list.filter((_, n) => n !== i))); setFound({}); setAsk({}); }}>Remove</button>
            </div>
            <div className="is-wide" aria-live="polite">
              {f?.error && <div className="c-error">{f.error} Noa cannot use this one.</div>}
              {f?.text !== undefined && (f.text ? <><p className="ag-quiet" style={{ margin: 0 }}>Noa can read it. What it found for that question:</p><p className="ag-reply ag-found">{f.text.slice(0, 1500)}</p></> : <p className="ag-quiet" style={{ margin: 0 }}>Noa can read it, but found nothing for that question. Link to the exact page if you can.</p>)}
            </div>
          </fieldset>
        );
      })}
      {!list.length && <p className="ag-quiet" style={{ margin: 0 }}>No websites yet.</p>}
      <div><button type="button" className="c-btn" disabled={list.length >= 30 || list.some((s) => !s.name.trim() || !s.link.trim())} onClick={() => onChange(withSources(body, [...list, { name: '', useFor: '', link: '' }]))}><Plus size={13} /> Add a website</button></div>
    </div>
  );
}
