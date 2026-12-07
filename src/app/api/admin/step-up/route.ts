import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';
import { SAFETY_URL, safetyHeaders } from '@/lib/bookingSafety';

/**
 * POST { purpose: 'booking' | 'approval' } — email a 6-digit code to the
 * signed-in user's own address. The address comes from the verified token,
 * never the body.
 */
export async function POST(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  if (!auth.user.email) {
    return NextResponse.json({ error: 'no_email', message: 'This login has no email address, so it cannot get a code.' }, { status: 400 });
  }
  const body = await request.json().catch(() => ({}));
  const purpose = body?.purpose === 'approval' ? 'approval' : 'booking';
  try {
    const r = await fetch(`${SAFETY_URL}/step-up/request`, {
      method: 'POST',
      headers: safetyHeaders(),
      body: JSON.stringify({ email: auth.user.email, purpose }),
      cache: 'no-store',
    });
    const data = await r.json().catch(() => ({}));
    return NextResponse.json(data, { status: r.status });
  } catch (err) {
    console.error('[admin/step-up] error:', err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
