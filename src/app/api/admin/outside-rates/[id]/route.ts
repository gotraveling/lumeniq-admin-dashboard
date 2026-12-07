import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';

// Remove a mistyped outside rate.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, error: 'bad id' }, { status: 400 });
  try {
    const res = await fetch(`${BOOKING_API_URL}/api/admin/outside-rates/${id}`, {
      method: 'DELETE',
      headers: { 'X-API-Key': API_KEY },
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    console.error('[admin/outside-rates DELETE] error:', err);
    return NextResponse.json({ success: false, error: 'proxy_failed' }, { status: 500 });
  }
}
