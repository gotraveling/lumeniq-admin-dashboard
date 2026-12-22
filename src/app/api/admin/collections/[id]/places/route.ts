import { NextRequest } from 'next/server';
import { forwardPlaces } from './proxy';

type P = { params: Promise<{ id: string }> };

/** GET: every place of the collection, hidden ones too. POST: add a place by hand. */
export async function GET(request: NextRequest, { params }: P) {
  const { id } = await params;
  return forwardPlaces(request, `${encodeURIComponent(id)}/places`, 'GET');
}
export async function POST(request: NextRequest, { params }: P) {
  const { id } = await params;
  return forwardPlaces(request, `${encodeURIComponent(id)}/places`, 'POST');
}
