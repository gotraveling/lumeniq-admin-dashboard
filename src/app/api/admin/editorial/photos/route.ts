import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, requireContentEditor } from '@/lib/apiAuth';

/**
 * A hotel's photos, for components/HotelPhotos.tsx. Passed on to hotel-api with
 * the admin key and who is signed in, so only a console user can change them.
 *
 * GET    ?hotelId=1                 the photos on the card and the hotel's gallery
 * PUT    ?hotelId=1                 { action, url?, historyId? }, one change saved at once
 * POST   ?hotelId=1                 body = image bytes (upload)
 * DELETE ?hotelId=1&media_url=…     delete an uploaded photo
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

async function pass(request: NextRequest, path: string, init: (by: string) => { method: string; headers?: Record<string, string>; body?: BodyInit }) {
  // Anyone on the console may look; only an admin or a content editor may change them.
  const auth = request.method === 'GET' ? await requireConsoleUser(request) : await requireContentEditor(request);
  if ('response' in auth) return auth.response;
  const hotelId = Number(request.nextUrl.searchParams.get('hotelId'));
  if (!Number.isInteger(hotelId) || hotelId <= 0) {
    return NextResponse.json({ success: false, error: 'hotelId required' }, { status: 400 });
  }
  const { headers, ...rest } = init(auth.user.email || auth.user.uid);
  try {
    const res = await fetch(`${HOTEL_API_URL}/api/editorial/hotels/${hotelId}/${path}`, {
      ...rest, cache: 'no-store', headers: { ...headers, 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
    });
    return NextResponse.json(await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` })), { status: res.status });
  } catch (err) {
    console.error('[admin/editorial/photos] error:', err);
    return NextResponse.json({ success: false, error: 'Could not reach the hotel service. Try again.' }, { status: 502 });
  }
}

export async function GET(request: NextRequest) {
  return pass(request, 'card-photos', () => ({ method: 'GET' }));
}

export async function PUT(request: NextRequest) {
  const { action, url, historyId } = await request.json().catch(() => ({}));
  return pass(request, 'card-photos', (by) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, url, historyId, updated_by: by }),
  }));
}

export async function POST(request: NextRequest) {
  const body = await request.arrayBuffer();
  return pass(request, 'photos', (by) => ({
    method: 'POST',
    headers: { 'Content-Type': request.headers.get('content-type') || '', 'x-updated-by': by },
    body,
  }));
}

export async function DELETE(request: NextRequest) {
  const url = request.nextUrl.searchParams.get('media_url') || '';
  return pass(request, `photos?media_url=${encodeURIComponent(url)}`, (by) => ({ method: 'DELETE', headers: { 'x-updated-by': by } }));
}
