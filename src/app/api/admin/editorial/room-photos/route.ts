import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

/**
 * Photos staff put on a hotel's rooms, for components/RoomPhotos.tsx. Admins
 * only, checked here and not just in the menu. Passed on to hotel-api with the
 * admin key and who is signed in.
 *
 * GET  ?hotelId=1     every room with our photos and the supplier's
 * GET  ?lost=1        saved photos whose room the supplier no longer lists, all hotels
 * PUT  ?hotelId=1     { action, room?, urls?, id?, historyId? }, one change saved at once
 * POST ?hotelId=1     body = image bytes; stored, not on a room yet
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const ADMIN_ROLES = new Set(['super_admin', 'admin', 'firstclass_admin']);

async function pass(request: NextRequest, path: (hotelId: number) => string, init: (by: string) => RequestInit) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  if (!auth.user.admin && !ADMIN_ROLES.has(auth.user.role || '')) {
    return NextResponse.json({ success: false, error: 'Only an admin can change room photos.' }, { status: 403 });
  }
  const lost = request.nextUrl.searchParams.get('lost') === '1';
  const hotelId = Number(request.nextUrl.searchParams.get('hotelId'));
  if (!lost && (!Number.isInteger(hotelId) || hotelId <= 0)) {
    return NextResponse.json({ success: false, error: 'hotelId required' }, { status: 400 });
  }
  const { headers, ...rest } = init(auth.user.email || auth.user.uid);
  try {
    const res = await fetch(`${HOTEL_API_URL}/api/editorial/${lost ? 'room-photos/lost' : path(hotelId)}`, {
      ...rest, cache: 'no-store', headers: { ...headers, 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
    });
    return NextResponse.json(await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` })), { status: res.status });
  } catch (err) {
    console.error('[admin/editorial/room-photos] error:', err);
    return NextResponse.json({ success: false, error: 'Could not reach the hotel service. Try again.' }, { status: 502 });
  }
}

export async function GET(request: NextRequest) {
  return pass(request, (id) => `hotels/${id}/room-photos`, () => ({ method: 'GET' }));
}

export async function PUT(request: NextRequest) {
  const { action, room, urls, id, historyId } = await request.json().catch(() => ({}));
  return pass(request, (h) => `hotels/${h}/room-photos`, (by) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, room, urls, id, historyId, updated_by: by }),
  }));
}

export async function POST(request: NextRequest) {
  const body = await request.arrayBuffer();
  return pass(request, (h) => `hotels/${h}/room-photos/upload`, () => ({
    method: 'POST', headers: { 'Content-Type': request.headers.get('content-type') || '' }, body,
  }));
}
