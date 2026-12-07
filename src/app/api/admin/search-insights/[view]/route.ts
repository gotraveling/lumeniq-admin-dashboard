import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';
const VIEWS = new Set(['summary', 'price-history', 'audit-prune-report', 'failed-searches']);

// Proxy for search insights (booking-engine search_log / search_price_daily). Read only.
export async function GET(request: NextRequest, { params }: { params: Promise<{ view: string }> }) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const { view } = await params;
  if (!VIEWS.has(view)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const res = await fetch(`${BOOKING_API_URL}/api/admin/search-insights/${view}${request.nextUrl.search || ''}`, {
    headers: { 'X-API-Key': API_KEY },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
