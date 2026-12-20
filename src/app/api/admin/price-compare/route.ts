import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';
import { engine } from './engine';

// Price compare (/console/hotels/price-compare), admins only.
// GET  ?collection&competitor  our website card prices beside the competitor prices staff entered
// POST { entries }             save prices somebody read; who saved them comes from the signed-in session
export async function GET(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const p = request.nextUrl.searchParams;
  return engine(`?${new URLSearchParams({ collection: p.get('collection') || '', competitor: p.get('competitor') || '' })}`);
}

export async function POST(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.entries)) return NextResponse.json({ success: false, error: 'Nothing to save' }, { status: 400 });
  return engine('/entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Consultant-Email': auth.user.email || auth.user.uid },
    body: JSON.stringify({ entries: body.entries }),
  });
}
