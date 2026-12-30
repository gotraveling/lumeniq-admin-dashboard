import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

/** POST /api/admin/room-mappings/suggest { hotelId } — ask the AI again for one hotel's undecided rooms. */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

export async function POST(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const hotelId = Number((await request.json())?.hotelId);
    if (!Number.isInteger(hotelId)) return NextResponse.json({ error: 'hotelId required' }, { status: 400 });
    const res = await fetch(`${HOTEL_API_URL}/api/room-mappings/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
      body: JSON.stringify({ hotelId }),
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  } catch (err) {
    console.error('[admin/room-mappings/suggest] error:', err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
