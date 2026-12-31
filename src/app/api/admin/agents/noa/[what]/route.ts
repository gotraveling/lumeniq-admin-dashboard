import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';

/**
 * Noa, the hotel agent (fc-hotel-search/noa), for staff to train.
 * POST /api/admin/agents/noa/chat   { messages, guide?, knowledge? } → the reply and its hotel cards
 * POST /api/admin/agents/noa/teach  { question, answer, correction } → suggested wording
 * POST /api/admin/agents/noa/source { link, question } → can Noa read this website, and what it finds
 * None of these save anything; Noa checks the shape and sizes.
 */
export const maxDuration = 120;
const NOA_URL = process.env.NOA_URL;

/** Noa is closed to the internet: Cloud Run lets this console in by its own Google identity. */
async function identity(): Promise<Record<string, string>> {
  if (!process.env.K_SERVICE) return {}; // not on Cloud Run, so a local Noa
  const r = await fetch(`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(NOA_URL!)}`,
    { cache: 'no-store', headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5_000) });
  if (!r.ok) throw new Error(`identity ${r.status}`);
  return { Authorization: `Bearer ${await r.text()}` };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ what: string }> }) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const { what } = await params;
  if (!['chat', 'teach', 'source'].includes(what)) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (!NOA_URL) return NextResponse.json({ error: 'Noa is not connected to the console yet.' }, { status: 503 });
  try {
    const r = await fetch(`${NOA_URL}/v1/${what}`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(110_000), body: await request.text(),
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '', ...(await identity()) },
    });
    const j = await r.json().catch(() => ({ error: 'Noa could not read that. Try again.' }));
    // Cloud Run's own refusals are not JSON, and a 401 here would look like the staff member's sign-in failed.
    if (r.status === 401 || r.status === 403) console.error('[agents/noa] refused', r.status);
    return r.status === 401 || r.status === 403 ? NextResponse.json({ error: 'The console could not reach Noa.' }, { status: 502 }) : NextResponse.json(j, { status: r.status });
  } catch (e) {
    console.error('[agents/noa]', (e as Error).name);
    return NextResponse.json({ error: 'Noa did not answer. Try again.' }, { status: 502 });
  }
}
