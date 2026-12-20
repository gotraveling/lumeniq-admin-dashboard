import 'server-only';
import { NextResponse } from 'next/server';

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

/** Pass a checked request on to the booking engine's /api/admin/price-compare. */
export async function engine(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  try {
    const res = await fetch(`${BOOKING_API_URL}/api/admin/price-compare${path}`, {
      ...init, headers: { ...init.headers, 'X-API-Key': API_KEY }, cache: 'no-store',
    });
    return NextResponse.json(await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` })), { status: res.status });
  } catch (err) {
    console.error('[admin/price-compare] error:', err);
    return NextResponse.json({ success: false, error: 'Could not reach the price service. Try again.' }, { status: 502 });
  }
}
