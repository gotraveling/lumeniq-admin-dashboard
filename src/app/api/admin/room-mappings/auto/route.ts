import { requireConsoleUser } from '@/lib/apiAuth';
import { NextRequest, NextResponse } from 'next/server';

/**
 * GET /api/admin/room-mappings/auto — may the AI confirm room pairs by itself
 * yet, and how staff judged its last ones. Read-only.
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

export async function GET(_request: NextRequest) {
  const auth = await requireConsoleUser(_request);
  if ('response' in auth) return auth.response;
  try {
    const res = await fetch(`${HOTEL_API_URL}/api/room-mappings/auto`, {
      cache: 'no-store',
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  } catch (err) {
    console.error('[admin/room-mappings/auto GET] error:', err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
