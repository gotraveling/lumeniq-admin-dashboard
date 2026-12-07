import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';
import { SAFETY_URL, safetyHeaders, isApprover } from '@/lib/bookingSafety';

/**
 * GET ?status=pending_approval|approved|rejected|failed|all — held bookings.
 * Any staff login can see the list (a consultant can see theirs is waiting);
 * only an admin can act on it (see [id]/[action]).
 */
export async function GET(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const qs = new URLSearchParams();
  qs.set('status', request.nextUrl.searchParams.get('status') || 'pending_approval');
  try {
    const r = await fetch(`${SAFETY_URL}/approvals?${qs}`, { headers: safetyHeaders(), cache: 'no-store' });
    const data = await r.json().catch(() => ({}));
    return NextResponse.json({ ...data, viewer: { email: auth.user.email, canApprove: isApprover(auth.user) } }, { status: r.status });
  } catch (err) {
    console.error('[admin/approvals GET] error:', err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
