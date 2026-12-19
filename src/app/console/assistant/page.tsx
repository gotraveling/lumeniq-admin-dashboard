'use client';

/** /console/assistant — who may use Muli, and what each person can look up. */
import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

type Person = { email: string; name: string | null; areas: Record<string, string>; markup: boolean; active: boolean; updatedAt?: string; updatedBy?: string | null };
const AREAS = [{ key: 'hotels', label: 'Hotels' }, { key: 'flights', label: 'Flights' }];
const ADDRESS = 'https://staff-mcp-91901273027.australia-southeast1.run.app/mcp';

async function call(path: string, init?: RequestInit) {
  const r = await fetch(`/api/admin/assistant-access${path}`, { cache: 'no-store', ...init });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || data.message || 'Something went wrong. Try again.');
  return data;
}

export default function AssistantAccessPage() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');

  const load = useCallback(() => call('').then((d) => setPeople(d.people), (e) => setError(e.message)), []);
  useEffect(() => { void load(); }, [load]);

  const save = async (p: Person, message: string, signOut = false) => {
    setBusy(p.email); setError(''); setDone('');
    try {
      const saved: Person = await call(`/${encodeURIComponent(p.email)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: p.name, areas: p.areas, markup: p.markup, active: p.active, signOut }),
      });
      setPeople((list) => [...(list || []).filter((x) => x.email !== saved.email), saved].sort((a, b) => Number(b.active) - Number(a.active) || a.email.localeCompare(b.email)));
      setDone(message);
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(null); }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const address = email.trim().toLowerCase();
    if (people?.some((p) => p.email === address)) { setError(`${address} is already on the list.`); return; }
    if (await save({ email: address, name: name.trim() || null, areas: {}, markup: false, active: true }, `${address} added. Tick what they can look up.`)) { setEmail(''); setName(''); }
  };

  const toggleArea = (p: Person, key: string) => {
    const areas = { ...p.areas };
    if (areas[key]) delete areas[key]; else areas[key] = 'look';
    void save({ ...p, areas }, `Saved for ${p.email}.`);
  };

  return (
    <div style={{ minWidth: 0 }}>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Muli access</h1>
          <p className="c-page-sub">Who can use the assistant, and what they can look up. It can’t change anything yet. Changes work within a minute. When someone leaves, turn them off here as well as closing their console login.</p>
        </div>
      </div>

      {error && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      <div role="status" style={{ minHeight: 20, fontSize: 13, color: 'var(--c-success)' }}>{done}</div>

      <div className="c-card" style={{ overflowX: 'auto' }}>
        <table className="c-table">
          <thead>
            <tr><th>Person</th>{AREAS.map((a) => <th key={a.key}>{a.label}</th>)}<th>Markup</th><th>Access</th><th>Last changed</th><th><span className="sr-only">Sign out</span></th></tr>
          </thead>
          <tbody>
            {!people && !error && <tr><td colSpan={7}><Loader2 size={14} className="animate-spin" style={{ display: 'inline' }} /> Loading…</td></tr>}
            {people?.length === 0 && <tr><td colSpan={7}>Nobody has access yet. Add someone below.</td></tr>}
            {people?.map((p) => (
              <tr key={p.email} style={{ opacity: busy === p.email ? 0.6 : 1 }}>
                <td><strong>{p.name || p.email}</strong>{p.name && <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{p.email}</div>}</td>
                {AREAS.map((a) => (
                  <td key={a.key}><input type="checkbox" aria-label={`${a.label} for ${p.email}`} checked={!!p.areas[a.key]} disabled={!!busy || !p.active} onChange={() => toggleArea(p, a.key)} /></td>
                ))}
                <td><input type="checkbox" aria-label={`Markup for ${p.email}`} checked={p.markup} disabled={!!busy || !p.active} onChange={() => save({ ...p, markup: !p.markup }, `Saved for ${p.email}.`)} /></td>
                <td>
                  <button type="button" className="c-btn" style={{ whiteSpace: 'nowrap' }} disabled={!!busy} onClick={() => save({ ...p, active: !p.active }, p.active ? `${p.email} turned off and signed out.` : `${p.email} turned on. They need to connect again.`)}>
                    {p.active ? 'Turn off' : 'Turn on'}
                  </button>
                </td>
                <td style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}{p.updatedBy ? ` by ${p.updatedBy}` : ''}</td>
                <td>{p.active && <button type="button" className="c-link-btn" style={{ whiteSpace: 'nowrap' }} disabled={!!busy} onClick={() => save(p, `${p.email} signed out of every app.`, true)}>Sign out everywhere</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="c-card" onSubmit={add} style={{ marginTop: 16, padding: 16, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <label style={{ flex: '1 1 220px' }}><span className="c-label">Their console login email</span><input className="c-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label style={{ flex: '1 1 160px' }}><span className="c-label">Name</span><input className="c-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" className="c-btn c-btn-primary" disabled={!!busy || !people}>Add person</button>
      </form>

      <div className="c-card" style={{ marginTop: 16, padding: 16 }}>
        <h2 className="c-card-title" style={{ marginBottom: 8 }}>How they connect</h2>
        <p>In Claude, add a custom connector with this address, then sign in with the console login and press Allow. They sign in again every 30 days.</p>
        <p style={{ marginTop: 8, overflowWrap: 'anywhere' }}><code className="c-mono">{ADDRESS}</code></p>
      </div>
    </div>
  );
}
