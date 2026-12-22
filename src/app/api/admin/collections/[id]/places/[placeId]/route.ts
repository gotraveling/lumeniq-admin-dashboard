import { NextRequest } from 'next/server';
import { forwardPlaces } from '../proxy';

type P = { params: Promise<{ id: string; placeId: string }> };

/** PATCH: rename, move, hide or show one place. DELETE: remove one added by hand. */
export async function PATCH(request: NextRequest, { params }: P) {
  const { id, placeId } = await params;
  return forwardPlaces(request, `${encodeURIComponent(id)}/places/${encodeURIComponent(placeId)}`, 'PATCH');
}
export async function DELETE(request: NextRequest, { params }: P) {
  const { id, placeId } = await params;
  return forwardPlaces(request, `${encodeURIComponent(id)}/places/${encodeURIComponent(placeId)}`, 'DELETE');
}
