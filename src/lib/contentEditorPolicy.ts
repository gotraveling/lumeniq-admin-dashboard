/**
 * Who may edit hotel content without being a full admin: Editorial Content
 * (overrides, media, tags) and Collections (hotels, hero, places). Nothing
 * that changes money or who sees what: no pricing, visibility, bookings,
 * suppliers or settings.
 *
 * Server-side allowlist keyed on the signed-in email, like roomMapperPolicy,
 * because custom claims need admin SDK access to lumeniq-platform.
 * CONSOLE_CONTENT_EDITOR_EMAILS, comma separated, overrides the default.
 */
const DEFAULT_CONTENT_EDITORS = 'tanmay@firstclass.com.au';

export function isContentEditorEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const raw = process.env.CONSOLE_CONTENT_EDITOR_EMAILS ?? DEFAULT_CONTENT_EDITORS;
  const set = new Set(raw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  return set.has(String(email).trim().toLowerCase());
}

/** Console pages a content editor may open. */
export const CONTENT_EDITOR_PATHS = ['/console/hotels/editorial', '/console/hotels/collections'];

export function contentEditorMayOpen(pathname: string): boolean {
  return CONTENT_EDITOR_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
