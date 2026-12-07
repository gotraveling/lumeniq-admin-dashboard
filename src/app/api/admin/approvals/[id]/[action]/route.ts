import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';
import { SAFETY_URL, safetyHeaders, isApprover, verifyStepUp, stepUpMessage } from '@/lib/bookingSafety';

/**
 * POST /api/admin/approvals/:id/approve  { stepUpCode }   books it
 * POST /api/admin/approvals/:id/reject   { note }
 *
 * Admin role only. Approve spends money, so it also needs a fresh emailed code.
 * Who acted is the verified login; the engine refuses the consultant who asked.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; action: string }> }
) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  if (!isApprover(auth.user) || !auth.user.email) {
    return NextResponse.json({ error: 'forbidden', message: 'Only an admin can approve or reject a booking.' }, { status: 403 });
  }
  const { id, action } = await params;
  if (!/^\d+$/.test(id) || (action !== 'approve' && action !== 'reject')) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  const body = await request.json().catch(() => ({}));
  if (action === 'approve') {
    const check = await verifyStepUp(auth.user.email, body?.stepUpCode, 'approval');
    if (!check.ok) {
      return NextResponse.json({ error: 'step_up_required', reason: check.reason, message: stepUpMessage(check.reason) }, { status: 401 });
    }
  }
  try {
    const r = await fetch(`${SAFETY_URL}/approvals/${id}/${action}`, {
      method: 'POST',
      headers: safetyHeaders(),
      body: JSON.stringify({ by: auth.user.email, ...(action === 'reject' ? { note: String(body?.note || '').slice(0, 500) } : {}) }),
      cache: 'no-store',
    });
    const data = await r.json().catch(() => ({}));
    return NextResponse.json(data, { status: r.status });
  } catch (err) {
    console.error(`[admin/approvals ${action}] error:`, err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
