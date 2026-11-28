'use client';
import { auth } from '@/lib/firebase';

/**
 * Send the signed-in user's Firebase token on every request to our own /api.
 *
 * Those routes attach the engine's privileged key on the way out, so each one
 * checks the token (lib/apiAuth). Patching fetch once means every existing call
 * site carries it without changing, and it only ever goes to our own /api
 * paths, never to a third party. Used by the console shell and the legacy
 * /admin layout.
 */
export function installApiAuthFetch() {
  if (typeof window === 'undefined') return;
  const w = window as typeof window & { __consoleFetchPatched?: boolean };
  if (w.__consoleFetchPatched) return;
  w.__consoleFetchPatched = true;

  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const sameOriginApi = url.startsWith('/api/') || url.startsWith(`${window.location.origin}/api/`);
    if (!sameOriginApi) return original(input, init);
    try {
      // On page load Firebase restores the session asynchronously; a request
      // fired before that would go out with no token and get a 401.
      if (!auth.currentUser) await auth.authStateReady();
      const token = await auth.currentUser?.getIdToken();
      if (!token) return original(input, init);
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      headers.set('Authorization', `Bearer ${token}`);
      return original(input, { ...init, headers });
    } catch {
      // A token we cannot mint is the server's problem to reject, not a
      // reason to swallow the request here.
      return original(input, init);
    }
  };
}
