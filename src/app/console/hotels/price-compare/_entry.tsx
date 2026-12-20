'use client';

import { useState } from 'react';
import { EMPTY_FORM, formProblem, saveEntries, toEntry, type Form, type Row } from '@/lib/priceCompare';
import Fields from './_fields';

/** One price typed in by hand. The link is kept from last time; a price never is. */
export default function EntryForm({ row, competitor, onSaved, onClose }: { row: Row; competitor: string; onSaved: () => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState<Form>({ ...EMPTY_FORM, currency: 'AUD', basis: 'per_room', link: row.theirs?.link || '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = formProblem(f);
    if (problem) { setErr(problem); return; }
    setBusy(true); setErr('');
    try { await saveEntries([toEntry(f, row, competitor, 'manual')]); await onSaved(); } catch (x) { setErr(x instanceof Error ? x.message : 'Could not save. Try again.'); setBusy(false); }
  }
  return (
    <form className="c-settings pc-form" onSubmit={save}>
      <span className="c-field-help">Only what you read on {competitor} yourself. Leave empty what it does not say.</span>
      <Fields f={f} onChange={setF} />
      {err && <div className="c-error" role="alert">{err}</div>}
      <div className="pc-actions">
        <button type="submit" className="c-btn c-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="c-btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
