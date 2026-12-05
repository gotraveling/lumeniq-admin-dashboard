import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, actorEmail } from '@/lib/apiAuth';

/**
 * AI summary of a hotel's guest reviews (hotel-api review_summaries).
 * The admin key stays server-side here.
 *
 * GET  /api/admin/reviews/summary/:hotelId  → stored row in any status + eligibility
 * PUT  /api/admin/reviews/summary/:hotelId  → {summary_text?, likes?, dislikes?, status?: 'hidden'|'shown'}
 *                                             a text change marks it Edited (the weekly job leaves it alone)
 * POST /api/admin/reviews/summary/:hotelId  → regenerate now from the current published reviews
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const ADMIN_KEY = process.env.COLLECTIONS_ADMIN_KEY || '';

type Ctx = { params: Promise<{ hotelId: string }> };

async function forward(request: NextRequest, ctx: Ctx, method: 'GET' | 'PUT' | 'POST') {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const { hotelId } = await ctx.params;
  if (!/^\d+$/.test(hotelId)) return NextResponse.json({ error: 'bad hotelId' }, { status: 400 });
  const url = `${HOTEL_API_URL}/api/reviews/summary/${hotelId}${method === 'POST' ? '/regenerate' : ''}`;
  try {
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      headers: {
        'x-admin-key': ADMIN_KEY,
        'x-review-actor': actorEmail(auth.user),
        ...(method === 'PUT' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'PUT' ? JSON.stringify(await request.json()) : undefined,
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  } catch (err) {
    console.error(`[admin/reviews/summary ${method}] error:`, err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}

export const GET = (request: NextRequest, ctx: Ctx) => forward(request, ctx, 'GET');
export const PUT = (request: NextRequest, ctx: Ctx) => forward(request, ctx, 'PUT');
export const POST = (request: NextRequest, ctx: Ctx) => forward(request, ctx, 'POST');
