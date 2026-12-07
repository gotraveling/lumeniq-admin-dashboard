import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

// Proxy: record the price agreed with the client (null = the system price).
// The booking's own sell price is never changed; this sits beside it.
// The consultant's email rides along so the booking history names who changed it.
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  try {
    const { id: bookingId } = await params;
    const body = await request.json().catch(() => ({}));
    // Who did it comes from the verified login, never a header the browser chose.
    const consultantEmail = auth.user.email || '';

    const response = await fetch(`${BOOKING_API_URL}/api/bookings/${bookingId}/client-price`, {
      method: 'PUT',
      headers: {
        'X-API-Key': API_KEY,
        'Content-Type': 'application/json',
        ...(consultantEmail ? { 'X-Consultant-Email': consultantEmail } : {}),
      },
      body: JSON.stringify(body),
    });

    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error('Error saving client price:', error);
    return NextResponse.json({ error: 'Failed to save client price' }, { status: 500 });
  }
}
