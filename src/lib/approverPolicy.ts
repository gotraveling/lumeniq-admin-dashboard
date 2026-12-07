/**
 * Who may approve or reject bookings held for approval, and change the
 * booking-safety settings: an admin role claim (the same set useConsoleRole
 * treats as admin), never a certifier. Pure, so it can be unit tested.
 */
export const APPROVER_ROLES = new Set(['super_admin', 'admin', 'firstclass_admin']);

export function isApprover(user: { role: string | null; certifier: boolean }): boolean {
  return !user.certifier && !!user.role && APPROVER_ROLES.has(user.role);
}
