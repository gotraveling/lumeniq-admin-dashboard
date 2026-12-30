import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';
import { agentScore } from '@/lib/enquiries/agent';
import { failed } from '@/lib/enquiries/http';

/** GET → Juno's last 30 days in numbers. */
export async function GET(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  try { return NextResponse.json(await agentScore(), { headers: { 'Cache-Control': 'no-store' } }); } catch (e) { return failed(e); }
}
