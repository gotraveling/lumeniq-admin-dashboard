const list = (a: string[]) => (a.length > 3 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} more` : a.join(', '));

/** What hiding a photo did on the rooms, from hotel-api's reply. */
export function hideNote(d: { rooms?: string[]; kept?: string[]; unchecked?: number }): string {
  const out = ['Hidden.'];
  if (d.rooms?.length) out.push(`Also hidden on: ${list(d.rooms)}.`);
  if (d.kept?.length) out.push(`Still showing on: ${list(d.kept)}. It is the only photo there, so that room is now on the Photos to improve list.`);
  if (d.unchecked === -1) out.push('The room photos could not be checked. Show it and hide it again to retry.');
  else if (d.unchecked) out.push(`${d.unchecked} room or hotel photos could not be checked.`);
  return out.join(' ');
}
