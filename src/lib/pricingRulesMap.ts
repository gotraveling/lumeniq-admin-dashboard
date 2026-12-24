// Mapping between the console's pricing-rule shape and the AUTHORITATIVE
// booking-engine `pricing_rules` model (the one pricingService.js applies).
//
// The engine matches a hotel against rule.hotel_filter on these keys (ALL must
// match), then applies the SINGLE highest-`priority` matching rule:
//     country, city, star_rating (minimum), supplier, hotel_id, hotel_code, canonical_id
// hotel_id matches against EVERY supplier hotel_id of the same canonical
// property, not just the one the rule names — a hotel carried by two suppliers
// has one id per supplier and the rule may have been written against either.
// markup: rule_type ('percentage'|'fixed_amount') + markup_percentage|markup_fixed_amount.
// (min_rate/max_rate/date_range columns exist but are NOT used by the matcher.)

export const TENANT = 'default';

export type RuleConditions = {
  hotel_id?: number;
  // The merged property this rule was written for. Stored alongside hotel_id
  // so the rule's intent survives even if the surface id changes supplier.
  canonical_id?: number;
  hotel_code?: string;
  hotel_name?: string; // display-only; matcher ignores it
  country?: string;
  city?: string;
  star_rating?: number; // minimum
  supplier?: string;
};

// Which rates of the hotel a rule is for (engine rateMatchesFilter). Written
// by Manage hotel in B2B search; this page passes it through untouched, so
// editing a breakfast-only or member-rates-only rule never widens it.
export type RoomFilter = {
  ratePlan?: string | string[];
  roomName?: string;
  roomNameContains?: string;
  refundable?: boolean;
  rateAccount?: string;
} | null;

export type ConsoleRule = {
  id: number;
  name: string;
  markup_type: 'percentage' | 'fixed_amount';
  markup_value: number;
  priority: number;
  is_active: boolean;
  conditions: RuleConditions;
  room_filter?: RoomFilter;
};

// The suppliers a rule can be limited to (the engine's supplier keys).
export const SUPPLIERS: { key: string; label: string }[] = [
  { key: 'ratehawk', label: 'RateHawk' },
  { key: 'hummingbird', label: 'Hummingbird' },
  { key: 'hotelbeds', label: 'Hotelbeds' },
  { key: 'gotravel', label: 'Go Travel' },
];
export const supplierLabel = (k?: string) => SUPPLIERS.find((x) => x.key === k)?.label || k || '';

/** Plain words for a room filter: "breakfast", "rooms containing \"Reef\"", "member rates only". */
export function roomFilterSummary(f: RoomFilter | undefined): string {
  if (!f || !Object.keys(f).length) return '';
  const parts: string[] = [];
  const MEAL: Record<string, string> = { nomeal: 'room only', roomonly: 'room only', breakfast: 'breakfast', halfboard: 'half board',
    'half-board': 'half board', fullboard: 'full board', 'full-board': 'full board', allinclusive: 'all inclusive', 'all-inclusive': 'all inclusive' };
  if (f.ratePlan != null) parts.push((Array.isArray(f.ratePlan) ? f.ratePlan : [f.ratePlan]).map((m) => MEAL[String(m).toLowerCase()] || m).join(' or '));
  if (f.roomName) parts.push(`room "${f.roomName}"`);
  if (f.roomNameContains) parts.push(`rooms containing "${f.roomNameContains}"`);
  if (f.refundable != null) parts.push(f.refundable ? 'refundable rates' : 'non-refundable rates');
  if (f.rateAccount === 'cug') parts.push('member rates only');
  else if (f.rateAccount) parts.push(`${f.rateAccount} rates`);
  return parts.join(', ');
}

export type Tier = 'hotel' | 'destination' | 'supplier' | 'stars' | 'global';

// Specificity tier — drives the cascade display + default priority.
export function tierOf(c: RuleConditions = {}): Tier {
  if (c.hotel_id != null || c.hotel_code) return 'hotel';
  if (c.country || c.city) return 'destination';
  if (c.supplier) return 'supplier';
  if (c.star_rating) return 'stars';
  return 'global';
}

// Supplier and star rating share 20, as the single "segment" tier did, so no
// existing rule changes order.
export const TIER_PRIORITY: Record<Tier, number> = { hotel: 40, destination: 30, supplier: 20, stars: 20, global: 10 };

// Member rates (RateHawk closed user group) can carry their own markup at any
// level. A member rule sits just above the all-rates rule of its own level, so
// at that level it is the one member rates get, but a narrower rule still
// overrides it (a hotel's own markup beats a RateHawk-wide member rule). One
// hotel's member rule is 112, the same as the Compare suppliers box writes,
// above the hotel's own rule (100).
export const isMemberOnly = (f: RoomFilter | undefined) => !!f && f.rateAccount === 'cug';
// The rule's rate limit after the form's Rates choice: meal plan / room limits
// stay exactly as they were; only the member part is set or cleared.
export function withRates(f: RoomFilter | undefined, memberOnly: boolean): RoomFilter {
  const { rateAccount: _drop, ...rest } = f || {};
  void _drop;
  const out = { ...rest, ...(memberOnly ? { rateAccount: 'cug' } : {}) };
  return Object.keys(out).length ? out : null;
}
export const autoPriority = (tier: Tier, memberOnly: boolean) =>
  memberOnly ? (tier === 'hotel' ? 112 : TIER_PRIORITY[tier] + 2) : TIER_PRIORITY[tier];

export function toConsole(be: any): ConsoleRule {
  const hf = be.hotel_filter || {};
  const markup_type: ConsoleRule['markup_type'] = be.rule_type === 'fixed_amount' ? 'fixed_amount' : 'percentage';
  return {
    id: be.id,
    name: be.rule_name || '',
    markup_type,
    markup_value: Number(markup_type === 'percentage' ? be.markup_percentage : be.markup_fixed_amount) || 0,
    priority: be.priority ?? 5,
    is_active: be.is_active !== false,
    room_filter: be.room_filter && Object.keys(be.room_filter).length ? be.room_filter : null,
    conditions: {
      hotel_id: hf.hotel_id != null ? Number(hf.hotel_id) : undefined,
      canonical_id: hf.canonical_id != null ? Number(hf.canonical_id) : undefined,
      hotel_code: hf.hotel_code,
      hotel_name: hf.hotel_name,
      country: hf.country,
      city: hf.city,
      star_rating: hf.star_rating != null ? Number(hf.star_rating) : undefined,
      supplier: hf.supplier,
    },
  };
}

export function toBackend(input: Partial<ConsoleRule>) {
  const c = input.conditions || {};
  const hotel_filter: Record<string, any> = {};
  if (c.hotel_id != null && `${c.hotel_id}` !== '') hotel_filter.hotel_id = Number(c.hotel_id);
  if (c.canonical_id != null && `${c.canonical_id}` !== '') hotel_filter.canonical_id = Number(c.canonical_id);
  if (c.hotel_code) hotel_filter.hotel_code = String(c.hotel_code).trim();
  if (c.hotel_name) hotel_filter.hotel_name = String(c.hotel_name).trim();
  if (c.country) hotel_filter.country = String(c.country).trim().toUpperCase();
  if (c.city) hotel_filter.city = String(c.city).trim();
  if (c.star_rating) hotel_filter.star_rating = Number(c.star_rating);
  if (c.supplier) hotel_filter.supplier = String(c.supplier).trim();

  const isPct = input.markup_type !== 'fixed_amount';
  const tier = tierOf(c);
  return {
    tenant_id: TENANT,
    rule_type: isPct ? 'percentage' : 'fixed_amount',
    rule_name: input.name?.trim() || (autoName(c, tier) + (isMemberOnly(input.room_filter) ? ' — member rates' : '')),
    markup_percentage: isPct ? input.markup_value : null,
    markup_fixed_amount: isPct ? null : input.markup_value,
    hotel_filter,
    room_filter: input.room_filter && Object.keys(input.room_filter).length ? input.room_filter : null,
    date_range: null,
    priority: input.priority != null ? input.priority : autoPriority(tier, isMemberOnly(input.room_filter)),
  };
}

function autoName(c: RuleConditions, tier: Tier): string {
  if (tier === 'hotel') return c.hotel_name || `Hotel ${c.hotel_id ?? c.hotel_code}`;
  if (tier === 'destination') return [c.city, c.country].filter(Boolean).join(', ');
  if (tier === 'supplier' || tier === 'stars') return [c.star_rating ? `${c.star_rating}★+` : '', supplierLabel(c.supplier)].filter(Boolean).join(' ');
  return 'Global markup';
}

// Same logic the engine uses — for the console's "which rule wins?" preview.
// Mirrors pricingService.hotelMatchesFilter; keep the two in step.
export function matchesHotel(
  c: RuleConditions,
  h: {
    hotel_id?: number;
    canonical_id?: number;
    // Every supplier hotel_id of this property. A rule naming any one of them
    // governs all of them.
    canonical_hotel_ids?: number[];
    country?: string;
    city?: string;
    star_rating?: number;
    supplier?: string;
  }
): boolean {
  const propertyIds = new Set<number>(
    [h.hotel_id, ...(h.canonical_hotel_ids || [])].map(Number).filter(n => Number.isFinite(n))
  );
  // canonical_id is enforced only when both sides carry one, so an unresolved
  // hotel can't silently lose its markup and fall through to the global rule.
  if (c.canonical_id != null && h.canonical_id != null
      && Number(c.canonical_id) !== Number(h.canonical_id)) return false;
  if (c.hotel_id != null && !propertyIds.has(Number(c.hotel_id))) return false;
  if (c.country && (h.country || '').toUpperCase() !== c.country.toUpperCase()) return false;
  if (c.city && (h.city || '').toLowerCase() !== c.city.toLowerCase()) return false;
  if (c.star_rating && Number(h.star_rating || 0) < Number(c.star_rating)) return false;
  if (c.supplier && h.supplier !== c.supplier) return false;
  return true;
}
