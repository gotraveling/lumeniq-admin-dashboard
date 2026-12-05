import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

/**
 * Every review for one hotel, any source and status (console Reviews page).
 * hotel-api GET /api/reviews/hotel/:id returns the admin view only with the
 * admin key, which stays server-side here.
 *
 * GET /api/admin/reviews/hotel/:hotelId?source=&status=&limit=&offset=
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const ADMIN_KEY = process.env.COLLECTIONS_ADMIN_KEY || '';

export async function GET(request: NextRequest, { params }: { params: Promise<{ hotelId: string }> }) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const { hotelId } = await params;
  if (!/^\d+$/.test(hotelId)) return NextResponse.json({ error: 'bad hotelId' }, { status: 400 });
  const qs = request.nextUrl.searchParams.toString();
  try {
    const res = await fetch(`${HOTEL_API_URL}/api/reviews/hotel/${hotelId}${qs ? `?${qs}` : ''}`, {
      cache: 'no-store',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  } catch (err) {
    console.error('[admin/reviews/hotel GET] error:', err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
