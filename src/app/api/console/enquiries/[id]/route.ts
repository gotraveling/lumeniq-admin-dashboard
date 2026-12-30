import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin, actorEmail } from '@/lib/apiAuth';
import { getThread, getFacts, countDuplicates, assign, moveStage, post, ODOO_URL } from '@/lib/enquiries/odoo';
import { agentOn, agentDecided } from '@/lib/enquiries/agent';
import { failed, emailOn, enquiryId, badId } from '@/lib/enquiries/http';

type Ctx = { params: Promise<{ id: string }> };

/** GET → one enquiry: its details, emails and notes (newest first), activities and history. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const id = enquiryId((await params).id);
  if (!id) return badId();
  const email = actorEmail(auth.user);
  try {
    const [thread, facts, duplicates] = await Promise.all([getThread(email, id), getFacts(email, id), countDuplicates(email, id).catch(() => [])]);
    return NextResponse.json({ ...thread, ...facts, duplicates, odooUrl: `${ODOO_URL}/odoo/crm/${id}` }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return failed(e); }
}

/**
 * POST { do: 'assign', userId } | { do: 'stage', from, to } | { do: 'note' | 'email', text, partnerId?, ai?, edited? }
 * Saves in Odoo as the signed-in person. 'email' goes to the client, only when
 * switched on, and only to the client the person was looking at (partnerId).
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const id = enquiryId((await params).id);
  if (!id) return badId();
  const email = actorEmail(auth.user);
  const b = (await request.json().catch(() => null)) || {};
  try {
    if (b.do === 'assign') {
      if (b.userId !== false && !(Number.isInteger(b.userId) && b.userId > 0)) return NextResponse.json({ error: 'Pick a consultant.' }, { status: 400 });
      await assign(email, id, b.userId);
    } else if (b.do === 'stage') {
      if (![b.from, b.to].every((v) => Number.isInteger(v) && v > 0)) return NextResponse.json({ error: 'Pick a stage.' }, { status: 400 });
      await moveStage(email, id, b.from, b.to);
    } else if (b.do === 'note' || b.do === 'email') {
      const text = String(b.text || '').trim();
      if (!text || text.length > 5000) return NextResponse.json({ error: 'The reply needs text, up to 5000 characters.' }, { status: 400 });
      if (b.do === 'email') {
        if (!emailOn()) return NextResponse.json({ error: 'Emailing clients from here is switched off.' }, { status: 403 });
        if (!Number.isInteger(b.partnerId)) return NextResponse.json({ error: 'This enquiry has no client email.' }, { status: 400 });
      }
      const body = b.do === 'note' && b.ai ? `Reply approved in the console. Not sent to the client.\n\n${text}`.slice(0, 5000) : text;
      await post(email, id, b.do, body, b.do === 'email' ? b.partnerId : undefined);
      if (agentOn && Number.isInteger(b.draftId)) await agentDecided(id, b.draftId, email, b.edited ? text : null);
    } else {
      return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    }
    // How often drafts are used as written decides what can be automated later. No client text here.
    console.log(JSON.stringify({ severity: 'INFO', message: 'enquiry', do: b.do, enquiry: id, by: auth.user.uid, ai: b.ai || null, edited: b.edited ?? null }));
    return NextResponse.json({ ok: true });
  } catch (e) { return failed(e); }
}
