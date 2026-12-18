import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, actorEmail } from '@/lib/apiAuth';

// Same-origin proxy to the flight engine's fare rules (flight-engine-api
// src/routes/rules.js). The engine key never reaches the browser, and the
// audit trail records the signed-in user, proven by their Firebase token.
const ENGINE = process.env.FLIGHT_API_URL || 'https://flight-engine-api-91901273027.australia-southeast1.run.app';
const KEY = process.env.FLIGHT_API_KEY || '';

const ALLOWED = /^(|search|coverage|audit|reorder|reference|groups(\/[A-Za-z0-9_]+)?|profiles(\/[A-Za-z0-9][A-Za-z0-9 _-]{1,19})?|restore\/\d+|ai\/draft|\d+(\/copy)?)$/;

async function proxy(request: NextRequest, method: string, path: string[] = []) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const sub = path.join('/');
  if (!ALLOWED.test(sub)) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  const url = `${ENGINE}/api/flights/rules${sub ? `/${path.map(encodeURIComponent).join('/')}` : ''}${request.nextUrl.search}`;
  try {
    const r = await fetch(url, {
      method,
      headers: { 'x-api-key': KEY, 'Content-Type': 'application/json', 'x-actor-email': actorEmail(auth.user) },
      body: method === 'GET' || method === 'DELETE' ? undefined : await request.text(),
      cache: 'no-store',
    });
    const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    return NextResponse.json(body, { status: r.status });
  } catch (e: any) {
    console.error('flight rules proxy error:', e?.message);
    return NextResponse.json({ error: 'ENGINE_UNREACHABLE', message: 'Could not reach the flight engine.' }, { status: 502 });
  }
}

type Ctx = { params: Promise<{ path?: string[] }> };
export async function GET(req: NextRequest, ctx: Ctx) { return proxy(req, 'GET', (await ctx.params).path); }
export async function POST(req: NextRequest, ctx: Ctx) { return proxy(req, 'POST', (await ctx.params).path); }
export async function PUT(req: NextRequest, ctx: Ctx) { return proxy(req, 'PUT', (await ctx.params).path); }
export async function DELETE(req: NextRequest, ctx: Ctx) { return proxy(req, 'DELETE', (await ctx.params).path); }
