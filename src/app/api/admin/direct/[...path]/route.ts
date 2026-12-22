import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';

/**
 * Proxy for our own suppliers (Go Travel): /api/admin/direct/<path> →
 * hotel-api /api/direct/<path>. The data holds net prices, so only console
 * admins get through, and the hotel-api admin key is added here on the server.
 * Photo uploads pass through as raw bytes.
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

type Ctx = { params: Promise<{ path: string[] }> };

async function pass(request: NextRequest, ctx: Ctx) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const { path } = await ctx.params;
  // Path segments only: no dots, so nothing can climb out of /api/direct.
  if (!path.length || path.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) {
    return NextResponse.json({ success: false, error: 'bad path' }, { status: 400 });
  }
  const url = `${HOTEL_API_URL}/api/direct/${path.join('/')}${request.nextUrl.search}`;
  const method = request.method;
  const contentType = request.headers.get('content-type') || '';
  const headers: Record<string, string> = { 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' };
  let body: BodyInit | undefined;
  if (!['GET', 'HEAD'].includes(method)) {
    if (contentType.startsWith('image/')) {
      body = await request.arrayBuffer();
      headers['Content-Type'] = contentType;
    } else {
      const text = await request.text();
      if (text) { body = text; headers['Content-Type'] = 'application/json'; }
    }
  }
  try {
    const res = await fetch(url, { method, headers, body, cache: 'no-store' });
    const data = await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` }));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    console.error('[admin/direct] error:', err);
    return NextResponse.json({ success: false, error: 'Could not reach the hotel service. Try again.' }, { status: 502 });
  }
}

export const GET = pass;
export const POST = pass;
export const PUT = pass;
export const PATCH = pass;
export const DELETE = pass;
