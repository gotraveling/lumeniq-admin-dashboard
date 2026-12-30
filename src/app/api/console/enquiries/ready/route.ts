import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';
import { agentOn, agentReady } from '@/lib/enquiries/agent';
import { failed } from '@/lib/enquiries/http';

/** GET → ids of enquiries where Juno has a reply waiting for a consultant. */
export async function GET(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  if (!agentOn) return NextResponse.json({ ready: [] });
  try { return NextResponse.json(await agentReady(), { headers: { 'Cache-Control': 'no-store' } }); } catch (e) { return failed(e); }
}
