import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, actorEmail } from '@/lib/apiAuth';

/**
 * FirstClass Memory (hotel-api /api/memory): the rules staff wrote and the
 * decisions they made, by topic. Who is asking comes from the verified login,
 * never from the browser; hotel-api decides who may approve rules.
 *
 * GET  /api/admin/memory              topics
 * GET  /api/admin/memory/:topic       one page, its score and latest decisions
 * GET  /api/admin/memory/:topic/versions   its last 30 saves
 * PUT  /api/admin/memory/:topic       { body, version }
 * POST /api/admin/memory/:topic       { text } add one rule
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const ADMIN_KEY = process.env.COLLECTIONS_ADMIN_KEY || '';
type Ctx = { params: Promise<{ path?: string[] }> };

async function forward(request: NextRequest, { params }: Ctx) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const [topic, ...rest] = (await params).path || [];
  const versions = rest.length === 1 && rest[0] === 'versions' && request.method === 'GET';
  if ((rest.length && !versions) || (topic && !/^[a-z0-9-]{2,60}$/.test(topic)) || (!topic && request.method !== 'GET')) return NextResponse.json({ error: 'not found' }, { status: 404 });
  try {
    const by = actorEmail(auth.user);
    const sent = request.method === 'GET' ? null : await request.json();
    const res = await fetch(`${HOTEL_API_URL}/api/memory${topic ? `/${topic}` : ''}${versions ? '/versions' : request.method === 'POST' ? '/remember' : ''}`, {
      method: request.method, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': ADMIN_KEY },
      ...(sent ? { body: JSON.stringify({ ...sent, by }) } : {}),
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  } catch (err) {
    console.error('[admin/memory] error:', err);
    return NextResponse.json({ error: 'Could not reach the server. Try again.' }, { status: 500 });
  }
}
export { forward as GET, forward as PUT, forward as POST };
