import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * The signed notes passed between the console and the staff assistant
 * (staff-mcp, src/tokens.js: keep the two formats the same).
 *   request  made by the assistant: which app is connecting, where it returns
 *   grant    made here, once a signed-in person presses Allow
 */
const secret = () => {
  const s = process.env.ASSISTANT_GRANT_SECRET || '';
  if (s.length < 32) throw new Error('ASSISTANT_GRANT_SECRET is not set');
  return s;
};
const mac = (body: string) => createHmac('sha256', secret()).update(body).digest();
const now = () => Math.floor(Date.now() / 1000);

export function readRequest(token: unknown): { uri: string } | null {
  if (typeof token !== 'string' || token.length > 8000) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const got = Buffer.from(sig, 'base64url');
  const want = mac(body);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const d = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return d.t === 'request' && d.exp > now() && typeof d.uri === 'string' ? { uri: d.uri } : null;
  } catch {
    return null;
  }
}

export function makeGrant(request: string, email: string): string {
  const body = Buffer.from(JSON.stringify({ t: 'grant', request, email, iat: now(), exp: now() + 60, jti: randomUUID() })).toString('base64url');
  return `${body}.${mac(body).toString('base64url')}`;
}
