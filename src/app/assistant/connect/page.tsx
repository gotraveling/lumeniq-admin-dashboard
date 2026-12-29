'use client';

/** An app (Claude) is asking to use FirstClass Tools as the signed-in person. They allow it here. */
import { useCallback, useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { Loader2 } from 'lucide-react';
import { auth } from '@/lib/firebase';

type Info = { app: string; email: string; areas: string[]; edit?: string[]; markup: boolean };
const AREA: Record<string, string> = { hotels: 'Hotels and collections', flights: 'Flight rules and past fares', crm: 'Odoo enquiries, with client names' };
const signInPath = () => `/auth/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;

export default function ConnectPage() {
  const [user, loading] = useAuthState(auth);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const ask = useCallback(async (allow: boolean) => {
    const token = await auth.currentUser?.getIdToken();
    const r = await fetch('/api/assistant/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ request: new URLSearchParams(window.location.search).get('request'), allow }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || 'Could not connect just now. Try again.');
    return data;
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) { window.location.replace(signInPath()); return; }
    setError('');
    ask(false).then(setInfo, (e) => setError(e.message));
  }, [loading, user, ask]);

  const allow = async () => {
    setBusy(true); setError('');
    try { window.location.assign((await ask(true)).redirect); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const switchLogin = async () => { const to = signInPath(); await auth.signOut(); window.location.replace(to); };

  return (
    <div className="console-shell" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', placeItems: 'center', minHeight: '100dvh', padding: 16 }}>
      <main className="c-card" style={{ width: '100%', maxWidth: 420, padding: 24 }}>
        <h1 className="c-page-title" style={{ marginBottom: 12 }}>Connect FirstClass Tools</h1>
        {!info && !error && <p role="status"><Loader2 size={14} className="animate-spin" style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />Checking sign-in…</p>}
        {info && (
          <>
            <p style={{ marginBottom: 12 }}>Let <strong>{info.app}</strong> use FirstClass Tools as {info.email}?</p>
            <p className="c-label">It can use</p>
            <ul style={{ margin: '4px 0 12px', paddingLeft: 18, listStyle: 'disc' }}>
              {info.areas.map((a) => <li key={a}>{AREA[a] || a}{info.edit?.includes(a) ? ': look up and change' : ''}</li>)}
              {info.markup && <li>Markup</li>}
            </ul>
            <p className="c-page-sub" style={{ marginBottom: 16 }}>{info.edit?.length ? 'It shows you each change and saves after you say yes. It can’t book or delete.' : 'It can’t change anything or book.'}{info.areas.includes('crm') ? '' : ' It can’t see client names.'} What it finds goes to the app you are connecting.</p>
            {info.areas.includes('crm') && <p className="c-page-sub" style={{ marginBottom: 16 }}>For Odoo, add your own key once: <a className="c-link" href="/assistant/keys" target="_blank" rel="noreferrer">Connect Odoo</a>.</p>}
            <button type="button" className="c-btn c-btn-primary" style={{ width: '100%', justifyContent: 'center', minHeight: 44 }} onClick={allow} disabled={busy}>
              {busy ? 'Connecting…' : 'Allow'}
            </button>
            <p className="c-page-sub" style={{ marginTop: 12 }}>Didn’t ask for this? Close this page.</p>
          </>
        )}
        {error && <div className="c-error" role="alert">{error}</div>}
        {user && (info || error) && <button type="button" className="c-link-btn" style={{ marginTop: 12 }} onClick={switchLogin}>Use a different login</button>}
      </main>
    </div>
  );
}
