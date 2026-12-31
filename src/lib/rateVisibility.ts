/**
 * Dearer rates a consultant never needs to see (Tina), within one room and one
 * meal plan:
 *  1. a non-refundable rate at or above the cheapest refundable one;
 *  2. a member non-refundable rate at or above the cheapest public rate of the
 *     same supplier. A member REFUNDABLE rate always stays.
 *
 * `price` is what the guest pays in full, charges paid at the resort included.
 * Without them Niyama's 7,521 rate (transfer inside the price) was hidden by a
 * refundable one that looked cheaper but costs 8,020 with its transfer
 * (Tanmay, 31 Dec 2026).
 */
export type VisRate = {
  supplier?: string | null;
  ratePlan?: string | null;
  refundable?: boolean | null;
  _channel?: string;
};

const lower = (m: Map<string, number>, k: string, v: number) => {
  const cur = m.get(k);
  if (cur === undefined || v < cur) m.set(k, v);
};

export function hideDearer<T extends VisRate>(
  list: T[],
  price: (r: T) => number,
  hasChannels: (supplier?: string | null) => boolean,
): T[] {
  const meal = (r: T) => r.ratePlan || 'nomeal';
  const pubKey = (r: T) => `${(r.supplier || '').toLowerCase()}|${meal(r)}`;
  const refundable = new Map<string, number>();
  const pub = new Map<string, number>();
  for (const r of list) {
    const p = price(r);
    if (!(p > 0)) continue;
    if (r.refundable) lower(refundable, meal(r), p);
    if (r._channel === 'b2c') lower(pub, pubKey(r), p);
  }
  const kept = list.filter((r) => {
    const p = price(r);
    if (!(p > 0) || r.refundable) return true;
    if (p >= (refundable.get(meal(r)) ?? Infinity)) return false;
    return r._channel === 'b2c' || !hasChannels(r.supplier) || p < (pub.get(pubKey(r)) ?? Infinity);
  });
  // Never empty a room card.
  return kept.length ? kept : list;
}
