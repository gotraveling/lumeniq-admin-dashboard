/**
 * Who counts as FirstClass staff, from a verified Firebase ID token.
 *
 * A valid token alone proves nothing about the person: until self sign-up was
 * switched off on lumeniq-platform, anyone could mint an account with the
 * console's public web key and call every route. So a route that acts for staff
 * needs one of:
 *
 *   - a role custom claim. Claims can only be set with the Admin SDK, so any
 *     role at all was granted by us (admin, super_admin, consultant, ...).
 *   - a verified @firstclass.com.au address. Verified, because an existing
 *     account can be renamed to any address it likes; only the mailbox owner
 *     (or an admin creating the login, see create-console-user.js) can verify.
 *
 *   - an address on CONSOLE_STAFF_EMAILS (comma separated, server-side), for an
 *     admin-made login that never verified its mailbox. Defaults to the shared
 *     test login. Addresses are unique in Firebase, so nobody can rename into one.
 *
 * Certifiers are handled separately (certifierPolicy) and never count as staff.
 *
 * Pure and dependency-free so it can be unit tested without firebase-admin.
 */

export const STAFF_EMAIL_DOMAIN = '@firstclass.com.au';

export type StaffClaims = {
  email?: unknown;
  email_verified?: unknown;
  role?: unknown;
};

export function hasRoleClaim(claims: StaffClaims): boolean {
  return typeof claims.role === 'string' && claims.role.trim() !== '';
}

export function isVerifiedStaffEmail(claims: StaffClaims): boolean {
  if (claims.email_verified !== true) return false;
  if (typeof claims.email !== 'string') return false;
  return claims.email.trim().toLowerCase().endsWith(STAFF_EMAIL_DOMAIN);
}

const DEFAULT_STAFF_EMAILS = 'test@firstclass.com.au';

export function isListedStaffEmail(claims: StaffClaims): boolean {
  if (typeof claims.email !== 'string') return false;
  const raw = process.env.CONSOLE_STAFF_EMAILS ?? DEFAULT_STAFF_EMAILS;
  const set = new Set(raw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  return set.has(claims.email.trim().toLowerCase());
}

export function isStaff(claims: StaffClaims): boolean {
  return hasRoleClaim(claims) || isVerifiedStaffEmail(claims) || isListedStaffEmail(claims);
}
