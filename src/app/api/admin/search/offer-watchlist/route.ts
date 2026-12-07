import { requireConsoleUser } from '@/lib/apiAuth';
import { NextRequest, NextResponse } from 'next/server';

// Server-side proxy for the offer watchlist — keeps BOOKING_API_KEY out of the
// browser, same pattern as offer-reports.

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';
const HEADERS = { 'X-Admin-Key': API_KEY, 'X-API-Key': API_KEY, 'Content-Type': 'application/json' };

export async function GET(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const res = await fetch(`${BOOKING_API_URL}/api/admin/search/offer-watchlist`, { headers: HEADERS, cache: 'no-store' });
    return NextResponse.json(await res.json(), { status: res.status });
  } catch {
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const body = await request.json();
    const res = await fetch(`${BOOKING_API_URL}/api/admin/search/offer-watchlist`, {
      method: 'PUT', headers: HEADERS, body: JSON.stringify(body),
    });
    return NextResponse.json(await res.json(), { status: res.status });
  } catch {
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
