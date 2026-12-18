import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

// Same-origin, read-only proxy to the flight engine's fare insights
// (flight-engine-api src/routes/insights.js). The engine key stays server-side.
const ENGINE = process.env.FLIGHT_API_URL || 'https://flight-engine-api-91901273027.australia-southeast1.run.app';
const KEY = process.env.FLIGHT_API_KEY || '';
const ALLOWED = /^(|routes)$/;

type Ctx = { params: Promise<{ path?: string[] }> };
export async function GET(request: NextRequest, ctx: Ctx) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const sub = ((await ctx.params).path || []).join('/');
  if (!ALLOWED.test(sub)) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  try {
    const r = await fetch(`${ENGINE}/api/flights/insights${sub ? `/${sub}` : ''}${request.nextUrl.search}`, { headers: { 'x-api-key': KEY }, cache: 'no-store' });
    const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    return NextResponse.json(body, { status: r.status });
  } catch (e: any) {
    console.error('flight insights proxy error:', e?.message);
    return NextResponse.json({ error: 'ENGINE_UNREACHABLE', message: 'Could not reach the flight engine.' }, { status: 502 });
  }
}
