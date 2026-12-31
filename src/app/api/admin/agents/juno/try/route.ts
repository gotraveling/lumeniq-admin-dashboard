import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin, actorEmail } from '@/lib/apiAuth';
import { agentTry, type Typed } from '@/lib/enquiries/agent';
import { failed, badId } from '@/lib/enquiries/http';
import { getThread } from '@/lib/enquiries/odoo';

export const maxDuration = 90;
const MOST = 80_000;

/** POST { text | id, guide?, knowledge?, shared?, prompt?, sources? } → what Noa would draft with these pages. Keeps and sends nothing. */
export async function POST(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const b = (await request.json().catch(() => null)) || {};
  const typed: Typed = {};
  for (const k of ['guide', 'knowledge', 'shared', 'prompt', 'sources'] as const) {
    if (typeof b[k] === 'string') {
      if (b[k].length > MOST) return NextResponse.json({ error: 'That page is too long.' }, { status: 400 });
      typed[k] = b[k];
    }
  }
  try {
    if (b.id !== undefined) {
      if (!Number.isInteger(b.id) || b.id <= 0 || b.id > 999_999_999) return badId();
      // Only an enquiry this person may open in Odoo.
      await getThread(actorEmail(auth.user), b.id);
      return NextResponse.json(await agentTry({ id: b.id }, typed));
    }
    const text = String(b.text || '').trim();
    if (!text || text.length > 12_000) return NextResponse.json({ error: 'Write an enquiry to try, up to 12,000 characters.' }, { status: 400 });
    return NextResponse.json(await agentTry({ text }, typed));
  } catch (e) { return failed(e); }
}
