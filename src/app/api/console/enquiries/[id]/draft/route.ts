import { NextRequest, NextResponse } from 'next/server';
import { generateObject } from 'ai';
import { requireConsoleAdmin, actorEmail } from '@/lib/apiAuth';
import { vertexModel } from '@/lib/agent/vertex';
import { getThread } from '@/lib/enquiries/odoo';
import { agentOn, agentDraft } from '@/lib/enquiries/agent';
import { failed, enquiryId, badId } from '@/lib/enquiries/http';
import { schema, SYSTEM, prompt, transcript, answeredBy, decide, type Suggestion } from '@/lib/enquiries/draft';

export const maxDuration = 90;

// The same thread gives the same draft, so opening an enquiry twice costs one AI call.
const seen = new Map<string, Suggestion>();

/** POST { force? } → what the AI suggests for this enquiry. Saves and sends nothing. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const id = enquiryId((await params).id);
  if (!id) return badId();
  const { force } = (await request.json().catch(() => null)) || {};
  try {
    // Read as this person first: no access in Odoo means no draft either.
    const t = await getThread(actorEmail(auth.user), id);
    if (!t.messages.length) return NextResponse.json({ answeredBy: null, suggestion: null });
    if (agentOn) return NextResponse.json(await agentDraft(id, actorEmail(auth.user), !!force));
    const who = answeredBy(t.messages, t.client);
    if (who && !force) return NextResponse.json({ answeredBy: who, suggestion: null });
    const key = `${id}:${t.messages[0].id}`;
    let s = seen.get(key);
    if (!s) {
      const { text, phone } = transcript(t.messages);
      const { object } = await generateObject({
        model: await vertexModel('gemini-3.5-flash-lite'), schema, system: SYSTEM, prompt: prompt(text, phone),
        temperature: 0, maxRetries: 1, abortSignal: AbortSignal.timeout(40_000),
      });
      s = decide(object, text, phone);
      if (seen.size > 500) seen.delete(seen.keys().next().value!);
      seen.set(key, s);
    }
    return NextResponse.json({ answeredBy: who, suggestion: s });
  } catch (e) { return failed(e); }
}
