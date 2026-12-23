import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { getApps, initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { isCertifierEmail, certifierMayCall } from './certifierPolicy';
import { isRoomMapperEmail } from './roomMapperPolicy';
import { isContentEditorEmail } from './contentEditorPolicy';
import { isStaff } from './staffPolicy';
import { isAirfareRole, airfareMayCall } from './airfarePolicy';

/**
 * Server-side proof of who is calling.
 *
 * Every route under src/app/api attaches the engine's privileged API key on the
 * way out. Until now the only thing standing in front of them was a role check
 * in the browser, which stops a consultant clicking the wrong button and stops
 * nobody else: the console is deployed with public ingress, so a plain curl to
 * the Cloud Run URL could cancel a booking, rewrite markup or move the FX rate.
 *
 * So each sensitive route now asks this, and this verifies a real Firebase ID
 * token against the lumeniq-platform project. firebase-admin was already a
 * dependency; it was never wired up.
 *
 * The browser sends the token because the console patches fetch once at start
 * up (see consoleFetch in src/app/console/_shell.tsx) — no call site changed.
 */

const PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
  'lumeniq-platform';

function adminAuth() {
  if (!getApps().length) {
    // On Cloud Run this picks up the service account automatically. Verifying a
    // token needs only the project id and Google's public keys, so no key file
    // and no signing permission is required.
    initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
  }
  return getAuth();
}

export type ConsoleUser = {
  uid: string;
  email: string | null;
  admin: boolean;
  /** The role custom claim, as the console's useConsoleRole reads it. */
  role: string | null;
  /** A Hotelbeds certifier: may use /console/hotelbeds and nothing else. */
  certifier: boolean;
  /** Not an admin, but may use Room Mappings (roomMapperPolicy). */
  roomMapper: boolean;
  /** Not an admin, but may edit Editorial Content and Collections (contentEditorPolicy). */
  contentEditor: boolean;
  /** FirstClass staff: a role claim or a verified @firstclass.com.au address (staffPolicy). */
  staff: boolean;
};

// Hotelbeds' certifiers sign in to this console to test our integration. They
// may see the Hotelbeds screens and nothing else: no other supplier, no net
// price or markup, no bookings. Keyed on the signed-in email because setting a
// custom claim needs admin SDK access to lumeniq-platform we do not always have.
// The rule itself lives in certifierPolicy so src/proxy.ts can share it.
export { isCertifierEmail, certifierMayCall };

/**
 * Returns the caller, or null when the token is missing, malformed, expired or
 * from another project. Never throws: a route decides what to do about it.
 */
export async function getConsoleUser(request: NextRequest): Promise<ConsoleUser | null> {
  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  try {
    const decoded = await adminAuth().verifyIdToken(token);
    const certifier = isCertifierEmail(decoded.email);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      // Set as a custom claim; see the console-users memory note for how.
      // A certifier is never an admin, whatever claims the account carries.
      admin: !certifier && (decoded.admin === true || decoded.role === 'admin'),
      role: certifier ? null : (typeof decoded.role === 'string' ? decoded.role : null),
      certifier,
      roomMapper: !certifier && isRoomMapperEmail(decoded.email),
      contentEditor: !certifier && isContentEditorEmail(decoded.email),
      staff: !certifier && isStaff(decoded),
    };
  } catch {
    return null;
  }
}

/**
 * Guard for a route handler. Returns either the caller or the 401 to return.
 *
 *   const auth = await requireConsoleUser(request);
 *   if ('response' in auth) return auth.response;
 *   // auth.user.email is now trustworthy
 */
export async function requireConsoleUser(
  request: NextRequest
): Promise<{ user: ConsoleUser } | { response: NextResponse }> {
  const user = await getConsoleUser(request);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: 'unauthorized', message: 'Sign in to the console to do that.' },
        { status: 401 }
      ),
    };
  }
  // Every route that proves its caller here refuses a certifier unless it is
  // one of theirs, so a new route is closed to them by default.
  if (user.certifier) {
    if (!certifierMayCall(request.nextUrl.pathname)) return { response: certifierForbidden() };
    return { user };
  }
  // An airfare-only login reaches the flight routes and nothing else.
  if (isAirfareRole(user.role) && !airfareMayCall(request.nextUrl.pathname)) {
    return {
      response: NextResponse.json(
        { error: 'forbidden', message: 'This login can use the Flight rules screen only.' },
        { status: 403 }
      ),
    };
  }
  // A valid token is not enough: it must belong to staff (staffPolicy).
  if (!user.staff) {
    return {
      response: NextResponse.json(
        { error: 'forbidden', message: 'This login has no access to the console. Ask an admin.' },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export function certifierForbidden(): NextResponse {
  return NextResponse.json(
    { error: 'forbidden', message: 'This login can use the Hotelbeds screens only.' },
    { status: 403 }
  );
}

/**
 * The consultant's own address, proven rather than claimed.
 *
 * Several engine routes record who did something from the x-consultant-email
 * header. That header is whatever the browser chose to send, so anything
 * written from it is a claim. Prefer this.
 */
export function actorEmail(user: ConsoleUser, fallback?: string | null): string {
  return user.email || fallback || user.uid;
}

const ADMIN_ROLES = new Set(['super_admin', 'admin', 'firstclass_admin']);

/** requireConsoleUser, and a console admin (the roles in useConsoleRole). */
export async function requireConsoleAdmin(request: NextRequest): Promise<{ user: ConsoleUser } | { response: NextResponse }> {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth;
  if (auth.user.admin || ADMIN_ROLES.has(auth.user.role || '')) return auth;
  return { response: NextResponse.json({ success: false, error: 'Only an admin can use this page.' }, { status: 403 }) };
}

const isAdminUser = (u: ConsoleUser) => u.admin || ADMIN_ROLES.has(u.role || '');

/**
 * requireConsoleUser, and an admin or a content editor (contentEditorPolicy).
 * For the routes that change Editorial Content or Collections. With
 * allowRoomMapper, a room mapper passes too (room photos).
 */
export async function requireContentEditor(
  request: NextRequest,
  opts: { allowRoomMapper?: boolean } = {}
): Promise<{ user: ConsoleUser } | { response: NextResponse }> {
  const auth = await requireConsoleUser(request);
  if ('response' in auth) return auth;
  const u = auth.user;
  if (isAdminUser(u) || u.contentEditor || (opts.allowRoomMapper && u.roomMapper)) return auth;
  return { response: NextResponse.json({ success: false, error: 'Only an admin or a content editor can change this.' }, { status: 403 }) };
}
