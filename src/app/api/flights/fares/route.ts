import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

// Same-origin, read-only proxy to every priced fare we hold
// (flight-engine-api src/insights/fares.js). The engine key stays server-side.
const ENGINE = process.env.FLIGHT_API_URL || 'https://flight-engine-api-91901273027.australia-southeast1.run.app';
const KEY = process.env.FLIGHT_API_KEY || '';

export async function GET(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const r = await fetch(`${ENGINE}/api/flights/fares`, { headers: { 'x-api-key': KEY }, cache: 'no-store' });
    const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    return NextResponse.json(body, { status: r.status });
  } catch (e: any) {
    console.error('all fares proxy error:', e?.message);
    return NextResponse.json({ error: 'ENGINE_UNREACHABLE', message: 'Could not reach the flight engine.' }, { status: 502 });
  }
}
