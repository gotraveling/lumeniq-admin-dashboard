import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, actorEmail } from '@/lib/apiAuth';

/**
 * Server-side proxy to the engine's membership levels + member discount rules
 * (/api/admin/members/*). Same pattern as /api/pricing/markup: the console
 * user is proven here and the engine key is injected server-side.
 *
 *   /api/members/levels         GET, POST
 *   /api/members/levels/:id     PUT
 *   /api/members/rules          GET (?hotelId=), POST
 *   /api/members/rules/:id      PUT, DELETE
 */
const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL
  || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';
const ALLOWED = /^(levels|rules)(\/\d+)?$/;

async function proxy(request: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const { path } = await ctx.params;
  const sub = (path || []).join('/');
  if (!ALLOWED.test(sub)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const qs = request.nextUrl.searchParams.toString();
  const url = `${BOOKING_API_URL}/api/admin/members/${sub}${qs ? `?${qs}` : ''}`;
  try {
    const hasBody = request.method === 'POST' || request.method === 'PUT';
    const r = await fetch(url, {
      method: request.method,
      headers: {
        'X-API-Key': API_KEY,
        'X-Admin-Key': API_KEY,
        'Content-Type': 'application/json',
        'X-Consultant-Email': actorEmail(auth.user),
      },
      body: hasBody ? await request.text() : undefined,
      cache: 'no-store',
    });
    return NextResponse.json(await r.json().catch(() => ({ error: `HTTP ${r.status}` })), { status: r.status });
  } catch (e: any) {
    console.error('[members proxy] error:', e?.message);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const DELETE = proxy;
