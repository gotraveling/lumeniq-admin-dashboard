import { requireContentEditor } from '@/lib/apiAuth';
import { NextRequest, NextResponse } from 'next/server';

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

// Supplier calls for every hotel in the collection: a big one takes minutes.
export const maxDuration = 300;

/**
 * "Fetch prices now" in the collection editor. Prices the SAVED collection's
 * hotels over the next 60 days for the stay lengths it advertises, so a draft
 * shows card prices without waiting for the overnight job (which only covers
 * published collections).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const auth = await requireContentEditor(request);
  if ('response' in auth) return auth.response;
  const { slug } = await params;
  try {
    const res = await fetch(
      `${BOOKING_API_URL}/api/admin/search/prewarm/collection/${encodeURIComponent(slug)}?horizonDays=60`,
      {
        method: 'POST',
        headers: { 'X-Admin-Key': API_KEY, 'X-API-Key': API_KEY, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(290_000),
      },
    );
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (e: any) {
    const timedOut = e?.name === 'TimeoutError';
    return NextResponse.json(
      { error: timedOut ? 'timeout' : 'failed', message: timedOut
        ? 'Still running after 5 minutes. Prices already fetched are kept; the rest fill in overnight.'
        : 'Could not fetch prices.' },
      { status: timedOut ? 504 : 502 },
    );
  }
}
