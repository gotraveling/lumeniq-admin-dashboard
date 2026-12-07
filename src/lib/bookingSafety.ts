import 'server-only';

/**
 * Booking safety, console side: who may approve held bookings, and the check
 * of an emailed step-up code before the console books or approves.
 *
 * Codes live in the booking engine (services/bookingSafety.js): issued to the
 * signed-in user's own address, single use, ten minutes. lumeniq-platform has
 * no Identity Platform, so Firebase TOTP MFA is not available; the emailed code
 * is the second factor.
 */

const BOOKING_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://booking-engine-api-91901273027.australia-southeast1.run.app';
const API_KEY = process.env.BOOKING_ADMIN_API_KEY || process.env.BOOKING_API_KEY || '';
export const SAFETY_URL = `${BOOKING_API_URL}/api/admin/booking-safety`;

export function safetyHeaders(extra?: Record<string, string>) {
  return { 'X-API-Key': API_KEY, 'X-Admin-Key': API_KEY, 'Content-Type': 'application/json', ...extra };
}

export { isApprover } from './approverPolicy';

export type StepUpPurpose = 'booking' | 'approval';

/** Checks and consumes the code. Never throws. */
export async function verifyStepUp(
  email: string | null,
  code: unknown,
  purpose: StepUpPurpose
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!email) return { ok: false, reason: 'no_email' };
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return { ok: false, reason: 'missing' };
  try {
    const r = await fetch(`${SAFETY_URL}/step-up/verify`, {
      method: 'POST',
      headers: safetyHeaders(),
      body: JSON.stringify({ email, code: code.trim(), purpose }),
      cache: 'no-store',
    });
    const j = await r.json().catch(() => ({}));
    return r.ok && j?.success ? { ok: true } : { ok: false, reason: j?.reason || `http_${r.status}` };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}

const REASONS: Record<string, string> = {
  missing: 'Enter the 6-digit code we emailed you.',
  wrong_code: 'That code is not right. Check the email and try again.',
  expired: 'That code has expired. Ask for a new one.',
  too_many_attempts: 'Too many wrong tries. Ask for a new code.',
  already_used: 'That code was already used. Ask for a new one.',
  no_code: 'Ask for a code first.',
  no_email: 'This login has no email address, so it cannot get a code.',
};

export function stepUpMessage(reason: string): string {
  return REASONS[reason] || 'Could not check the code. Try again.';
}
