import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';

/**
 * Amadeus activity: what consultants priced and searched in Amadeus, sent by
 * the Chrome plugin to the amadeus-collector service. Admins only.
 */
const BASE = process.env.AMADEUS_COLLECTOR_URL || 'https://amadeus-collector-91901273027.australia-southeast1.run.app';
const KEY = process.env.AMADEUS_CONSOLE_KEY || '';
const READ: Record<string, string> = {
  pricing: '/api/pricing', lowest: '/api/lowest', questions: '/api/questions', availability: '/api/availability', records: '/api/records', sessions: '/api/sessions', session: '/api/session', fares: '/api/fares', computers: '/api/computers', record: '/record',
};
const WRITE = new Set(['rename', 'reprocess']);

async function call(path: string, init: RequestInit = {}) {
  try {
    const r = await fetch(`${BASE}${path}`, {
      ...init, cache: 'no-store', signal: AbortSignal.timeout(60_000),
      headers: { 'x-console-key': KEY, 'x-import': '1' },
    });
    if (!r.ok) return NextResponse.json({ error: 'collector', message: 'The Amadeus server did not answer properly.' }, { status: 502 });
    return NextResponse.json(await r.json());
  } catch {
    return NextResponse.json({ error: 'collector', message: 'The Amadeus server could not be reached.' }, { status: 502 });
  }
}

type Ctx = { params: Promise<{ view: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const { view } = await params;
  const path = Object.hasOwn(READ, view) ? READ[view] : null;
  if (!path) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const q = new URLSearchParams();
  for (const k of ['computer', 'id', 'q', 'from', 'to']) q.set(k, request.nextUrl.searchParams.get(k) || '');
  return call(`${path}?${q}`);
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const { view } = await params;
  if (!WRITE.has(view)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return call(`/${view}`, { method: 'POST', body: view === 'rename' ? await request.text() : undefined });
}
