import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';
import { accessFetch } from '@/lib/assistantAccess';
import { sealKey } from '@/lib/assistantKeys';

/** The signed-in person's own Odoo key for the assistant. The key is never sent back. */
const ODOO_URL = process.env.ODOO_URL || 'https://crm.firstclass.com.au';
const ODOO_DB = process.env.ODOO_DB || 'v18_production_19_05_2025';
const PATH = '/connections/odoo';

const say = (message: string, status: number) => NextResponse.json({ message }, { status });

async function odooAccepts(login: string, key: string): Promise<boolean> {
  const r = await fetch(`${ODOO_URL}/jsonrpc`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ jsonrpc: '2.0', method: 'call', id: 1, params: { service: 'common', method: 'authenticate', args: [ODOO_DB, login, key, {}] } }),
  });
  if (!r.ok) throw new Error(`Odoo HTTP ${r.status}`);
  const j = await r.json();
  if (j.error && !/AccessDenied/.test(j.error.data?.name || '')) throw new Error(`Odoo ${j.error.data?.name || 'error'}`);
  return typeof j.result === 'number' && j.result > 0;
}

async function handle(req: NextRequest, act: (email: string) => Promise<NextResponse>) {
  const auth = await requireConsoleUser(req);
  if ('response' in auth) return auth.response;
  const email = auth.user.email?.trim().toLowerCase();
  if (!email) return say('This login has no email address.', 403);
  try {
    const r = await accessFetch(email);
    if (!r.ok && r.status !== 404) throw new Error(`access HTTP ${r.status}`);
    const access = r.ok ? await r.json() : null;
    if (!access?.active || !access.areas?.crm) return say(`${email} does not have Odoo turned on yet. Ask an admin to turn it on.`, 403);
    return await act(email);
  } catch (e) {
    console.error('[assistant/keys]', (e as Error).message);
    return say('Could not do that just now. Try again.', 502);
  }
}

export const GET = (req: NextRequest) => handle(req, async (email) => {
  const r = await accessFetch(email, {}, PATH);
  if (!r.ok && r.status !== 404) throw new Error(`key HTTP ${r.status}`);
  const c = r.ok ? await r.json() : null;
  return NextResponse.json({ email, odoo: c ? { login: c.login, updatedAt: c.updatedAt } : null });
});

export const PUT = (req: NextRequest) => handle(req, async (email) => {
  const body = await req.json().catch(() => ({}));
  const login = String(body?.login || '').trim();
  const key = String(body?.key || '').trim();
  if (!login || login.length > 200) return say('Enter your Odoo login email.', 400);
  // Odoo keys are 40 letters and numbers. Anything else is likely a password, which we never keep.
  if (!/^[0-9a-f]{40}$/.test(key)) return say('That isn’t an Odoo API key. It has 40 letters and numbers. Don’t use your password.', 400);
  if (!(await odooAccepts(login, key))) return say('Odoo didn’t accept that login and key. Check both and try again.', 400);
  const r = await accessFetch(email, { method: 'PUT', body: { login, sealed: sealKey(key, email, 'odoo') } }, PATH);
  if (!r.ok) throw new Error(`save HTTP ${r.status}`);
  return NextResponse.json({ email, odoo: await r.json() });
});

export const DELETE = (req: NextRequest) => handle(req, async (email) => {
  const r = await accessFetch(email, { method: 'DELETE' }, PATH);
  if (!r.ok) throw new Error(`remove HTTP ${r.status}`);
  return NextResponse.json({ email, odoo: null });
});
