// What the hotel's own website showed for a room a supplier has no photo of
// (hotel-api lib/hotelSiteCheck), in words for the person checking the pair.
export type SiteCheck = { verdict: string; room?: string | null; url?: string | null; photos?: number; shows?: string; why?: string | null };

export function roomSiteNote(s: SiteCheck | null | undefined): { text: string; url: string | null } | null {
  if (!s) return null;
  const url = s.url && /^https?:\/\//.test(s.url) ? s.url : null;
  const name = s.room ? ` “${s.room}”` : '';
  if (s.verdict === 'same' && s.shows === 'room') return { text: `photos of${name} look like the same room`, url };
  // The hotel may have refurbished since the supplier's photos, so this only asks for a look.
  if (s.verdict === 'different') return { text: `photos of${name} look different, please check`, url };
  if (s.room) return { text: `lists${name}, please compare the photos there`, url };
  if (s.why === 'room not found on the website') return { text: 'room not found there', url };
  return { text: 'could not be read', url };
}
