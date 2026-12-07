import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

// Proxy for the outside rate log (booking-engine outside_rate_log): prices a
// consultant found on Amadeus, Booking.com, Expedia or the hotel's own site.
// GET  ?hotelId&checkIn&checkOut&source&hotel&destination&consultant&days → rows + summary
// GET  ?view=filters → values for the report's filter lists
// POST → log one; who logged it comes from the signed-in session, never the body.
export async function GET(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const qs = new URLSearchParams(request.nextUrl.search);
  const view = qs.get('view');
  qs.delete('view');
  const path = view === 'filters' ? '/filters' : '';
  try {
    const res = await fetch(`${BOOKING_API_URL}/api/admin/outside-rates${path}?${qs.toString()}`, {
      headers: { 'X-API-Key': API_KEY },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    console.error('[admin/outside-rates GET] error:', err);
    return NextResponse.json({ success: false, error: 'proxy_failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const body = await request.json();
    const res = await fetch(`${BOOKING_API_URL}/api/admin/outside-rates`, {
      method: 'POST',
      headers: {
        'X-API-Key': API_KEY,
        'Content-Type': 'application/json',
        ...(auth.user.email ? { 'X-Consultant-Email': auth.user.email } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    console.error('[admin/outside-rates POST] error:', err);
    return NextResponse.json({ success: false, error: 'proxy_failed' }, { status: 500 });
  }
}
