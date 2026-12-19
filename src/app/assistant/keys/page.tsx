'use client';

/** Each person adds their own Odoo key here once, so the assistant sees only what they may see. */
import { useCallback, useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { Loader2 } from 'lucide-react';
import { auth } from '@/lib/firebase';

type Info = { email: string; odoo: { login: string; updatedAt: string } | null };

export default function KeysPage() {
  const [user, loading] = useAuthState(auth);
  const [info, setInfo] = useState<Info | null>(null);
  const [login, setLogin] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (method: string, body?: unknown): Promise<Info> => {
    const token = await auth.currentUser?.getIdToken();
    const r = await fetch('/api/assistant/keys', {
      method, cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || 'Something went wrong. Try again.');
    return data;
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) { window.location.replace(`/auth/login?next=${encodeURIComponent(window.location.pathname)}`); return; }
    call('GET').then((d) => { setInfo(d); setLogin(d.odoo?.login || d.email); }, (e) => setError(e.message));
  }, [loading, user, call]);

  const run = async (method: string, message: string, body?: unknown) => {
    setBusy(true); setError(''); setDone('');
    try { setInfo(await call(method, body)); setKey(''); setDone(message); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="console-shell" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', placeItems: 'center', minHeight: '100dvh', padding: 16 }}>
      <main className="c-card" style={{ width: '100%', maxWidth: 460, padding: 24 }}>
        <h1 className="c-page-title" style={{ marginBottom: 12 }}>Connect Odoo</h1>
        {!info && !error && <p role="status"><Loader2 size={14} className="animate-spin" style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />Loading…</p>}
        {info && (
          <>
            <p style={{ marginBottom: 12 }}>{info.odoo ? <>Connected as <strong>{info.odoo.login}</strong>.</> : 'Add your own Odoo key once. The assistant then sees what you can see in Odoo.'}</p>
            <ol style={{ margin: '0 0 16px', paddingLeft: 18, listStyle: 'decimal', lineHeight: 1.7 }}>
              <li>Open <a className="c-link" href="https://crm.firstclass.com.au/odoo" target="_blank" rel="noreferrer">Odoo</a>, click your name at the top right, then My Profile or Preferences.</li>
              <li>Open Account Security and click New API Key.</li>
              <li>Name it Assistant, choose how long it lasts, and copy the key.</li>
              <li>Paste it here.</li>
            </ol>
            <form onSubmit={(e) => { e.preventDefault(); void run('PUT', 'Odoo is connected.', { login, key }); }} style={{ display: 'grid', gap: 12 }}>
              <label><span className="c-label">Odoo login email</span><input className="c-input" type="text" required autoComplete="off" value={login} onChange={(e) => setLogin(e.target.value)} /></label>
              <label><span className="c-label">{info.odoo ? 'New Odoo API key' : 'Odoo API key'}</span><input className="c-input" type="password" required autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
              <button type="submit" className="c-btn c-btn-primary" style={{ justifyContent: 'center', minHeight: 44 }} disabled={busy}>{busy ? 'Checking with Odoo…' : info.odoo ? 'Replace key' : 'Connect'}</button>
            </form>
            {info.odoo && <button type="button" className="c-link-btn" style={{ marginTop: 12 }} disabled={busy} onClick={() => run('DELETE', 'Odoo is disconnected. You can delete the key in Odoo too.')}>Disconnect Odoo</button>}
            <p className="c-page-sub" style={{ marginTop: 12 }}>The key is stored encrypted and never shown again. Signed in as {info.email}.</p>
          </>
        )}
        <div role="status" style={{ marginTop: 12, color: 'var(--c-success)' }}>{done}</div>
        {error && <div className="c-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        {user && (info || error) && <button type="button" className="c-link-btn" style={{ marginTop: 12 }} onClick={async () => { await auth.signOut(); window.location.replace(`/auth/login?next=${encodeURIComponent(window.location.pathname)}`); }}>Use a different login</button>}
      </main>
    </div>
  );
}
