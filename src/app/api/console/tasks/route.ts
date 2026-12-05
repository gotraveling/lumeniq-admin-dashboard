import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleUser, actorEmail } from '@/lib/apiAuth';
import { tasksFor, dismiss, type Audience } from '@/lib/consoleTasks';

/**
 * The "Needs attention" box (src/lib/consoleTasks.ts).
 *
 * GET  → { groups, failed } for the signed-in person: admins see every source,
 *        a room mapper sees room mapping items, a consultant sees nothing.
 * POST { task_key, count?, fingerprint?, snooze_days?: 1 | 7 } → dismiss or snooze.
 */
const ADMIN_ROLES = new Set(['super_admin', 'admin', 'firstclass_admin']);

function audienceOf(user: { admin: boolean; role: string | null; roomMapper: boolean }): Set<Audience> {
  const a = new Set<Audience>();
  if (user.admin || ADMIN_ROLES.has(user.role || '')) a.add('admin');
  if (user.roomMapper) a.add('mapper');
  return a;
}

export async function GET(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  const email = actorEmail(auth.user).toLowerCase();
  const data = await tasksFor(email, audienceOf(auth.user));
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth.response;
  if (!audienceOf(auth.user).size) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.task_key !== 'string' || !body.task_key.trim()) {
    return NextResponse.json({ error: 'task_key is required' }, { status: 400 });
  }
  try {
    await dismiss(actorEmail(auth.user).toLowerCase(), body);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error('[console/tasks POST]', e?.message);
    return NextResponse.json({ error: 'dismiss_failed' }, { status: 502 });
  }
}
