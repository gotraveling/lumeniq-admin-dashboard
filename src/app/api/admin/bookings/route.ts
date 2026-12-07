import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

/**
 * Server-side proxy for the consultant book-on-behalf flow.
 *
 * Forwards to the booking-engine /api/bookings endpoint that we've
 * already verified is ETG-cert compliant — children ages in the right
 * shape, multi-room guests array, residency / nationalityCode, all of
 * it (orders 100020511, 100020513, 100020514, 100020541, 100020542
 * are the cert evidence for that pipeline).
 *
 * Difference from a public booking: we tag specialRequests with the
 * signed-in consultant's email so the booking row has audit trail of
 * who placed it. Future: attach a real consultant_id column when the
 * console adds RBAC.
 */
const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

export async function POST(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const body = await request.json();
    // Who placed it comes from the verified token, never from a header or the
    // body: both are whatever the browser chose to send.
    delete body.consultantEmail;
    const consultantEmail = auth.user.email || null;
    if (consultantEmail) {
      body.specialRequests = `[Booked on behalf by ${consultantEmail}] ${body.specialRequests || ''}`.trim();
    }
    // Admin console is the B2B channel — pin every booking to the cug
    // credentials unless the caller already chose. Must match the
    // accountType used at prebook (the p-* hash is credential-scoped on
    // RateHawk's side).
    if (!body.accountType) body.accountType = 'cug';
    // Confirmations for trade bookings go to the consultant who placed them,
    // never to the traveller. Tina's call: the consultant decides what the
    // client is sent and when.
    // Always the signed-in consultant: a caller-chosen address would let the
    // confirmation (net price, supplier ref) go anywhere.
    if (consultantEmail) body.notifyEmail = consultantEmail;
    else delete body.notifyEmail;
    const res = await fetch(`${BOOKING_API_URL}/api/bookings`, {
      method: 'POST',
      headers: {
        'X-API-Key': API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    console.error('[admin/bookings proxy] error:', err);
    return NextResponse.json({ error: 'proxy_failed' }, { status: 500 });
  }
}
