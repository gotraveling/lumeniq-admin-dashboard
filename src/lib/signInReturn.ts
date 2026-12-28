/** Sends people back to the page they opened, once they have signed in. */

const HOME = '/console';
const AREAS = ['/console', '/admin', '/assistant'];

/** The login address, remembering the page being opened now. */
export function signInPath(at: { pathname: string; search: string; hash: string } = window.location): string {
  const page = at.pathname + at.search + at.hash;
  return page === HOME ? '/auth/login' : `/auth/login?next=${encodeURIComponent(page)}`;
}

/** Where to go after signing in. Only our own pages: a link must not be able to send staff to another site. */
export function pageAfterSignIn(search: string): string {
  const next = new URLSearchParams(search).get('next');
  if (!next) return HOME;
  try {
    const base = 'https://console.invalid';
    const url = new URL(next, base);
    const ours = url.origin === base && AREAS.some((a) => url.pathname === a || url.pathname.startsWith(`${a}/`));
    return ours ? url.pathname + url.search + url.hash : HOME;
  } catch {
    return HOME;
  }
}
