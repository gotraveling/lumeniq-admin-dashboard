/**
 * Airfare-only logins (role claim 'airfare', e.g. Alex): the console is the
 * Flight rules screen and nothing else. No hotels, bookings, nets or settings.
 *
 * Pure and dependency-free so the request proxy (src/proxy.ts), the verified
 * route check (apiAuth.requireConsoleUser) and the console shell share it.
 * The role is a custom claim, so only an admin with the Admin SDK can grant it.
 */

export const AIRFARE_ROLE = 'airfare';

export function isAirfareRole(role: unknown): boolean {
  return role === AIRFARE_ROLE;
}

/** The only API paths an airfare login may call. */
export function airfareMayCall(pathname: string): boolean {
  // /api/assistant/connect signs them in to the assistant; their own access row decides what it shows.
  return pathname === '/api/console/me' || pathname === '/api/assistant/connect' || pathname === '/api/assistant/keys' || pathname === '/api/flights' || pathname.startsWith('/api/flights/');
}

/** The only console pages an airfare login may open. */
export function airfareMayOpen(pathname: string): boolean {
  // Amadeus activity shows what every consultant does, so it is for admins.
  if (pathname === '/console/flights/amadeus' || pathname.startsWith('/console/flights/amadeus/')) return false;
  return pathname === '/console/flights' || pathname.startsWith('/console/flights/');
}
