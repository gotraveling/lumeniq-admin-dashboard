import { NextRequest, NextResponse } from 'next/server';
import { generateObject } from 'ai';
import { requireConsoleAdmin } from '@/lib/apiAuth';
import { vertexModel } from '@/lib/agent/vertex';
import { MAX_TEXT, readPage } from '@/lib/dealText';

export const maxDuration = 240;

// POST { text }  finds the hotels and prices in text a person pasted. Saves
// nothing and opens no links: only the text in the request is read.
export async function POST(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const text = String((await request.json().catch(() => ({})))?.text || '').trim();
  if (!text) return NextResponse.json({ success: false, error: 'Paste the page text first.' }, { status: 400 });
  if (text.length > MAX_TEXT) return NextResponse.json({ success: false, error: 'That is too much text for one go. Paste half of it, save, then paste the rest.' }, { status: 400 });
  try {
    const model = await vertexModel('gemini-3.5-flash-lite');
    const data = await readPage(text, async ({ system, prompt, schema }) => (
      await generateObject({ model, schema, system, prompt, temperature: 0, maxRetries: 2, abortSignal: AbortSignal.timeout(90_000) })
    ).object);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error('[admin/price-compare/parse] error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ success: false, error: 'Could not read that text. Try again.' }, { status: 502 });
  }
}
