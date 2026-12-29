import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';
import { accessFetch } from '@/lib/assistantAccess';
import { makeGrant, readRequest } from '@/lib/assistantTokens';

const ASSISTANT_URL = process.env.ASSISTANT_URL || 'https://mcp.firstclass.com.au';

/** Name the app by where it returns to, never by what it calls itself. */
function appName(uri: string): string {
  const u = new URL(uri);
  if (u.hostname === 'claude.ai' || u.hostname === 'claude.com') return 'Claude';
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return 'an app on this computer';
  return u.hostname;
}

/**
 * POST { request, allow } — connect an app to the staff assistant as the
 * signed-in person. Without allow, only says which app is asking.
 */
export async function POST(req: NextRequest) {
  const auth = await requireConsoleUser(req);
  if ('response' in auth) return auth.response;
  const email = auth.user.email?.trim().toLowerCase();
  if (!email) return NextResponse.json({ message: 'This login has no email address.' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  try {
    const request = readRequest(body?.request);
    if (!request) return NextResponse.json({ message: 'This link has expired. Go back to the app and connect again.' }, { status: 400 });
    const r = await accessFetch(email);
    if (!r.ok && r.status !== 404) throw new Error(`access HTTP ${r.status}`);
    const access = r.ok ? await r.json() : null;
    const areas = Object.keys(access?.areas || {});
    if (!access?.active || !areas.length) {
      return NextResponse.json({ message: `${email} is not set up for FirstClass Tools yet. Ask an admin to turn it on.` }, { status: 403 });
    }
    if (body.allow !== true) return NextResponse.json({ app: appName(request.uri), email, areas, edit: areas.filter((a) => access.areas[a] === 'edit'), markup: access.markup === true });
    return NextResponse.json({ redirect: `${ASSISTANT_URL}/authorize/complete?grant=${encodeURIComponent(makeGrant(body.request, email))}` });
  } catch (e) {
    console.error('[assistant/connect]', (e as Error).message);
    return NextResponse.json({ message: 'Could not connect just now. Try again.' }, { status: 502 });
  }
}
