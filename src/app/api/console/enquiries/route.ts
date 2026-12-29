import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin, actorEmail } from '@/lib/apiAuth';
import { listEnquiries, listSetup, listStage } from '@/lib/enquiries/odoo';
import { failed, emailOn } from '@/lib/enquiries/http';

/** GET ?q=&setup=1, or ?stage= for one folded stage → open enquiries (or search results) as this person sees them in Odoo. */
export async function GET(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const email = actorEmail(auth.user);
  const q = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 100);
  const stage = Number(request.nextUrl.searchParams.get('stage')) || 0;
  try {
    if (Number.isInteger(stage) && stage > 0) return NextResponse.json({ enquiries: await listStage(email, stage) }, { headers: { 'Cache-Control': 'no-store' } });
    const [list, setup] = await Promise.all([
      listEnquiries(email, q),
      request.nextUrl.searchParams.get('setup') ? listSetup(email) : null,
    ]);
    return NextResponse.json({ ...list, ...(setup || {}), emailOn: emailOn() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return failed(e); }
}
