import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser } from '@/lib/apiAuth';
import { accessFetch } from '@/lib/assistantAccess';
import { isApprover } from '@/lib/approverPolicy';

/** Who may use the staff assistant. Admins only, to read and to change. */
type Ctx = { params: Promise<{ email?: string[] }> };

async function forward(req: NextRequest, ctx: Ctx, write: boolean) {
  const auth = await requireConsoleUser(req);
  if ('response' in auth) return auth.response;
  if (!isApprover(auth.user)) return NextResponse.json({ error: 'Only an admin can see or change this.' }, { status: 403 });
  const email = (await ctx.params).email?.[0] ?? null;
  if (write && !email) return NextResponse.json({ error: 'Which person?' }, { status: 400 });
  try {
    const body = write ? { ...(await req.json()), updatedBy: auth.user.email || auth.user.uid } : undefined;
    const r = await accessFetch(email, write ? { method: 'PUT', body } : {});
    return NextResponse.json(await r.json(), { status: r.status });
  } catch (e) {
    console.error('[assistant-access]', (e as Error).message);
    return NextResponse.json({ error: 'Could not reach the access list. Try again.' }, { status: 502 });
  }
}

export const GET = (req: NextRequest, ctx: Ctx) => forward(req, ctx, false);
export const PUT = (req: NextRequest, ctx: Ctx) => forward(req, ctx, true);
