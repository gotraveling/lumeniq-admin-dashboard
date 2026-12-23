import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, requireContentEditor } from '@/lib/apiAuth';

/**
 * Destination places proxy (Collections -> Places). Forwards to
 * /api/collections/:id/places... on the hotel-api with the admin key added
 * server-side, so the key never reaches the browser.
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const ADMIN_KEY = process.env.COLLECTIONS_ADMIN_KEY || '';

export async function forwardPlaces(request: NextRequest, path: string, method: string) {
  const auth = method === 'GET' ? await requireConsoleUser(request) : await requireContentEditor(request);
  if ('response' in auth) return auth.response;
  try {
    const body = method === 'GET' || method === 'DELETE' ? undefined : await request.text();
    const res = await fetch(`${HOTEL_API_URL}/api/collections/${path}`, {
      method,
      headers: { 'x-admin-key': ADMIN_KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
      cache: 'no-store',
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  } catch (err) {
    console.error(`[admin/collections places ${method}] error:`, err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
