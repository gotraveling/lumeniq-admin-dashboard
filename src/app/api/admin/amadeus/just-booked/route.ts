import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireConsoleAdmin } from '@/lib/apiAuth';

/**
 * Puts one Amadeus trip on the website's Just Booked review list, as the
 * signed-in person's own WordPress user (firstclass-wp mu-plugins/fc-muli-bridge.php).
 * Nothing shows on the website until an editor posts it there.
 */
const WP_URL = (process.env.WP_URL || 'https://wp.firstclass.com.au').replace(/\/$/, '');
const fail = (message: string, status: number) => NextResponse.json({ error: 'just_booked', message }, { status });
const ERRORS: Record<string, string> = {
  no_user: 'Your console email has no WordPress editor login. Ask an admin to link your WordPress user.',
  not_configured: 'The Just Booked review is not available right now.',
};

function wpLogin(email: string): string {
  let map: Record<string, string> = {};
  try { map = JSON.parse(process.env.WP_LOGINS || '{}'); } catch { console.error('[just-booked] WP_LOGINS is not JSON'); }
  return String(map[email.toLowerCase()] || email).toLowerCase();
}

export async function POST(request: NextRequest) {
  const auth = await requireConsoleAdmin(request);
  if ('response' in auth) return auth.response;
  const secret = process.env.WP_BRIDGE_SECRET;
  if (!secret) return fail('The website connection is not set up on this server.', 503);
  if (!auth.user.email) return fail(ERRORS.no_user, 403);
  const b = await request.json().catch(() => null);
  if (!b || typeof b !== 'object') return fail('That could not be read.', 400);
  // Only what the website may show is passed on.
  const fare = { stops: b.stops, airlines: b.airlines, cabin: b.cabin, depart: b.depart, back: b.back, price: b.price, rtw: !!b.rtw, private: !!b.private };
  const raw = JSON.stringify({ login: wpLogin(auth.user.email), op: 'just_booked', fare });
  const time = String(Math.floor(Date.now() / 1000));
  const sign = createHmac('sha256', secret).update(`${time}.${raw}`).digest('hex');
  let res: Response;
  try {
    res = await fetch(`${WP_URL}/wp-json/fc-muli/v1/call`, {
      method: 'POST', body: raw, cache: 'no-store', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/json', 'X-Muli-Time': time, 'X-Muli-Sign': sign },
    });
  } catch {
    return fail('The website did not answer. Check Just Booked review before sending it again.', 502);
  }
  const j = await res.json().catch(() => ({}));
  if (res.ok && j.result) return NextResponse.json(j.result);
  console.error(`[just-booked] HTTP ${res.status} ${j.error || ''}`);
  if (j.error === 'bad_value' && j.message) return fail(j.message, 400);
  return fail(ERRORS[j.error] || 'The website could not save that.', 502);
}
