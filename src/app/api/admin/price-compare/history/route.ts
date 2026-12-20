import { NextRequest } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';
import { engine } from '../engine';

// GET ?hotelId&collection&competitor  every price entered for a hotel, who and when, and its daily results
export async function GET(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const p = request.nextUrl.searchParams;
  return engine(`/history?${new URLSearchParams({ hotelId: p.get('hotelId') || '', collection: p.get('collection') || '', competitor: p.get('competitor') || '' })}`);
}
