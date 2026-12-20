/**
 * Who may use Room Mappings without being a full admin.
 *
 * Server-side allowlist, keyed on the signed-in email like the certifier list,
 * because custom claims need admin SDK access to lumeniq-platform.
 * CONSOLE_ROOM_MAPPER_EMAILS, comma separated, overrides the default.
 */
const DEFAULT_ROOM_MAPPERS = 'tanmay@firstclass.com.au';

export function isRoomMapperEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const raw = process.env.CONSOLE_ROOM_MAPPER_EMAILS ?? DEFAULT_ROOM_MAPPERS;
  const set = new Set(raw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  return set.has(String(email).trim().toLowerCase());
}

export const ROOM_MAPPINGS_PATH = '/console/hotels/room-mappings';
