import { NextRequest } from 'next/server';
import { forwardPlaces } from '../proxy';

/** PUT { ids }: the order the page shows the places. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forwardPlaces(request, `${encodeURIComponent(id)}/places/order`, 'PUT');
}
