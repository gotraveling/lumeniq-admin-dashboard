import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin, requireConsoleUser, requireContentEditor } from '@/lib/apiAuth';

/**
 * hotel-api's editorial, visibility and old pricing endpoints, for pages that
 * used to call it straight from the browser. The login is checked here and the
 * admin key added on the server, so hotel-api can refuse anyone without it.
 * Visibility and pricing are read through here too; editorial reads are public.
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL || process.env.NEXT_PUBLIC_HOTEL_API_URL || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const AREAS = new Set(['editorial', 'visibility', 'pricing']);

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (!AREAS.has(path[0]) || path.some((p) => !/^[\w-]+$/.test(p))) {
    return NextResponse.json({ success: false, error: 'not found' }, { status: 404 });
  }
  // Reads: any console login. Editorial changes: an admin or a content editor.
  // Visibility and pricing changes: an admin only.
  const auth = req.method === 'GET' ? await requireConsoleUser(req)
    : path[0] === 'editorial' ? await requireContentEditor(req)
    : await requireConsoleAdmin(req);
  if ('response' in auth) return auth.response;
  try {
    const body = req.method === 'GET' ? '' : await req.text();
    const r = await fetch(`${HOTEL_API_URL}/api/${path.join('/')}${req.nextUrl.search}`, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
      body: body || undefined,
      cache: 'no-store',
    });
    const text = await r.text();
    return new NextResponse(text, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') || 'application/json' } });
  } catch (e) {
    console.error('[hotel-content]', (e as Error).message);
    return NextResponse.json({ success: false, error: req.method === 'GET' ? 'Could not load. Try again.' : 'Could not save. Try again.' }, { status: 502 });
  }
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const DELETE = forward;
