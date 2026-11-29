import { requireConsoleUser } from '@/lib/apiAuth';
import { NextRequest, NextResponse } from 'next/server';

const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

/**
 * The hotel's full address line plus other hotels in our catalogue with a
 * similar name nearby (hotel-api, same rule the public checkout uses), so the
 * drawer can say "not to be confused with ...". Static content, no rates.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ hotelId: string }> },
) {
  const auth = await requireConsoleUser(req);
  if ('response' in auth) return auth.response;
  const { hotelId } = await params;
  if (!/^\d+$/.test(hotelId)) return NextResponse.json({ error: 'bad hotelId' }, { status: 400 });
  try {
    const res = await fetch(`${HOTEL_API_URL}/api/hotels/${hotelId}/lookalikes`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`hotel-api ${res.status}`);
    return NextResponse.json(await res.json());
  } catch {
    // An enhancement: an empty answer never blocks the drawer.
    return NextResponse.json({ hotel_id: Number(hotelId), address_display: null, lookalikes: [] });
  }
}
