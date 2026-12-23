import { NextRequest, NextResponse } from 'next/server';
import { requireContentEditor } from '@/lib/apiAuth';

/**
 * Save changes to a collection's hotels and sections: one action per change,
 * only what changed (see src/lib/collectionChanges.ts). Fields somebody else
 * changed since are not overwritten and come back in `conflicts`.
 */
const HOTEL_API_URL = process.env.HOTEL_API_URL
  || process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireContentEditor(request);
  if ('response' in auth) return auth.response;
  const { id } = await params;
  try {
    const body = await request.json();
    const res = await fetch(`${HOTEL_API_URL}/api/collections/${encodeURIComponent(id)}/changes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
      body: JSON.stringify({ actions: body?.actions, updatedBy: auth.user.email || auth.user.uid }),
    });
    return NextResponse.json(await res.json().catch(() => ({ error: `HTTP ${res.status}` })), { status: res.status });
  } catch (err) {
    console.error('[admin/collections changes POST] error:', err);
    return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 });
  }
}
