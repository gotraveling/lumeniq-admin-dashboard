'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuthState } from 'react-firebase-hooks/auth';
import { STAR_OPTIONS } from '@/lib/starOptions';
import { hideDearer } from '@/lib/rateVisibility';
import { markupForPrice, priceAtMarkup } from '@/lib/priceMarkup';
import { auth } from '@/lib/firebase';
import { Search, Star, MapPin, Loader2, ArrowLeft, Filter, Pencil, CheckCircle2, AlertTriangle, X, Plus, Maximize2, Minimize2, Image as ImageIcon, StickyNote, Ban,
  Bath, ShowerHead, Lock, Snowflake, Tv, Wind, Refrigerator, Wine, Shirt, Phone, Coffee, Sparkles, Ruler } from 'lucide-react';
import DestinationAutocomplete, { type DestinationAutocompleteHandle } from '@/components/console/DestinationAutocomplete';
import CountryPicker from '@/components/console/CountryPicker';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import DateRangePicker from '@/components/console/DateRangePicker';
import GuestSelector, { type RoomGuests } from '@/components/console/GuestSelector';
import { useConsoleRole } from '@/lib/useConsoleRole';
import { viaResizer } from '@/lib/imageUrl';
import { useHotelIdentity, LookalikeNotice } from '../../_hotelIdentity';
import { HotelMemberDiscounts, MemberPriceLines } from '../../_members';
import HotelInterests from '@/components/console/HotelInterests';

type HotelHit = {
  id: number;
  name: string;
  city?: string;
  country?: string;
  starRating?: number;
  image?: string | null;
  sources: string[];
  // Canonical-merge metadata (server-side dedupe): when the same
  // physical property has records under multiple suppliers, the
  // backend collapses them into one hit. linkedHotelIds names every
  // supplier id mapped to the canonical so the rates fan-out can
  // call each supplier.
  canonicalId?: number | null;
  linkedHotelIds?: number[];
  // Enriched after the compare call:
  priced?: {
    available: boolean;
    // Why a hotel came back unavailable, straight from the compare API
    // (`supplier_error` | `no_rates` | `no_data` | `hotel_excluded_from_search`).
    // `supplier_error`/`no_data` are TRANSIENT (supplier timeout / rate-limit /
    // cold start) — distinct from a genuine `no_rates` sold-out. We keep this so
    // a slow-but-working search isn't rendered as "0 bookable".
    reason?: string;
    // Set when `reason` is transient AND we have a retry pending for this hotel.
    // Retryable hotels render as still-resolving (skeleton), never as
    // "unavailable", so an in-flight retry can't make the page look empty.
    retryable?: boolean;
    supplier?: string;          // cheapest-supplier surfaced on the card (= cheapestSupplier from compare)
    sellNightly?: number;
    sellTotal?: number;
    // Derived AUD display layer (from pricing.aud) — primary figure on the
    // card. USD (sellNightly/sellTotal) shown small beneath. Never recomputed
    // here; rendered straight from the API.
    sellNightlyAud?: number;
    netNightlyAud?: number;
    netTotalAud?: number;
    /** 'supplier' = the AUD is the supplier's contracted figure, so their
     *  other currency is a conversion we asked for, not a real price. */
    audSource?: 'supplier' | 'converted' | null;
    sellTotalAud?: number;
    /** Transfer and city tax the guest pays at the hotel, in AUD. */
    atHotelAud?: number;
    fxRate?: number;
    netNightly?: number;
    netTotal?: number;
    markupPct?: number;
    /** Card fee % the engine built into sell (pricing.cardSurcharge). */
    cardPct?: number;
    currency?: string;
    roomTypeName?: string;
    ratePlan?: string;
    refundable?: boolean;
    breakfastIncluded?: boolean | null;
    cancellationDeadlineUtc?: string | null;
    supplierCancellationDeadlineUtc?: string | null;
    cancellationWindowClosed?: boolean | null;
    cancellationBufferDays?: number | null;
    // Transfer-bundled label on the cheapest rate (Hummingbird, e.g. "Seaplane");
    // null = room-only. Feeds the subtle "incl." note on the card.
    transferLabel?: string | null;
    ratesCount?: number;
    onRequest?: boolean;
    // Multi-supplier quotes (one per linked supplier). When length > 1
    // we render stacked quote rows on the card so consultant can
    // compare and pick. The recommended-by-score gets a gold border.
    quotes?: Quote[];
    // Cheapest rate carrying a supplier deal, across every supplier, from the
    // compare API. Often not the cheapest room (Soneva Fushi's deal is on its
    // 3+ bedroom villas), so the card shows it beside the "From" price.
    bestOffer?: BestOffer | null;
  };
};

type Quote = {
  supplier: string | null;
  available: boolean;
  reason?: string;
  rateKey?: string;
  roomTypeName?: string;
  sellNightly?: number;
  sellTotal?: number;
  // Derived AUD (from cheapestRate.pricing.aud) — display only.
  sellNightlyAud?: number;
  netNightlyAud?: number;
  netTotalAud?: number;
  netTotal?: number;
  /** 'supplier' = the AUD is the supplier's contracted figure, so their
   *  other currency is a conversion we asked for, not a real price. */
  audSource?: 'supplier' | 'converted' | null;
  sellTotalAud?: number;
  /** Transfer and city tax the guest pays at the hotel, in AUD. */
  atHotelAud?: number;
  fxRate?: number;
  netNightly?: number;
  markupPct?: number;
  /** Card fee % the engine built into sell (pricing.cardSurcharge). */
  cardPct?: number;
  markupAmount?: number;
  // Which pricing rule the engine actually applied. Read this instead of
  // inferring the source from hotel_control.markup_override_pct — that is a
  // different table and the two can disagree, which is what made Patina look
  // like "the markup didn't save".
  markupRuleId?: number | null;
  markupRuleName?: string | null;
  // On a merged property the winning rule can be written against a DIFFERENT
  // supplier hotel_id than the rate came from. Both are shown so that is
  // legible rather than mysterious.
  markupRuleHotelId?: number | null;
  markupMatchedHotelId?: number | null;
  markupViaCanonical?: boolean;
  currency?: string;
  ratePlan?: string;
  refundable?: boolean | null;
  breakfastIncluded?: boolean | null;
  cancellationDeadlineUtc?: string | null;
  supplierCancellationDeadlineUtc?: string | null;
  cancellationWindowClosed?: boolean | null;
  cancellationBufferDays?: number | null;
  ratesCount?: number;
  // Promo offer on the cheapest rate (the one the card price reflects), so the
  // search card can badge "offer applied". [{name, code}], Hummingbird only.
  offers?: Array<{ name: string | null; code: string | null }>;
  // Transfer-bundled label on the cheapest rate (Hummingbird, e.g. "Seaplane").
  // Present means the card price already includes that transfer; null = room-only.
  transferLabel?: string | null;
  // Promo economics on the cheapest rate (Hummingbird), admin/cug only, so the
  // "Why this price?" popover can show gross − discount = net.
  grossTotal?: number;
  discountAmount?: number;
};

type BestOffer = {
  supplier?: string;
  rateKey?: string;
  roomTypeName?: string;
  offers?: Array<{ name: string | null; code: string | null }>;
  pricing?: {
    sell?: { nightlyAmount?: number; totalAmount?: number; currency?: string };
    aud?: { nightlyAmount?: number; totalAmount?: number } | null;
  };
};

type AdminRate = {
  supplier: string;
  // RateHawk channel that produced this rate: 'cug' (member) or 'b2c'.
  // Drives the per-rate badge + which credentials prebook/booking use.
  _channel?: 'cug' | 'b2c';
  rateKey: string;
  roomTypeName: string;
  /** Supplier's own code for the room. Firmer than the name when asking later
   *  whether a rate on offer is the same product. */
  roomTypeCode?: string;
  // Precise sub-variant from static content (room_groups[].name on
  // RateHawk, room_types[].name on Hummingbird). RateHawk often
  // refines "Ocean Villa" → "Ocean Villa, 1 king bed, ocean view".
  // Frontend groups by this so view/bedding/floor variations become
  // separate cards instead of getting flattened.
  roomGroupName?: string | null;
  /** RateHawk room code (12 fields). Same room → same code on both channels. */
  rg_ext?: Record<string, number> | null;
  /** Display-only room name: a member rate borrows its public twin's name when
   *  both share one room code (alignMemberRoomNames). Never sent to booking. */
  displayRoomName?: string | null;
  ratePlan: string;
  refundable: boolean | null;
  breakfastIncluded: boolean;
  roomImage?: string | null;
  /** Every photo held for the matched room. roomImage is the first of these. */
  roomImages?: string[] | null;
  /** Facilities of the matched room, as supplier slugs ('private-bathroom',
   *  'air-conditioning', 'tv', …). Empty when the rate matched no static room. */
  roomAmenities?: string[] | null;
  /** Room size read from the supplier's room description, e.g. "125 m²".
   *  Null when the description gives none (all RateHawk rooms today). */
  roomSize?: { sqmMin: number; sqmMax: number; label: string } | null;
  /** Rooms left at this rate when the supplier gives a real count (RateHawk
   *  2-98). Null otherwise: RateHawk's 1 means "no count", not a last room. */
  roomsLeft?: number | null;
  /** The property's OWN rate name, when the supplier exposes it — RateHawk's
   *  room_name_info.original_rate_name, which is permissioned and currently
   *  null for us. roomTypeName stays the primary name; this is extra detail
   *  so a consultant can match what they see on the supplier's own portal. */
  originalRateName?: string | null;
  // Tier of rg_ext / name match that resolved roomImage + roomGroupName.
  // 'strict' = ETG §2.4 (all 12 rg_ext fields). Degraded tiers
  // (class_bedding / class) cover sandbox rg_ext drift on luxury cert
  // hotels — Valentin, ETG 2026-05-27. Surfaced behind ?debug=rgmatch.
  matchTier?: 'strict' | 'class_bedding' | 'class' | 'name' | 'none' | null;
  cancellationPolicy?: string | null;
  cancellationDeadlineUtc?: string | null;
  supplierCancellationDeadlineUtc?: string | null;
  cancellationWindowClosed?: boolean | null;
  cancellationBufferDays?: number | null;
  // On-request vs instant. Hummingbird stamps availabilityType='on_request'
  // when the property must confirm before booking; onRequest is the truthful
  // boolean the UI gates on — badge it and present as a REQUEST, never an
  // instant book/charge. RateHawk rates are free-sell → onRequest false.
  availabilityType?: string | null;
  onRequest?: boolean;
  /** Does the public hotel page show this rate? Decided by the booking engine
   *  (websiteRateKeys) on a public-price request; null/absent: not asked. */
  websiteSellable?: boolean | null;
  // ETG cert §6 — included/excluded split from supplier. Sidebar
  // itemises excluded taxes on top of the rate; included taxes are
  // already in pricing.sell.totalAmount and must never be re-summed.
  taxes?: {
    included?: Array<{ name?: string; type?: string; amount: number; currency?: string }>;
    excluded?: Array<{ name?: string; type?: string; amount: number; currency?: string }>;
    excludedTotal?: number;
    /** Excluded taxes in a currency OTHER than the rate's, per currency. Cash
     *  paid at the property in local money — never added to our total. */
    excludedAtHotel?: Array<{ currency: string; amount: number }>;
  } | null;
  /** RateHawk's Maldives transfer paid at the resort. `type` (Seaplane...) is
   *  named by the engine from Hummingbird's options for the same hotel, and
   *  only when they all use one way of getting there. */
  transferAtHotel?: { amount: number; currency: string; aud: number | null; type?: string } | null;
  /** City tax paid at the hotel that the website counts in its total. */
  taxAtHotel?: { amount: number; currency: string; aud: number | null } | null;
  /** Public (b2c) responses only: why the website leaves this rate out and
   *  what it shows instead. Engine: services/websiteReasons. */
  websiteReason?: WebsiteReason | null;
  pricing: {
    currency: string;
    net?: { totalAmount: number; nightlyAmount: number; aud?: AudBlock | null };
    sell?: { totalAmount: number; nightlyAmount: number };
    // Derived AUD display layer for the sell price (additive — USD sell above
    // is the booking basis and is unchanged). Render-only, never recomputed.
    aud?: AudBlock | null;
    // 'supplier' = the AUD is the supplier's own billing amount, untouched;
    // 'converted' = we multiplied by the configured fx rate.
    audSource?: 'supplier' | 'converted' | null;
    // Card fee built into sell (engine pricingService). Staff only; the
    // public routes never carry it. amount is native currency, aud beside it.
    cardSurcharge?: { percent: number; amount: number; aud?: number | null } | null;
    markup?: {
      type: string; value: number; amount: number; ruleName?: string; ruleId?: number | null;
      // What the rule that priced this rate reaches (engine ruleScopeOf).
      ruleScope?: { kind: 'global' | 'hotel' | 'narrowed'; ratePlans?: string[]; roomName?: string | null; roomNameContains?: string | null; rateAccount?: string | null; other?: boolean } | null;
    };
  };
  // Promotional OFFER metadata (Hummingbird deal.offers[]). Structured as
  // { name, code } so admins see which promo produced the price AND its supplier
  // reference code. `discountAmount`/`grossTotal` are in the rate's own currency
  // (pricing.currency). Present only when the supplier attached a promo.
  offers?: Array<{ name: string | null; code: string | null }>;
  discountAmount?: number;
  grossTotal?: number;
  // Transfer-bundled label (Hummingbird, e.g. "Seaplane"/"Speedboat"). Present
  // means the rate PRICE already includes that transfer. Absent = room-only
  // (RateHawk sells transfers separately). DISTINCT from the HotelControl
  // `transfer_type` field — this is the supplier rate's bundled-transfer label.
  transfer?: string | null;
};

// Derived AUD display block emitted by the backend (pricing.aud / net.aud).
type AudBlock = {
  nightlyAmount: number | null;
  totalAmount: number | null;
  currency: string;
  fxRate: number;
};

// Per-hotel control row (hotel-api /api/control). Numeric fields come back
// as STRINGS from postgres numeric/int columns — Number() them at the edge.
type NetworkStatus = 'active' | 'paused' | 'hidden' | 'deleted';
// Luxury curation ABOVE a five-star classification, where the star scale has
// run out of room. NOT a substitute for the star rating and not a review score:
// the star rating is the rating. Lower "3.5/4.5 star" tiers were tried and
// dropped — that number was TripAdvisor's review average, and we do not use
// review ratings.
type LuxuryTier = '5plus' | '5plusplus';
// Quick star chips next to the profile picker: 4★/5★ filter the real
// star_rating; 5★+/5★++ filter the curation luxury_tier.
type StarChip = '3' | '4' | '5' | '5plus' | '5plusplus';
// Single source of truth for the chip labels — used by both the chip row and
// the empty-state message so the "No hotels match X" line can never drift from
// the chip that's actually selected (the old inline ternary mislabelled 4★/5★
// as "5★++").
const TIER_LABELS: Record<StarChip, string> = {
  '3': '3★', '4': '4★', '5': '5★', '5plus': '5★+', '5plusplus': '5★++',
};
// 4★/5★ filter the real star_rating; 5★+/5★++ filter the curation luxury_tier.
const isCurationTier = (t: StarChip | null): boolean =>
  t === '5plus' || t === '5plusplus';

// Result-list sort + star filter. These work on the hits already loaded, unlike
// the tier chips above which change what the search asks for. 'recommended'
// is the backend's own order, untouched.
type ResultSort = 'recommended' | 'net' | 'client' | 'stars' | 'name';
const RESULT_SORTS: Array<{ value: ResultSort; label: string }> = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'net',         label: 'Lowest net' },
  { value: 'client',      label: 'Lowest client price' },
  { value: 'stars',       label: 'Stars high→low' },
  { value: 'name',        label: 'Name A–Z' },
];
type MinStars = 'any' | '4' | '5';
const MIN_STARS: Array<{ value: MinStars; label: string }> = [
  { value: 'any', label: 'Any stars' },
  { value: '4',   label: '4★+' },
  { value: '5',   label: '5★' },
];

// The AUD per-night figure a price sort compares, taken from the same quote
// the card leads with (cheapest available sell). AUD only: comparing a USD
// number against an AUD one would order the list wrongly. Null = no price to
// sort on yet (still loading, unavailable, or no AUD figure), and those go last.
// What the guest pays at the hotel (transfer, city tax) on top of a card rate.
function atHotelAudOf(r: any): number {
  return (r?.transferAtHotel?.aud ?? 0) + (r?.taxAtHotel?.aud ?? 0);
}
// Full price of a card quote, the same total the rate page shows.
function cardTotal(q?: { sellTotal?: number; sellTotalAud?: number; atHotelAud?: number } | null): number {
  if (!q) return Infinity;
  return q.sellTotalAud != null ? q.sellTotalAud + (q.atHotelAud ?? 0) : (q.sellTotal ?? Infinity);
}
function sortPriceAud(h: HotelHit, kind: 'net' | 'client'): number | null {
  const p = h.priced;
  if (!p || !p.available) return null;
  const quotes: Array<Quote | NonNullable<HotelHit['priced']>> =
    p.quotes && p.quotes.length > 0 ? p.quotes.filter(q => q.available) : [p];
  const best = [...quotes].sort((a, b) => cardTotal(a) - cardTotal(b))[0];
  if (!best) return null;
  const isAud = (best.currency || '').toUpperCase() === 'AUD';
  const v = kind === 'net'
    ? (best.netNightlyAud ?? (isAud ? best.netNightly : undefined))
    : (best.sellNightlyAud ?? (isAud ? best.sellNightly : undefined));
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
type ProximityTier = 'in-terminal' | 'connected' | 'walkable' | 'short-shuttle' | 'off-airport';
type HotelControl = {
  hotel_id?: number;
  network_status?: NetworkStatus | null;
  // Luxury curation tier: null (standard 5★) | '5plus' (5★+) | '5plusplus' (5★++).
  // Reflected to Meili by the backend so curated tier chips can filter on it.
  luxury_tier?: LuxuryTier | null;
  use_ratehawk?: boolean | null;
  // Generalized per-hotel supplier block list (text[] on hotel_control).
  // Supersedes use_ratehawk; use_ratehawk is kept written for back-compat.
  blocked_suppliers?: string[] | null;
  markup_override_pct?: string | number | null;
  /** Our star rating, overruling the supplier's (migration 038). */
  star_rating_override?: string | number | null;
  // admin-controlled "Recommended" sort override (migration 021)
  recommend_rank?: string | number | null;
  transfer_type?: string | null;
  transfer_included_override?: boolean | null;
  transfer_cost_adult?: string | number | null;
  transfer_cost_child?: string | number | null;
  transfer_currency?: string | null;
  transfer_duration?: string | null;
  transfer_notes?: string | null;
  airport_code?: string | null;
  airport_terminal?: string | null;
  proximity_tier?: ProximityTier | null;
  airside?: boolean | null;
  walk_minutes?: string | number | null;
  day_use?: boolean | null;
  internal_notes?: string | null;
  // Marketing / Offer (featured-product copy + advertised pricing window)
  promotion_name?: string | null;
  offers?: string[] | null;
  stay_from?: string | null;
  stay_until?: string | null;
  advertise_stay_until?: string | null;
  book_by?: string | null;
  min_nights?: string | number | null;
  package_nights?: string | number | null;
  terms_conditions?: string | null;
  competitor_comparison?: CompetitorRow[] | null;
  attributes?: Record<string, any> | null;
  updated_by?: string | null;
};

// A single competitor rate row for the featured-product comparison table.
// `inclusions` is the free text shown beside the price ("Room only, no
// transfer") — the whole point of the table is that competitors quote a lower
// number for less, so the price alone argues against us.
// `checked_at` is required in practice: publishing a rival's price is
// comparative advertising, and a stale figure is a problem, not just untidy.
// The card hides rows older than the staleness window rather than showing them.
type CompetitorRow = {
  name: string; rate: number | null; currency: string;
  transfer_included?: boolean; inclusions?: string; checked_at?: string;
};

// Suppliers an admin can block per-hotel. Scales: add a supplier here and it
// shows up in the Manage panel + badges with no other code changes.
const BLOCKABLE_SUPPLIERS: Array<{ key: string; label: string; color: string }> = [
  { key: 'ratehawk',    label: 'RateHawk',    color: '#7c3aed' },
  { key: 'hummingbird', label: 'Hummingbird', color: '#1f6feb' },
];

// Display names for supplier codes; anything else is capitalised.
const SUPPLIER_NAMES: Record<string, string> = {
  ratehawk: 'RateHawk', hummingbird: 'Hummingbird', hotelbeds: 'Hotelbeds', gotravel: 'Go Travel',
};
const supplierName = (k?: string | null) =>
  !k ? '' : SUPPLIER_NAMES[k.toLowerCase()] || k.charAt(0).toUpperCase() + k.slice(1);

// Member (cug) vs Non-Member (b2c) is a RateHawk pool distinction. Hummingbird
// quotes one price per rate, so the whole member/non-member idea — the badge on
// a row AND the "Compare non-member price" control — is meaningless when no
// RateHawk rate is on screen.
function hasChannelSplit(supplier?: string | null): boolean {
  return (supplier || '').toLowerCase() === 'ratehawk';
}

// RateHawk image URLs embed a literal `{size}` token (e.g.
// https://cdn.worldota.net/t/{size}/ostrovok/...) that must be substituted with
// a real ETG size before use, or the <img>/background URL is invalid and renders
// blank. Hummingbird URLs are already resolved, so this is a no-op for them.
// Common sizes: 240x240 (thumb), 1024x768 (large), x500, original.
// Tolerant of runtime shapes: a bare URL string, an {url}/{src} object, or null —
// anything non-stringy returns undefined (blank box) instead of throwing, since
// a thrown .replace would take down the whole results render.
function resolveImg(url: unknown, size = '240x240'): string | undefined {
  let s: unknown = url;
  if (s && typeof s === 'object') {
    s = (s as { url?: string; src?: string }).url ?? (s as { src?: string }).src ?? null;
  }
  if (typeof s !== 'string' || !s) return undefined;
  return s.replace('{size}', size);
}

// Normalize a control row's blocked suppliers into a lowercase string[] that
// also folds the legacy use_ratehawk===false flag into 'ratehawk', so existing
// data renders correctly during the transition.
function blockedSuppliersOf(c?: HotelControl | null): string[] {
  const set = new Set<string>();
  if (Array.isArray(c?.blocked_suppliers)) {
    for (const s of c!.blocked_suppliers!) {
      if (s != null && String(s).trim()) set.add(String(s).trim().toLowerCase());
    }
  }
  if (c?.use_ratehawk === false) set.add('ratehawk');
  return Array.from(set);
}

// Name-relevance score of a hotel name against the search query, so a
// hotel-NAME search ("Fairmont Quasar Istanbul") pins the property the
// consultant actually typed to the top instead of letting the cheapest
// unrelated "Fairmont …" win on price. Returns 0 for destination-style
// queries (a single word like "Dubai") so those keep cheapest-first order.
function nameMatchScore(name: string | null | undefined, query: string): number {
  const n = String(name || '').toLowerCase();
  const qn = String(query || '').toLowerCase().trim();
  const tokens = qn.split(/\s+/).filter((t) => t.length >= 3);
  // Single-token query → treat as a destination search; don't reorder by name.
  if (tokens.length < 2) return 0;
  let hits = 0;
  for (const t of tokens) if (n.includes(t)) hits++;
  // Whole-name exact match gets a decisive boost over partial token matches.
  const exact = n === qn ? 10 : 0;
  // The typed phrase, give or take two letters, appears in the name: that is
  // the hotel they meant. "hotel des cataratas" scored the same 2 for all five
  // Cataratas hotels (no name has "des"), so cheapest-first put Hotel das
  // Cataratas, the one Tina typed, last. Same rule as the booking engine.
  const near = foldName(qn).length >= 8 && phraseDistance(qn, n) <= 2 ? 5 : 0;
  return hits + exact + near;
}

// Accents, case and punctuation ignored.
function foldName(s: string): string {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Edit distance from the phrase to the closest stretch of the name.
function phraseDistance(q: string, name: string): number {
  const a = foldName(q), b = foldName(name);
  if (!a || !b) return Infinity;
  let prev: number[] = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.min(...prev);
}

// True when the hotel is in a state Tina should notice at a glance.
function controlFlagged(c?: HotelControl | null): boolean {
  if (!c) return false;
  const s = c.network_status;
  return (s === 'paused' || s === 'hidden' || s === 'deleted') || blockedSuppliersOf(c).length > 0;
}

function todayPlus(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// Local-time today as YYYY-MM-DD. We compare check-in against this to reject
// past dates. Uses local date parts (not toISOString, which is UTC and can be
// a day off near midnight).
function todayIso() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function isValidIsoDate(s: string | null | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// Snap an arbitrary checkIn/checkOut pair to a valid, present-or-future range.
// Rules: checkIn must be >= today; checkOut must be > checkIn (min 1 night).
// When checkIn is in the past we slide the WHOLE range forward by the same
// number of nights so the consultant keeps their requested length of stay.
// Returns the (possibly unchanged) range plus whether anything was snapped.
function normalizeRange(ci: string, co: string): { checkIn: string; checkOut: string; snapped: boolean } {
  const today = todayIso();
  let inDate = isValidIsoDate(ci) ? ci : todayPlus(30);
  let outDate = isValidIsoDate(co) ? co : '';
  let snapped = false;

  const nightsBetween = (a: string, b: string) => {
    const d1 = new Date(a + 'T00:00:00');
    const d2 = new Date(b + 'T00:00:00');
    return Math.round((d2.getTime() - d1.getTime()) / 86400000);
  };

  // Derive the desired length of stay before we move anything.
  let nights = isValidIsoDate(outDate) ? nightsBetween(inDate, outDate) : 0;
  if (nights < 1) nights = 3;

  // Reject past check-in: slide forward to today, preserving nights.
  if (inDate < today) {
    inDate = today;
    snapped = true;
  }

  const addDaysIso = (d: string, n: number) => {
    const dt = new Date(d + 'T00:00:00');
    dt.setDate(dt.getDate() + n);
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return `${dt.getFullYear()}-${m}-${day}`;
  };

  // Ensure checkOut is strictly after checkIn (min 1 night).
  if (!isValidIsoDate(outDate) || outDate <= inDate) {
    outDate = addDaysIso(inDate, nights);
    snapped = true;
  }

  return { checkIn: inDate, checkOut: outDate, snapped };
}

/** Name of one charge paid at the hotel: "Transfer (seaplane)", "City tax".
 *  Tina, Nov 2026: "list the transfer and city tax separately, and the type
 *  of transfer". RateHawk sends them as "transfer_fee" and "city_tax". */
function atHotelLabel(t: { name?: string; type?: string }, transferType?: string | null): string {
  const raw = String(t.name || t.type || 'Tax');
  if (/transfer/i.test(raw)) return transferType ? `Transfer (${transferType.toLowerCase()})` : 'Transfer';
  const words = raw.replace(/_/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export default function ConsoleSearchPage() {
  const [user] = useAuthState(auth);
  // Consultants (non-admins) can search, book, see net+markup, and add internal
  // notes — but NOT the full "Manage hotel" panel (visibility/pricing/transfer/
  // curation). Gated below.
  const { isAdmin } = useConsoleRole();
  const sp = useSearchParams();
  const router = useRouter();

  // Push current search/detail context into the URL so refresh, share,
  // and back-button preserve state. Uses router.replace (not push) so
  // a long search session doesn't pollute browser history with every
  // edit. Mirrors only durable state — pending price enrichment and
  // transient UI flags stay in React.
  const syncUrl = (patch: Record<string, string | number | null | undefined>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined || v === '') next.delete(k);
      else next.set(k, String(v));
    }
    // scroll:false — router.replace defaults to scrolling the window to the
    // top. Opening the detail drawer calls syncUrl({ hotelId }), which would
    // otherwise jump the left results list back to the top. Keep the scroll
    // position so the consultant can bounce between hotels.
    router.replace(next.toString() ? `/console/hotels/search?${next}` : '/console/hotels/search', { scroll: false });
  };

  // ─── Form state ─────────────────────────────────────────────
  const [q, setQ]               = useState('');
  const destRef                 = useRef<DestinationAutocompleteHandle>(null);
  const [checkIn, setCheckIn]   = useState(todayPlus(30));
  const [checkOut, setCheckOut] = useState(todayPlus(33));
  const [rooms, setRooms]       = useState<RoomGuests[]>([{ adults: 2, childrenAges: [] }]);
  // Citizenship of the GUEST — drives RateHawk's residency-based pricing.
  // ETG cert spec §3.8 requires this, and FirstClass's main market is AU
  // so default there.
  const [citizenship, setCitizenship] = useState('AU');

  // ─── Results state ──────────────────────────────────────────
  const [hits, setHits]                 = useState<HotelHit[]>([]);
  const [searching, setSearching]       = useState(false);
  const [enrichingPrices, setEnriching] = useState(false);
  const [searchErr, setSearchErr]       = useState<string | null>(null);
  // ─── "Load more" paging ─────────────────────────────────────
  // `total` is the backend's estimated total result count (Meili
  // estimatedTotalHits). `loadingMore` gates the button + spinner.
  // `lastSearchRef` snapshots the exact query/filter/dates the current
  // result set was fetched with so loadMore() pages the SAME search even
  // if the query box / chips / date picker have since changed.
  const [total, setTotal]             = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const lastSearchRef = useRef<{ q: string; filter?: string; checkIn: string; checkOut: string } | null>(null);

  // ─── Result filters ─────────────────────────────────────────
  const [filterSupplier,    setFilterSupplier]    = useState<'all' | 'ratehawk' | 'hummingbird'>('all');
  const [filterRefundable,  setFilterRefundable]  = useState(false);
  const [showUnavailable,   setShowUnavailable]   = useState(false);
  // Sort + star filter for the loaded list. Kept in the URL (sort=, minStars=)
  // so a refresh or a shared link reopens the list the way it was being read.
  const [resultSort, setResultSort] = useState<ResultSort>('recommended');
  const [minStars,   setMinStars]   = useState<MinStars>('any');

  // ─── B2B profile picker + 5★ tier chips (compose into the Meili filter
  //     that the hotel search posts). The picker loads saved profiles and
  //     resolves a profile to its compiled Meili filter string; the tier
  //     chips add luxury_tier clauses. All AND-combined. ─────────────────
  type ProfileLite = { slug: string; name?: string; title?: string; status?: string };
  const [profiles, setProfiles]           = useState<ProfileLite[]>([]);
  const [activeProfile, setActiveProfile] = useState<ProfileLite | null>(null);
  const [profileFilter, setProfileFilter] = useState<string>('');  // compiled Meili filter for the active profile
  const [tierChip, setTierChip]           = useState<StarChip | null>(null);

  // Load the profile list once on mount (cheap, read-only).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/profiles?status=all', { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        const list: ProfileLite[] = Array.isArray(json?.profiles) ? json.profiles
          : Array.isArray(json?.data) ? json.data
          : Array.isArray(json) ? json : [];
        if (!cancelled) setProfiles(list);
      } catch { /* picker just stays empty */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Resolve a profile slug to its compiled Meili filter and activate it.
  // Returns the resolved filter string so callers can re-run the search with
  // the value directly (state set here is async and not yet flushed).
  async function selectProfile(slug: string): Promise<string> {
    if (!slug) { setActiveProfile(null); setProfileFilter(''); return ''; }
    const p = profiles.find(x => x.slug === slug) || { slug };
    setActiveProfile(p);
    try {
      const res = await fetch(`/api/admin/profiles/filter?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      const filter = typeof json?.filter === 'string' ? json.filter : '';
      setProfileFilter(filter);
      return filter;
    } catch {
      setProfileFilter('');
      return '';
    }
  }

  // Combine a profile filter + tier chip into one Meili filter string
  // (AND-joined). Args default to current state, but callers can pass the
  // freshly-resolved values when their state-setters haven't flushed yet.
  // Returns undefined when neither is set so the search body omits `filter`.
  function composedFilter(pf: string = profileFilter, tc: StarChip | null = tierChip): string | undefined {
    const clauses: string[] = [];
    if (pf.trim()) clauses.push(`(${pf.trim()})`);
    // 4★/5★ filter the real star_rating; 5★+/5★++ filter the curation tier.
    // Ranges, not equality: a 4.5 override files under 4★, and a supplier 6★
    // still counts as a five.
    if (tc === '3' || tc === '4') clauses.push(`star_rating >= ${tc} AND star_rating < ${Number(tc) + 1}`);
    else if (tc === '5') clauses.push('star_rating >= 5');
    else if (tc) clauses.push(`luxury_tier = "${tc}"`);
    return clauses.length ? clauses.join(' AND ') : undefined;
  }

  // ─── Per-hotel "Manage" control state ───────────────────────
  // Bulk-loaded control rows keyed by hotel id, so each result card can
  // show a state badge (paused/hidden/deleted/no-ratehawk) at a glance.
  // Re-fetched whenever the visible hit set changes; also refreshed for a
  // single hotel after the Manage panel saves it.
  const [controlMap, setControlMap] = useState<Record<number, HotelControl>>({});
  const refreshControl = (id: number, row: HotelControl | null) => {
    setControlMap(curr => {
      const next = { ...curr };
      if (row) next[id] = row; else delete next[id];
      return next;
    });
  };

  // ─── Detail view: right slide-over drawer over the (dimmed) results
  // list, so the consultant keeps the search results + scroll position
  // and can bounce between hotels. `detailExpanded` widens the drawer to
  // near-full-width for the form-heavy booking step. ─────────────────
  const [detailHotel, setDetailHotel]   = useState<HotelHit | null>(null);
  const [detailExpanded, setDetailExpanded] = useState(false);
  const [rates, setRates]               = useState<AdminRate[]>([]);
  // The stay the loaded rates were priced for. The search bar can be edited
  // without a Re-check, so the outside-rate log reads the dates from here, not
  // from the bar, to keep a logged price next to the rates it was compared with.
  const [ratesFor, setRatesFor] = useState<{ hotelId: number; checkIn: string; checkOut: string; rooms: RoomGuests[] } | null>(null);
  // The cheapest rate loaded in the drawer, for the markup helper. Read from
  // the drawer's own rates so it follows a Re-check with new dates; the list
  // result it used before kept the first search's figures (Tina, Waldorf,
  // Nov 2026: 14-18 Dec figures stayed after switching to 10-14 Dec).
  const drawerCheapest = useMemo(() => {
    // Full totals, as the rows show: charges paid at the resort included.
    let best: { sell: number; net: number | null; atResort: number } | null = null;
    for (const r of rates) {
      if (!(Number(r.pricing?.aud?.totalAmount) > 0)) continue;
      const sell = admSellAud(r);
      if (!best || sell < best.sell) {
        const net = Number(r.pricing?.net?.aud?.totalAmount);
        const atResort = resortExtras(r).extrasAud;
        best = { sell, net: net > 0 ? net + atResort : null, atResort };
      }
    }
    return best;
  }, [rates]);
  const [ratesBusy, setRatesBusy]       = useState(false);
  const [ratesErr, setRatesErr]         = useState<string | null>(null);
  // Cross-supplier room map for the open hotel: lookup keyed by
  // `${supplier}|${normName(roomName)}` → { canonical group key, display label }.
  // Built from /api/admin/room-mappings TRUSTED rows (both hb + rh sides) so a
  // Hummingbird rate and a RateHawk rate for the same physical room collapse
  // into ONE card ("one room, both rates"). Soft-fails to empty (drawer must
  // never break on a mapping fetch error). Reset/refetch on hotel change.
  const [roomMap, setRoomMap] = useState<Map<string, { key: string; label: string }>>(new Map());
  // Suggested pairs for the open hotel (review_low with both names), waiting
  // for someone to confirm. Shown above the rates so Tina can clear them while
  // she quotes; a confirmed pair merges straight into the room cards.
  const [pendingPairs, setPendingPairs] = useState<Array<{ id: number; hb_room_name: string; rh_room_name: string }>>([]);
  // Lazy B2C compare: false until the consultant clicks "Compare B2C" on the
  // open hotel (so we don't pay 2x ETG calls on every search). Base channel
  // is always Member (cug); B2C rates are merged in on demand, tagged.
  const [b2cLoaded, setB2cLoaded]       = useState(false);
  const [b2cBusy,   setB2cBusy]         = useState(false);
  const [chosenRate, setChosenRate]     = useState<AdminRate | null>(null);
  // rate_decisions audit-trail identifiers. Set once when rates land,
  // re-used on /choose POST and forwarded into /api/bookings so the
  // backend can stamp the row with the booking id later.
  const [searchId, setSearchId]                       = useState<string | null>(null);
  const [recommendedRateKey, setRecommendedRateKey]   = useState<string | null>(null);
  // API consolidation block (services/presentRates) — source of truth for the
  // per-room meal/transfer matrix; falls back to the local builder when absent.
  const [presentation, setPresentation] = useState<any>(null);
  // Non-member (public) cheapest sell per plan signature, auto-fetched on hotel
  // open — drives the "All" vs "Member" tag without paired compare mode.
  const [b2cSellBySig, setB2cSellBySig] = useState<Map<string, number>>(new Map());
  // Same rooms, priced as the public website shows them (AUD total incl. any
  // transfer paid at the hotel). The console lists Member rates first and the
  // website sells Non-Member ones, so a member row and the hotel page could
  // disagree with no way to see why (Tina, Dec 2026: Electra Palace, COCO-MAT).
  // Only rates the hotel page really shows (websiteSellable from the engine).
  const [b2cAudBySig, setB2cAudBySig] = useState<Map<string, number>>(new Map());
  // Why the website leaves a rate out, by the same key, for rows from the
  // member call (Hummingbird, RateHawk member) that carry no reason themselves.
  const [b2cReasonBySig, setB2cReasonBySig] = useState<Map<string, WebsiteReason>>(new Map());
  // Until the website's own answer is in, the panel says so instead of guessing.
  const [siteStatus, setSiteStatus] = useState<SiteStatus>('loading');
  // Prebook state — set when the consultant picks a rate. We verify
  // availability + price BEFORE they fill the form. Per ETG cert §1.1
  // ("Moving prebook to the separate step is also highly recommended").
  type PrebookInfo = {
    prebookHash: string;
    // Truthful: did the supplier-locked sell price differ from the
    // search-time quote? Used for informational rendering and as the
    // LLM-readable signal in MCP responses.
    priceChanged: boolean;
    // Strict: did the supplier flip changes.price_changed=true? Per
    // ETG cert, this is the ONLY signal that gates the "Accept new
    // total" banner — silent shifts inside RH's own tolerance band
    // must not interrupt the consultant.
    supplierFlaggedChange: boolean;
    originalPrice?: number | null;
    newPrice?: number | null;
    currency?: string | null;
    isFreeCancellation?: boolean | null;
    partnerOrderId?: string;
    /** What the supplier charges us, as their prebook stated it. cug only. */
    supplierNetPrice?: number | null;
    supplier?: string;
    skipped?: string;
    /** What changed besides the price, in plain words (API builds the message). */
    changes?: PrebookChange[];
    supplierCancellationDeadlineUtc?: string | null;
    cancellationPenalties?: Array<{ from: string | null; until: string | null; amount: number | null; currency: string | null }> | null;
  };
  const [prebook, setPrebook]               = useState<PrebookInfo | null>(null);
  const [prebookBusy, setPrebookBusy]       = useState(false);
  const [prebookErr, setPrebookErr]         = useState<string | null>(null);
  const [acceptedNewPrice, setAcceptedNewPrice] = useState(false);
  // Is the rate being booked refundable? The prebook answer replaces the
  // search-time one when it has one. null = the supplier did not say.
  // Tina booked a non-refundable rate without noticing (Dec 2026), so a
  // non-refundable or unconfirmed rate needs a tick before Confirm unlocks.
  const chosenRefundable: boolean | null = chosenRate
    ? (typeof prebook?.isFreeCancellation === 'boolean' ? prebook.isFreeCancellation : (chosenRate.refundable ?? null))
    : null;
  const [termsAck, setTermsAck] = useState(false);
  // A new rate, or new terms for the same rate, needs a fresh tick.
  useEffect(() => { setTermsAck(false); }, [chosenRate, chosenRefundable]);
  // Inline edit-search on the detail header.
  const [editingSearch, setEditingSearch] = useState(false);

  // ─── Book-on-behalf form ────────────────────────────────────
  const [custFirst, setCustFirst] = useState('');
  const [custLast,  setCustLast]  = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custPhone, setCustPhone] = useState('');
  // ETG cert §5 — per-room lead-guest names for multi-room bookings.
  // Indexes 0…N-2 hold names for rooms 2…N. Room 1 uses custFirst /
  // custLast (the main customer block).
  const [extraRoomGuests, setExtraRoomGuests] = useState<Array<{ firstName: string; lastName: string }>>([]);
  useEffect(() => {
    const extras = Math.max(0, rooms.length - 1);
    setExtraRoomGuests(prev => {
      if (prev.length === extras) return prev;
      return Array.from({ length: extras }, (_, i) => prev[i] || { firstName: '', lastName: '' });
    });
  }, [rooms.length]);
  const [bookingBusy,   setBookingBusy]   = useState(false);
  const [bookingErr,    setBookingErr]    = useState<string | null>(null);
  const [bookingResult, setBookingResult] = useState<any>(null);
  // Step-up: every Book asks for a code emailed to the signed-in consultant.
  const [stepUp, setStepUp] = useState<{ open: boolean; sending: boolean; sentTo: string | null; code: string; err: string | null }>(
    { open: false, sending: false, sentTo: null, code: '', err: null });

  async function requestStepUpCode() {
    setStepUp(s => ({ ...s, open: true, sending: true, err: null, code: '' }));
    try {
      const r = await fetch('/api/admin/step-up', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'booking' }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j.message || 'Could not send the code.');
      setStepUp(s => ({ ...s, sending: false, sentTo: j.data?.sentTo || null }));
    } catch (e: any) {
      setStepUp(s => ({ ...s, sending: false, err: e.message || 'Could not send the code.' }));
    }
  }
  // "Change dates" from Bookings: the booking this new one replaces. Cancelled
  // only after the new booking is confirmed, so the guest always holds a room.
  const replaces = sp.get('replaces');
  const [replacing, setReplacing] = useState<any>(null);
  const [replaceOutcome, setReplaceOutcome] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!replaces) return;
    fetch(`/api/bookings/${encodeURIComponent(replaces)}`, { cache: 'no-store' })
      .then(r => r.json()).then(j => {
        const bk = j?.data || j?.booking || j;
        if (!bk?.internalBookingId) return;
        setReplacing(bk);
        const g = bk.guestInfo || {};
        setCustFirst(f => f || g.firstName || ''); setCustLast(l => l || g.lastName || '');
        setCustEmail(e => e || g.email || ''); setCustPhone(p => p || g.phone || '');
      }).catch(() => {});
  }, [replaces]);

  // ───────────────────────────────────────────────────────────
  // runSearch takes optional date overrides so the URL-restore path can
  // pass the dates it just parsed from the query string DIRECTLY, instead
  // of reading checkIn/checkOut from the React closure. The old code set
  // state then called runSearch() in the same tick — but setState is async,
  // so runSearch saw the STALE default dates (todayPlus(30/33)) and both
  // searched and re-wrote the URL with the wrong dates. That was the
  // observed drift between the URL, the picker, and what got searched.
  // filterOverride: pass the literal string 'AUTO' (default) to compute the
  // filter from current profile/tier state; pass a string|undefined to use an
  // explicit freshly-resolved filter (when the chip/profile state hasn't
  // flushed yet).
  async function runSearch(qOverride?: string, datesOverride?: { checkIn: string; checkOut: string }, filterOverride: string | undefined | 'AUTO' = 'AUTO') {
    const query = (qOverride !== undefined ? qOverride : q).trim();
    if (!query) return;

    // Always run through the past-date guard. Snap a past/invalid range
    // forward to a valid future range rather than silently searching the
    // past. Sync the (possibly snapped) range back to state + URL so the
    // picker, the URL, and the actual search never drift.
    const raw = datesOverride || { checkIn, checkOut };
    const norm = normalizeRange(raw.checkIn, raw.checkOut);
    if (norm.checkIn !== checkIn) setCheckIn(norm.checkIn);
    if (norm.checkOut !== checkOut) setCheckOut(norm.checkOut);
    if (norm.snapped) {
      setSearchErr(`Check-in cannot be in the past — dates adjusted to ${norm.checkIn} → ${norm.checkOut}.`);
    }
    const useCheckIn = norm.checkIn;
    const useCheckOut = norm.checkOut;

    // Encode the full per-room composition (adults + children ages
    // per room). URL form: r=2|3&r=4|5,8  → room 1 has 2 adults + 1
    // child age 3, room 2 has 4 adults + 2 children (ages 5 and 8).
    // Round-trips losslessly via paramsToRooms() on read. We keep
    // the legacy adults/rooms shorthand so AI-agent deep-links (which
    // only carry totals) still work.
    const r = rooms.map(rm =>
      `${rm.adults}${(rm.childrenAges && rm.childrenAges.length) ? '|' + rm.childrenAges.join(',') : ''}`
    );
    const next = new URLSearchParams(sp.toString());
    next.delete('r');
    r.forEach(v => next.append('r', v));
    next.delete('adults');
    next.delete('rooms');
    next.set('q', query);
    next.set('checkIn', useCheckIn);
    next.set('checkOut', useCheckOut);
    next.set('citizenship', citizenship);
    next.delete('hotelId');
    router.replace(`/console/hotels/search?${next.toString()}`);
    setSearching(true);
    if (!norm.snapped) setSearchErr(null);
    setHits([]);
    setDetailHotel(null);
    try {
      // Compose the active B2B profile filter + 5★ tier chip into the
      // search request. The booking-engine /api/admin/search/hotels handler
      // AND-s this `filter` string into its Meili query (see return summary
      // for the backend field it must accept).
      const extraFilter = filterOverride === 'AUTO' ? composedFilter() : filterOverride;
      const res = await fetch('/api/admin/search/hotels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: query, limit: 50, offset: 0, ...(extraFilter ? { filter: extraFilter } : {}) })
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'search failed');
      const initial: HotelHit[] = (json.data.hits || []).map((h: any) => ({ ...h }));
      setHits(initial);
      // Capture the total + the exact search inputs so loadMore() can page
      // the SAME query/filter/dates regardless of later UI state changes.
      setTotal(json.data.total ?? initial.length);
      lastSearchRef.current = { q: query, filter: extraFilter || undefined, checkIn: useCheckIn, checkOut: useCheckOut };
      // fire-and-forget price enrichment so the page paints fast.
      // Pass the normalized dates explicitly — enrichPrices otherwise
      // reads checkIn/checkOut from the closure, which has the same
      // stale-state problem on the URL-restore path.
      void enrichPrices(initial.map(h => h.id), { checkIn: useCheckIn, checkOut: useCheckOut });
    } catch (e: any) {
      setSearchErr(e.message || 'search failed');
    } finally {
      setSearching(false);
    }
  }

  // Consultant picked a SPECIFIC hotel from the autocomplete. We remember it
  // (with its id) and fill the box, but DON'T search yet — the consultant sets
  // dates/guests and presses Search. On submit a live pick routes through
  // searchPickedHotel, which prices the exact id (never a fuzzy name search that
  // could miss a long formal name like "Four Seasons Hotel Istanbul at
  // Sultanahmet"). Editing the box clears the pick (DestinationAutocomplete
  // onChange) so a hand-typed query goes back to the normal name search.
  const [pickedHotel, setPickedHotel] = useState<{ id: number; name: string; city?: string; country?: string; image?: string | null } | null>(null);
  function pickHotel(h: { id?: number; hotel_id?: number; name?: string; city?: string; country?: string; main_image?: string | null; image?: string | null }) {
    const id = h.id ?? h.hotel_id;
    const name = (h.name || '').trim();
    setQ(name);
    // The autocomplete API returns the image as `image` (admin-search path) OR
    // `main_image` (Meili fallback path) — take whichever is present so the card
    // thumbnail isn't blank after a pick.
    setPickedHotel(id != null ? { id, name, city: h.city, country: h.country, image: h.main_image ?? h.image ?? null } : null);
  }
  // Price the exact picked hotel by id (invoked from the Search button). One
  // card, enriched by id — deterministic, always resolves the chosen property.
  function searchPickedHotel(p: { id: number; name: string; city?: string; country?: string; image?: string | null }) {
    const norm = normalizeRange(checkIn, checkOut);
    if (norm.checkIn !== checkIn) setCheckIn(norm.checkIn);
    if (norm.checkOut !== checkOut) setCheckOut(norm.checkOut);
    setSearchErr(norm.snapped ? `Check-in cannot be in the past — dates adjusted to ${norm.checkIn} → ${norm.checkOut}.` : null);
    const hit: HotelHit = { id: p.id, name: p.name, city: p.city, country: p.country, image: p.image ?? null, sources: [] };
    setDetailHotel(null);
    setHits([hit]);
    setTotal(1);
    // Mirror what runSearch records so paging/empty-state stay consistent.
    lastSearchRef.current = { q: p.name, checkIn: norm.checkIn, checkOut: norm.checkOut };
    const next = new URLSearchParams(sp.toString());
    next.delete('r'); next.delete('adults'); next.delete('rooms');
    rooms.forEach(rm => next.append('r', `${rm.adults}${(rm.childrenAges && rm.childrenAges.length) ? '|' + rm.childrenAges.join(',') : ''}`));
    next.set('q', p.name);
    next.set('checkIn', norm.checkIn);
    next.set('checkOut', norm.checkOut);
    next.set('citizenship', citizenship);
    next.delete('hotelId');
    router.replace(`/console/hotels/search?${next.toString()}`);
    // Price the exact id (compare resolves canonical + all suppliers server-side).
    void enrichPrices([p.id], { checkIn: norm.checkIn, checkOut: norm.checkOut });
  }

  // Retry budget for transient compare failures. The compare fan-out makes ONE
  // bulk supplier call per page; a single supplier timeout / 429 / cold start
  // marks the WHOLE page unavailable even though the hotels are bookable (the
  // backend correctly never caches that, so a manual re-search "just works").
  // We make that retry automatic and invisible: on a whole-page failure or on
  // hotels that came back with a transient `reason`, we re-probe ONCE before
  // letting anything render as genuinely unavailable. `attempt` caps recursion.
  async function enrichPrices(
    ids: number[],
    datesOverride?: { checkIn: string; checkOut: string },
    attempt = 0
  ) {
    if (ids.length === 0) return;
    const useCheckIn = datesOverride?.checkIn ?? checkIn;
    const useCheckOut = datesOverride?.checkOut ?? checkOut;
    const canRetry = attempt < 1;
    // When we schedule a retry we keep the global "enriching" flag ON so the UI
    // shows the spinner (not the "N unavailable hidden" line) across the gap.
    let retryScheduled = false;
    const scheduleRetry = (retryIds: number[]) => {
      if (!canRetry || retryIds.length === 0) return;
      retryScheduled = true;
      setTimeout(() => { void enrichPrices(retryIds, datesOverride, attempt + 1); }, 1500);
    };
    setEnriching(true);
    try {
      const body = {
        hotelIds: ids,
        checkIn: useCheckIn,
        checkOut: useCheckOut,
        guests: rooms.map(r => ({ adults: r.adults, children: r.childrenAges })),
        nationalityCode: citizenship
      };
      const res = await fetch('/api/admin/search/rates/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        // Whole-page failure (proxy timeout / 5xx / supplier rate-limit on the
        // bulk call). Re-probe the SAME ids once before giving up; leave the
        // cards in their pending (skeleton) state so the page never collapses
        // to "0 bookable" on a transient blip.
        scheduleRetry(ids);
        return;
      }
      const results: any[] = json.data.results || [];
      const byId = new Map<number, any>();
      for (const r of results) byId.set(Number(r.hotelId), r);
      // Hotels whose unavailability is transient → re-probe just those.
      const transientReasons = new Set(['supplier_error', 'no_data']);
      const retryIds = canRetry
        ? results.filter(r => !r.available && transientReasons.has(r.reason)).map(r => Number(r.hotelId))
        : [];
      const retrySet = new Set(retryIds);
      // Which suppliers carry each hotel, as the price check saw them. A hotel
      // picked from the autocomplete (or opened from a link) starts with no
      // sources, so without this the supplier filter hid it every time.
      const suppliersById = new Map<number, string[]>();
      for (const r of results) {
        const s = [r.supplier, r.cheapestSupplier, ...(Array.isArray(r.quotes) ? r.quotes.map((q: any) => q?.supplier) : [])]
          .map(x => String(x || '').trim().toLowerCase()).filter(Boolean);
        suppliersById.set(Number(r.hotelId), s);
      }
      const withSources = (h: HotelHit): HotelHit => {
        const extra = suppliersById.get(h.id) || [];
        const have = Array.isArray(h.sources) ? h.sources.map(x => String(x).trim().toLowerCase()) : [];
        const merged = Array.from(new Set([...have, ...extra]));
        return merged.length === have.length ? h : { ...h, sources: merged };
      };
      setHits(curr => curr.map(withSources).map(h => {
        const r = byId.get(h.id);
        if (!r || !r.available) {
          // Distinguish "still resolving (will retry)" from genuinely sold out
          // so the count line + filter treat them differently (see
          // pendingCount / unavailableCount).
          return { ...h, priced: { available: false, reason: r?.reason, retryable: retrySet.has(h.id) } };
        }
        // ETG cert §10 — hotel may be available without a quotable
        // headline price (all rates on-request, supplier echoed
        // null amounts). Card surfaces "Price on request" so it
        // stays visible instead of getting bucketed as sold out.
        // Multi-supplier compare returns quotes[]. When absent, the
        // single-supplier path still populates the legacy fields, so
        // downstream readers fall back cleanly.
        const apiQuotes: any[] = Array.isArray(r.quotes) ? r.quotes : [];
        const quotes: Quote[] = apiQuotes.map(q => {
          const sell = q.cheapestRate?.pricing?.sell;
          const net  = q.cheapestRate?.pricing?.net;
          const aud  = q.cheapestRate?.pricing?.aud;   // derived AUD (display)
          return {
            supplier:                q.supplier,
            available:               !!q.available,
            reason:                  q.reason,
            rateKey:                 q.cheapestRate?.rateKey,
            roomTypeName:            q.cheapestRate?.roomTypeName,
            sellNightly:             sell?.nightlyAmount,
            sellTotal:               sell?.totalAmount,
            sellNightlyAud:          aud?.nightlyAmount ?? undefined,
            netNightlyAud:           net?.aud?.nightlyAmount ?? undefined,
            netTotalAud:             net?.aud?.totalAmount ?? undefined,
            audSource:               q.cheapestRate?.pricing?.audSource ?? undefined,
            sellTotalAud:            aud?.totalAmount ?? undefined,
            atHotelAud:              atHotelAudOf(q.cheapestRate),
            fxRate:                  aud?.fxRate ?? undefined,
            netNightly:              net?.nightlyAmount,
            netTotal:                 net?.totalAmount,
            markupPct:               q.cheapestRate?.pricing?.markup?.value,
            cardPct:                 q.cheapestRate?.pricing?.cardSurcharge?.percent ?? undefined,
            markupAmount:            q.cheapestRate?.pricing?.markup?.amount,
            markupRuleId:            q.cheapestRate?.pricing?.markup?.ruleId ?? null,
            markupRuleName:          q.cheapestRate?.pricing?.markup?.ruleName ?? null,
            markupRuleHotelId:       q.cheapestRate?.pricing?.markup?.ruleHotelId ?? null,
            markupMatchedHotelId:    q.cheapestRate?.pricing?.markup?.matchedHotelId ?? null,
            markupViaCanonical:      !!q.cheapestRate?.pricing?.markup?.viaCanonical,
            currency:                sell?.currency,
            ratePlan:                q.cheapestRate?.ratePlan,
            refundable:              q.cheapestRate?.refundable,
            breakfastIncluded:       q.cheapestRate?.breakfastIncluded,
            cancellationDeadlineUtc: q.cheapestRate?.cancellationDeadlineUtc,
            supplierCancellationDeadlineUtc: q.cheapestRate?.supplierCancellationDeadlineUtc,
            cancellationWindowClosed:       q.cheapestRate?.cancellationWindowClosed,
            cancellationBufferDays:         q.cheapestRate?.cancellationBufferDays,
            ratesCount:              q.ratesCount,
            offers:                  q.cheapestRate?.offers,
            transferLabel:           q.cheapestRate?.transfer ?? null,
            grossTotal:              q.cheapestRate?.grossTotal,
            discountAmount:          q.cheapestRate?.discountAmount
          };
        });
        if (!r.cheapestRate) {
          return {
            ...h,
            priced: {
              available: true, supplier: r.cheapestSupplier || r.supplier, onRequest: true,
              ratesCount: r.ratesCount,
              bestOffer: r.bestOffer ?? null,
              quotes: quotes.length ? quotes : undefined
            }
          };
        }
        const sell = r.cheapestRate?.pricing?.sell;
        const net  = r.cheapestRate?.pricing?.net;
        const aud  = r.cheapestRate?.pricing?.aud;   // derived AUD (display)
        const headlineQuote: Quote = {
          supplier:                r.cheapestSupplier || r.supplier || null,
          available:               true,
          rateKey:                 r.cheapestRate?.rateKey,
          roomTypeName:            r.cheapestRate?.roomTypeName,
          sellNightly:             sell?.nightlyAmount,
          sellTotal:               sell?.totalAmount,
          sellNightlyAud:          aud?.nightlyAmount ?? undefined,
          netNightlyAud:           net?.aud?.nightlyAmount ?? undefined,
          netTotalAud:             net?.aud?.totalAmount ?? undefined,
          audSource:               r.cheapestRate?.pricing?.audSource ?? undefined,
          sellTotalAud:            aud?.totalAmount ?? undefined,
          atHotelAud:              atHotelAudOf(r.cheapestRate),
          fxRate:                  aud?.fxRate ?? undefined,
          netNightly:              net?.nightlyAmount,
          netTotal:                 net?.totalAmount,
          markupPct:               r.cheapestRate?.pricing?.markup?.value,
          cardPct:                 r.cheapestRate?.pricing?.cardSurcharge?.percent ?? undefined,
          markupAmount:            r.cheapestRate?.pricing?.markup?.amount,
          markupRuleId:            r.cheapestRate?.pricing?.markup?.ruleId ?? null,
          markupRuleName:          r.cheapestRate?.pricing?.markup?.ruleName ?? null,
          markupRuleHotelId:       r.cheapestRate?.pricing?.markup?.ruleHotelId ?? null,
          markupMatchedHotelId:    r.cheapestRate?.pricing?.markup?.matchedHotelId ?? null,
          markupViaCanonical:      !!r.cheapestRate?.pricing?.markup?.viaCanonical,
          currency:                sell?.currency,
          ratePlan:                r.cheapestRate?.ratePlan,
          refundable:              r.cheapestRate?.refundable,
          breakfastIncluded:       r.cheapestRate?.breakfastIncluded,
          cancellationDeadlineUtc: r.cheapestRate?.cancellationDeadlineUtc,
          supplierCancellationDeadlineUtc: r.cheapestRate?.supplierCancellationDeadlineUtc,
          cancellationWindowClosed:       r.cheapestRate?.cancellationWindowClosed,
          cancellationBufferDays:         r.cheapestRate?.cancellationBufferDays,
          ratesCount:              r.ratesCount,
          offers:                  r.cheapestRate?.offers,
          transferLabel:           r.cheapestRate?.transfer ?? null
        };
        const displayQuotes = (() => {
          if (!quotes.length) return [headlineQuote];
          const matchIdx = quotes.findIndex(q => q.supplier === headlineQuote.supplier);
          if (matchIdx === -1) return [headlineQuote, ...quotes];
          const next = quotes.slice();
          next[matchIdx] = { ...next[matchIdx], ...headlineQuote };
          return next;
        })();
        return {
          ...h,
          priced: {
            available: true,
            supplier:                r.cheapestSupplier || r.supplier,
            sellNightly:             sell?.nightlyAmount,
            sellTotal:               sell?.totalAmount,
            sellNightlyAud:          aud?.nightlyAmount ?? undefined,
            netNightlyAud:           net?.aud?.nightlyAmount ?? undefined,
            netTotalAud:             net?.aud?.totalAmount ?? undefined,
            audSource:               r.cheapestRate?.pricing?.audSource ?? undefined,
            sellTotalAud:            aud?.totalAmount ?? undefined,
            atHotelAud:              atHotelAudOf(r.cheapestRate),
            fxRate:                  aud?.fxRate ?? undefined,
            netNightly:              net?.nightlyAmount,
            netTotal:                net?.totalAmount,
            markupPct:               r.cheapestRate?.pricing?.markup?.value,
            cardPct:                 r.cheapestRate?.pricing?.cardSurcharge?.percent ?? undefined,
            markupRuleId:            r.cheapestRate?.pricing?.markup?.ruleId ?? null,
            markupRuleName:          r.cheapestRate?.pricing?.markup?.ruleName ?? null,
            markupRuleHotelId:       r.cheapestRate?.pricing?.markup?.ruleHotelId ?? null,
            markupMatchedHotelId:    r.cheapestRate?.pricing?.markup?.matchedHotelId ?? null,
            markupViaCanonical:      !!r.cheapestRate?.pricing?.markup?.viaCanonical,
            currency:                sell?.currency,
            roomTypeName:            r.cheapestRate?.roomTypeName,
            ratePlan:                r.cheapestRate?.ratePlan,
            refundable:              r.cheapestRate?.refundable,
            breakfastIncluded:       r.cheapestRate?.breakfastIncluded,
            cancellationDeadlineUtc: r.cheapestRate?.cancellationDeadlineUtc,
            supplierCancellationDeadlineUtc: r.cheapestRate?.supplierCancellationDeadlineUtc,
            cancellationWindowClosed:       r.cheapestRate?.cancellationWindowClosed,
            cancellationBufferDays:         r.cheapestRate?.cancellationBufferDays,
            transferLabel:           r.cheapestRate?.transfer ?? null,
            ratesCount:              r.ratesCount,
            bestOffer:               r.bestOffer ?? null,
            quotes:                  displayQuotes
          }
        };
      }).sort((a, b) => {
        // Hotel-NAME search: the property the consultant typed pins to the top,
        // regardless of price (a name match is what they asked for). Falls back
        // to cheapest-first for destination searches (nameMatchScore === 0).
        const nq = lastSearchRef.current?.q || '';
        const an = nameMatchScore(a.name, nq);
        const bn = nameMatchScore(b.name, nq);
        if (an !== bn) return bn - an;
        // available first, cheapest first
        const aa = a.priced?.available ? cardTotal(a.priced) : Infinity;
        const bb = b.priced?.available ? cardTotal(b.priced) : Infinity;
        return aa - bb;
      }));
      // Re-probe the transient-failure subset once (supplier timeout / 429).
      scheduleRetry(retryIds);
    } catch {
      // Network error talking to the compare endpoint — retry the same ids once
      // rather than leaving the page looking empty.
      scheduleRetry(ids);
    } finally {
      // Keep the spinner up across a pending retry so the UI reads "still
      // checking", not "0 bookable".
      if (!retryScheduled) setEnriching(false);
    }
  }

  // Fetch the next page of the CURRENT search (same query/filter/dates as
  // captured in lastSearchRef) and APPEND to the existing hits. Pages are
  // 50-wide (server caps limit at 50); offset = current hit count. Only the
  // new page's ids are sent to enrichPrices so existing cards never re-price.
  async function loadMore() {
    const last = lastSearchRef.current;
    if (loadingMore || !last || hits.length >= total) return;
    setLoadingMore(true);
    try {
      const res = await fetch('/api/admin/search/hotels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: last.q, limit: 50, offset: hits.length, ...(last.filter ? { filter: last.filter } : {}) })
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'search failed');
      const raw: HotelHit[] = (json.data.hits || []).map((h: any) => ({ ...h }));
      // Dedupe against what's already on screen. Canonical collapse runs
      // per-request on the backend, so a later page can re-surface a hotel
      // already in the list (same id). Appending it blindly gives React two rows
      // with the same key — which crashed to a blank page (Tina, 30 Jun). Drop
      // the dupes; if nothing new survives, we've hit the real end (Meili's
      // estimatedTotalHits overshoots), so pin total and hide the button.
      const existing = new Set(hits.map(h => h.id));
      const newInitial = raw.filter(h => h && h.id != null && !existing.has(h.id));
      if (newInitial.length === 0) {
        setTotal(hits.length);
        return;
      }
      setHits(curr => [...curr, ...newInitial]);
      setTotal(json.data.total ?? (hits.length + newInitial.length));
      void enrichPrices(newInitial.map(h => h.id), { checkIn: last.checkIn, checkOut: last.checkOut });
    } catch {
      /* swallow — leaves the existing list intact */
    } finally {
      setLoadingMore(false);
    }
  }

  // Detail-view hotel content (description / amenities / metapolicy)
  // surfaced by the admin rates endpoint alongside the rate list.
  const [detailContent, setDetailContent] = useState<any>(null);
  // Full address + similarly named hotels (Tina, Nov 2026: wrong-hotel bookings).
  const detailIdentity = useHotelIdentity(detailHotel?.id ?? null);

  // Detail view supports an optional supplier filter so clicking a
  // specific supplier row on the list opens the rate table pre-filtered
  // to that supplier's quotes. Null filter = show both. The filter
  // lives in URL state via `&supplier=…` so refresh/share round-trip
  // correctly.
  const [supplierFocus, setSupplierFocus] = useState<string | null>(null);
  async function openHotel(h: HotelHit, supplier?: string | null, datesOverride?: { checkIn: string; checkOut: string }) {
    setDetailHotel(h);
    setDetailContent(null);
    setChosenRate(null);
    setPrebook(null);
    setPrebookErr(null);
    setAcceptedNewPrice(false);
    setBookingResult(null);
    setBookingErr(null);
    setSupplierFocus(supplier || null);
    syncUrl({ hotelId: h.id, supplier: supplier || null });
    // Content and rates in PARALLEL. The drawer used to take its content out of
    // the rates response, so the property name, address, amenities and photos
    // waited on a live supplier call — 27s for Atlantis The Royal, where
    // RateHawk returns 174 rates, against 0.35s for the same content from
    // hotel-api. The rates response still carries a copy and still sets this
    // (whichever lands first wins), so a content failure changes nothing.
    void loadContentFor(h);
    void loadRatesFor(h, 'cug', datesOverride);
  }

  /** Static content only — fast, and independent of the supplier round-trip. */
  async function loadContentFor(h: HotelHit) {
    try {
      const res = await fetch(`/api/admin/hotel-content/${h.id}`);
      if (!res.ok) return;
      const json = await res.json();
      // Don't clobber the richer copy if rates somehow got back first, and
      // don't paint a hotel the consultant has already navigated away from.
      setDetailContent((prev: any) => (prev ? prev : (json && !json.error ? json : prev)));
      // A link from Bookings opens the drawer from the id alone, so the header
      // had no hotel name or place until now. Fill them from the content.
      if (!h.name && json && !json.error && (json.hotel_name || json.name)) {
        setDetailHotel(prev => (prev && prev.id === h.id && !prev.name
          ? { ...prev, name: json.hotel_name || json.name, city: prev.city || json.city, country: prev.country || json.country }
          : prev));
      }
    } catch { /* best-effort — the rates response still carries content */ }
  }

  async function loadRatesFor(h: HotelHit, channel: 'cug' | 'b2c' = 'cug', datesOverride?: { checkIn: string; checkOut: string }, opts?: { noCache?: boolean }) {
    const useCheckIn = datesOverride?.checkIn ?? checkIn;
    const useCheckOut = datesOverride?.checkOut ?? checkOut;
    setRatesBusy(true);
    setRatesErr(null);
    setRates([]);
    setB2cLoaded(false);
    setB2cSellBySig(new Map());
    setB2cAudBySig(new Map());
    setB2cReasonBySig(new Map());
    setSiteStatus('loading');
    // Website (public) prices load alongside, so every member row always shows
    // what the hotel page charges. Runs in parallel; never blocks the list.
    if (channel === 'cug') void loadB2cTags(h, { checkIn: useCheckIn, checkOut: useCheckOut }, opts?.noCache);
    try {
      // ETG cert §4: send per-room guests so the backend doesn't have
      // to floor-distribute adults or shove all children into room 1.
      // Equivalent fix to the B2C HotelSearchForm.
      const qs = new URLSearchParams({ checkIn: useCheckIn, checkOut: useCheckOut, nationalityCode: citizenship, accountType: channel });
      qs.set('guests', JSON.stringify(rooms.map(r => ({
        adults: r.adults,
        children: r.childrenAges || []
      }))));
      // Bypass the backend rate cache after a markup change so the new sell
      // price shows immediately (otherwise the ~10 min TTL serves stale rates).
      if (opts?.noCache) qs.set('noCache', '1');
      // Member price per level beside each rate (presentation.members).
      qs.set('members', '1');
      const res = await fetch(`/api/admin/search/rates/${h.id}?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 429) {
        throw new Error(json.message || 'Supplier rate limit — wait ~30 seconds and try again.');
      }
      if (!json.success) throw new Error(json.details ? `${json.error}: ${json.details}` : (json.error || 'rates failed'));
      const fetched = (json.data.rates || []).map((r: AdminRate) => ({ ...r, _channel: channel }));
      // The website rates load in parallel (loadB2cTags) and may land first:
      // keep them, paired by room name with the member rows.
      setRates(prev => {
        const b2c = channel === 'cug' ? prev.filter(r => r._channel === 'b2c') : [];
        return b2c.length ? [...alignMemberRoomNames(fetched, b2c), ...b2c] : fetched;
      });
      if (channel === 'b2c') setSiteStatus(siteStatusOf(fetched));
      setRatesFor({ hotelId: Number(h.id), checkIn: useCheckIn, checkOut: useCheckOut, rooms });
      setPresentation(json.data.presentation || null);
      setDetailContent(json.data.hotel || null);
      // Persist the rate_decisions audit trail id so /choose and
      // /api/bookings can stamp the same row when the consultant
      // progresses through the funnel. Backend recommendedRateKey is
      // already reflected in each rate's `score` field for the UI
      // border, but we keep it here for the future override-rate dashboard.
      setSearchId(json.data.searchId || null);
      setRecommendedRateKey(json.data.recommendedRateKey || null);
      // Auto-fetch non-member prices in the background — ONLY to drive the
      // "All" vs "Member" tag (member==non-member ⇒ no member advantage ⇒ All),
      // WITHOUT merging into the list (which would flip the view into paired
      // compare mode and hide the clean matrix). One extra supplier call per
      // hotel opened; best-effort. The manual "Compare" button still does the
      // full paired merge for detailed inspection.
      // NOT fetched here any more. This is a second, equally expensive
      // supplier round-trip (another 27s at RateHawk for a big property) whose
      // only job is to decide whether a badge reads "Member" or "All". Opening
      // a hotel was costing two full rate calls. It now runs when the
      // consultant actually asks to compare channels — see loadB2cTags.
    } catch (e: any) {
      setRatesErr(e.message || 'rates failed');
    } finally {
      setRatesBusy(false);
    }
  }

  // Lazy compare: fetch the B2C channel's rates for the OPEN hotel on demand
  // and merge them (tagged) into the Member list so the consultant sees both
  // — without paying the 2x ETG cost on every search.
  // Website (Non-Member) rows from a b2c rates response: RateHawk only
  // (Hummingbird quotes one price), exact dupes within the set collapsed.
  function b2cRowsOf(list: AdminRate[]): AdminRate[] {
    const seen = new Set<string>();
    return (list || []).map((r) => ({ ...r, _channel: 'b2c' as const })).filter((r) => {
      if (!hasChannelSplit(r.supplier) || seen.has(r.rateKey)) return false;
      seen.add(r.rateKey);
      return true;
    });
  }

  async function addB2CRates(h: HotelHit) {
    if (b2cLoaded || b2cBusy) return;
    setB2cBusy(true);
    try {
      const qs = new URLSearchParams({ checkIn, checkOut, nationalityCode: citizenship, accountType: 'b2c' });
      qs.set('guests', JSON.stringify(rooms.map(r => ({ adults: r.adults, children: r.childrenAges || [] }))));
      const res = await fetch(`/api/admin/search/rates/${h.id}?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 429) throw new Error(json.message || 'Supplier rate limit — wait ~30 seconds and try again.');
      if (!json.success) throw new Error(json.error || 'b2c rates failed');
      // Non-Member rates are a DIFFERENT channel from the Member rates
      // already in `prev` — never dedupe one against the other (a Member and
      // its Non-Member twin can even share a book_hash). Only collapse exact
      // dupes WITHIN the incoming Non-Member set.
      const b2cSeen = new Set<string>();
      const b2c: AdminRate[] = (json.data.rates || [])
        .map((r: AdminRate) => ({ ...r, _channel: 'b2c' as const }))
        .filter((r: AdminRate) => {
          // Only RateHawk has a public channel. Hummingbird quotes one price,
          // so its rows here are copies of the ones already listed.
          if (!hasChannelSplit(r.supplier)) return false;
          if (b2cSeen.has(r.rateKey)) return false;
          b2cSeen.add(r.rateKey);
          return true;
        });
      setRates(prev => {
        const member = prev.filter(r => r._channel !== 'b2c');
        return [...alignMemberRoomNames(member, b2c), ...b2c];
      });
      setB2cLoaded(true);
      if (b2c.length === 0) setRatesErr('No public non-member rates returned for this hotel.');
    } catch (e: any) {
      setRatesErr(e.message || 'b2c rates failed');
    } finally {
      setB2cBusy(false);
    }
  }

  // Lightweight tag-only non-member fetch: populates b2cSellBySig (plan sig →
  // cheapest public sell) so each member row can show "All" (member==public,
  // no advantage) vs "Member" (member cheaper) — WITHOUT merging into the list
  // or flipping into paired compare view. Best-effort, silent.
  /**
   * Warm the rate cache for a hotel the consultant looks like they're about to
   * open. The detail call is a live supplier round-trip (2-27s depending on the
   * property) and the backend caches it for 10 minutes, so starting it on hover
   * means the click often lands on an already-warm cache.
   *
   * Deliberately conservative: one in flight at a time, each hotel attempted
   * once per dates, and never for a hotel already open. It must not turn a
   * consultant scrolling a list into a burst of supplier calls.
   */
  const prefetched = useRef<Set<string>>(new Set());
  const prefetchInFlight = useRef(false);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function prefetchRates(h: HotelHit) {
    if (!checkIn || !checkOut) return;
    const key = `${h.id}|${checkIn}|${checkOut}|${citizenship}`;
    if (prefetched.current.has(key)) return;
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    // Hover has to look deliberate — a cursor crossing the list is not intent.
    prefetchTimer.current = setTimeout(async () => {
      if (prefetchInFlight.current) return;
      if (prefetched.current.has(key)) return;
      prefetched.current.add(key);
      prefetchInFlight.current = true;
      try {
        const qs = new URLSearchParams({ checkIn, checkOut, nationalityCode: citizenship, accountType: 'cug' });
        qs.set('guests', JSON.stringify(rooms.map(r => ({ adults: r.adults, children: r.childrenAges || [] }))));
        await fetch(`/api/admin/search/rates/${h.id}?${qs.toString()}`);
      } catch {
        // A failed prefetch is a non-event; the click will fetch for real.
        prefetched.current.delete(key);
      } finally {
        prefetchInFlight.current = false;
      }
    }, 250);
  }

  function cancelPrefetch() {
    if (prefetchTimer.current) { clearTimeout(prefetchTimer.current); prefetchTimer.current = null; }
  }

  const b2cTagsReq = useRef(0);
  async function loadB2cTags(h: HotelHit, dates?: { checkIn: string; checkOut: string }, noCache?: boolean) {
    const req = ++b2cTagsReq.current;
    try {
      const qs = new URLSearchParams({ checkIn: dates?.checkIn ?? checkIn, checkOut: dates?.checkOut ?? checkOut, nationalityCode: citizenship, accountType: 'b2c' });
      qs.set('guests', JSON.stringify(rooms.map(r => ({ adults: r.adults, children: r.childrenAges || [] }))));
      if (noCache) qs.set('noCache', '1');
      const res = await fetch(`/api/admin/search/rates/${h.id}?${qs.toString()}`);
      const json = await res.json();
      // A newer hotel or date search started meanwhile: these prices are stale.
      if (req !== b2cTagsReq.current) return;
      if (!json.success) { setSiteStatus('failed'); return; }
      const m = new Map<string, number>();
      const aud = new Map<string, number>();
      const why = new Map<string, WebsiteReason>();
      for (const r of (json.data.rates || []) as AdminRate[]) {
        if (r.websiteReason && !why.has(channelCmpKey(r))) why.set(channelCmpKey(r), r.websiteReason);
        const key = channelCmpKey(r);
        const s = r.pricing?.sell?.totalAmount;
        if (typeof s === 'number' && (!m.has(key) || s < m.get(key)!)) m.set(key, s);
        const a = r.pricing?.aud?.totalAmount;
        if (typeof a === 'number' && r.websiteSellable === true) {
          const shown = a + (r.transferAtHotel?.aud ?? 0) + (r.taxAtHotel?.aud ?? 0);
          if (!aud.has(key) || shown < aud.get(key)!) aud.set(key, shown);
        }
      }
      setB2cSellBySig(m);
      setB2cAudBySig(aud);
      setB2cReasonBySig(why);
      setSiteStatus(siteStatusOf((json.data.rates || []) as AdminRate[]));
      // Show Member and Non-Member side by side by default, from this same
      // call, so no extra supplier request (Murali, 21 Dec 2026).
      const b2c = b2cRowsOf((json.data.rates || []) as AdminRate[]);
      if (b2c.length) {
        setRates(prev => {
          const member = prev.filter(r => r._channel !== 'b2c');
          return member.length ? [...alignMemberRoomNames(member, b2c), ...b2c] : b2c;
        });
        setB2cLoaded(true);
      }
    } catch {
      // Best effort: the tag falls back to "Member", and the price says so.
      if (req === b2cTagsReq.current) setSiteStatus('failed');
    }
  }

  // Fetch the cross-supplier room map whenever a hotel detail opens (keyed by
  // detailHotel.id). A TRUSTED row (has BOTH hb + rh names, status in
  // auto_high|auto_med|confirmed|manual) seeds two lookup entries — one for
  // each supplier side — pointing at the same canonical group key. Anything
  // else (review_low/rejected/hb_only/rh_only) is ignored so those rates stay
  // as separate cards. Soft-fails to an empty map.
  useEffect(() => {
    const id = detailHotel?.id;
    if (!id) { setRoomMap(new Map()); setPendingPairs([]); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/admin/room-mappings?hotelId=${id}`);
        if (!res.ok) throw new Error(String(res.status));
        const json = await res.json();
        const rows: Array<{ id: number; hb_room_name?: string; rh_room_name?: string; status?: string; display_name?: string | null; custom_name?: string | null }> =
          Array.isArray(json) ? json : (json?.data ?? json?.rows ?? []);
        const TRUSTED = new Set(['auto_high', 'auto_med', 'confirmed', 'manual']);
        const m = new Map<string, { key: string; label: string }>();
        for (const row of rows) {
          if (!row?.hb_room_name || !row?.rh_room_name) continue;       // both sides required
          if (!TRUSTED.has(row.status || '')) continue;                 // trusted statuses only
          const key = `canon:${row.id}`;
          // The name staff picked on Room matching ("Use this name"); HB's otherwise.
          const label = row.custom_name || (row.display_name === 'ratehawk' ? row.rh_room_name : row.hb_room_name);
          m.set(`hummingbird|${normName(row.hb_room_name)}`, { key, label });
          m.set(`ratehawk|${normName(row.rh_room_name)}`,   { key, label });
        }
        if (!cancelled) {
          setRoomMap(m);
          setPendingPairs(rows.filter(r => r.status === 'review_low' && r.hb_room_name && r.rh_room_name) as any);
        }
      } catch {
        if (!cancelled) { setRoomMap(new Map()); setPendingPairs([]); }  // never break the drawer
      }
    })();
    return () => { cancelled = true; };
  }, [detailHotel?.id]);

  // Confirm or reject a suggested pair from the hotel drawer. A confirmed pair
  // joins roomMap at once, so its two rates merge without a reload.
  const reviewPair = useCallback(async (row: { id: number; hb_room_name: string; rh_room_name: string }, status: 'confirmed' | 'rejected') => {
    const res = await fetch(`/api/admin/room-mappings/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, updated_by: user?.email || 'console' }),
    });
    if (!res.ok) return;
    setPendingPairs(p => p.filter(x => x.id !== row.id));
    if (status === 'confirmed') {
      setRoomMap(prev => {
        const m = new Map(prev);
        const v = { key: `canon:${row.id}`, label: row.hb_room_name };
        m.set(`hummingbird|${normName(row.hb_room_name)}`, v);
        m.set(`ratehawk|${normName(row.rh_room_name)}`, v);
        return m;
      });
    }
  }, [user?.email]);

  // When the consultant picks a rate, immediately fire a prebook
  // so we verify availability + price BEFORE they fill the form.
  // Skipped if there's already a prebook for this rateKey (consultant
  // re-opening the same sidebar). The supplier holds the rate for a
  // short window after prebook — consultant has minutes, not hours,
  // to complete the form. That's fine for a B2B console.
  useEffect(() => {
    if (!chosenRate || !detailHotel) return;
    if (prebook?.prebookHash && (prebook as any)._forKey === chosenRate.rateKey) return;
    setPrebookBusy(true);
    setPrebookErr(null);
    setPrebook(null);
    setAcceptedNewPrice(false);
    (async () => {
      try {
        const totalAdults = rooms.reduce((s, r) => s + r.adults, 0);
        const allChildAges = rooms.flatMap(r => r.childrenAges);
        const r = await fetch('/api/admin/prebook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hotelId: detailHotel.id,
            // Route prebook to the chosen rate's supplier (multi-supplier
            // fan-out) — not the hotel's default supplier.
            supplier: chosenRate.supplier,
            rateKey: chosenRate.rateKey,
            // The board, so a markup narrowed to particular meal plans
            // resolves to the same rule at prebook that search used. Without
            // it the engine falls back to the hotel-wide markup and the held
            // price can differ from the quote.
            ratePlan: chosenRate.ratePlan || undefined,
            // Same reason for the room: a markup can be narrowed to one room,
            // and the rateKey does not carry its name. The supplier's own name,
            // which is the one the booking call carries too.
            roomName: chosenRate.roomTypeName || undefined,
            searchParams: {
              checkIn, checkOut,
              adults: totalAdults,
              childrenAges: allChildAges,
              rooms: rooms.length,
              guests: rooms.map(r => ({ adults: r.adults, children: r.childrenAges })),
              nationalityCode: citizenship
            },
            expectedTotalAmount: quotedTotal(chosenRate).amount,
            expectedCurrency:    quotedTotal(chosenRate).currency,
            // What the consultant was shown, so the engine can say what else
            // changed (cancellation, meal, room, on request).
            rateSnapshot: shownTerms(chosenRate),
            // Use the CHOSEN rate's own channel so prebook hits the same
            // credentials/pool the rate was quoted under (member vs b2c).
            accountType: chosenRate._channel || 'cug',
            // A consultant is reading this, whichever key priced the rate.
            // Without it the engine strips the supplier net from the response
            // on public-channel rates, and the booking is then filed with no
            // net and no margin.
            audience: 'internal'
          })
        });
        const json = await r.json();
        if (!r.ok || !json.success) throw new Error(json.error || 'Prebook failed');
        // Default supplierFlaggedChange to priceChanged on older API
        // responses that don't carry the strict flag yet.
        const info: PrebookInfo & { _forKey?: string } = {
          ...json.data,
          supplierFlaggedChange: json.data.supplierFlaggedChange ?? json.data.priceChanged,
          _forKey: chosenRate.rateKey
        };
        setPrebook(info);
        // Auto-accept when the SUPPLIER didn't flag a change (cert-
        // compliant banner gate). Silent shifts within RateHawk's
        // own tolerance still let the consultant submit without an
        // explicit confirm — the rate panel pill shows the new total
        // unconditionally so they can see what they're locking in.
        // Terms that changed (cancellation, meal, room…) need the same
        // explicit accept as a flagged price change.
        if (!info.supplierFlaggedChange && !(info.changes || []).length) setAcceptedNewPrice(true);
      } catch (e: any) {
        setPrebookErr(e?.message || 'Could not verify rate');
      } finally {
        setPrebookBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenRate?.rateKey, detailHotel?.id]);

  // Guards a real double-charge. There is no idempotency key on the booking
  // path, and each submit mints a NEW partnerOrderId, so two clicks become two
  // independent supplier orders rather than one deduped by the supplier. The
  // disabled prop alone is not enough: a slow finish call (the supplier axios
  // timeout is 300s) can outlive the platform request timeout, the consultant
  // sees a failure, and clicks again. A ref, not state, because two clicks in
  // the same tick would both read the old state value.
  const bookingInFlight = useRef(false);

  async function confirmBooking(stepUpCode?: string) {
    if (!detailHotel || !chosenRate) return;
    if (bookingInFlight.current) return;
    const missingExtra = extraRoomGuests.findIndex(g => !g.firstName.trim() || !g.lastName.trim());
    if (missingExtra !== -1) {
      setBookingErr(`Lead guest for Room ${missingExtra + 2} is required (ETG cert §5).`);
      return;
    }
    if (!custFirst.trim() || !custLast.trim() || !custEmail.trim()) {
      setBookingErr('Customer first name, last name and email are required.');
      return;
    }
    if (chosenRefundable !== true && !termsAck) {
      setBookingErr(chosenRefundable === false
        ? 'Tick the box to confirm you understand this rate is non-refundable.'
        : 'Tick the box to confirm you have checked the cancellation terms.');
      return;
    }
    // Ask for the emailed code first; the booking runs once it is entered.
    if (!stepUpCode) {
      void requestStepUpCode();
      return;
    }
    setStepUp(s => ({ ...s, open: false }));
    setBookingBusy(true);
    setBookingErr(null);

    // Two-checkpoint cert pattern: re-verify the rate right before
    // posting the booking. The Choose-time prebook may have run
    // minutes ago while the consultant filled the form. If the
    // supplier's price has moved since, we surface the banner again
    // — consultant must re-accept before the actual booking submit.
    try {
      const totalAdults = rooms.reduce((s, r) => s + r.adults, 0);
      const allChildAges = rooms.flatMap(r => r.childrenAges);
      const verify = await fetch('/api/admin/prebook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelId: detailHotel.id,
          supplier: chosenRate.supplier,
          // IMPORTANT: re-verify with the ORIGINAL h-* rateKey, not
          // the p-* prebookHash. RateHawk's prebook on an existing
          // p-hash isn't supported; we need a fresh round.
          rateKey: chosenRate.rateKey,
          expectedTotalAmount: quotedTotal(chosenRate, prebook?.newPrice, prebook?.currency).amount,
          expectedCurrency:    quotedTotal(chosenRate, prebook?.newPrice, prebook?.currency).currency,
          // Compared against the terms the consultant accepted at Choose.
          rateSnapshot: shownTerms(chosenRate, prebook),
          accountType: chosenRate._channel || 'cug',
          audience: 'internal',
          searchParams: {
            checkIn, checkOut,
            adults: totalAdults,
            childrenAges: allChildAges,
            rooms: rooms.length,
            guests: rooms.map(r => ({ adults: r.adults, children: r.childrenAges })),
            nationalityCode: citizenship
          }
        })
      });
      const verifyJson = await verify.json();
      if (verify.ok && verifyJson?.success && verifyJson.data) {
        if (verifyJson.data.supplierFlaggedChange ?? verifyJson.data.priceChanged) {
          // Price moved between Choose and Submit. Replace the prebook
          // state with the new figures, lock submit, force re-accept.
          const info: PrebookInfo & { _forKey?: string } = {
            ...verifyJson.data,
            _forKey: chosenRate.rateKey
          };
          setPrebook(info);
          setAcceptedNewPrice(false);
          setBookingBusy(false);
          setBookingErr('Price changed since rate was picked. Review the new total and accept again to continue.');
          return;
        }
        if ((verifyJson.data.changes || []).length) {
          // Terms moved between Choose and Submit: show them, force re-accept.
          setPrebook({ ...verifyJson.data, _forKey: chosenRate.rateKey } as PrebookInfo & { _forKey?: string });
          setAcceptedNewPrice(false);
          setBookingBusy(false);
          setBookingErr('The rate terms changed since it was picked. Review them and accept again to continue.');
          return;
        }
        // Same price; latch onto the fresh prebookHash so finish uses
        // the freshest p-hash (RateHawk holds it for a short window).
        setPrebook((prev) => prev ? { ...prev, prebookHash: verifyJson.data.prebookHash, partnerOrderId: verifyJson.data.partnerOrderId } : prev);
      }
    } catch (e) {
      // Don't block on verify failure — backend's inline prebook is
      // the final guard. Log and continue.
      console.warn('[confirmBooking] submit-time prebook check failed:', e);
    }
    setBookingResult(null);
    try {
      const totalAdults = rooms.reduce((s, r) => s + r.adults, 0);
      const allChildAges = rooms.flatMap(r => r.childrenAges);
      const payload = {
        hotelId: detailHotel.id,
        // Route the booking to the chosen rate's supplier (multi-supplier
        // fan-out) so it doesn't default to the hotel's surface supplier.
        supplier: chosenRate.supplier,
        // Use the prebooked p-* hash when available — createBooking
        // skips its inline prebook step and goes straight to the
        // booking form. Falls back to the search-time rateKey for
        // suppliers where prebook was skipped (Hummingbird).
        rateKey: prebook?.prebookHash || chosenRate.rateKey,
        // Board — see the prebook call. The booking audit records which markup
        // rule was charged; without this it would record the hotel-wide rule
        // even when a meal-plan-scoped one set the price.
        ratePlan: chosenRate.ratePlan || undefined,
        roomName: chosenRate.roomTypeName || undefined,
        partnerOrderIdOverride: prebook?.partnerOrderId,
        guestInfo:   { firstName: custFirst.trim(), lastName: custLast.trim(), email: custEmail.trim(), phone: custPhone.trim() || undefined },
        contactInfo: { firstName: custFirst.trim(), lastName: custLast.trim(), email: custEmail.trim(), phone: custPhone.trim() || undefined },
        searchParams: {
          checkIn, checkOut,
          adults:       totalAdults,
          children:     allChildAges.length,
          childrenAges: allChildAges,
          rooms:        rooms.length,
          guests:       rooms.map(r => ({ adults: r.adults, children: r.childrenAges })),
          // ETG cert §5: per-room lead-guest names so the backend
          // doesn't book the same person into every room.
          roomGuests: [
            { firstName: custFirst.trim(), lastName: custLast.trim() },
            ...extraRoomGuests.map(g => ({ firstName: g.firstName.trim(), lastName: g.lastName.trim() }))
          ],
          nationalityCode: 'AU'
        },
        specialRequests:     'B2B book-on-behalf via console',
        // Prefer the prebook-locked supplier sell price. priceChanged=false
        // just means RateHawk didn't flip its banner flag — the supplier
        // can still silently raise within our 10% tolerance, and the
        // booking row + audit + email must record what the customer is
        // actually charged, not the stale search-time quote. Falls back
        // to chosenRate when prebook never ran (e.g. Hummingbird).
        expectedTotalAmount: quotedTotal(chosenRate, prebook?.newPrice, prebook?.currency).amount,
        expectedCurrency:    quotedTotal(chosenRate, prebook?.newPrice, prebook?.currency).currency,
        // The rate's OWN availability, never a constant. Hardcoding 'free_sell'
        // meant every on-request booking was recorded as an instant sale:
        // booking.js branches on this to set status
        // 'awaiting_supplier_confirmation' and to log booking_request_submitted,
        // so a Soneva Secret hold (every rate there is on_request) came back as
        // "Booking confirmed" with nothing actually held.
        availabilityType:    chosenRate.availabilityType || 'free_sell',
        // Terms the consultant was looking at when they booked. The
        // confirmation email states them, so the guest is told the same policy
        // that was quoted rather than nothing at all.
        // Which room was sold, so anything asked later — is this cheaper now? —
        // can tell whether it is comparing the same product.
        roomTypeName:            chosenRate.roomTypeName || undefined,
        roomTypeCode:            chosenRate.roomTypeCode || undefined,
        // The rate exactly as it was quoted. Months later the rate is gone from
        // the supplier and this is the only record of what was sold.
        rateSnapshot: {
          supplier:                chosenRate.supplier,
          rateKey:                 chosenRate.rateKey,
          roomTypeName:            chosenRate.roomTypeName,
          roomTypeCode:            chosenRate.roomTypeCode ?? null,
          roomGroupName:           chosenRate.roomGroupName ?? null,
          originalRateName:        chosenRate.originalRateName ?? null,
          ratePlan:                chosenRate.ratePlan ?? null,
          breakfastIncluded:       chosenRate.breakfastIncluded ?? null,
          transfer:                (chosenRate as any).transfer ?? null,
          refundable:              chosenRate.refundable ?? null,
          cancellationPolicy:      chosenRate.cancellationPolicy ?? null,
          cancellationDeadlineUtc: chosenRate.cancellationDeadlineUtc ?? null,
          supplierCancellationDeadlineUtc: chosenRate.supplierCancellationDeadlineUtc ?? null,
          cancellationPenaltyPercent:      (chosenRate as any).cancellationPenaltyPercent ?? null,
          availabilityType:        chosenRate.availabilityType ?? null,
          taxes:                   chosenRate.taxes ?? null,
          // What the consultant ticked at Confirm. Kept here because the
          // snapshot is filed whole with the booking (booking_details).
          refundableAtConfirm:     chosenRefundable,
          acknowledgedNonRefundable:    chosenRefundable === false && termsAck,
          acknowledgedUnconfirmedTerms: chosenRefundable == null && termsAck,
          pricing: {
            currency:   chosenRate.pricing?.currency ?? null,
            audSource:  chosenRate.pricing?.audSource ?? null,
            netTotal:   chosenRate.pricing?.net?.totalAmount ?? null,
            netTotalAud: chosenRate.pricing?.net?.aud?.totalAmount ?? null,
            sellTotal:  chosenRate.pricing?.sell?.totalAmount ?? null,
            sellTotalAud: chosenRate.pricing?.aud?.totalAmount ?? null,
            fxRate:     chosenRate.pricing?.aud?.fxRate ?? null,
            markupPct:  chosenRate.pricing?.markup?.value ?? null,
            cardSurcharge: chosenRate.pricing?.cardSurcharge ?? null,
            markupRule: chosenRate.pricing?.markup?.ruleName ?? null,
          },
          quotedAt: new Date().toISOString(),
        },
        cancellationPolicy:      chosenRate.cancellationPolicy || undefined,
        // The supplier's own net, as their prebook stated it a moment ago.
        // RateHawk does not repeat it on the booking response, so without this
        // the booking is filed with no net and no margin.
        expectedNetAmount:       prebook?.supplierNetPrice ?? undefined,
        expectedNetCurrency:     prebook?.currency ?? undefined,
        cancellationDeadlineUtc: chosenRate.cancellationDeadlineUtc || undefined,
        refundable:              chosenRate.refundable ?? undefined,
        acknowledgedNonRefundable: chosenRefundable === false && termsAck ? true : undefined,
        // Audit-trail handoff: stamp the rate_decisions row with this
        // booking's internalBookingId once it's created.
        searchId:            searchId || undefined,
        stepUpCode,
      };
      bookingInFlight.current = true;
      const res = await fetch('/api/admin/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-consultant-email': user?.email || '' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (res.status === 401 && json.error === 'step_up_required') {
        // Wrong or stale code: nothing was sent to the supplier. Ask again.
        setStepUp({ open: true, sending: false, sentTo: null, code: '', err: `${json.message || 'Code not accepted.'} A new code is needed.` });
        return;
      }
      if (!res.ok || !json.success) throw new Error(json.message || json.error || json.details || 'Booking failed');
      if (json.pendingApproval) {
        // Over the approval limit: nothing booked yet, waiting for an admin.
        setBookingResult({ pendingApproval: true, message: json.message, ...json.data });
        return;
      }
      setBookingResult(json.data);
      if (replaces) {
        const newId = json.data?.internalBookingId || json.data?.bookingId;
        const confirmed = String(json.data?.status || '').toLowerCase() === 'confirmed' && !json.data?.onRequest;
        if (!confirmed) {
          setReplaceOutcome({ ok: false, text: `The new booking is not confirmed yet, so ${replaces} was kept. Cancel it in Bookings once the new one confirms.` });
        } else {
          try {
            const c = await fetch(`/api/bookings/${encodeURIComponent(replaces)}`, {
              method: 'DELETE', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reason: `Dates changed. Replaced by ${newId}`, actor: user?.email || 'console' }),
            });
            const cj = await c.json().catch(() => ({}));
            setReplaceOutcome(c.ok && cj.success
              ? { ok: true, text: `Done. ${replaces} is cancelled and ${newId} replaces it.` }
              : { ok: false, text: `${newId} is booked but ${replaces} did NOT cancel (${cj.error || cj.message || c.status}). Cancel it in Bookings now or the guest is booked twice.` });
          } catch {
            setReplaceOutcome({ ok: false, text: `${newId} is booked but ${replaces} did NOT cancel (network error). Cancel it in Bookings now or the guest is booked twice.` });
          }
        }
      }
    } catch (e: any) {
      setBookingErr(e.message || 'Booking failed');
    } finally {
      setBookingBusy(false);
      bookingInFlight.current = false;
    }
  }

  // Restore state from URL on initial mount. Two entry shapes:
  //   1. Deep-link from AI agent or shared link →
  //      ?q=Dubai&checkIn=…&checkOut=…&adults=2&rooms=1&citizenship=AU[&hotelId=N]
  //      Re-runs the search; opens the detail view if hotelId is set.
  //   2. Legacy deep-link from the agent with only hotelId (no q) →
  //      opens the detail directly, no list re-run.
  //
  // Form-state writes back to the URL via syncUrl() on search submit
  // and on detail open/close so refresh, share, and back-button all
  // round-trip cleanly.
  useEffect(() => {
    // Normalize the dates from the URL ONCE, up front, and reuse the result
    // everywhere below. This guards against a past or malformed checkIn/
    // checkOut in a shared/deep-link URL, and gives us concrete date values
    // to hand to runSearch/openHotel directly (instead of relying on the
    // not-yet-flushed checkIn/checkOut state).
    const norm = normalizeRange(sp.get('checkIn') || '', sp.get('checkOut') || '');
    setCheckIn(norm.checkIn);
    setCheckOut(norm.checkOut);
    // Guests deliberately do NOT restore from the URL on a plain search link.
    // r= is still written on search (support can see what was run), but reading
    // it back made the pax mix sticky: search once for 1 adult + 1 child and
    // every later visit silently reopened with that mix, quietly changing
    // results (Tina, 26 Jul). A new search starts at the 2-adult default.
    // Deep links INTO a hotel keep it — there the pax mix is the point of the
    // link, and the drawer would otherwise price a different party.
    const rParams = sp.get('hotelId') ? sp.getAll('r') : [];
    if (rParams.length > 0) {
      const parsed: RoomGuests[] = rParams.map(v => {
        const [aStr, kStr] = v.split('|');
        const a = Math.max(1, Math.min(10, Number(aStr) || 2));
        // Drop empty pieces first: "2" (no children) split to [""], and
        // Number("") is 0, so every Bookings link added an infant to the party.
        const kids = (kStr || '')
          .split(',')
          .filter(s => s.trim() !== '')
          .map(s => Number(s))
          .filter(n => Number.isFinite(n) && n >= 0 && n <= 17);
        return { adults: a, childrenAges: kids };
      });
      if (parsed.length) setRooms(parsed);
    } else {
      // Legacy: ?adults=N&rooms=M (no children) — kept for AI-agent
      // deep-links that only know totals.
      const adultsParam = Number(sp.get('adults'));
      const roomsParam  = Number(sp.get('rooms')) || 1;
      if (Number.isFinite(adultsParam) && adultsParam > 0) {
        const perRoom = Math.floor(adultsParam / roomsParam);
        const extra   = adultsParam % roomsParam;
        setRooms(Array.from({ length: roomsParam }, (_, i) => ({
          adults: perRoom + (i < extra ? 1 : 0),
          childrenAges: []
        })));
      }
    }
    const cit = sp.get('citizenship');
    if (cit && /^[A-Z]{2}$/.test(cit)) setCitizenship(cit);
    const sortParam = sp.get('sort');
    if (RESULT_SORTS.some(o => o.value === sortParam)) setResultSort(sortParam as ResultSort);
    const starsParam = sp.get('minStars');
    if (MIN_STARS.some(o => o.value === starsParam)) setMinStars(starsParam as MinStars);
    const qParam = sp.get('q');
    if (qParam) setQ(qParam);

    const id = sp.get('hotelId');
    if (id) {
      const n = Number(id);
      if (Number.isFinite(n) && !detailHotel) {
        const stub: HotelHit = { id: n, name: '', sources: [] };
        const sup = sp.get('supplier');
        // Pass the normalized dates through so the rates call doesn't fire
        // with the stale default state on the deep-link path.
        void openHotel(stub, sup || null, { checkIn: norm.checkIn, checkOut: norm.checkOut });
        return;
      }
    }
    if (qParam) {
      // Re-run the search so the list rehydrates on refresh. Hand the
      // normalized dates in explicitly — runSearch would otherwise read the
      // stale default checkIn/checkOut from this same render's closure.
      void runSearch(qParam, { checkIn: norm.checkIn, checkOut: norm.checkOut });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── filter computation ─────────────────────────────────────
  // Default behaviour: only reveal hotels that have come back priced
  // and available. While compare() is enriching, pending hits stay
  // hidden and we render N skeleton rows for them instead — avoids
  // the "list pops in with junk, then prices dribble in" effect the
  // user flagged on /console/hotels/search.
  const filteredHits = useMemo(() => {
    const minStarsN = minStars === 'any' ? 0 : Number(minStars);
    const kept = hits.filter(h => {
      // Guard sources: a malformed/undefined sources array here would throw in
      // render and blank the whole page. Coerce to [] defensively.
      if (filterSupplier !== 'all' && !(Array.isArray(h.sources) ? h.sources : []).some(s => String(s).trim().toLowerCase() === filterSupplier)) return false;
      // Still loading prices on this hit — hide unless the user has
      // explicitly asked to see everything.
      if (!showUnavailable && h.priced === undefined) return false;
      if (!showUnavailable && h.priced !== undefined && !h.priced.available) return false;
      if (filterRefundable && h.priced && h.priced.available && !h.priced.refundable) return false;
      // Unrated hotels (villas, apartments) drop out once a star floor is set.
      if (minStarsN > 0 && !((h.starRating ?? 0) >= minStarsN)) return false;
      return true;
    });
    if (resultSort === 'recommended') return kept;
    // Prices stream in, so a price sort only orders hotels whose price has
    // landed; the rest sit after them in the backend's order and slot in as
    // their price arrives. Ties keep the backend's order too (sort is stable,
    // and the index breaks ties explicitly), so the list doesn't shuffle.
    const keyOf = (h: HotelHit): number | string | null => {
      if (resultSort === 'net' || resultSort === 'client') return sortPriceAud(h, resultSort);
      if (resultSort === 'stars') return h.starRating ? -h.starRating : null;
      return (h.name || '').trim().toLowerCase() || null;
    };
    return kept
      .map((h, i) => ({ h, i, k: keyOf(h) }))
      .sort((a, b) => {
        if (a.k === null || b.k === null) return a.k === b.k ? a.i - b.i : (a.k === null ? 1 : -1);
        const c = typeof a.k === 'number' && typeof b.k === 'number'
          ? a.k - b.k
          : String(a.k).localeCompare(String(b.k));
        return c !== 0 ? c : a.i - b.i;
      })
      .map(x => x.h);
  }, [hits, filterSupplier, filterRefundable, showUnavailable, minStars, resultSort]);

  // Count of hits still resolving — drives skeleton row count. A hotel whose
  // first probe failed transiently (retryable) is STILL resolving (a retry is
  // in flight), so it counts as pending, never as unavailable — otherwise an
  // in-flight retry would render the page as "N unavailable hidden".
  const pendingCount = useMemo(
    () => hits.filter(h => h.priced === undefined || (h.priced && !h.priced.available && h.priced.retryable)).length,
    [hits]
  );
  const unavailableCount = useMemo(
    () => hits.filter(h => h.priced && !h.priced.available && !h.priced.retryable).length,
    [hits]
  );
  // reason='unconfirmed' means the API could NOT check HP (rate-limit, or the
  // page was too large to rescue) — not that the hotel is unsold. Telling a
  // consultant "no bookable rates" there is wrong: opening the hotel usually
  // shows rates, which is exactly the confusion Tina reported (22 Jul).
  const unconfirmedCount = useMemo(
    () => hits.filter(h => h.priced && !h.priced.available && !h.priced.retryable
                            && h.priced.reason === 'unconfirmed').length,
    [hits]
  );

  // Bulk-load control rows for the visible hits so each card can show a
  // state badge. Keyed on the comma-joined id list so it only re-fires when
  // the result set actually changes (not on every price-enrichment tick).
  const hitIdsKey = useMemo(() => hits.map(h => h.id).sort((a, b) => a - b).join(','), [hits]);
  useEffect(() => {
    if (!hitIdsKey) { setControlMap({}); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/admin/control?ids=${encodeURIComponent(hitIdsKey)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        // Backend returns a { [id]: row } map (possibly wrapped in .data).
        const map = (json && typeof json === 'object' && json.data && typeof json.data === 'object') ? json.data : json;
        if (cancelled || !map || typeof map !== 'object') return;
        const normalized: Record<number, HotelControl> = {};
        for (const [k, v] of Object.entries(map)) {
          const id = Number(k);
          if (Number.isFinite(id) && v && typeof v === 'object') normalized[id] = v as HotelControl;
        }
        setControlMap(normalized);
      } catch { /* badges are best-effort */ }
    })();
    return () => { cancelled = true; };
  }, [hitIdsKey]);

  // ───────────────────────────────────────────────────────────
  return (
    <div style={{ minWidth: 0 }}>
      <div>
        {/* Header swaps to a breadcrumb when in detail view */}
        <div className="c-page-head">
          <div>
            <h1 className="c-page-title">B2B Search</h1>
            <p className="c-page-sub">
              Find hotels, see net cost + markup + sell price per rate, book on behalf of the customer.
            </p>
          </div>
        </div>

        {replaces && (
          <div style={{ margin: '0 0 12px', padding: '10px 12px', borderRadius: 8, fontSize: 13,
            border: `1px solid ${replaceOutcome ? (replaceOutcome.ok ? '#15803d' : '#b91c1c') : 'var(--c-border)'}`,
            background: replaceOutcome ? (replaceOutcome.ok ? 'rgba(21,128,61,.08)' : 'rgba(185,28,28,.08)') : 'var(--c-bg-subtle, transparent)' }}>
            {replaceOutcome ? replaceOutcome.text : (
              <>Changing dates for <b>{replaces}</b>
                {replacing ? ` (${replacing.guestInfo?.firstName || ''} ${replacing.guestInfo?.lastName || ''}, ${String(replacing.bookingDetails?.searchParams?.checkIn || '').slice(0, 10)} to ${String(replacing.bookingDetails?.searchParams?.checkOut || '').slice(0, 10)})` : ''}.
                {' '}Pick the new dates and room, then book. The old booking is cancelled once the new one is confirmed.</>
            )}
          </div>
        )}

        {/* Search form — stays mounted; detail opens as a drawer */}
        {(
          <>
            <div className="c-card" style={{ padding: 14, marginBottom: 20, overflow: 'visible' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  // A live hotel pick (box still holds its name) → price it by
                  // id; anything else → normal name search.
                  if (pickedHotel && pickedHotel.name.trim() === q.trim()) searchPickedHotel(pickedHotel);
                  else runSearch();
                }}
                style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 1.35fr) minmax(180px, 1.1fr) minmax(215px, 1.7fr) minmax(110px, 0.7fr) auto', gap: 10, alignItems: 'end' }}
              >
                <div>
                  <label style={labelStyle}>Destination or hotel name</label>
                  <DestinationAutocomplete
                    ref={destRef}
                    value={q}
                    // Typing/editing the box drops any previous hotel pick, so a
                    // hand-typed query does a normal name search on Search.
                    onChange={(v) => { setQ(v); if (pickedHotel) setPickedHotel(null); }}
                    // Picking a specific hotel just remembers its id + fills the
                    // box; the Search button then prices it directly by id
                    // instead of a fuzzy name search that can miss long names.
                    onSelectHotel={pickHotel}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Dates</label>
                  <DateRangePicker checkIn={checkIn} checkOut={checkOut} onChange={({ checkIn, checkOut }) => { setCheckIn(checkIn); setCheckOut(checkOut); }} />
                </div>
                <div>
                  <label style={labelStyle}>Guests</label>
                  <GuestSelector rooms={rooms} onChange={setRooms} />
                </div>
                <div>
                  {/* Country picker with flags + typeahead search.
                      Same component used in B2C ReserveSidebar — keeps
                      input consistent across audiences. Consultants
                      type a lot of citizenship values; typeahead beats
                      a 12-option <select>. */}
                  <CountryPicker
                    value={citizenship}
                    onChange={setCitizenship}
                    label="Citizenship"
                  />
                </div>
                <button type="submit" className="c-btn c-btn-primary" disabled={searching}>
                  {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  {searching ? 'Searching…' : 'Search'}
                </button>
              </form>

            </div>
          </>
        )}

        {/* Errors */}
        {searchErr && <div style={{ color: 'var(--c-danger)', fontSize: 13, marginBottom: 14 }}>Error: {searchErr}</div>}

        {/* Empty state — distinguish "haven't searched yet" from "searched and
            found nothing". lastSearchRef is set only after a search runs, so a
            zero-result search reads as a real "no matches" message instead of
            the misleading "start searching" prompt (which looked like nothing
            happened). */}
        {hits.length === 0 && !searching && !tierChip && !activeProfile && (
          <div className="c-card" style={{ padding: 32, textAlign: 'center', color: 'var(--c-fg-muted)', fontSize: 13, lineHeight: 1.5 }}>
            {lastSearchRef.current
              ? <>No hotels found for “{lastSearchRef.current.q}”. Try just the city name, or pick the hotel from the dropdown as you type.</>
              : 'Type a destination or hotel name above to start searching.'}
          </div>
        )}

        {/* Results list — stays mounted behind the detail drawer. Also renders
            when a profile/tier filter is active even with 0 hits, so the picker
            and chips stay visible/clearable instead of vanishing. */}
        {(hits.length > 0 || tierChip || activeProfile) && (
          <>
            {/* Filter row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
              <Filter size={13} style={{ color: 'var(--c-fg-muted)' }} />
              <div style={{ display: 'flex', gap: 4 }}>
                {(['all','ratehawk','hummingbird'] as const).map(s => (
                  <button
                    key={s}
                    onClick={() => setFilterSupplier(s)}
                    style={{
                      fontSize: 12, padding: '4px 12px', borderRadius: 999,
                      border: '1px solid var(--c-line)', cursor: 'pointer',
                      background: filterSupplier === s ? 'var(--c-accent-soft)' : 'var(--c-bg)',
                      color: filterSupplier === s ? 'var(--c-fg)' : 'var(--c-fg-soft)',
                      fontWeight: filterSupplier === s ? 600 : 500,
                      textTransform: s === 'all' ? 'none' : 'capitalize'
                    }}
                  >{s === 'all' ? 'All suppliers' : s}</button>
                ))}
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', color: 'var(--c-fg-soft)' }}>
                <input type="checkbox" checked={filterRefundable} onChange={(e) => setFilterRefundable(e.target.checked)} />
                Refundable only
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', color: 'var(--c-fg-soft)' }}>
                <input type="checkbox" checked={showUnavailable} onChange={(e) => setShowUnavailable(e.target.checked)} />
                Show unavailable
              </label>
              <select
                aria-label="Star rating"
                value={minStars}
                onChange={(e) => {
                  const v = e.target.value as MinStars;
                  setMinStars(v);
                  syncUrl({ minStars: v === 'any' ? null : v });
                }}
                style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--c-line)', background: 'var(--c-bg)', color: 'var(--c-fg-soft)', fontFamily: 'inherit', cursor: 'pointer' }}
              >
                {MIN_STARS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--c-fg-soft)' }}>
                Sort
                <select
                  value={resultSort}
                  onChange={(e) => {
                    const v = e.target.value as ResultSort;
                    setResultSort(v);
                    syncUrl({ sort: v === 'recommended' ? null : v });
                  }}
                  style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--c-line)', background: 'var(--c-bg)', color: 'var(--c-fg)', fontFamily: 'inherit', cursor: 'pointer' }}
                >
                  {RESULT_SORTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <span style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginLeft: 'auto' }}>
                {filteredHits.length} bookable
                {total > 0 && <span> · {total} found</span>}
                {pendingCount > 0 && <span> · {pendingCount} loading</span>}
                {!enrichingPrices && unavailableCount > 0 && !showUnavailable && (
                  <span> · {unavailableCount} unavailable hidden</span>
                )}
                {enrichingPrices && <span> · <Loader2 size={11} style={{ verticalAlign: 'middle' }} className="animate-spin" /> </span>}
              </span>
            </div>

            {/* Filter-aware empty state: a profile/tier filter matched nothing.
                Keeps the chips above visible so the user can clear them. */}
            {hits.length === 0 && !searching && (tierChip || activeProfile) && (
              <div className="c-card" style={{ padding: 24, textAlign: 'center', color: 'var(--c-fg-muted)', fontSize: 13, lineHeight: 1.5 }}>
                No hotels match {tierChip ? TIER_LABELS[tierChip] : 'this profile'}
                {activeProfile && tierChip ? ' + the active profile' : ''}.
                <br />
                {isCurationTier(tierChip)
                  ? 'No hotels are tagged this tier yet — tag them in a hotel’s Manage → Curation, or clear the chip above.'
                  : tierChip
                    ? `No hotels in this search are rated ${TIER_LABELS[tierChip]} — this filters the real star rating (villas & apartments often carry no star rating). Clear the chip above or try a broader destination.`
                    : 'Try another profile or clear it above.'}
              </div>
            )}

            {/* Found-but-all-unavailable. The search matched hotels but none are
                bookable for these dates, so filteredHits is empty and the only
                signal was a tiny "N unavailable hidden" count line — picking a
                specific hotel that's sold out for the dates looked like nothing
                happened. Say it plainly and offer one click to reveal them (and
                a nudge that the fix is usually different dates, not the search). */}
            {!searching && !enrichingPrices && pendingCount === 0 && filteredHits.length === 0 && unavailableCount > 0 && !showUnavailable && (
              <div className="c-card" style={{ padding: 20, textAlign: 'center', fontSize: 13, lineHeight: 1.6, color: 'var(--c-fg-muted)' }}>
                <div style={{ color: 'var(--c-fg)', fontWeight: 600 }}>
                  {unconfirmedCount === unavailableCount
                    ? `${unavailableCount === 1 ? 'Found the hotel' : `Found ${unavailableCount} hotels`} — couldn't confirm rates for ${checkIn} → ${checkOut}.`
                    : `${unavailableCount === 1 ? 'Found the hotel' : `Found ${unavailableCount} hotels`}, but no bookable rates for ${checkIn} → ${checkOut}.`}
                </div>
                <div style={{ marginTop: 4 }}>
                  {unconfirmedCount > 0
                    ? 'The live rate check was rate-limited, so this is not a sold-out — open the hotel to check.'
                    : 'Usually the fix is different dates (inventory this far out can be thin), not the search.'}
                </div>
                <button
                  type="button"
                  onClick={() => setShowUnavailable(true)}
                  className="c-btn"
                  style={{ marginTop: 12, fontSize: 12.5 }}
                >
                  Show {unavailableCount === 1 ? 'it' : 'them'} anyway
                </button>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10 }}>
              {filteredHits.map((h) => (
                <MultiSupplierCard
                  key={h.id}
                  h={h}
                  control={controlMap[h.id]}
                  onOpen={(supplier) => openHotel(h, supplier)}
                  onPrefetch={() => prefetchRates(h)}
                  onCancelPrefetch={cancelPrefetch}
                  showUnavailable={showUnavailable}
                />
              ))}
              {/* Skeleton placeholders for hotels still being priced.
                  Renders N blocks (one per pending hit) so the user
                  sees the work in flight instead of an empty list or
                  half-populated rows. Hidden once enrichment lands. */}
              {pendingCount > 0 && Array.from({ length: pendingCount }).map((_, i) => (
                <div
                  key={`skeleton-${i}`}
                  className="c-card c-skeleton"
                  style={{
                    display: 'grid', gridTemplateColumns: '120px 1fr auto',
                    gap: 16, alignItems: 'center', padding: 12,
                    background: 'var(--c-bg)', border: '1px solid var(--c-line-soft)'
                  }}
                  aria-hidden="true"
                >
                  <div style={{ width: 120, height: 80, borderRadius: 6, background: 'var(--c-bg-soft)' }} />
                  <div>
                    <div style={{ height: 14, width: '55%', borderRadius: 3, background: 'var(--c-bg-soft)', marginBottom: 8 }} />
                    <div style={{ height: 10, width: '35%', borderRadius: 3, background: 'var(--c-bg-soft)' }} />
                  </div>
                  <div style={{ width: 130 }}>
                    <div style={{ height: 10, width: '60%', borderRadius: 3, background: 'var(--c-bg-soft)', marginBottom: 6, marginLeft: 'auto' }} />
                    <div style={{ height: 16, width: '80%', borderRadius: 3, background: 'var(--c-bg-soft)', marginLeft: 'auto' }} />
                  </div>
                </div>
              ))}
            </div>

            {/* "Load more" — pages the SAME search (lastSearchRef) and appends.
                Shown only while there are more results than we've loaded. */}
            {hits.length < total && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
                <button
                  type="button"
                  className="c-btn"
                  onClick={loadMore}
                  disabled={loadingMore}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
                >
                  {loadingMore && <Loader2 size={14} className="animate-spin" />}
                  Load more · showing {hits.length} of {total}
                </button>
              </div>
            )}
          </>
        )}

        {/* Detail drawer — slides over the dimmed results list so the
            consultant keeps the results + scroll position and can bounce
            between hotels. Expand widens it for the booking step. */}
        {detailHotel && (
          <>
            <div
              onClick={() => { setDetailHotel(null); setDetailExpanded(false); setEditingSearch(false); syncUrl({ hotelId: null }); }}
              style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.32)', zIndex: 40 }}
            />
            <aside
              role="dialog"
              aria-label={`${detailHotel.name} rates`}
              style={{
                position: 'fixed', top: 0, right: 0, bottom: 0,
                // The rate table carries supplier, plan, cancellation and three
                // money columns; at 900px they wrapped mid-word and AUD/USD ran
                // together. Default to ~70% of the viewport with a floor, so it
                // is readable without expanding.
                width: detailExpanded ? 'min(1480px, 98vw)' : 'min(96vw, max(1040px, 70vw))',
                background: 'var(--c-bg)', borderLeft: '1px solid var(--c-line)',
                boxShadow: '-8px 0 28px rgba(0,0,0,0.18)', zIndex: 41,
                display: 'flex', flexDirection: 'column', transition: 'width 160ms ease'
              }}
            >
              {/* Drawer header */}
              <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--c-line)', display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <button
                  onClick={() => { setDetailHotel(null); setDetailExpanded(false); setEditingSearch(false); syncUrl({ hotelId: null }); }}
                  title="Back to results"
                  style={{ ...iconBtnStyle, marginTop: 2 }}
                >
                  <ArrowLeft size={14} />
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: 'var(--c-fg)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{detailHotel.name}</h2>
                  <p className="c-page-sub" style={{ margin: '2px 0 0' }}>
                    {[detailHotel.city, detailHotel.country].filter(Boolean).join(', ')}
                    {' · '}{checkIn} → {checkOut}{' · '}
                    {(() => {
                      const totalAdults = rooms.reduce((s, r) => s + r.adults, 0);
                      const childAges = rooms.flatMap(r => r.childrenAges || []);
                      const childText = childAges.length
                        ? ` · ${childAges.length} child${childAges.length === 1 ? '' : 'ren'} (${childAges.join(', ')}y)`
                        : '';
                      return `${totalAdults} adult${totalAdults === 1 ? '' : 's'}${childText}`;
                    })()}
                    {' · '}{rooms.length} room{rooms.length > 1 ? 's' : ''}
                    {' · '}
                    <button
                      onClick={() => setEditingSearch(s => !s)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--c-accent)', background: 'none', border: 0, cursor: 'pointer', padding: 0, fontWeight: 600 }}
                    >
                      <Pencil size={11} /> Edit
                    </button>
                  </p>
                  {detailIdentity?.address_display && Number(detailIdentity.hotel_id) === Number(detailHotel.id) && (
                    <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--c-fg-soft)', display: 'flex', alignItems: 'flex-start', gap: 4 }}>
                      <MapPin size={12} style={{ marginTop: 2, flexShrink: 0 }} />
                      <span>{detailIdentity.address_display}</span>
                    </p>
                  )}
                  {Number(detailIdentity?.hotel_id) === Number(detailHotel.id) && (
                    <LookalikeNotice
                      style={{ marginTop: 6 }}
                      lookalikes={detailIdentity?.lookalikes}
                      onOpen={(l) => { void openHotel({ id: l.hotel_id, name: l.name, city: l.city, country: l.country, sources: [] }, null); }}
                    />
                  )}
                </div>
                <button onClick={() => setDetailExpanded(x => !x)} title={detailExpanded ? 'Collapse' : 'Expand'} style={{ ...iconBtnStyle, marginTop: 2 }}>
                  {detailExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </button>
                <button
                  onClick={() => { setDetailHotel(null); setDetailExpanded(false); setEditingSearch(false); syncUrl({ hotelId: null }); }}
                  title="Close"
                  style={{ ...iconBtnStyle, marginTop: 2 }}
                >
                  <X size={14} />
                </button>
              </div>

              {/* Edit-search re-check form */}
              {editingSearch && (
                <div className="c-card" style={{ padding: 14, margin: '14px 18px 0', overflow: 'visible', position: 'relative', zIndex: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}>
                    <div style={{ position: 'relative' }}>
                      <label style={labelStyle}>Dates</label>
                      <DateRangePicker checkIn={checkIn} checkOut={checkOut} onChange={({ checkIn, checkOut }) => { setCheckIn(checkIn); setCheckOut(checkOut); }} />
                    </div>
                    <div style={{ position: 'relative' }}>
                      <label style={labelStyle}>Guests</label>
                      <GuestSelector rooms={rooms} onChange={setRooms} />
                    </div>
                    <button className="c-btn c-btn-primary" onClick={() => { void loadRatesFor(detailHotel, 'cug', undefined, { noCache: true }); setEditingSearch(false); }} disabled={ratesBusy}>
                      {ratesBusy ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                      Re-check
                    </button>
                  </div>
                </div>
              )}

              {/* Drawer body (scrollable both axes — the rate table is wide,
                  so allow horizontal scroll as a safety net; ⤢ expand widens
                  the drawer to near-full-width for the booking step). */}
              <div style={{ flex: 1, overflowY: 'auto', overflowX: 'auto', padding: 18 }}>
            {/* Per-hotel "Manage" controls — visibility, pricing, transfer,
                airport proximity, curation. ADMIN ONLY: consultants must not be
                able to change hotel/rate settings (Tina). The internal note below
                stays available to everyone. */}
            {isAdmin && (
            <ManagePanel
              hotelId={detailHotel.id}
              hotelName={detailHotel.name}
              supplierStars={detailHotel.starRating ?? null}
              userEmail={user?.email || ''}
              cheapestNetAud={drawerCheapest?.net ?? null}
              cheapestSellAud={drawerCheapest?.sell ?? null}
              cheapestAtResortAud={drawerCheapest?.atResort ?? 0}
              roomRates={rates}
              stay={ratesFor && ratesFor.hotelId === Number(detailHotel.id) ? ratesFor : null}
              hotelCity={detailHotel.city || null}
              hotelCountry={detailHotel.country || null}
              onSaved={(row, opts) => {
                refreshControl(detailHotel.id, row);
                // Markup changed → re-fetch rates bypassing the backend cache so
                // the new sell price shows immediately (not after the ~10 min TTL).
                if (opts?.pricingChanged) void loadRatesFor(detailHotel, 'cug', undefined, { noCache: true });
              }}
              onCloseDrawer={() => { setDetailHotel(null); setDetailExpanded(false); setEditingSearch(false); syncUrl({ hotelId: null }); }}
            />
            )}
            {/* Internal note surfaced + editable right under the Manage button
                (same control field as the Manage panel + MCP set_hotel_note).
                Shows an "Add internal note" button when empty. */}
            <InlineNote
              hotelId={detailHotel.id}
              note={controlMap[detailHotel.id]?.internal_notes || ''}
              userEmail={user?.email || ''}
              onSaved={(row) => refreshControl(detailHotel.id, row)}
            />
            {ratesErr && (
              <div style={{ color: 'var(--c-danger)', fontSize: 13, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span>{friendlyRateError(ratesErr).message}</span>
                <button
                  onClick={() => { if (detailHotel) void loadRatesFor(detailHotel, 'cug', undefined, { noCache: true }); }}
                  disabled={ratesBusy}
                  style={{ background: 'none', border: '1px solid #fecaca', borderRadius: 5, color: 'var(--c-danger)', padding: '4px 10px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  {ratesBusy ? 'Refreshing…' : 'Refresh rates'}
                </button>
              </div>
            )}


            {/* Rates load into a room-card skeleton so the consultant sees
                the shell immediately rather than a lone "fetching" line. */}
            {ratesBusy && <RatesSkeleton hasContent={!!detailContent} />}
            {!ratesBusy && !ratesErr && rates.length === 0 && (
              <div style={{ color: 'var(--c-fg-muted)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>No rates for these dates.</span>
                <button
                  onClick={() => { if (detailHotel) void loadRatesFor(detailHotel, 'cug', undefined, { noCache: true }); }}
                  style={{ background: 'none', border: '1px solid var(--c-line)', borderRadius: 5, color: 'var(--c-fg-soft)', padding: '4px 10px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  Refresh
                </button>
              </div>
            )}

            {/* Supplier filter banner: when user clicked a supplier row
                on the list card, we focus the detail view on just that
                supplier. Banner offers to expand back to all suppliers. */}
            {supplierFocus && rates.some(r => r.supplier && r.supplier !== supplierFocus) && (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 12, padding: '8px 12px', marginBottom: 10,
                background: 'var(--c-bg-soft)', border: '1px dashed var(--c-line)', borderRadius: 6,
                fontSize: 12.5
              }}>
                <span>
                  Showing <strong>{supplierFocus}</strong> rates only ({rates.filter(r => r.supplier === supplierFocus).length} of {rates.length})
                </span>
                <button
                  onClick={() => { setSupplierFocus(null); syncUrl({ supplier: null }); }}
                  style={{ background: 'none', border: 0, color: 'var(--c-accent)', fontWeight: 600, fontSize: 12, cursor: 'pointer' }}
                >Show all suppliers</button>
              </div>
            )}
            {/* Lazy rate-channel compare. Rates default to Member (CUG)
                everywhere. On demand we fetch the B2C channel for THIS hotel
                and merge it in (tagged), so consultants see both side by side
                without paying the 2x ETG cost (10/min cap) on every search. */}
            {rates.some(r => hasChannelSplit(r.supplier)) && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10,
                fontSize: 12.5, color: 'var(--c-fg-soft)'
              }}>
                <span>Showing <strong>Member</strong>{b2cLoaded ? <> and <strong>Non-Member</strong></> : ''} rates. Prices on the website are in blue.</span>
                {!b2cLoaded && (
                  <button
                    onClick={() => detailHotel && void addB2CRates(detailHotel)}
                    disabled={b2cBusy}
                    title="Also fetch the public non-member price for this hotel and compare it against the member rate"
                    style={{
                      fontSize: 12, padding: '4px 12px', borderRadius: 999,
                      border: '1px solid var(--c-line)', cursor: b2cBusy ? 'wait' : 'pointer',
                      background: 'var(--c-bg)', color: 'var(--c-accent)', fontWeight: 600,
                      opacity: b2cBusy ? 0.6 : 1,
                    }}
                  >{b2cBusy ? 'Loading website prices…' : 'Show website prices'}</button>
                )}
              </div>
            )}
            {/* Supplier row. Always rendered, even for a single supplier —
                a consultant quoting a Maldives villa needs to see WHOSE rates
                these are, and that the other supplier came back empty rather
                than never being asked. Suppliers that carry the property
                (hit.sources) but returned nothing for these dates show muted
                alongside the ones that priced. */}
            {rates.length > 0 && detailHotel && (() => {
              const rated = Array.from(new Set(
                rates.map(r => (r.supplier || '').trim().toLowerCase()).filter(Boolean)
              ));
              const silent = Array.from(new Set(
                (detailHotel.sources || []).map(x => String(x).trim().toLowerCase()).filter(Boolean)
              )).filter(k => !rated.includes(k));
              if (!rated.length && !silent.length) return null;
              const labelOf = (k: string) =>
                BLOCKABLE_SUPPLIERS.find(b => b.key === k)?.label || supplierName(k);
              const supPill = (active: boolean, clickable: boolean) => ({
                fontSize: 11.5, fontWeight: 600, padding: '3px 12px', borderRadius: 999,
                cursor: clickable ? 'pointer' : 'default', whiteSpace: 'nowrap' as const,
                border: active ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
                background: active ? 'rgba(155,123,51,0.08)' : 'var(--c-bg)',
                color: active ? 'var(--c-accent)' : 'var(--c-fg)',
              });
              // "All" only means something when more than one supplier priced.
              const filterable = rated.length > 1;
              return (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-muted)', minWidth: 52 }}>Supplier</span>
                  {filterable && (
                    <button onClick={() => { setSupplierFocus(null); syncUrl({ supplier: null }); }} style={supPill(!supplierFocus, true)}>All</button>
                  )}
                  {rated.map(k => {
                    const n = rates.filter(r => (r.supplier || '').toLowerCase() === k).length;
                    return filterable ? (
                      <button
                        key={k}
                        onClick={() => { setSupplierFocus(k); syncUrl({ supplier: k }); }}
                        style={supPill(supplierFocus === k, true)}
                        title={`${n} rate${n === 1 ? '' : 's'} from ${labelOf(k)}`}
                      >{labelOf(k)}</button>
                    ) : (
                      <span key={k} style={supPill(true, false)} title={`All ${n} rate${n === 1 ? '' : 's'} shown are from ${labelOf(k)}`}>
                        {labelOf(k)} · all {n} rate{n === 1 ? '' : 's'}
                      </span>
                    );
                  })}
                  {silent.map(k => (
                    <span
                      key={k}
                      style={{
                        fontSize: 11.5, fontWeight: 600, padding: '3px 12px', borderRadius: 999,
                        whiteSpace: 'nowrap', border: '1px dashed var(--c-line)',
                        background: 'var(--c-bg)', color: 'var(--c-fg-soft)',
                      }}
                      title={`${labelOf(k)} carries this property but returned no rates for these dates`}
                    >{labelOf(k)} · no rates</span>
                  ))}
                </div>
              );
            })()}
            {isAdmin && pendingPairs.length > 0 && (
              <RoomMatchCheck pairs={pendingPairs} onReview={reviewPair} />
            )}
            {rates.length > 0 && (
              <RoomGroupedRates
                rates={supplierFocus ? rates.filter(r => r.supplier === supplierFocus) : rates}
                presentation={presentation}
                b2cSellBySig={b2cSellBySig}
                b2cAudBySig={b2cAudBySig}
                b2cReasonBySig={b2cReasonBySig}
                siteStatus={siteStatus}
                oneSupplier={!!supplierFocus}
                country={detailHotel?.country}
                onChoose={(r) => {
                  setChosenRate(r);
                  // Audit: tell the backend which rate the consultant
                  // picked. Fire-and-forget — the user shouldn't wait
                  // on this and a write failure must not block the
                  // booking flow.
                  if (searchId) {
                    fetch(`/api/admin/search/decisions/${searchId}/choose`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ rateKey: r.rateKey, supplier: r.supplier })
                    }).catch(() => {});
                  }
                }}
                // Hotel info no longer sits above the rates, so no gap to clear.
                marginTop={0}
                control={detailHotel ? controlMap[detailHotel.id] : undefined}
                rooms={rooms}
                roomMap={roomMap}
                hotelId={detailHotel?.id}
                hotelName={detailHotel?.name}
                userEmail={user?.email || ''}
                // Prices are marked up server-side and cached, so a markup
                // typed on one rate only shows once the rates come back fresh.
                onMarkupSaved={() => {
                  if (detailHotel) void loadRatesFor(detailHotel, 'cug', undefined, { noCache: true });
                }}
              />
            )}

            {/* Reference material sits BELOW the rates. Consultants open a
                hotel to quote it, so the rates lead; hotel info, the discount
                scanner and RateHawk's inventory flags are one click away in
                collapsed sections. <details> only hides them, the components
                still mount, so their loading is the same as before. */}
            {/* RateHawk inventory attributes.
                ETG exposes "directly contracted" ONLY as an `inventory` filter
                on the content dump endpoint — hotel/info is byte-identical for
                a direct and a non-direct property, so this cannot be read off
                a hotel, and absolutely cannot be read off a RATE (the rate
                object carries no contract field at all). It is therefore a
                HOTEL-level fact from a dated snapshot, which is why the feed
                date is on the face of it and not buried in a tooltip. Shown
                only when RateHawk actually carries the property — for a
                Hummingbird-only hotel the question is meaningless and the API
                omits the block rather than reporting false. */}
            {(() => {
              const inv = (detailContent as any)?.ratehawk_inventory;
              if (!inv) return null;
              const stamp = inv.feed_date ? String(inv.feed_date).slice(0, 10) : null;
              const attrPill = (strong: boolean) => ({
                fontSize: 11.5, fontWeight: 600, padding: '3px 12px', borderRadius: 999,
                whiteSpace: 'nowrap' as const,
                border: strong ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
                background: strong ? 'rgba(155,123,51,0.08)' : 'var(--c-bg)',
                color: strong ? 'var(--c-accent)' : 'var(--c-fg-soft)',
              });
              return (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 18, marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-muted)', minWidth: 52 }}>RateHawk</span>
                  <span
                    style={attrPill(inv.direct)}
                    title={inv.direct
                      ? `In ETG's directly contracted inventory as at ${stamp || 'the last feed'}. This is a property-level flag from a dated snapshot — it does NOT mean any particular rate below is a direct-contract rate, which RateHawk's API never tells us.`
                      : `Not in ETG's directly contracted inventory as at ${stamp || 'the last feed'}.`}
                  >{inv.direct ? 'Direct contract' : 'Not direct'}</span>
                  {inv.direct_fast && (
                    <span
                      style={attrPill(false)}
                      title="Also in ETG's thinner direct_fast cut (chains and extranet only)"
                    >Fast direct</span>
                  )}
                  {inv.chain && (
                    <span style={attrPill(false)} title="Chain owner, per ETG's inventory feed">{inv.chain}</span>
                  )}
                  <span style={{ fontSize: 11, color: 'var(--c-fg-soft)' }}>
                    {inv.etg_code}
                    {inv.hid ? ` · hid ${inv.hid}` : ''}
                    {stamp ? ` · feed ${stamp}` : ''}
                  </span>
                </div>
              );
            })()}
            {!chosenRate && detailContent && (
              <details style={{ marginTop: 18, borderTop: '1px solid var(--c-line)', paddingTop: 12 }}>
                <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>Hotel info</summary>
                <div style={{ marginTop: 10 }}>
                  <HotelInfo content={detailContent} />
                </div>
              </details>
            )}
            {/* Discount scanner — how the cheapest HB discount moves across
                the year for THIS hotel. Keyed by hotel id so its scan state
                resets cleanly when the consultant bounces to another hotel. */}
            {rates.length > 0 && detailHotel && (
              <details style={{ marginTop: 12, borderTop: '1px solid var(--c-line)', paddingTop: 12 }}>
                <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>Discount scanner</summary>
                <div style={{ marginTop: 10 }}>
                  <DiscountScanner
                    key={detailHotel.id}
                    hotelId={detailHotel.id}
                    rooms={rooms}
                    citizenship={citizenship}
                    defaultNights={Number(controlMap[detailHotel.id]?.package_nights) || 5}
                  />
                </div>
              </details>
            )}

            {/* Booking opens in BookingSidebar (rendered after the drawer). */}
              </div>
            </aside>
          </>
        )}
      </div>

      {/* Booking sidebar — slides in from the right when consultant
          clicks 'Choose' on a rate. Keeps the hotel info + rate
          table visible on the left while they fill customer details. */}
      {stepUp.open && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form
            onSubmit={(e) => { e.preventDefault(); if (/^\d{6}$/.test(stepUp.code.trim())) void confirmBooking(stepUp.code.trim()); }}
            style={{ background: 'var(--c-bg, #fff)', borderRadius: 10, padding: 20, width: '100%', maxWidth: 380, boxShadow: '0 10px 40px rgba(0,0,0,0.25)' }}
          >
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>Enter your booking code</div>
            <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', marginBottom: 12, lineHeight: 1.45 }}>
              {stepUp.sending ? 'Sending a 6-digit code to your email…'
                : stepUp.sentTo ? <>We emailed a 6-digit code to <strong>{stepUp.sentTo}</strong>. It works once and expires in 10 minutes.</>
                : 'Ask for a code to continue.'}
            </div>
            <input
              autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456"
              value={stepUp.code}
              onChange={(e) => setStepUp(s => ({ ...s, code: e.target.value.replace(/\D/g, '').slice(0, 6), err: null }))}
              style={{ width: '100%', fontSize: 22, letterSpacing: 6, textAlign: 'center', padding: '8px 10px', border: '1px solid var(--c-line)', borderRadius: 6 }}
            />
            {stepUp.err && <div style={{ color: 'var(--c-danger)', fontSize: 12.5, marginTop: 8 }}>{stepUp.err}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button type="button" className="c-btn" onClick={() => setStepUp(s => ({ ...s, open: false, code: '', err: null }))} style={{ flex: 1, justifyContent: 'center' }}>Cancel</button>
              <button type="button" className="c-btn" disabled={stepUp.sending} onClick={() => void requestStepUpCode()} style={{ flex: 1, justifyContent: 'center' }}>New code</button>
              <button type="submit" className="c-btn c-btn-primary" disabled={bookingBusy || !/^\d{6}$/.test(stepUp.code.trim())} style={{ flex: 1, justifyContent: 'center' }}>Book</button>
            </div>
          </form>
        </div>
      )}

      {chosenRate && (
        <BookingSidebar
          hotel={detailHotel}
          rate={chosenRate}
          checkIn={checkIn}
          checkOut={checkOut}
          rooms={rooms}
          citizenship={citizenship}
          custFirst={custFirst}  setCustFirst={setCustFirst}
          custLast={custLast}    setCustLast={setCustLast}
          extraRoomGuests={extraRoomGuests}
          setExtraRoomGuests={setExtraRoomGuests}
          custEmail={custEmail}  setCustEmail={setCustEmail}
          custPhone={custPhone}  setCustPhone={setCustPhone}
          busy={bookingBusy}
          error={bookingErr}
          result={bookingResult}
          // Prebook state — sidebar shows "Verifying rate…" until done
          // and surfaces the price-change banner / cancellation-policy
          // confirmation before unlocking the submit button.
          prebookBusy={prebookBusy}
          prebookErr={prebookErr}
          refreshingRates={ratesBusy}
          onRefreshRates={() => {
            // Ignore the cache — the whole point is that what we hold is out of
            // date — then send the consultant back to a current list.
            if (detailHotel) void loadRatesFor(detailHotel, 'cug', undefined, { noCache: true });
            setPrebookErr(null);
            setChosenRate(null);
            setBookingErr(null);
            setBookingResult(null);
          }}
          prebook={prebook}
          acceptedNewPrice={acceptedNewPrice}
          onAcceptNewPrice={() => setAcceptedNewPrice(true)}
          canSubmit={!!prebook?.prebookHash && acceptedNewPrice && (chosenRefundable === true || termsAck)}
          refundableNow={chosenRefundable}
          freeCancelUntilUtc={prebook?.supplierCancellationDeadlineUtc ?? chosenRate.supplierCancellationDeadlineUtc ?? null}
          termsAck={termsAck}
          onTermsAck={setTermsAck}
          onClose={() => { setChosenRate(null); setBookingErr(null); setBookingResult(null); }}
          onConfirm={() => confirmBooking()}
          onBookAnother={() => { setBookingResult(null); setChosenRate(null); setCustFirst(''); setCustLast(''); setCustEmail(''); setCustPhone(''); }}
        />
      )}

      {/* Agent lives on its own page now — /console/ai */}
    </div>
  );
}

// Normalize a room name for cross-supplier matching: lowercase + trim +
// collapse internal whitespace. Used on BOTH the room_mappings side and the
// rate side so a Hummingbird/RateHawk rate can resolve to its canonical room.
function normName(s: string | null | undefined): string {
  return (s || '').toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Room identity for comparing the SAME room across RateHawk's member and
 * public channels. RateHawk names the same physical room differently per
 * channel by appending transfer qualifiers — "Soneva Fushi with Pool Family
 * Suite" on the member side comes back as "Soneva Fushi with Pool Family Suite
 * (speedboat transfer included, domestic flight transfer included)" on the
 * public side. Only transfer parentheticals are stripped; everything else
 * ("(full double bed)", "(private pool)", "2 Bedrooms …") is a real difference
 * and must keep the rooms apart.
 */
const TRANSFER_QUALIFIER = /\s*\(([^()]*transfers?[^()]*)\)/gi;
function roomIdentity(r: { displayRoomName?: string | null; roomGroupName?: string | null; roomTypeName?: string | null }): string {
  return normName((r.displayRoomName || r.roomGroupName || r.roomTypeName || '').replace(TRANSFER_QUALIFIER, ''));
}

/**
 * RateHawk's room code: all 12 rg_ext fields. The same physical room carries
 * the same code on the member and public channels, so it is the firm way to
 * pair the two. null when the rate has no rg_ext (Hummingbird).
 */
const RG_FIELDS = ['class', 'quality', 'sex', 'bathroom', 'bedding', 'family', 'capacity', 'club', 'bedrooms', 'balcony', 'view', 'floor'];
function rgSigOf(r: AdminRate): string | null {
  const g = r.rg_ext;
  if (!g || typeof g !== 'object' || Object.keys(g).length === 0) return null;
  return RG_FIELDS.map(f => Number(g[f]) || 0).join('_');
}

/**
 * Tina: member options should read with the same room name as the public
 * ones. When a room code maps to exactly ONE public name and exactly ONE
 * member name and they differ, the member rows show the public name. Any
 * ambiguity (a code shared by several names on either side) leaves the names
 * alone — no guessing. Display only: roomGroupName/roomTypeName are what the
 * booking records, so they are never touched.
 */
function alignMemberRoomNames(member: AdminRate[], pub: AdminRate[]): AdminRate[] {
  const nameOf = (r: AdminRate) => r.roomGroupName || r.roomTypeName || '';
  const namesByCode = (rs: AdminRate[]) => {
    const m = new Map<string, Set<string>>();
    for (const r of rs) {
      if (!hasChannelSplit(r.supplier)) continue;
      const code = rgSigOf(r);
      if (!code) continue;
      if (!m.has(code)) m.set(code, new Set());
      m.get(code)!.add(nameOf(r));
    }
    return m;
  };
  const pubNames = namesByCode(pub);
  const memNames = namesByCode(member);
  return member.map(r => {
    const code = hasChannelSplit(r.supplier) ? rgSigOf(r) : null;
    const p = code ? pubNames.get(code) : undefined;
    const mn = code ? memNames.get(code) : undefined;
    const publicName = p && mn && p.size === 1 && mn.size === 1 ? [...p][0] : null;
    const display = publicName && publicName !== nameOf(r) ? publicName : null;
    return (r.displayRoomName || null) === display ? r : { ...r, displayRoomName: display };
  });
}

/**
 * Key for "is the member price better than the public price for THIS rate?".
 * Supplier + room + plan. Keying on plan alone (what this used to do) compared
 * every member row against the cheapest public rate anywhere in the hotel — so
 * a Villa at 44,874 was judged against a family suite at 11,362 and reported as
 * a member rate dearer than the public one.
 */
// Transfer signature: included in the price (and by what), paid at the
// resort (and by what), or none. A member and a public rate only count as the
// same stay when this matches too, as on the website cards (Murali, 21 Dec 2026).
function transferSigOf(r: AdminRate): string {
  if (r.transfer) return `incl:${normName(r.transfer)}`;
  if (r.transferAtHotel) return `hotel:${(r.transferAtHotel.type || '').toLowerCase()}`;
  return 'none';
}
type SiteStatus = 'loading' | 'ready' | 'failed';
/** Ready only when the engine said, for these rates, what the website shows. */
function siteStatusOf(rates: AdminRate[]): SiteStatus {
  return rates.every((r) => typeof r.websiteSellable === 'boolean') ? 'ready' : 'failed';
}
/** What the public hotel page charges for this exact row, or null when the
 *  page does not show it. A member row never is: its public twin has the box. */
/** Why the website leaves a rate out (booking engine: services/websiteReasons). */
/**
 * What the guest pays at the resort on top of our price (RateHawk sends the
 * transfer and city tax this way), and the transfer a rate already includes
 * (Hummingbird bundles it). Both price cells read from this one place so every
 * row lays out the same: room, + at the resort, = total.
 */
function resortExtras(r: AdminRate) {
  const t = r.transferAtHotel?.type ? `${r.transferAtHotel.type.toLowerCase()} ` : '';
  const extras: { label: string; aud: number }[] = [];
  if (r.transferAtHotel?.aud != null) extras.push({ label: `${t}transfer at resort`, aud: r.transferAtHotel.aud });
  if (r.taxAtHotel?.aud != null) extras.push({ label: 'city tax at resort', aud: r.taxAtHotel.aud });
  const bundled = r.transferAtHotel?.aud == null && /transfer|seaplane|speedboat|flight/i.test(String(r.transfer || ''))
    ? `${String(r.transfer).toLowerCase()} included` : null;
  return { extras, bundled, extrasAud: extras.reduce((a, x) => a + x.aud, 0) };
}

/**
 * One price as three lines: room, + each charge paid at the resort (no markup
 * on those), = total. Same shape on the net side ("our cost") and the sell side
 * ("guest pays"), so a RateHawk row and a Hummingbird row read alike
 * (Murali, 24 Dec 2026). `total` replaces the last line, e.g. the blue website box.
 */
function PriceStack({ r, room, totalLabel, strong, total }: {
  r: AdminRate; room: number; totalLabel: string; strong?: React.CSSProperties; total?: React.ReactNode;
}) {
  const { extras, bundled, extrasAud } = resortExtras(r);
  const line: React.CSSProperties = { display: 'flex', justifyContent: 'flex-end', gap: 6, fontSize: 10.5, color: 'var(--c-fg-soft)', whiteSpace: 'nowrap' };
  // Room / + / = only when something is added. A bundled transfer adds
  // nothing, so that row is one figure with the note under it (Tina, 24 Dec
  // 2026: "remove repetitive = full cost for HB").
  const showRoomLine = extras.length > 0;
  return (
    <div style={{ lineHeight: 1.45 }}>
      {showRoomLine && <div style={line}><span>room</span><span>{fmtMoney(room)}</span></div>}
      {extras.map((x) => (
        <div key={x.label} style={line}><span>+ {x.label}</span><span>{fmtMoney(x.aud)}</span></div>
      ))}
      {total ?? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, alignItems: 'baseline', ...strong }}>
          {showRoomLine && <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--c-fg-muted)' }}>= {totalLabel}</span>}
          <span>{fmtMoney(room + extrasAud)}</span>
          <span style={{ color: 'var(--c-fg-muted)', fontSize: 10.5, fontWeight: 500 }}>AUD</span>
        </div>
      )}
      {bundled && <div style={line}><span>{bundled}</span></div>}
    </div>
  );
}

interface WebsiteReason {
  kind: 'preferred_supplier' | 'supplier_by_meal' | 'hidden_transfer' | 'roomonly_hidden' | 'blocked' | 'console_only' | 'dearer' | 'not_shown';
  label: string;
  insteadText: string | null;
  instead: { rateKey: string; supplier: string; room: string; meal: string; transfer: string | null; allInAud: number; costAud?: number | null; sameRoom: boolean } | null;
  allInAud: number | null;
  cheaperBy: number | null;
  costAud?: number | null;
}

// One colour per kind of reason, so a consultant can scan a list (Murali,
// 23 Dec 2026): amber = a supplier setting, violet = a hotel setting,
// slate = a supplier we never sell online, grey = the page's own choice.
/**
 * The same room with suppliers as columns (Murali, 24 Dec 2026: "another view
 * where supplier is in column"). Per meal plan, each supplier's best rate,
 * refundable first: net, paid at resort, our cost, markup, guest pays. Lowest
 * cost to us is green; the rate on the website is blue.
 */
function SupplierCompare({ rates, siteAud, hotelId, hotelName, onSaved }: {
  rates: AdminRate[]; siteAud?: Map<string, number>; hotelId?: string | number | null; hotelName?: string; onSaved?: () => void;
}) {
  const colOf = (r: AdminRate) => supplierName(r.supplier)
    + (hasChannelSplit(r.supplier) && r._channel ? (r._channel === 'cug' ? ' member' : ' public') : '');
  const isMember = (r: AdminRate) => hasChannelSplit(r.supplier) && r._channel === 'cug';
  // Member markup (Tina, 24 Dec 2026): one rule for RateHawk member rates at
  // this hotel, the same rule search and booking price with. While she types,
  // the member column shows what the guest would pay and what we would earn.
  const memberRates = rates.filter(isMember);
  const memberRule = memberRates.map((r) => r.pricing.markup).find((m) => m?.ruleScope?.rateAccount === 'cug' && !m?.ruleScope?.roomName && !m?.ruleScope?.roomNameContains && !(m?.ruleScope?.ratePlans || []).length) || null;
  const [draft, setDraft] = React.useState<string>('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const draftPct = draft.trim() === '' ? null : Number(draft);
  const preview = draftPct != null && Number.isFinite(draftPct) ? draftPct : null;
  async function save(remove: boolean) {
    if (!hotelId) return;
    setBusy(true); setErr(null);
    try {
      const res = remove && memberRule?.ruleId
        ? await fetch(`/api/pricing/markup?hotelId=${hotelId}&ruleId=${memberRule.ruleId}`, { method: 'DELETE' })
        : await fetch(`/api/pricing/markup?hotelId=${hotelId}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ markup_percentage: preview, hotel_name: hotelName || undefined, rate_account: 'cug' }),
          });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.message || j?.error || `HTTP ${res.status}`);
      setDraft('');
      onSaved?.();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not save');
    } finally { setBusy(false); }
  }
  // Sell at the previewed % for a member rate: room net x markup, card fee at
  // the same rate as now, resort charges unmarked.
  const previewed = (r: AdminRate) => {
    if (preview == null || !isMember(r)) return null;
    const n = r.pricing.net?.aud?.totalAmount; const a = r.pricing.aud?.totalAmount;
    if (n == null || a == null) return null;
    const card = typeof r.pricing.cardSurcharge?.aud === 'number' ? r.pricing.cardSurcharge.aud : 0;
    const cardRate = a - card > 0 ? card / (a - card) : 0;
    const room = n * (1 + preview / 100);
    return { markup: room - n, sell: room * (1 + cardRate) };
  };
  const costOf = (r: AdminRate) => (r.pricing.net?.aud?.totalAmount != null ? r.pricing.net.aud.totalAmount + resortExtras(r).extrasAud : null);
  const payOf = (r: AdminRate) => { const pv = previewed(r); const a = pv ? pv.sell : r.pricing.aud?.totalAmount; return a != null ? a + resortExtras(r).extrasAud : null; };
  const cols = Array.from(new Set(rates.map(colOf))).sort();
  const meals = Array.from(new Set(rates.map((r) => boardRank(r)))).sort((a, b) => a - b);
  const better = (a: AdminRate, b: AdminRate) => {
    if ((a.refundable === true) !== (b.refundable === true)) return a.refundable === true;
    return (costOf(a) ?? payOf(a) ?? Infinity) < (costOf(b) ?? payOf(b) ?? Infinity);
  };
  const pick = new Map<string, AdminRate>();
  for (const r of rates) {
    const k = `${boardRank(r)}|${colOf(r)}`;
    const cur = pick.get(k);
    if (!cur || better(r, cur)) pick.set(k, r);
  }
  const cell: React.CSSProperties = { ...tdStyle, textAlign: 'right', fontFamily: 'var(--c-mono)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', border: '1px solid var(--c-line-soft)' };
  const head: React.CSSProperties = { ...thStyle, textAlign: 'right', border: '1px solid var(--c-line-soft)', background: 'var(--c-bg-soft)', whiteSpace: 'nowrap' };
  const label: React.CSSProperties = { ...tdStyle, color: 'var(--c-fg-muted)', fontSize: 11.5, border: '1px solid var(--c-line-soft)', whiteSpace: 'nowrap' };
  return (
    <div style={{ marginBottom: 12, overflowX: 'auto' }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-muted)', marginBottom: 6 }}>
        Suppliers side by side (AUD, whole stay) · best rate per meal plan, refundable first · no markup on what is paid at the resort
      </div>
      <table style={{ borderCollapse: 'collapse', fontSize: 12, border: '1px solid var(--c-line)' }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: 'left' }}></th>
            {cols.map((c) => <th key={c} style={head}>{c}</th>)}
          </tr>
          {memberRates.length > 0 && hotelId != null && (
            <tr>
              <th style={{ ...head, textAlign: 'left', fontWeight: 400 }}>Member markup</th>
              {cols.map((c) => {
                if (!rates.some((r) => isMember(r) && colOf(r) === c)) return <th key={c} style={head}></th>;
                return (
                  <th key={c} style={{ ...head, fontWeight: 400 }}>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                      <input
                        type="number" step="0.5" value={draft} onChange={(e) => setDraft(e.target.value)}
                        placeholder={memberRule ? String(memberRule.value) : String(memberRates[0]?.pricing.markup?.value ?? '')}
                        aria-label="RateHawk member markup %"
                        style={{ width: 58, padding: '3px 6px', fontSize: 12, textAlign: 'right', border: '1px solid var(--c-line)', borderRadius: 4, fontFamily: 'var(--c-mono)' }}
                      />%
                      <button disabled={busy || preview == null} onClick={() => save(false)} style={{ padding: '3px 8px', fontSize: 11, borderRadius: 4, border: '1px solid var(--c-accent)', background: preview == null ? 'transparent' : 'var(--c-accent)', color: preview == null ? 'var(--c-accent)' : '#fff', cursor: preview == null ? 'default' : 'pointer' }}>{busy ? 'Saving' : 'Save'}</button>
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--c-fg-muted)', marginTop: 2, whiteSpace: 'normal', maxWidth: 170, marginLeft: 'auto' }}>
                      {memberRule ? <>Member rates use {memberRule.value}% here. {memberRule.ruleId ? <button disabled={busy} onClick={() => save(true)} style={{ border: 0, background: 'none', padding: 0, color: 'var(--c-accent)', textDecoration: 'underline', cursor: 'pointer', fontSize: 10 }}>Use the hotel markup</button> : null}</> : 'Empty uses the hotel markup.'}
                    </div>
                    {err && <div style={{ fontSize: 10, color: 'var(--c-danger)' }}>{err}</div>}
                  </th>
                );
              })}
            </tr>
          )}
        </thead>
        <tbody>
          {meals.map((m) => {
            const row = cols.map((c) => pick.get(`${m}|${c}`));
            const costs = row.map((r) => (r ? costOf(r) : null)).filter((x): x is number => x != null);
            const minCost = costs.length > 1 ? Math.min(...costs) : null;
            const lines: { name: string; render: (r: AdminRate) => React.ReactNode; strong?: boolean }[] = [
              { name: 'Net', render: (r) => fmtMoney(r.pricing.net?.aud?.totalAmount ?? undefined) },
              { name: 'At resort', render: (r) => { const x = resortExtras(r); return x.extras.length ? fmtMoney(x.extrasAud) : <span style={{ color: 'var(--c-fg-muted)', fontFamily: 'var(--c-sans, inherit)', fontSize: 11 }}>{x.bundled || '—'}</span>; } },
              { name: 'Our cost', strong: true, render: (r) => { const c = costOf(r); return <span style={{ color: minCost != null && c != null && c <= minCost + 0.5 ? 'var(--c-success)' : undefined }}>{c != null ? fmtMoney(c) : '—'}</span>; } },
              { name: 'Markup', render: (r) => { const pv = previewed(r); if (pv) return <span style={{ color: 'var(--c-warning, #b45309)' }}>{preview}% · {fmtMoney(pv.markup)}</span>; const n = r.pricing.net?.aud?.totalAmount; const a = r.pricing.aud?.totalAmount; const card = typeof r.pricing.cardSurcharge?.aud === 'number' ? r.pricing.cardSurcharge.aud : 0; return <>{r.pricing.markup?.value ?? 0}%{n != null && a != null ? <span style={{ color: 'var(--c-fg-muted)' }}> · {fmtMoney(a - n - card)}</span> : null}</>; } },
              { name: 'Guest pays', strong: true, render: (r) => { const pv = previewed(r); const site = pv ? null : sitePriceOf(r, siteAud); const p = payOf(r); return site != null ? <span style={{ color: '#1a56db' }} title="On the website">{fmtMoney(site)} · website</span> : <span style={{ color: pv ? 'var(--c-warning, #b45309)' : 'var(--c-accent)' }}>{p != null ? fmtMoney(p) : '—'}{pv ? ' if saved' : ''}</span>; } },
            ];
            return (
              <React.Fragment key={m}>
                <tr>
                  <td colSpan={cols.length + 1} style={{ ...tdStyle, fontWeight: 700, background: 'var(--c-bg-soft)', border: '1px solid var(--c-line-soft)', textTransform: 'capitalize' }}>{BOARD_NAME[m]}</td>
                </tr>
                {lines.map((l) => (
                  <tr key={l.name}>
                    <td style={{ ...label, fontWeight: l.strong ? 700 : 400, color: l.strong ? 'var(--c-fg)' : label.color }}>{l.name}</td>
                    {row.map((r, i) => (
                      <td key={cols[i]} style={{ ...cell, fontWeight: l.strong ? 700 : 400 }}>
                        {r ? l.render(r) : <span style={{ color: 'var(--c-fg-soft)' }}>—</span>}
                        {r && l.name === 'Net' && r.refundable !== true && <div style={{ fontSize: 10, color: 'var(--c-danger)', fontFamily: 'var(--c-sans, inherit)' }}>non-refundable</div>}
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Two or three words for the row; the full sentence is in Details. */
const SHORT_REASON: Record<WebsiteReason['kind'], string> = {
  preferred_supplier: 'other supplier set',
  supplier_by_meal:   'supplier set per meal',
  hidden_transfer:    'transfer hidden',
  roomonly_hidden:    'room only hidden',
  blocked:            'supplier blocked',
  console_only:       'consultants only',
  dearer:             'better rate shown',
  not_shown:          'not on the website',
};

const REASON_TONE: Record<WebsiteReason['kind'], { fg: string; bg: string }> = {
  preferred_supplier: { fg: '#8a5a00', bg: 'rgba(245,177,66,0.16)' },
  supplier_by_meal:   { fg: '#8a5a00', bg: 'rgba(245,177,66,0.16)' },
  hidden_transfer:    { fg: '#5b3fa0', bg: 'rgba(124,92,214,0.11)' },
  roomonly_hidden:    { fg: '#5b3fa0', bg: 'rgba(124,92,214,0.11)' },
  blocked:            { fg: '#5b3fa0', bg: 'rgba(124,92,214,0.11)' },
  console_only:       { fg: '#3f5568', bg: 'rgba(63,85,104,0.10)' },
  dearer:             { fg: 'var(--c-fg-soft)', bg: 'var(--c-bg-soft)' },
  not_shown:          { fg: 'var(--c-fg-soft)', bg: 'var(--c-bg-soft)' },
};

/**
 * "Not on the website" with the reason, what the website shows instead, and a
 * red line when this rate costs the guest less all-in than that (Joali: a
 * RateHawk room price looked cheaper until its 4,362 AUD seaplane at the
 * resort was added). Falls back to the plain words when the engine sent none.
 */
function WebsiteReasonNote({ reason, allInAud, shownAud }: { reason?: WebsiteReason | null; allInAud: number; shownAud: number }) {
  if (!reason) return <div style={{ fontSize: 10.5, color: 'var(--c-fg-soft)', marginTop: 2 }}>Not on the website</div>;
  const tone = REASON_TONE[reason.kind] || REASON_TONE.not_shown;
  // Worked out from THIS row's price: a member row borrows the reason of its
  // public twin, whose price is not the member's.
  // Cheaper on our full cost (net + resort charges), the figure suppliers are
  // picked on. Older engine answers without a cost fall back to the guest price.
  const cheaperBy = reason.cheaperBy != null ? reason.cheaperBy
    : reason.instead && allInAud > 0 && reason.instead.costAud == null ? reason.instead.allInAud - allInAud : 0;
  return (
    <div style={{ marginTop: 3, maxWidth: 230, marginLeft: 'auto', textAlign: 'right', fontFamily: 'var(--c-sans, inherit)' }}>
      <div style={{ display: 'inline-block', padding: '2px 6px', borderRadius: 4, background: tone.bg, color: tone.fg, fontSize: 10.5, fontWeight: 600, lineHeight: 1.3, textAlign: 'left' }}>
        Not on the website: {reason.label}
      </div>
      {Math.abs(allInAud - shownAud) > 0.5 && (
        <div style={{ fontSize: 10.5, color: 'var(--c-fg-soft)', marginTop: 2 }}>{fmtMoney(allInAud)} AUD all-in with city tax</div>
      )}
      {reason.insteadText && (
        <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 2, lineHeight: 1.3 }}>{reason.insteadText}</div>
      )}
      {cheaperBy > 0.5 && (
        <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--c-danger, #b4232a)', marginTop: 2, lineHeight: 1.3 }}>
          costs us {fmtMoney(cheaperBy)} AUD less than the website's rate
        </div>
      )}
    </div>
  );
}

function sitePriceOf(r: AdminRate, siteAud?: Map<string, number>): number | null {
  if (r._channel === 'b2c') {
    if (r.websiteSellable !== true || r.pricing?.aud?.totalAmount == null) return null;
    return r.pricing.aud.totalAmount + (r.transferAtHotel?.aud ?? 0) + (r.taxAtHotel?.aud ?? 0);
  }
  if (hasChannelSplit(r.supplier)) return null;
  return siteAud?.get(channelCmpKey(r)) ?? null;
}
function channelCmpKey(r: AdminRate): string {
  return `${(r.supplier || '').toLowerCase()}|${roomIdentity(r)}|${planSigOf(r)}|${transferSigOf(r)}`;
}

// ─── small style helpers ────────────────────────────────────────
const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'uppercase',
  letterSpacing: '0.04em', marginBottom: 4, fontWeight: 700
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 10px', fontSize: 14,
  border: '1px solid var(--c-line)', borderRadius: 6, background: 'var(--c-bg)', color: 'var(--c-fg)'
};
const iconBtnStyle: React.CSSProperties = {
  border: '1px solid var(--c-line)', borderRadius: 6, background: 'var(--c-bg)', cursor: 'pointer',
  padding: 6, color: 'var(--c-fg-soft)'
};
const priceLabelStyle: React.CSSProperties = {
  fontSize: 10, color: 'var(--c-fg-muted)', letterSpacing: '0.04em', marginBottom: 2, fontWeight: 700
};
function badgeStyle(supplier: string): React.CSSProperties {
  const map: Record<string, string> = { ratehawk: '#1f6feb', hummingbird: '#7c3aed' };
  const color = map[supplier] || '#525252';
  return {
    fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase',
    color, border: `1px solid ${color}33`, background: `${color}11`, padding: '2px 8px', borderRadius: 999
  };
}
// Plan signature — pairs the SAME room+meal+cancellation across the Member
// and Non-Member channels so compare mode can sit the twin rates adjacent.
// Bedding/view is already in the room-group key, so meal + refundability is
// enough to identify the twin within a group.
function planSigOf(r: AdminRate): string {
  return `${r.ratePlan || 'nomeal'}|${r.refundable ? 'ref' : 'nonref'}`;
}

// Rate-channel badge — Member (CUG, our negotiated price) vs Non-Member
// (RateHawk's public B2C price). Only shown once the consultant has clicked
// "Compare Non-Member" so both channels coexist in the list.
function channelBadgeStyle(channel: 'cug' | 'b2c' | 'all'): React.CSSProperties {
  // 'all' = member & non-member price are identical → no member advantage (grey).
  const color = channel === 'cug' ? '#0a7d3e' : channel === 'b2c' ? '#b45309' : '#6b7280';
  return {
    marginLeft: 5,
    fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase',
    color, border: `1px solid ${color}33`, background: `${color}11`, padding: '2px 8px', borderRadius: 999
  };
}
/**
 * Supplier error text, in words a consultant can act on.
 *
 * RateHawk lists rates it will not always sell — the cheapest line on a hotel
 * can fail while the one above it books fine — and their reason codes reach the
 * screen raw ("no_available_rates"), which reads like a fault on our side.
 */
function friendlyRateError(raw?: string | null): { message: string; canRetry: boolean } {
  const t = String(raw || '').toLowerCase();
  if (t.includes('no_available_rates') || t.includes('sold_out') || t.includes('soldout')) {
    return {
      message: 'The supplier has just sold out of this rate. It is still showing in their list, but they will not sell it. Refresh for current rates and pick another — the next one up usually books.',
      canRetry: true,
    };
  }
  if (t.includes('rate_not_found') || t.includes('book_hash') || t.includes('expired')) {
    return { message: 'This rate has expired. Refresh to load current prices, then choose again.', canRetry: true };
  }
  if (t.includes('rate_limit') || t.includes('exceeded_limit') || t.includes('429')) {
    return { message: 'The supplier is asking us to slow down. Wait about 30 seconds, then refresh.', canRetry: true };
  }
  if (t.includes('timeout') || t.includes('etimedout') || t.includes('econnreset')) {
    return { message: 'The supplier did not answer in time. Refresh and try again.', canRetry: true };
  }
  if (!raw) return { message: 'We could not verify this rate with the supplier.', canRetry: true };
  return { message: `We could not verify this rate with the supplier: ${raw}`, canRetry: true };
}

function fmtMoney(n?: number | null) {
  if (n === undefined || n === null || isNaN(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
function fmtMoneyWithCode(n?: number | null, currency = 'USD') {
  const amount = fmtMoney(n);
  return amount === '—' ? amount : `${amount} ${currency || 'USD'}`;
}

// Composite rate scorer — Valentin's recommendation (2026-05-28) is
// "don't optimize only for lowest price; surface 3–5 rates with
// different conditions per room type." This scores each rate so the
// UI can rank within a room group and highlight one with a
// "Recommended" border. Signals (per user 2026-05-28 decision):
//   • sell price (lower = better, normalised against the pool's min)
//   • refundability (with cancellation-window distance reinforcing)
//   • margin tie-break for B2B (consultant sees both quotes anyway)
// Meal plan and supplier preference are intentionally NOT in the
// score (user excluded; consultants pick by meal manually).
type ScorableRate = {
  pricing?: {
    sell?: { totalAmount?: number; nightlyAmount?: number };
    markup?: { amount?: number };
  };
  refundable?: boolean | null;
  cancellationDeadlineUtc?: string | null;
};
/** Meal plan rank for ties only (booking engine rateOptimizer.boardRank). */
function boardRank(r: { mealPlanBaseCode?: string | null; ratePlan?: string | null }): number {
  const byCode = ({ AI: 4, FB: 3, HB: 2, BB: 1 } as Record<string, number>)[String(r.mealPlanBaseCode || '').toUpperCase()];
  if (byCode) return byCode;
  const t = String(r.ratePlan || '').toLowerCase();
  if (/all[\s-]?inclusive/.test(t)) return 4;
  if (/full[\s-]?board/.test(t)) return 3;
  if (/half[\s-]?board/.test(t)) return 2;
  if (/breakfast/.test(t)) return 1;
  return 0;
}
const BOARD_NAME = ['room only', 'breakfast', 'half board', 'full board', 'all inclusive'];

function scoreRate(rate: ScorableRate, poolMinSellTotal: number, opts?: { isB2B?: boolean }): number {
  let score = 0;
  // Price: normalise against the pool min. Cheapest gets +0; each
  // 1% over loses ~1 point. A rate 20% above cheapest loses 20 pts.
  const sell = rate.pricing?.sell?.totalAmount ?? Infinity;
  if (poolMinSellTotal > 0 && isFinite(sell)) {
    const ratio = sell / poolMinSellTotal;
    score -= (ratio - 1) * 100;
  } else if (!isFinite(sell)) {
    score -= 200;
  }
  // Refundability: solid bump. Reinforced when there's real cushion
  // on the cancellation deadline (consultants love a wide window).
  if (rate.refundable) {
    score += 25;
    if (rate.cancellationDeadlineUtc) {
      const daysOut = (new Date(rate.cancellationDeadlineUtc).getTime() - Date.now()) / 86400000;
      if (daysOut > 7) score += 15;
      else if (daysOut > 2) score += 8;
    }
  }
  // Margin tie-break (B2B only): nudge toward higher-markup options
  // when the rest is equal. Small weight so this never trumps a real
  // price/refund difference.
  if (opts?.isB2B && typeof rate.pricing?.markup?.amount === 'number') {
    score += rate.pricing.markup.amount * 0.05;
  }
  return score;
}

// Short cancellation deadline rendering for the search list. Supplier deadlines
// are stored as UTC instants; show them in Sydney time and include the zone so
// consultants do not read a browser-local time as a supplier deadline.
function fmtCancelDate(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Australia/Sydney',
    timeZoneName: 'short',
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value || '';
  return `${get('day')} ${get('month')} ${get('hour')}:${get('minute')} ${get('timeZoneName')}`.trim();
}

type CancellableRate = {
  refundable?: boolean | null;
  /** OUR deadline. For Hummingbird this is the supplier date minus a safety
   *  buffer, so it is EARLIER than anything HB contracts to. */
  cancellationDeadlineUtc?: string | null;
  /** What the supplier actually contracts to — the date the client's window
   *  really ends, and the one that appears on a supplier confirmation. */
  supplierCancellationDeadlineUtc?: string | null;
  /** There WAS a free window and it has already passed. */
  cancellationWindowClosed?: boolean | null;
  /** Days we shaved off the supplier date to get our own cut-off. */
  cancellationBufferDays?: number | null;
};

/**
 * Single place that turns a rate's cancellation fields into consultant-facing
 * copy. It exists to hold three rules that kept getting broken when each render
 * site formatted its own string:
 *   1. A date presented as the CLIENT's window must be the SUPPLIER's date.
 *      Our buffered cut-off is ours — label it as ours, never pass it off as
 *      the policy. (This is what made an HB rate free until 22 Aug read as
 *      "Refundable until 17 Aug".)
 *   2. Once the window has closed the rate is non-refundable, but it was not
 *      always — say WHEN it closed rather than implying it never was.
 *   3. refundable == null means the supplier told us nothing. Say that; do not
 *      round an unknown down to "Non-refundable".
 */
function cancellationCopy(r: CancellableRate) {
  const supplierIso = r.supplierCancellationDeadlineUtc || r.cancellationDeadlineUtc || null;
  const ourIso = r.cancellationDeadlineUtc || null;
  const buffered = !!(supplierIso && ourIso && supplierIso !== ourIso);
  const bufferNote = buffered
    ? `our cut-off ${fmtCancelDate(ourIso)}${r.cancellationBufferDays ? ` (${r.cancellationBufferDays} working days before Hummingbird)` : ''}`
    : null;

  if (r.refundable == null) {
    return {
      state: 'unknown' as const,
      short: 'Terms on request',
      headline: 'Supplier did not state terms',
      supplierLabel: null, closedLabel: null, note: null,
    };
  }
  if (r.refundable) {
    return {
      state: 'refundable' as const,
      short: supplierIso ? `Free cancel to ${fmtCancelDate(supplierIso)}` : 'Refundable',
      headline: supplierIso ? `Refundable until ${fmtCancelDate(supplierIso)}` : 'Refundable',
      supplierLabel: supplierIso ? `until ${fmtCancelDate(supplierIso)}` : null,
      closedLabel: null,
      note: bufferNote,
    };
  }
  const closedOn = r.cancellationWindowClosed && supplierIso ? fmtCancelDate(supplierIso) : null;
  return {
    state: 'nonrefundable' as const,
    short: closedOn ? `Non-refundable · window closed ${closedOn}` : 'Non-refundable',
    headline: closedOn ? `Non-refundable — free cancellation ended ${closedOn}` : 'Non-refundable',
    supplierLabel: null,
    closedLabel: closedOn ? `free cancellation ended ${closedOn}` : null,
    note: null,
  };
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 12, alignItems: 'baseline' }}>
      <span style={{ fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'uppercase', letterSpacing: 0.04, fontWeight: 700 }}>{label}</span>
      <span style={{ fontFamily: mono ? 'var(--c-mono)' : undefined, fontSize: mono ? 12.5 : 13, color: 'var(--c-fg)' }}>{value}</span>
    </div>
  );
}

/**
 * Compact hotel detail card — description, top amenities, key policies
 * (check-in / check-out / metapolicy snapshot). Renders above the
 * rate list so the consultant has context while picking a rate.
 */
/**
 * Multi-supplier hotel card. Hotel header on top, one full-width row
 * per supplier underneath. Recommended row gets a gold outline.
 * Clicking the hotel header opens detail unfiltered; clicking a
 * supplier row opens detail pre-filtered to that supplier.
 *
 * Used only when h.priced.quotes.length > 1. Singletons stay on the
 * compact stacked layout — see filteredHits.map for the dispatch.
 */
// ─── Per-hotel "Manage" panel ───────────────────────────────────
// Editable form over the hotel-api control row. Loads on open, tracks a
// dirty flag, and saves via PUT /api/admin/control. On markup save it ALSO
// writes a per-hotel booking-engine pricing rule (the thing that actually
// changes the sell price) and echoes the % into control.markup_override_pct.
//
// One row of the markup audit trail (pricing_rule_history). 'retired' rows are
// duplicate rules the upsert deactivated, not value changes.
type MarkupHistoryRow = {
  id: number;
  ruleId: number | null;
  action: 'created' | 'set' | 'retired' | 'reactivated' | 'deleted';
  oldPercentage: number | null;
  newPercentage: number | null;
  changedBy: string | null;
  source: string | null;
  changedAt: string;
};

// A markup narrowed to particular meal plans. Wins over the hotel-wide figure
// for the boards it names; everything else keeps the hotel-wide markup.
type ScopedMarkup = {
  id: number;
  markup_percentage: number;
  rate_plans: string[];
  // Set when the markup is narrowed to one room, written by the Edit beside a
  // price in the rate list. Null on a markup that covers a board at the whole
  // hotel.
  room_name?: string | null;
  // Set on a room-type markup: every room whose name contains this phrase.
  room_name_contains?: string | null;
  rule_name?: string;
};

const MEAL_PLAN_CHOICES: Array<{ value: string; label: string }> = [
  { value: 'nomeal', label: 'Room only' },
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'halfboard', label: 'Half board' },
  { value: 'fullboard', label: 'Full board' },
  { value: 'allinclusive', label: 'All inclusive' },
];

// Short name for the markup that priced a rate, shown under its %.
function markupScopeLabel(scope: { kind: string; ratePlans?: string[]; roomName?: string | null; roomNameContains?: string | null; rateAccount?: string | null; other?: boolean } | null | undefined): string | null {
  if (!scope) return null;
  if (scope.kind === 'global') return 'default markup';
  if (scope.kind === 'hotel') return 'hotel markup';
  if (scope.rateAccount === 'cug' && !scope.roomName && !scope.roomNameContains && !(scope.ratePlans || []).length) return 'member markup';
  const plans = (scope.ratePlans || []).map((pl) => MEAL_PLAN_CHOICES.find((c) => c.value === pl)?.label || pl);
  if (scope.roomName) return `${scope.roomName}${plans.length ? `, ${plans.join(', ')}` : ''} markup`;
  if (scope.roomNameContains) return `"${scope.roomNameContains}" rooms${plans.length ? `, ${plans.join(', ')}` : ''} markup`;
  if (plans.length) return `${plans.join(', ')} markup`;
  return 'special markup';
}

function fmtPct(v: number | null | undefined) {
  return v == null ? '—' : `${Number(v)}%`;
}
// Numeric fields from postgres arrive as strings — we keep them as strings
// in form state and coerce on save.

// Editable form shape — every field a string|boolean so inputs stay
// controlled; coerced to the API's types on save.
type ManageForm = {
  network_status: NetworkStatus;
  // Luxury curation tier: '' (standard 5★, → null) | '5plus' | '5plusplus'.
  luxury_tier: '' | LuxuryTier;
  // Lowercase supplier keys currently blocked for this hotel (e.g. ['ratehawk']).
  blocked_suppliers: string[];
  markup_override_pct: string;
  // Our star rating, overruling the supplier's. '' = use the supplier's.
  star_rating_override: string;
  recommend_rank: string;
  transfer_type: string;
  // tri-state: '' = auto (null), 'yes' = true, 'no' = false
  transfer_included_override: '' | 'yes' | 'no';
  transfer_cost_adult: string;
  transfer_cost_child: string;
  transfer_currency: string;
  transfer_duration: string;
  transfer_notes: string;
  // Public-site rules, stored in hotel_control.attributes (the engine reads
  // them for accountType b2c only; console searches are unaffected).
  // One transfer type per line, Hummingbird name or code.
  b2c_hidden_transfers: string;
  b2c_show_ratehawk: boolean;
  // The rest of attributes, carried so a save never drops other keys.
  attributes_rest: Record<string, any>;
  airport_code: string;
  airport_terminal: string;
  proximity_tier: string;
  airside: boolean;
  walk_minutes: string;
  day_use: boolean;
  internal_notes: string;
  // Marketing / Offer
  promotion_name: string;
  offers: string;            // textarea — one offer per line
  stay_from: string;         // YYYY-MM-DD
  stay_until: string;        // YYYY-MM-DD
  advertise_stay_until: string; // YYYY-MM-DD
  book_by: string;           // YYYY-MM-DD
  min_nights: string;
  package_nights: string;
  terms_conditions: string;
  competitor_comparison: CompetitorFormRow[]; // repeater rows (strings for inputs)
};

// Repeater row as strings so inputs stay controlled; coerced on save.
// transferIncluded: '' unknown | 'yes' | 'no'. Maldives OTA rates usually
// EXCLUDE the seaplane/speedboat transfer our package price includes, so
// comparing them straight overstates the saving. '' stays unknown rather than
// defaulting either way — a wrong assumption here becomes a false saving claim.
type CompetitorFormRow = {
  name: string; rate: string; currency: string;
  transferIncluded: '' | 'yes' | 'no'; inclusions: string; checkedAt: string;
};

// ── Editorial overrides (subset surfaced in the ManagePanel) ──
// Full media/reviews live on /console/hotels/editorial; here we expose the
// high-value override fields. Saved via POST /api/admin/editorial.
type EditorialForm = {
  title_override: string;
  subtitle: string;
  highlight_text: string;
  featured_badge: string;
  feature_priority: string; // numeric input kept as string
  is_featured: boolean;
};
function emptyEditorialForm(): EditorialForm {
  return { title_override: '', subtitle: '', highlight_text: '', featured_badge: '', feature_priority: '', is_featured: false };
}
function overridesToForm(ov: any): EditorialForm {
  const str = (v: any) => v === null || v === undefined ? '' : String(v);
  return {
    title_override:  str(ov?.title_override),
    subtitle:        str(ov?.subtitle),
    highlight_text:  str(ov?.highlight_text),
    featured_badge:  str(ov?.featured_badge),
    feature_priority: ov?.feature_priority === null || ov?.feature_priority === undefined ? '' : String(ov.feature_priority),
    is_featured:     ov?.is_featured === true,
  };
}
function editorialFormToBody(f: EditorialForm, updatedBy: string) {
  const txt = (s: string) => s.trim() === '' ? null : s.trim();
  const n = f.feature_priority.trim();
  return {
    title_override: txt(f.title_override),
    subtitle: txt(f.subtitle),
    highlight_text: txt(f.highlight_text),
    featured_badge: txt(f.featured_badge),
    feature_priority: n === '' || isNaN(Number(n)) ? null : Math.round(Number(n)),
    is_featured: f.is_featured,
    updated_by: updatedBy || undefined,
  };
}

// Lightweight collection row from GET /api/admin/collections?status=all.
type CollectionLite = { id: number; slug: string; title?: string; status?: string; hotelCount?: number };

function controlToForm(c: HotelControl | null): ManageForm {
  const triState = (v: boolean | null | undefined): '' | 'yes' | 'no' => v === true ? 'yes' : v === false ? 'no' : '';
  const str = (v: string | number | null | undefined) => v === null || v === undefined ? '' : String(v);
  // Dates may arrive as 'YYYY-MM-DD' or a full ISO timestamp — keep just the day.
  const dateStr = (v: string | null | undefined) => {
    const s = str(v);
    return s ? s.slice(0, 10) : '';
  };
  const competitors: CompetitorFormRow[] = Array.isArray(c?.competitor_comparison)
    ? c!.competitor_comparison!.map((r: any) => ({
        name: str(r?.name),
        rate: r?.rate === null || r?.rate === undefined ? '' : String(r.rate),
        currency: str(r?.currency) || 'AUD',
        transferIncluded: r?.transfer_included === true ? 'yes'
                        : r?.transfer_included === false ? 'no' : '',
        inclusions: str(r?.inclusions),
        checkedAt: dateStr(r?.checked_at),
      }))
    : [];
  return {
    network_status: (c?.network_status as NetworkStatus) || 'active',
    luxury_tier: (c?.luxury_tier === '5plus' || c?.luxury_tier === '5plusplus') ? c.luxury_tier : '',
    // Folds legacy use_ratehawk===false into 'ratehawk' so existing data shows.
    blocked_suppliers: blockedSuppliersOf(c),
    markup_override_pct: str(c?.markup_override_pct),
    star_rating_override: str(c?.star_rating_override),
    recommend_rank: str(c?.recommend_rank),
    transfer_type: str(c?.transfer_type),
    transfer_included_override: triState(c?.transfer_included_override),
    transfer_cost_adult: str(c?.transfer_cost_adult),
    transfer_cost_child: str(c?.transfer_cost_child),
    transfer_currency: str(c?.transfer_currency),
    transfer_duration: str(c?.transfer_duration),
    transfer_notes: str(c?.transfer_notes),
    ...(() => {
      const a: Record<string, any> = (c?.attributes && typeof c.attributes === 'object') ? { ...c.attributes } : {};
      const hidden = Array.isArray(a.b2c_hidden_transfers) ? a.b2c_hidden_transfers.map((x: any) => String(x)).join('\n') : '';
      const showRh = a.b2c_show_ratehawk === true;
      delete a.b2c_hidden_transfers;
      delete a.b2c_show_ratehawk;
      return { b2c_hidden_transfers: hidden, b2c_show_ratehawk: showRh, attributes_rest: a };
    })(),
    airport_code: str(c?.airport_code).toUpperCase(),
    airport_terminal: str(c?.airport_terminal),
    proximity_tier: str(c?.proximity_tier),
    airside: c?.airside === true,
    walk_minutes: str(c?.walk_minutes),
    day_use: c?.day_use === true,
    internal_notes: str(c?.internal_notes),
    // Marketing / Offer
    promotion_name: str(c?.promotion_name),
    offers: Array.isArray(c?.offers) ? c!.offers!.join('\n') : '',
    stay_from: dateStr(c?.stay_from),
    stay_until: dateStr(c?.stay_until),
    advertise_stay_until: dateStr(c?.advertise_stay_until),
    book_by: dateStr(c?.book_by),
    min_nights: str(c?.min_nights),
    package_nights: str(c?.package_nights),
    terms_conditions: str(c?.terms_conditions),
    competitor_comparison: competitors,
  };
}

// Inline internal-note editor shown under "Manage this hotel". Reads/writes
// hotel_control.internal_notes via the same control PUT the Manage panel + the
// MCP set_hotel_note tool use — a partial upsert, so other control fields are
// untouched. Lets a consultant add/edit a note without opening the full panel.
function InlineNote({ hotelId, note, userEmail, onSaved }: {
  hotelId: number;
  note: string;
  userEmail: string;
  onSaved: (row: HotelControl, opts?: { pricingChanged?: boolean }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Reset when switching hotels or when the saved note changes externally.
  useEffect(() => { setDraft(note); setEditing(false); setErr(null); }, [note, hotelId]);

  async function save() {
    setSaving(true); setErr(null);
    try {
      const res = await fetch(`/api/admin/control?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ internal_notes: draft.trim(), updated_by: userEmail }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || json?.message || `Save failed (HTTP ${res.status})`);
      const saved: HotelControl = (json && json.data && typeof json.data === 'object') ? json.data : (json || {});
      onSaved(saved);
      setEditing(false);
    } catch (e: any) {
      setErr(e?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--c-line)', background: 'var(--c-bg-soft)' }}>
        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--c-fg-muted)', marginBottom: 6 }}>Internal note</div>
        <textarea
          className="c-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          autoFocus
          placeholder="e.g. Expedia TAAP ~12% comm; RateHawk cheaper net"
          style={{ width: '100%', fontSize: 13, resize: 'vertical' }}
        />
        {err && <div style={{ color: 'var(--c-danger)', fontSize: 12, marginTop: 4 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="c-btn c-btn-primary" onClick={() => void save()} disabled={saving} style={{ fontSize: 12.5, padding: '5px 14px' }}>
            {saving ? 'Saving…' : 'Save note'}
          </button>
          <button className="c-btn" onClick={() => { setDraft(note); setEditing(false); setErr(null); }} disabled={saving} style={{ fontSize: 12.5, padding: '5px 14px' }}>Cancel</button>
        </div>
      </div>
    );
  }

  if (!note.trim()) {
    return (
      <button onClick={() => setEditing(true)} className="c-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 14, fontSize: 12.5 }}>
        <StickyNote size={13} /> Add internal note
      </button>
    );
  }

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 14, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--c-line)', background: 'var(--c-bg-soft)' }}>
      <StickyNote size={14} style={{ color: 'var(--c-accent)', flexShrink: 0, marginTop: 2 }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 }}>
          <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--c-fg-muted)' }}>Internal note</span>
          <button onClick={() => setEditing(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-accent)', fontSize: 11, fontWeight: 600 }}>
            <Pencil size={11} /> Edit
          </button>
        </div>
        <div style={{ fontSize: 13, color: 'var(--c-fg)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{note}</div>
      </div>
    </div>
  );
}

// Room name reduced to plain lowercase words, accents dropped. Mirrors the
// engine's roomPhraseWords so the preview reaches exactly the rooms the saved
// markup will.
function roomWords(v?: string | null): string {
  return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function nameHasPhrase(name: string | null | undefined, phrase: string): boolean {
  const want = roomWords(phrase);
  const got = roomWords(name);
  return !!want && !!got && (` ${got} `).includes(` ${want} `);
}
function rateHasPhrase(r: AdminRate, phrase: string): boolean {
  return [r.roomTypeName, r.roomGroupName, r.displayRoomName].some((n) => nameHasPhrase(n, phrase));
}

// The hotel's own room names, offered as one-click picks for the "Room name
// contains" field. The supplier's bracketed extras ("(full double bed)",
// "(bed type is subject to availability)") are dropped, so "Classic Double
// room" is one pick that covers every bed variant. These replaced word
// fragments ("type is subject", "view full double") Tina could not use
// (Dec 2026). Every name is listed: a cap of 16 hid "Reef Villa with Pool" at
// Waldorf Maldives, so she could not pick it.
function cleanRoomName(name: string): string {
  return String(name || '').replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ').replace(/[\s,\-–]+$/, '').trim();
}
function roomNamePicks(names: string[]): string[] {
  const byWords = new Map<string, { label: string; n: number }>();
  for (const raw of names) {
    const label = cleanRoomName(raw);
    const key = roomWords(label);
    if (key.length < 3) continue;
    const cur = byWords.get(key);
    if (cur) cur.n += 1; else byWords.set(key, { label, n: 1 });
  }
  return Array.from(byWords.values())
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((x) => x.label);
}

/**
 * "By room type" markups (Tina, 2026-11-28: "i really need the ability to mark
 * up individual room type"). One figure for every room whose name contains a
 * phrase, whatever bed type or meal plan the supplier names it with. A room
 * priced on its own (Price beside a rate) still keeps that price.
 */
function RoomTypeMarkups({ hotelId, hotelName, userEmail, rates, rules, onChanged, onRemove }: {
  hotelId: number;
  hotelName: string;
  userEmail: string;
  rates: AdminRate[];
  rules: ScopedMarkup[];
  onChanged: () => void;
  onRemove: (ruleId: number) => void;
}) {
  const [phrase, setPhrase] = useState('');
  const [pct, setPct] = useState('');
  const [plans, setPlans] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const suggestions = useMemo(
    () => roomNamePicks(rates.map((r) => r.roomTypeName || '')),
    [rates]
  );

  // Cheapest loaded rate per room + meal plan, for the preview.
  const preview = useMemo(() => {
    const p = phrase.trim();
    if (roomWords(p).length < 3) return null;
    const pctNum = Number(pct);
    const best = new Map<string, AdminRate>();
    let others = 0;
    const otherNames = new Set<string>();
    for (const r of rates) {
      const sell = Number(r.pricing?.aud?.totalAmount);
      if (!(sell > 0)) continue;
      const onPlan = !plans.length || plans.includes(String(r.ratePlan || '').toLowerCase());
      if (!rateHasPhrase(r, p) || !onPlan) { otherNames.add(r.roomTypeName); continue; }
      const key = `${r.roomTypeName}|${r.ratePlan}`;
      const cur = best.get(key);
      if (!cur || sell < Number(cur.pricing?.aud?.totalAmount)) best.set(key, r);
    }
    others = otherNames.size;
    const rows = Array.from(best.values())
      .sort((a, b) => (a.roomTypeName || '').localeCompare(b.roomTypeName || '') || Number(a.pricing?.aud?.totalAmount) - Number(b.pricing?.aud?.totalAmount))
      .map((r) => {
        const atResort = resortExtras(r).extrasAud;
        const before = Number(r.pricing?.aud?.totalAmount) + atResort;
        const net = Number(r.pricing?.net?.aud?.totalAmount);
        // A room priced on its own keeps that price; this markup sits under it.
        const ownPrice = !!r.pricing?.markup?.ruleScope?.roomName;
        const card = Number(r.pricing?.cardSurcharge?.percent) || 0;
        const after = !ownPrice && Number.isFinite(pctNum) && pct !== '' && net > 0
          ? Math.round(priceAtMarkup(pctNum, net + atResort, atResort, card))
          : null;
        return { r, before, after, ownPrice };
      });
    return { rows, others };
  }, [phrase, pct, plans, rates]);

  function startEdit(rule: ScopedMarkup) {
    setEditingId(rule.id);
    setPhrase(rule.room_name_contains || '');
    setPct(String(rule.markup_percentage));
    setPlans(rule.rate_plans || []);
    setErr(null);
  }
  function reset() {
    setEditingId(null); setPhrase(''); setPct(''); setPlans([]);
  }

  async function save() {
    const n = Number(pct);
    if (!Number.isFinite(n) || roomWords(phrase).length < 3) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/pricing/markup?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(userEmail ? { 'X-Consultant-Email': userEmail } : {}),
        },
        body: JSON.stringify({
          markup_percentage: n,
          hotel_name: hotelName || undefined,
          room_name_contains: phrase.trim(),
          ...(plans.length ? { rate_plans: plans } : {}),
          ...(editingId != null ? { replaces_rule_id: editingId } : {}),
        }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.details || j?.message || j?.error || `HTTP ${res.status}`);
      reset();
      onChanged();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const planLabel = (pl: string) => MEAL_PLAN_CHOICES.find((c) => c.value === pl)?.label || pl;
  const canSave = !busy && pct !== '' && Number.isFinite(Number(pct)) && roomWords(phrase).length >= 3;

  return (
    <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--c-line)' }}>
      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--c-fg-muted)', marginBottom: 4 }}>
        By room type
      </div>

      {rules.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 6, fontSize: 12 }}>
          {rules.map((rule) => (
            <div key={rule.id} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span>
                <strong>{fmtPct(rule.markup_percentage)}</strong>{' — rooms with '}
                <strong>&ldquo;{rule.room_name_contains}&rdquo;</strong>{' in the name, '}
                {rule.rate_plans.length ? rule.rate_plans.map(planLabel).join(', ') : 'any meal plan'}
              </span>
              <button type="button" className="c-btn" style={{ padding: '1px 7px', fontSize: 10.5 }} onClick={() => startEdit(rule)}>
                Edit
              </button>
              <button type="button" className="c-btn" style={{ padding: '1px 7px', fontSize: 10.5 }}
                onClick={() => { if (editingId === rule.id) reset(); onRemove(rule.id); }}>
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="c-input" type="text" style={{ flex: '1 1 180px', minWidth: 160, maxWidth: 260 }}
          aria-label="Room name contains"
          value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="Room name contains, e.g. canal view" />
        <input className="c-input" type="number" step="0.1" style={{ maxWidth: 96 }}
          aria-label="Markup %"
          value={pct} onChange={(e) => setPct(e.target.value)} placeholder="%" />
      </div>

      {suggestions.length > 0 && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>This hotel&apos;s rooms:</span>
          {suggestions.map((s) => {
            const on = roomWords(phrase) === roomWords(s);
            return (
              <button key={s} type="button" className="c-btn"
                style={{ fontSize: 11, padding: '2px 8px', background: on ? 'var(--c-accent)' : undefined, color: on ? '#fff' : undefined }}
                onClick={() => setPhrase(s)}>
                {s}
              </button>
            );
          })}
        </div>
      )}

      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>Only these meal plans (optional):</span>
        {MEAL_PLAN_CHOICES.map((c) => {
          const on = plans.includes(c.value);
          return (
            <button key={c.value} type="button" className="c-btn"
              style={{ fontSize: 11, padding: '2px 8px', background: on ? 'var(--c-accent)' : undefined, color: on ? '#fff' : undefined }}
              onClick={() => setPlans((prev) => on ? prev.filter((x) => x !== c.value) : [...prev, c.value])}>
              {c.label}
            </button>
          );
        })}
      </div>

      {preview && (
        <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 6, border: '1px solid var(--c-line)', background: 'var(--c-bg-soft)', fontSize: 12 }}>
          {preview.rows.length === 0 ? (
            <div style={{ color: 'var(--c-fg-muted)' }}>
              {rates.length ? 'No room on these dates has that in its name.' : 'Search dates to see which rooms this covers.'}
            </div>
          ) : (
            <>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                {preview.rows.length === 1 ? '1 rate on these dates' : `${preview.rows.length} rates on these dates`} (cheapest per room and meal plan, AUD total)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {preview.rows.map(({ r, before, after, ownPrice }) => (
                  <div key={r.rateKey} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ minWidth: 0 }}>{r.roomTypeName} <span style={{ color: 'var(--c-fg-muted)' }}>· {planLabel(r.ratePlan)}</span></span>
                    <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {fmtMoney(Math.round(before))}
                      {ownPrice
                        ? <span style={{ color: 'var(--c-fg-muted)' }}> · keeps its own price</span>
                        : after != null && <> → <strong>{fmtMoney(after)}</strong></>}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
          {preview.others > 0 && (
            <div style={{ marginTop: 4, color: 'var(--c-fg-muted)' }}>
              {preview.others === 1 ? '1 other room keeps' : `${preview.others} other rooms keep`} the markup above.
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center' }}>
        <button type="button" className="c-btn c-btn-primary" style={{ fontSize: 11, padding: '3px 10px' }}
          disabled={!canSave} onClick={save}>
          {busy ? 'Saving…' : editingId != null ? 'Save changes' : 'Save room type'}
        </button>
        {editingId != null && (
          <button type="button" className="c-btn" style={{ fontSize: 11, padding: '3px 10px' }} onClick={reset}>Cancel</button>
        )}
      </div>
      <div style={{ marginTop: 4, fontSize: 11, color: 'var(--c-fg-muted)' }}>
        Covers every room with these words in its name, whatever the bed type. A rate you price on its own keeps its price.
      </div>
      {err && <div style={{ marginTop: 4, fontSize: 11, color: 'var(--c-warning, #b45309)' }}>{err}</div>}
    </div>
  );
}

/** The card fee % the engine priced these rates with (0 when none). */
function cardPctOf(rates?: AdminRate[]): number {
  const hit = (rates || []).find((x) => x.pricing?.cardSurcharge?.percent);
  return Number(hit?.pricing?.cardSurcharge?.percent) || 0;
}

function ManagePanel({ hotelId, hotelName, supplierStars, userEmail, cheapestNetAud, cheapestSellAud, cheapestAtResortAud = 0, roomRates, stay, hotelCity, hotelCountry, onSaved, onCloseDrawer }: {
  hotelId: number;
  /** The stay the loaded rates were priced for (dates + guests). */
  stay?: { checkIn: string; checkOut: string; rooms: RoomGuests[] } | null;
  hotelCity?: string | null;
  hotelCountry?: string | null;
  /** Rates loaded in the drawer, so a room-type markup can show which rooms
      it reaches and what they would sell for. */
  roomRates?: AdminRate[];
  hotelName: string;
  /** What the supplier says, so the star override can show what it overrules. */
  supplierStars?: number | null;
  userEmail: string;
  /** Cheapest rate currently loaded for this hotel: what it costs us, and what
      it sells for at today's markup. The "from" price on the card is driven by
      this rate, so it is the one a target price has to be worked back from. */
  cheapestNetAud?: number | null;
  cheapestSellAud?: number | null;
  /** The part of both that the guest pays at the resort. */
  cheapestAtResortAud?: number;
  // row is null when only a pricing rule moved and the control row is untouched.
  onSaved: (row: HotelControl | null, opts?: { pricingChanged?: boolean }) => void;
  // Fast-tag "Save & next": close the drawer so Tina opens the next hotel.
  onCloseDrawer: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [fastTag, setFastTag] = useState(false); // airport-only quick mode
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [form, setForm] = useState<ManageForm>(controlToForm(null));
  const [baseline, setBaseline] = useState<ManageForm>(controlToForm(null));
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // Note when the pricing-rule write is skipped/failed (markup still saved).
  const [ruleNote, setRuleNote] = useState<string | null>(null);
  // Markup audit trail for this property. pricing_rules keeps only the current
  // value, so this is the only place a past markup is recoverable.
  const [markupHistory, setMarkupHistory] = useState<MarkupHistoryRow[]>([]);
  // Meal-plan-scoped markups on this property, plus the editor for adding one.
  const [scopedMarkups, setScopedMarkups] = useState<ScopedMarkup[]>([]);
  // The hotel-wide pricing rule is what prices rates. control.markup_override_pct
  // is only an echo of the last console save, so a rule changed anywhere else
  // left this box showing an old number, and saving would have restored it.
  const [livePct, setLivePct] = useState<string | null>(null);
  const [scopedPct, setScopedPct] = useState('');
  const [scopedPlans, setScopedPlans] = useState<string[]>([]);
  // The board markup loaded by its Edit, so saving with other boards replaces it.
  const [scopedEditingId, setScopedEditingId] = useState<number | null>(null);
  const [scopedSaving, setScopedSaving] = useState(false);
  const [scopedErr, setScopedErr] = useState<string | null>(null);

  const loadMarkupHistory = useCallback(async () => {
    try {
      const r = await fetch(`/api/pricing/markup?hotelId=${hotelId}`, { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json().catch(() => null);
      setMarkupHistory(j?.data?.history || []);
      setScopedMarkups(j?.data?.scoped || []);
      // 'effective' falls back to a meal-plan or room-type rule when the hotel
      // has no hotel-wide one; that % must not land in the hotel-wide box.
      const eff = j?.data?.effective;
      const scopedIds = new Set(((j?.data?.scoped || []) as Array<{ id: number }>).map((r) => r.id));
      const pct = eff && !scopedIds.has(eff.id) ? eff.markup_percentage : null;
      setLivePct(typeof pct === 'number' && Number.isFinite(pct) ? String(pct) : null);
    } catch { /* history is informational — never block the drawer */ }
  }, [hotelId]);

  useEffect(() => {
    if (!open) return;
    loadMarkupHistory();
  }, [open, loadMarkupHistory]);

  useEffect(() => {
    if (loading || livePct == null) return;
    setBaseline((prev) => (Number(prev.markup_override_pct) === Number(livePct) ? prev : { ...prev, markup_override_pct: livePct }));
    setForm((prev) => (Number(prev.markup_override_pct) === Number(livePct) ? prev : { ...prev, markup_override_pct: livePct }));
  }, [loading, livePct]);

  // Save a markup for specific meal plans only. Goes to the same upsert as the
  // hotel-wide markup, which keeps the two scopes separate — setting one never
  // retires the other.
  async function saveScopedMarkup() {
    const pct = Number(scopedPct);
    if (!Number.isFinite(pct) || !scopedPlans.length) return;
    setScopedSaving(true);
    setScopedErr(null);
    try {
      const r = await fetch(`/api/pricing/markup?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(userEmail ? { 'X-Consultant-Email': userEmail } : {}),
        },
        body: JSON.stringify({
          markup_percentage: pct,
          hotel_name: hotelName || undefined,
          rate_plans: scopedPlans,
          // Editing a board markup and changing which boards it names lands in
          // a different scope; retire the one being edited so the two never
          // price the same board side by side.
          ...(scopedEditingId != null ? { replaces_rule_id: scopedEditingId } : {}),
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`);
      setScopedPct('');
      setScopedPlans([]);
      setScopedEditingId(null);
      loadMarkupHistory();
      // Reprice the rates on screen, as Remove and the room-type save do.
      // Without it a second edit looked like it had not saved: the rule was
      // updated but the prices shown were the old ones (Tina, Dec 2026).
      onSaved(null, { pricingChanged: true });
    } catch (e: unknown) {
      setScopedErr(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setScopedSaving(false);
    }
  }

  // Send a narrowed markup's rates back to the hotel-wide figure.
  async function removeScopedMarkup(ruleId: number) {
    setScopedErr(null);
    try {
      const r = await fetch(`/api/pricing/markup?hotelId=${hotelId}&ruleId=${ruleId}`, {
        method: 'DELETE',
        headers: { ...(userEmail ? { 'X-Consultant-Email': userEmail } : {}) },
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`);
      loadMarkupHistory();
      onSaved(null, { pricingChanged: true });
    } catch (e: unknown) {
      setScopedErr(e instanceof Error ? e.message : 'Could not remove');
    }
  }

  // ── Editorial group state (separate endpoint from the control PUT) ──
  const [edForm, setEdForm] = useState<EditorialForm>(emptyEditorialForm());
  const [edBaseline, setEdBaseline] = useState<EditorialForm>(emptyEditorialForm());
  const [edLoaded, setEdLoaded] = useState(false);
  const [edLoading, setEdLoading] = useState(false);
  const [edSaving, setEdSaving] = useState(false);
  const [edErr, setEdErr] = useState<string | null>(null);
  const [edSavedAt, setEdSavedAt] = useState<number | null>(null);
  const edDirty = useMemo(() => JSON.stringify(edForm) !== JSON.stringify(edBaseline), [edForm, edBaseline]);
  const setEd = <K extends keyof EditorialForm>(k: K, v: EditorialForm[K]) =>
    setEdForm(prev => ({ ...prev, [k]: v }));

  // Lazily load editorial overrides the first time the panel opens.
  useEffect(() => {
    if (!open || edLoaded || edLoading) return;
    let cancelled = false;
    setEdLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/admin/editorial?hotelId=${hotelId}`, { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        // Proxy returns { overrides: { success, data }, tags }. The row is .overrides.data.
        const ov = json?.overrides?.data ?? json?.overrides ?? null;
        const f = overridesToForm(ov);
        setEdForm(f);
        setEdBaseline(f);
        setEdLoaded(true);
      } catch {
        if (!cancelled) setEdErr('Could not load editorial');
      } finally {
        if (!cancelled) setEdLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hotelId]);

  // Reset editorial cache when switching hotel so the next open refetches.
  useEffect(() => {
    setEdLoaded(false);
    setEdForm(emptyEditorialForm());
    setEdBaseline(emptyEditorialForm());
    setEdSavedAt(null);
    setEdErr(null);
  }, [hotelId]);

  async function saveEditorial() {
    setEdSaving(true);
    setEdErr(null);
    try {
      // Only what was changed here: an empty field now clears the saved text.
      const was = editorialFormToBody(edBaseline, userEmail) as Record<string, unknown>;
      const body = Object.fromEntries(Object.entries(editorialFormToBody(edForm, userEmail)).filter(([k, v]) => k === 'updated_by' || v !== was[k]));
      const res = await fetch(`/api/admin/editorial?hotelId=${hotelId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || json?.message || `Save failed (HTTP ${res.status})`);
      const saved = json?.data ?? json ?? null;
      const f = overridesToForm(saved);
      setEdForm(f);
      setEdBaseline(f);
      setEdSavedAt(Date.now());
    } catch (e: any) {
      setEdErr(e?.message || 'Save failed');
    } finally {
      setEdSaving(false);
    }
  }

  // ── Collections group state (lazy on expand; per-collection toggle) ──
  const [colExpanded, setColExpanded] = useState(false);
  const [collections, setCollections] = useState<CollectionLite[]>([]);
  const [colLoading, setColLoading] = useState(false);
  const [colErr, setColErr] = useState<string | null>(null);
  // collectionId → membership (true/false), undefined while resolving.
  const [colMembership, setColMembership] = useState<Record<number, boolean>>({});
  // collectionId → true while a toggle POST/DELETE is in flight.
  const [colSaving, setColSaving] = useState<Record<number, boolean>>({});

  // Reset collections cache when switching hotel.
  useEffect(() => {
    setColExpanded(false);
    setCollections([]);
    setColMembership({});
    setColErr(null);
  }, [hotelId]);

  // When the Collections group is expanded, fetch the list + each collection's
  // detail once to learn which contain this hotel. There are only a handful.
  useEffect(() => {
    if (!colExpanded || collections.length > 0 || colLoading) return;
    let cancelled = false;
    setColLoading(true);
    setColErr(null);
    (async () => {
      try {
        const listRes = await fetch('/api/admin/collections?status=all', { cache: 'no-store' });
        const listJson = await listRes.json().catch(() => null);
        const cols: CollectionLite[] = Array.isArray(listJson?.collections) ? listJson.collections : [];
        if (cancelled) return;
        setCollections(cols);
        // Resolve membership per collection (detail keyed by slug via the proxy).
        const membership: Record<number, boolean> = {};
        await Promise.all(cols.map(async (c) => {
          try {
            const dRes = await fetch(`/api/admin/collections/${encodeURIComponent(c.slug || c.id)}`, { cache: 'no-store' });
            const dJson = await dRes.json().catch(() => null);
            const hotels: any[] = Array.isArray(dJson?.hotels) ? dJson.hotels : [];
            membership[c.id] = hotels.some(h => Number(h.hotelId) === Number(hotelId));
          } catch {
            membership[c.id] = false;
          }
        }));
        if (!cancelled) setColMembership(membership);
      } catch {
        if (!cancelled) setColErr('Could not load collections');
      } finally {
        if (!cancelled) setColLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colExpanded, hotelId]);

  async function toggleCollection(c: CollectionLite, on: boolean) {
    setColSaving(prev => ({ ...prev, [c.id]: true }));
    setColErr(null);
    try {
      const res = await fetch(`/api/admin/collections/${c.id}/hotels/${hotelId}`, {
        method: on ? 'POST' : 'DELETE',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || j?.message || `HTTP ${res.status}`);
      }
      setColMembership(prev => ({ ...prev, [c.id]: on }));
    } catch (e: any) {
      setColErr(`${c.title || c.slug}: ${e?.message || 'toggle failed'}`);
    } finally {
      setColSaving(prev => ({ ...prev, [c.id]: false }));
    }
  }

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [form, baseline]);

  // Load the control row whenever the panel is first expanded for a hotel.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setLoadErr(null);
    (async () => {
      try {
        const res = await fetch(`/api/admin/control?hotelId=${hotelId}`, { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        // A non-OK response used to fall through as "no row yet", leaving a
        // blank form that looked like a never-managed hotel. Saving that wrote
        // blanks over real settings. Fail loudly instead.
        if (!res.ok) {
          throw new Error(json?.error || json?.message || `Could not load controls (HTTP ${res.status})`);
        }
        // hotel-api returns the row directly or wrapped in .data; a missing
        // row (never managed) → defaults.
        const row: HotelControl | null = json && typeof json === 'object'
          ? (json.data && typeof json.data === 'object' ? json.data : (json.hotel_id !== undefined || json.network_status !== undefined ? json : null))
          : null;
        const f = controlToForm(row);
        setForm(f);
        setBaseline(f);
      } catch (e: any) {
        if (!cancelled) setLoadErr(e?.message || 'Could not load controls');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // Reload only when (re)opening or switching hotel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hotelId]);

  const set = <K extends keyof ManageForm>(k: K, v: ManageForm[K]) =>
    setForm(prev => ({ ...prev, [k]: v }));

  // Competitor-comparison repeater helpers.
  const addCompetitor = () =>
    setForm(prev => ({ ...prev, competitor_comparison: [...prev.competitor_comparison, { name: '', rate: '', currency: 'AUD', transferIncluded: '', inclusions: '', checkedAt: '' }] }));
  const removeCompetitor = (i: number) =>
    setForm(prev => ({ ...prev, competitor_comparison: prev.competitor_comparison.filter((_, idx) => idx !== i) }));
  const setCompetitor = (i: number, patch: Partial<CompetitorFormRow>) =>
    setForm(prev => ({
      ...prev,
      competitor_comparison: prev.competitor_comparison.map((r, idx) => idx === i ? { ...r, ...patch } : r),
    }));

  function formToBody(f: ManageForm): HotelControl {
    const num = (s: string): number | null => s.trim() === '' || isNaN(Number(s)) ? null : Number(s);
    const intNum = (s: string): number | null => { const n = num(s); return n === null ? null : Math.round(n); };
    const txt = (s: string): string | null => s.trim() === '' ? null : s.trim();
    const dateVal = (s: string): string | null => s.trim() === '' ? null : s.trim();
    // offers textarea → trimmed non-empty string[] (one per line).
    const offers = f.offers
      .split('\n')
      .map(o => o.trim())
      .filter(Boolean);
    // competitor rows → array, dropping rows with no name AND no rate.
    const competitors: CompetitorRow[] = f.competitor_comparison
      .map(r => ({
        name: r.name.trim(),
        rate: num(r.rate),
        currency: r.currency.trim() || 'AUD',
        // omitted entirely when unknown, so the card can tell "not stated"
        // apart from an explicit "transfers excluded"
        ...(r.transferIncluded === '' ? {} : { transfer_included: r.transferIncluded === 'yes' }),
        ...(r.inclusions.trim() ? { inclusions: r.inclusions.trim() } : {}),
        ...(r.checkedAt ? { checked_at: r.checkedAt } : {}),
      }))
      .filter(r => r.name !== '' || r.rate !== null);
    // Send the generalized array AND keep use_ratehawk in sync for back-compat
    // (enforcement honours both until use_ratehawk is retired).
    const blocked = Array.from(new Set(f.blocked_suppliers.map(s => s.trim().toLowerCase()).filter(Boolean)));
    return {
      network_status: f.network_status,
      luxury_tier: f.luxury_tier === '' ? null : f.luxury_tier,
      blocked_suppliers: blocked,
      use_ratehawk: !blocked.includes('ratehawk'),
      markup_override_pct: num(f.markup_override_pct),
      star_rating_override: num(f.star_rating_override),
      recommend_rank: intNum(f.recommend_rank) ?? 0,
      transfer_type: txt(f.transfer_type),
      transfer_included_override: f.transfer_included_override === '' ? null : f.transfer_included_override === 'yes',
      transfer_cost_adult: num(f.transfer_cost_adult),
      transfer_cost_child: num(f.transfer_cost_child),
      transfer_currency: txt(f.transfer_currency),
      transfer_duration: txt(f.transfer_duration),
      transfer_notes: txt(f.transfer_notes),
      attributes: (() => {
        const hidden = Array.from(new Set(f.b2c_hidden_transfers.split('\n').map(x => x.trim()).filter(Boolean)));
        return {
          ...f.attributes_rest,
          ...(hidden.length ? { b2c_hidden_transfers: hidden } : {}),
          ...(f.b2c_show_ratehawk ? { b2c_show_ratehawk: true } : {}),
        };
      })(),
      airport_code: f.airport_code.trim() ? f.airport_code.trim().toUpperCase() : null,
      airport_terminal: txt(f.airport_terminal),
      proximity_tier: txt(f.proximity_tier) as ProximityTier | null,
      airside: f.airside,
      walk_minutes: intNum(f.walk_minutes),
      day_use: f.day_use,
      internal_notes: txt(f.internal_notes),
      // Marketing / Offer — offers + competitor_comparison sent as real arrays;
      // the proxy / hotel-api JSON-encode them into the jsonb columns.
      promotion_name: txt(f.promotion_name),
      offers,
      stay_from: dateVal(f.stay_from),
      stay_until: dateVal(f.stay_until),
      advertise_stay_until: dateVal(f.advertise_stay_until),
      book_by: dateVal(f.book_by),
      min_nights: intNum(f.min_nights),
      package_nights: intNum(f.package_nights),
      terms_conditions: txt(f.terms_conditions),
      competitor_comparison: competitors,
      updated_by: userEmail || undefined,
    };
  }

  // Persist the property's markup so it actually changes the sell price.
  //
  // This PUTs the per-property upsert rather than POSTing a new pricing rule.
  // The old POST created a row per save and keyed it to the surface hotel_id,
  // which produced two failures that cost real margin: a hotel carried by two
  // suppliers kept a separate markup per supplier id (Patina sold at 10% under
  // its Hummingbird id while three 35% rules sat on its RateHawk id), and
  // repeat saves stacked 3-4 active rules where only the newest counted.
  //
  // The engine resolves the canonical sibling set behind this endpoint, so one
  // save covers every supplier id of the property and retires the duplicates.
  // Best-effort: if it rejects, surface a note but still let the control save.
  async function writePricingRule(pct: number): Promise<string | null> {
    try {
      const res = await fetch(`/api/pricing/markup?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          // Recorded against the markup history row, so "who changed this?"
          // is answerable later.
          ...(userEmail ? { 'X-Consultant-Email': userEmail } : {}),
        },
        body: JSON.stringify({
          markup_percentage: pct,
          hotel_name: hotelName || undefined,
        }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        return `rule write skipped — ${j?.message || j?.error || `HTTP ${res.status}`}`;
      }
      // Tell the consultant when the save reached more than the id on screen,
      // so a merged property doesn't look like it saved the wrong thing.
      const ids: number[] = j?.data?.hotelIds || [];
      const retired: number[] = j?.data?.retired || [];
      const parts: string[] = [];
      if (ids.length > 1) parts.push(`applied to all ${ids.length} supplier ids`);
      if (retired.length) parts.push(`retired ${retired.length} duplicate rule${retired.length > 1 ? 's' : ''}`);
      return parts.length ? `${pct}% saved — ${parts.join(', ')}.` : null;
    } catch (e: any) {
      return `rule write skipped — ${e?.message || 'wire pricing PUT'}`;
    }
  }

  async function save() {
    setSaving(true);
    setSaveErr(null);
    setRuleNote(null);
    try {
      // Send ONLY the fields this panel actually changed.
      //
      // It used to send the whole form every time, which made every save a
      // full overwrite. Two ways that destroyed data:
      //
      //  1. If the control fetch failed or returned an unexpected shape, the
      //     form stayed at its blank defaults — and a non-OK response did not
      //     even raise an error. Saving then wrote blanks over every field.
      //  2. A note added on the rates page (InlineNote, or the MCP
      //     set_hotel_note tool) after this panel opened was invisible to the
      //     stale form, so saving wrote the old empty value back over it.
      //
      // Tina reported internal notes disappearing; (2) is the everyday path,
      // since she adds a note on the rates page and then opens Manage to set a
      // markup. A diff against `baseline` fixes both: untouched fields are
      // never transmitted, so they cannot be clobbered.
      const full = formToBody(form);
      const baseFull = formToBody(baseline);
      const body: Record<string, unknown> = {};
      for (const k of Object.keys(full)) {
        if (k === 'updated_by') continue;
        if (JSON.stringify((full as any)[k]) !== JSON.stringify((baseFull as any)[k])) {
          body[k] = (full as any)[k];
        }
      }
      // use_ratehawk mirrors blocked_suppliers for back-compat; ship it only
      // when the block list moved, never on its own.
      if ('blocked_suppliers' in body) body.use_ratehawk = full.use_ratehawk;
      else delete body.use_ratehawk;
      if (userEmail) body.updated_by = userEmail;
      // Nothing edited: don't touch the row at all.
      if (Object.keys(body).filter(k => k !== 'updated_by').length === 0) {
        setSavedAt(Date.now());
        setSaving(false);
        return;
      }
      // 1) Pricing rule first (only when the markup actually changed) so the
      //    note is ready before we report the save.
      let note: string | null = null;
      const pct = full.markup_override_pct;
      const pricingChanged = typeof pct === 'number' && form.markup_override_pct !== baseline.markup_override_pct;
      if (pricingChanged) {
        note = await writePricingRule(pct);
        loadMarkupHistory();
      }
      // 2) Control row (always).
      const res = await fetch(`/api/admin/control?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || json?.message || `Save failed (HTTP ${res.status})`);
      const saved: HotelControl = (json && json.data && typeof json.data === 'object') ? json.data : (json || full);
      const f = controlToForm(saved);
      setForm(f);
      setBaseline(f);
      setSavedAt(Date.now());
      setRuleNote(note);
      onSaved(saved, { pricingChanged });
      // Fast-tag flow: after saving the airport tags, close the drawer so the
      // consultant can immediately open the next hotel from the results list.
      if (fastTag && !note) onCloseDrawer();
    } catch (e: any) {
      setSaveErr(e?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <div style={{ marginBottom: 14 }}>
        <button
          onClick={() => setOpen(true)}
          className="c-btn"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Pencil size={13} /> Manage this hotel
        </button>
      </div>
    );
  }

  return (
    <div className="c-card" style={{ padding: 14, marginBottom: 16 }}>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--c-fg)' }}>Manage hotel</span>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--c-fg-soft)', cursor: 'pointer' }}>
          <input type="checkbox" checked={fastTag} onChange={(e) => setFastTag(e.target.checked)} />
          Fast-tag (airport only)
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
          {dirty && <span style={{ fontSize: 11.5, color: 'var(--c-accent)', fontWeight: 600 }}>Unsaved changes</span>}
          {!dirty && savedAt && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--c-success)' }}><CheckCircle2 size={12} /> Saved</span>}
          <button onClick={() => setOpen(false)} title="Collapse" style={{ ...iconBtnStyle }}><Minimize2 size={13} /></button>
        </div>
      </div>

      {loading && <div style={{ fontSize: 13, color: 'var(--c-fg-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Loader2 size={13} className="animate-spin" /> Loading controls…</div>}
      {loadErr && <div style={{ fontSize: 13, color: 'var(--c-danger)' }}>Error: {loadErr}</div>}

      {!loading && !loadErr && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          {/* ── Airport proximity (always shown; the only group in fast-tag) ── */}
          <ManageGroup title="Airport proximity">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <Field label="Airport code">
                <input className="c-input" value={form.airport_code} maxLength={4}
                  onChange={(e) => set('airport_code', e.target.value.toUpperCase())} placeholder="e.g. MLE" />
              </Field>
              <Field label="Terminal">
                <input className="c-input" value={form.airport_terminal} onChange={(e) => set('airport_terminal', e.target.value)} placeholder="e.g. T1" />
              </Field>
              <Field label="Proximity tier">
                <select className="c-select" value={form.proximity_tier} onChange={(e) => set('proximity_tier', e.target.value)}>
                  <option value="">—</option>
                  <option value="in-terminal">In-terminal</option>
                  <option value="connected">Connected</option>
                  <option value="walkable">Walkable</option>
                  <option value="short-shuttle">Short shuttle</option>
                  <option value="off-airport">Off-airport</option>
                </select>
              </Field>
              <Field label="Walk minutes">
                <input className="c-input" type="number" min={0} value={form.walk_minutes} onChange={(e) => set('walk_minutes', e.target.value)} placeholder="e.g. 5" />
              </Field>
            </div>
            <div style={{ display: 'flex', gap: 18, marginTop: 10, flexWrap: 'wrap' }}>
              <label style={checkLabelStyle}>
                <input type="checkbox" checked={form.airside} onChange={(e) => set('airside', e.target.checked)} /> Airside (inside security)
              </label>
              <label style={checkLabelStyle}>
                <input type="checkbox" checked={form.day_use} onChange={(e) => set('day_use', e.target.checked)} /> Day-use available
              </label>
            </div>
          </ManageGroup>

          {!fastTag && (
            <>
              {/* ── Visibility ── */}
              <ManageGroup title="Visibility">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                  {/* Our star rating, overruling the supplier's.
                      Suppliers are sometimes wrong for our market — RateHawk
                      rates Steigenberger Pyramids Cairo 5 where we call it 4 —
                      and where a hotel comes from both suppliers they disagree
                      on 150 of the 223 we hold twice. Neither of those has a
                      data answer, so a person decides and it is recorded here.
                      Never touched by a content sync, unlike the supplier
                      value. Half steps allowed (migration 046): Tina marks a lighter
                      five-star as 4.5. No supplier is certified 4.5, so it is
                      our judgement — put the reason in Internal notes. Filters
                      count 4.5 as a four. */}
                  <Field label="Star rating (overrides supplier)">
                    <select
                      className="c-select"
                      style={{ maxWidth: 240 }}
                      value={form.star_rating_override}
                      onChange={(e) => set('star_rating_override', e.target.value)}
                    >
                      <option value="">
                        Use supplier{supplierStars != null ? ` (${supplierStars}★)` : ''}
                      </option>
                      {STAR_OPTIONS.map((v) => (
                        <option key={v} value={v}>{v} ★</option>
                      ))}
                    </select>
                    {form.star_rating_override !== '' && supplierStars != null
                      && Number(form.star_rating_override) !== supplierStars && (
                      <div style={{ marginTop: 4, fontSize: 11, color: 'var(--c-warn)' }}>
                        Supplier says {supplierStars}★ — we will show {form.star_rating_override}★.
                        Put the reason in Internal notes.
                      </div>
                    )}
                  </Field>
                  <Field label="Network status">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 2 }}>
                      {([
                        ['active',  'Active'],
                        ['paused',  'Paused (kept, hidden from site)'],
                        ['hidden',  'Hidden'],
                        ['deleted', 'Deleted'],
                      ] as Array<[NetworkStatus, string]>).map(([val, label]) => (
                        <label key={val} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', color: form.network_status === val ? 'var(--c-fg)' : 'var(--c-fg-soft)' }}>
                          <input
                            type="radio"
                            name="network_status"
                            checked={form.network_status === val}
                            onChange={() => set('network_status', val)}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </Field>
                  <Field label="Curation (luxury tier)">
                    <select className="c-select" value={form.luxury_tier} onChange={(e) => set('luxury_tier', e.target.value as ManageForm['luxury_tier'])}>
                      <option value="">Standard — star rating stands alone</option>
                      <option value="5plus">5★+ (5plus)</option>
                      <option value="5plusplus">5★++ (5plusplus)</option>
                    </select>
                  </Field>
                  <Field label="Recommended rank">
                    {/* A free number field invited arbitrary values (7? 20?),
                        so editors could not tell what any of them meant. Fixed
                        steps per Tina, 12 Jul — same scale for everyone. */}
                    <select className="c-select" value={form.recommend_rank}
                      onChange={(e) => set('recommend_rank', e.target.value)}>
                      <option value="">0 — automatic (by price)</option>
                      <option value="1">1 — above automatic</option>
                      <option value="3">3 — secondary feature</option>
                      <option value="5">5 — featured first</option>
                    </select>
                    <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 4 }}>
                      Higher wins, then cheapest. Applies wherever the hotel appears publicly,
                      not just this collection.
                    </div>
                  </Field>
                </div>
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-soft)', marginBottom: 6 }}>
                    Block suppliers for this hotel
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
                    {BLOCKABLE_SUPPLIERS.map((s) => {
                      const checked = form.blocked_suppliers.includes(s.key);
                      return (
                        <label key={s.key} style={checkLabelStyle}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => set(
                              'blocked_suppliers',
                              e.target.checked
                                ? Array.from(new Set([...form.blocked_suppliers, s.key]))
                                : form.blocked_suppliers.filter(k => k !== s.key)
                            )}
                          />
                          {s.label}
                        </label>
                      );
                    })}
                  </div>
                  {form.blocked_suppliers.length > 0 && (
                    <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)', marginTop: 8 }}>
                      Add the reason in <strong>Internal notes</strong> below (e.g. “RateHawk excludes Harbour meals — book via Expedia”). It shows on the result card and on the “No&nbsp;RateHawk” badge.
                    </div>
                  )}
                  <label style={{ ...checkLabelStyle, marginTop: 10 }}>
                    <input
                      type="checkbox"
                      checked={form.b2c_show_ratehawk}
                      onChange={(e) => set('b2c_show_ratehawk', e.target.checked)}
                    />
                    Show RateHawk rates on the public site for this hotel
                  </label>
                  <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 4 }}>
                    The public site normally hides RateHawk when Hummingbird has rates (Settings → Suppliers).
                    Tick this when RateHawk is the better deal here; both then show and the cheaper one leads.
                    The console always shows both.
                  </div>
                </div>
              </ManageGroup>

              {/* ── Interests (same list as the collection editor) ── */}
              <ManageGroup title="Interests">
                <HotelInterests hotelId={Number(hotelId)} />
              </ManageGroup>

              {/* ── Pricing ── */}
              <ManageGroup title="Pricing">
                <Field label="Markup override %">
                  {/* Save sits beside the figure as well as at the foot of the
                      panel. The markup is the field changed on its own most
                      often, and the panel is long. */}
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', maxWidth: 320 }}>
                    <input className="c-input" type="number" step="0.1" style={{ maxWidth: 200 }}
                      value={form.markup_override_pct} onChange={(e) => set('markup_override_pct', e.target.value)} placeholder="e.g. 12.5" />
                    <button type="button" className="c-btn c-btn-primary" style={{ flexShrink: 0 }}
                      onClick={save} disabled={saving || !dirty}>
                      {saving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                  {scopedMarkups.length > 0 && (
                    <div style={{ fontSize: 11.5, color: '#92600a', marginTop: 4 }}>
                      {scopedMarkups.length === 1 ? 'One markup below overrides' : `${scopedMarkups.length} markups below override`} this for some rates.
                    </div>
                  )}
                  <PriceToMarkup
                    netAud={cheapestNetAud}
                    sellAud={cheapestSellAud}
                    atResortAud={cheapestAtResortAud}
                    cardPct={cardPctOf(roomRates)}
                    onApply={(pct) => set('markup_override_pct', String(pct))}
                  />
                  {/* Meal-plan-scoped markups. A rate's board decides which
                      markup it gets, so a hotel whose room-only rate supports
                      40% no longer has to price half board at the same number. */}
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--c-line)' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--c-fg-muted)', marginBottom: 4 }}>
                      By meal plan
                    </div>
                    {scopedMarkups.some((sm) => !sm.room_name_contains) && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 6, fontSize: 12 }}>
                        {scopedMarkups.filter((sm) => !sm.room_name_contains).map((sm) => (
                          <div key={sm.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>
                              <strong>{fmtPct(sm.markup_percentage)}</strong>{' — '}
                              {sm.room_name ? <>{sm.room_name}{sm.rate_plans.length ? ', ' : ''}</> : null}
                              {sm.rate_plans.map((pl) => MEAL_PLAN_CHOICES.find((c) => c.value === pl)?.label || pl).join(', ')}
                            </span>
                            {/* A board markup loads into the row below, where
                                saving the same boards replaces the figure. One
                                set on a single room is edited from the Edit
                                beside that price, so here it only shows. */}
                            {!sm.room_name && (
                              <button type="button" className="c-btn" style={{ padding: '1px 7px', fontSize: 10.5 }}
                                onClick={() => { setScopedPct(String(sm.markup_percentage)); setScopedPlans(sm.rate_plans); setScopedEditingId(sm.id); }}>
                                Edit
                              </button>
                            )}
                            {/* Removing sends the rates back to the markup
                                above. Without it a figure typed on one rate
                                could only be neutralised by copying the
                                hotel-wide number into it, which then stopped
                                following the hotel-wide number. */}
                            <button type="button" className="c-btn" style={{ padding: '1px 7px', fontSize: 10.5 }}
                              onClick={() => removeScopedMarkup(sm.id)}>
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input className="c-input" type="number" step="0.1" style={{ maxWidth: 96 }}
                        value={scopedPct} onChange={(e) => setScopedPct(e.target.value)} placeholder="%" />
                      {MEAL_PLAN_CHOICES.map((c) => {
                        const on = scopedPlans.includes(c.value);
                        return (
                          <button key={c.value} type="button" className="c-btn"
                            style={{ fontSize: 11, padding: '3px 8px', background: on ? 'var(--c-accent)' : undefined, color: on ? '#fff' : undefined }}
                            onClick={() => setScopedPlans((prev) => on ? prev.filter((x) => x !== c.value) : [...prev, c.value])}>
                            {c.label}
                          </button>
                        );
                      })}
                      <button type="button" className="c-btn c-btn-primary" style={{ fontSize: 11, padding: '3px 10px' }}
                        disabled={scopedSaving || !scopedPlans.length || !scopedPct}
                        onClick={saveScopedMarkup}>
                        {scopedSaving ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                    <div style={{ marginTop: 4, fontSize: 11, color: 'var(--c-fg-muted)' }}>
                      Boards you don&apos;t name here keep the markup above.
                    </div>
                    {scopedErr && <div style={{ marginTop: 4, fontSize: 11, color: 'var(--c-warning, #b45309)' }}>{scopedErr}</div>}
                  </div>
                  <RoomTypeMarkups
                    hotelId={hotelId}
                    hotelName={hotelName}
                    userEmail={userEmail}
                    rates={roomRates || []}
                    rules={scopedMarkups.filter((sm) => !!sm.room_name_contains)}
                    onChanged={() => { loadMarkupHistory(); onSaved(null, { pricingChanged: true }); }}
                    onRemove={removeScopedMarkup}
                  />
                  {markupHistory.length > 0 && (
                    <div style={{ marginTop: 6, fontSize: 11, color: 'var(--c-fg-muted)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {markupHistory.slice(0, 5).map((h) => (
                        <div key={h.id}>
                          {h.action === 'retired'
                            ? `retired ${fmtPct(h.oldPercentage)} duplicate`
                            : h.oldPercentage != null
                              ? `${fmtPct(h.oldPercentage)} → ${fmtPct(h.newPercentage)}`
                              : `set ${fmtPct(h.newPercentage)}`}
                          {' · '}{new Date(h.changedAt).toLocaleString()}
                          {h.changedBy ? ` · ${h.changedBy}` : ''}
                        </div>
                      ))}
                    </div>
                  )}
                </Field>
                <p style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', margin: '6px 0 0' }}>
                  Saving also writes a per-hotel pricing rule (priority 100) so this markup applies to live rates.
                </p>
                {/* Members discount sits beside markup: it comes off the price
                    the markup makes (Tina, 29 Nov 2026). Saves on its own. */}
                <HotelMemberDiscounts hotelId={hotelId} hotelName={hotelName} />
              </ManageGroup>

              {/* ── Rate comparison (own endpoint, like Editorial) ── */}
              <ManageGroup title="Rate comparison">
                <OutsideRates
                  hotelId={hotelId}
                  hotelName={hotelName}
                  city={hotelCity ?? null}
                  country={hotelCountry ?? null}
                  stay={stay ?? null}
                  rates={roomRates || []}
                />
                <RateComparisonLog hotelId={hotelId} userEmail={userEmail} />
              </ManageGroup>

              {/* ── Transfer ── */}
              <ManageGroup title="Transfer (Maldives etc.)">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                  <Field label="Transfer type">
                    <select className="c-select" value={form.transfer_type} onChange={(e) => set('transfer_type', e.target.value)}>
                      <option value="">—</option>
                      <option value="seaplane">Seaplane</option>
                      <option value="speedboat">Speedboat</option>
                      <option value="domestic-flight">Domestic flight</option>
                      <option value="car">Car / road</option>
                      <option value="ferry">Ferry</option>
                    </select>
                  </Field>
                  <Field label="Included?">
                    <select className="c-select" value={form.transfer_included_override} onChange={(e) => set('transfer_included_override', e.target.value as ManageForm['transfer_included_override'])}>
                      <option value="">Auto (supplier)</option>
                      <option value="yes">Yes — included</option>
                      <option value="no">No — extra cost</option>
                    </select>
                  </Field>
                  <Field label="Cost / adult">
                    <input className="c-input" type="number" step="0.01" value={form.transfer_cost_adult} onChange={(e) => set('transfer_cost_adult', e.target.value)} />
                  </Field>
                  <Field label="Cost / child">
                    <input className="c-input" type="number" step="0.01" value={form.transfer_cost_child} onChange={(e) => set('transfer_cost_child', e.target.value)} />
                  </Field>
                  <Field label="Currency">
                    {/* Blank is read as AUD where the surcharge is rendered, so
                        the placeholder must say AUD, not USD. */}
                    <input className="c-input" value={form.transfer_currency} maxLength={3} onChange={(e) => set('transfer_currency', e.target.value.toUpperCase())} placeholder="AUD" />
                  </Field>
                  <Field label="Duration">
                    <input className="c-input" value={form.transfer_duration} onChange={(e) => set('transfer_duration', e.target.value)} placeholder="e.g. 45 min" />
                  </Field>
                </div>
                <Field label="Transfer notes" style={{ marginTop: 10 }}>
                  <textarea className="c-input" rows={2} value={form.transfer_notes} onChange={(e) => set('transfer_notes', e.target.value)} style={{ resize: 'vertical' }} />
                </Field>
                <Field label="Hide these transfers on the public site" style={{ marginTop: 10 }}>
                  <textarea className="c-input" rows={2} value={form.b2c_hidden_transfers}
                    onChange={(e) => set('b2c_hidden_transfers', e.target.value)}
                    placeholder="e.g. Domestic Flight + Speedboat" style={{ resize: 'vertical' }} />
                  <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 4 }}>
                    One per line, written as it shows on the rate (the word “Transfer(s)” at the end is optional).
                    Those rates disappear from the public site; the console still shows them.
                  </div>
                </Field>
              </ManageGroup>

              {/* ── Marketing / Offer ── */}
              <ManageGroup title="Marketing / Offer">
                <Field label="Promotion name">
                  <input className="c-input" value={form.promotion_name} onChange={(e) => set('promotion_name', e.target.value)} placeholder="e.g. Gili Summer Adventures 2026" />
                </Field>
                <Field label="Offers (one per line)" style={{ marginTop: 10 }}>
                  <textarea className="c-input" rows={3} value={form.offers} onChange={(e) => set('offers', e.target.value)} style={{ resize: 'vertical' }} placeholder={'Free breakfast for two\nComplimentary airport transfer\n50% off spa treatments'} />
                </Field>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
                  <Field label="Stay from">
                    <input className="c-input" type="date" value={form.stay_from} onChange={(e) => set('stay_from', e.target.value)} />
                  </Field>
                  <Field label="Stay until">
                    <input className="c-input" type="date" value={form.stay_until} onChange={(e) => set('stay_until', e.target.value)} />
                  </Field>
                  <Field label="Advertise stay until">
                    <input className="c-input" type="date" value={form.advertise_stay_until} onChange={(e) => set('advertise_stay_until', e.target.value)} />
                  </Field>
                  <Field label="Book by">
                    <input className="c-input" type="date" value={form.book_by} onChange={(e) => set('book_by', e.target.value)} />
                  </Field>
                </div>
                <p style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', margin: '6px 0 0' }}>
                  Advertise stay until: window used to calculate the advertised &ldquo;from&rdquo; price (can be earlier than stay until).
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
                  <Field label="Min nights">
                    <input className="c-input" type="number" min={0} value={form.min_nights} onChange={(e) => set('min_nights', e.target.value)} placeholder="e.g. 3" />
                  </Field>
                  <Field label="Package nights">
                    <input className="c-input" type="number" min={0} value={form.package_nights} onChange={(e) => set('package_nights', e.target.value)} placeholder="e.g. 7" />
                  </Field>
                </div>
                <Field label="Terms & conditions" style={{ marginTop: 10 }}>
                  <textarea className="c-input" rows={3} value={form.terms_conditions} onChange={(e) => set('terms_conditions', e.target.value)} style={{ resize: 'vertical' }} />
                </Field>

                {/* Competitor comparison repeater (featured-product display) */}
                <div style={{ marginTop: 12 }}>
                  <label className="c-label">Competitor comparison</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {form.competitor_comparison.map((row, i) => (
                      <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 90px 120px 1.4fr 140px auto', gap: 8, alignItems: 'center' }}>
                        <input
                          className="c-input" value={row.name} placeholder="Competitor name"
                          onChange={(e) => setCompetitor(i, { name: e.target.value })}
                        />
                        <input
                          className="c-input" type="number" step="0.01" value={row.rate} placeholder="Rate"
                          onChange={(e) => setCompetitor(i, { rate: e.target.value })}
                        />
                        <input
                          className="c-input" value={row.currency} maxLength={3} placeholder="AUD"
                          onChange={(e) => setCompetitor(i, { currency: e.target.value.toUpperCase() })}
                        />
                        <select
                          className="c-input" value={row.transferIncluded}
                          title="Does their rate include transfers? Leave unknown if unsure."
                          onChange={(e) => setCompetitor(i, { transferIncluded: e.target.value as '' | 'yes' | 'no' })}
                        >
                          <option value="">Transfer ?</option>
                          <option value="yes">Incl. transfer</option>
                          <option value="no">Excl. transfer</option>
                        </select>
                        <input
                          className="c-input" value={row.inclusions}
                          placeholder="Inclusions e.g. Breakfast only, no transfers"
                          title="Shown beside their price. This is what makes the comparison fair — their number is lower because it includes less."
                          onChange={(e) => setCompetitor(i, { inclusions: e.target.value })}
                        />
                        <input
                          className="c-input" type="date" value={row.checkedAt}
                          title="When you checked this price. Rows without a recent date are hidden on the public card — quoting a stale competitor price is comparative advertising."
                          onChange={(e) => setCompetitor(i, { checkedAt: e.target.value })}
                        />
                        <button
                          type="button" className="c-btn" title="Remove row"
                          onClick={() => removeCompetitor(i)}
                          style={{ padding: '6px 10px' }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button type="button" className="c-btn" onClick={addCompetitor} style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Plus size={13} /> Add competitor
                  </button>
                </div>
              </ManageGroup>

              {/* ── Editorial (high-value overrides; full media on /console/hotels/editorial) ── */}
              <ManageGroup title="Editorial">
                {edLoading && <div style={{ fontSize: 12.5, color: 'var(--c-fg-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Loader2 size={12} className="animate-spin" /> Loading editorial…</div>}
                {!edLoading && (
                  <>
                    <Field label="Title override">
                      <input className="c-input" value={edForm.title_override} onChange={(e) => setEd('title_override', e.target.value)} placeholder="Display name override" />
                    </Field>
                    <Field label="Short description (top of the hotel page)" style={{ marginTop: 10 }}>
                      <input className="c-input" value={edForm.subtitle} onChange={(e) => setEd('subtitle', e.target.value)} />
                    </Field>
                    <Field label="Highlight text" style={{ marginTop: 10 }}>
                      <textarea className="c-input" rows={2} value={edForm.highlight_text} onChange={(e) => setEd('highlight_text', e.target.value)} style={{ resize: 'vertical' }} />
                    </Field>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
                      <Field label="Featured badge">
                        <input className="c-input" value={edForm.featured_badge} onChange={(e) => setEd('featured_badge', e.target.value)} placeholder="e.g. Editor's Pick" />
                      </Field>
                      <Field label="Feature priority">
                        <input className="c-input" type="number" value={edForm.feature_priority} onChange={(e) => setEd('feature_priority', e.target.value)} placeholder="Higher = more prominent" />
                      </Field>
                    </div>
                    <div style={{ display: 'flex', gap: 18, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <label style={checkLabelStyle}>
                        <input type="checkbox" checked={edForm.is_featured} onChange={(e) => setEd('is_featured', e.target.checked)} /> Featured
                      </label>
                      <a href="/console/hotels/editorial" target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: 'var(--c-accent)', fontWeight: 600 }}>Open full editorial →</a>
                    </div>
                    {edErr && <div style={{ fontSize: 12.5, color: 'var(--c-danger)', marginTop: 8 }}>Error: {edErr}</div>}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
                      <button type="button" className="c-btn" onClick={() => void saveEditorial()} disabled={edSaving || !edDirty} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        {edSaving ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                        Save editorial
                      </button>
                      {!edDirty && edSavedAt && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--c-success)' }}><CheckCircle2 size={12} /> Saved</span>}
                      {edDirty && <span style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>Unsaved editorial changes</span>}
                    </div>
                  </>
                )}
              </ManageGroup>

              {/* ── Collections (membership toggles; lazy on expand) ── */}
              <ManageGroup title="Collections">
                {!colExpanded ? (
                  <button type="button" className="c-btn" onClick={() => setColExpanded(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Plus size={13} /> Manage collection membership
                  </button>
                ) : (
                  <>
                    {colLoading && <div style={{ fontSize: 12.5, color: 'var(--c-fg-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Loader2 size={12} className="animate-spin" /> Loading collections…</div>}
                    {colErr && <div style={{ fontSize: 12.5, color: 'var(--c-danger)', marginBottom: 8 }}>Error: {colErr}</div>}
                    {!colLoading && collections.length === 0 && !colErr && (
                      <div style={{ fontSize: 12.5, color: 'var(--c-fg-muted)' }}>No collections found.</div>
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {collections.map((c) => {
                        const checked = colMembership[c.id] === true;
                        const busy = colSaving[c.id] === true;
                        const resolved = colMembership[c.id] !== undefined;
                        return (
                          <label key={c.id} style={{ ...checkLabelStyle, opacity: resolved ? 1 : 0.6 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={busy || !resolved}
                              onChange={(e) => void toggleCollection(c, e.target.checked)}
                            />
                            {c.title || c.slug}
                            {busy && <Loader2 size={11} className="animate-spin" style={{ marginLeft: 6 }} />}
                          </label>
                        );
                      })}
                    </div>
                    <a href="/console/hotels/collections" target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 10, fontSize: 12.5, color: 'var(--c-accent)', fontWeight: 600 }}>Open collections editor →</a>
                  </>
                )}
              </ManageGroup>

            </>
          )}

          {/* Footer: errors + save */}
          {saveErr && <div style={{ fontSize: 13, color: 'var(--c-danger)' }}>Error: {saveErr}</div>}
          {/* ruleNote carries either a failure ("rule write skipped — …") or a
              confirmation of what the save actually covered (a merged property
              spans several supplier ids). Only the failure gets the warning
              treatment. */}
          {ruleNote && (
            ruleNote.startsWith('rule write skipped')
              ? <div style={{ fontSize: 12.5, color: 'var(--c-warning, #b45309)' }}><AlertTriangle size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />{ruleNote}</div>
              : <div style={{ fontSize: 12.5, color: 'var(--c-fg-muted)' }}>{ruleNote}</div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="c-btn c-btn-primary" onClick={() => void save()} disabled={saving || !dirty}>
              {saving ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
              {fastTag ? 'Save & next hotel' : 'Save'}
            </button>
            {!dirty && savedAt && <span style={{ fontSize: 11.5, color: 'var(--c-success)' }}>All changes saved.</span>}
            {dirty && <span style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>You have unsaved changes.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const checkLabelStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, color: 'var(--c-fg)', cursor: 'pointer'
};

// Each section of the Manage panel is a labelled block: an uppercase header with
// a thin divider rule under it, separated from the next by generous whitespace.
// No enclosing border/box — clean sectioning (à la Luxury Escapes) so the long
// form reads as distinct groups without feeling boxy.
// Sources a consultant can compare our "from" rate against. RateHawk and
// Hummingbird are ours (we book them); Expedia and the hotel direct are
// benchmarks we can't book but need to know about — that asymmetry is the whole
// reason the comparison is worth recording by hand.
// ─── Outside rates (Amadeus etc.) ─────────────────────────────────
// Prices someone found where we cannot book through the engine: Amadeus in the
// GDS terminal (no Amadeus contract yet), Booking.com, Expedia, the hotel's own
// site. Logged against the stay the drawer's rates were priced for, with our
// own cheapest net and sell at that moment, so the gap stays a dated fact.
// Report: /console/hotels/rate-checks. Records only; it never changes pricing.
const OUTSIDE_SOURCES: Array<{ key: string; label: string }> = [
  { key: 'amadeus',      label: 'Amadeus' },
  { key: 'booking_com',  label: 'Booking.com' },
  { key: 'expedia',      label: 'Expedia' },
  { key: 'hotel_direct', label: 'Hotel direct' },
  { key: 'luxury_escapes', label: 'Luxury Escapes' },
  { key: 'other',        label: 'Other' },
];
const outsidePlanLabel = (pl: string) => MEAL_PLAN_CHOICES.find((c) => c.value === pl)?.label || pl;
const OUTSIDE_CURRENCIES = ['AUD', 'USD', 'EUR', 'GBP', 'NZD', 'SGD', 'AED', 'JPY'];

type OutsideRate = {
  id: number;
  logged_at: string;
  logged_by: string | null;
  source: string;
  source_label: string;
  room_name: string | null;
  board: string | null;
  refundable: boolean | null;
  price_total: number;
  currency: string;
  price_aud: number | null;
  fx_note: string | null;
  our_sell_aud: number | null;
  our_net_aud: number | null;
  gap_aud: number | null;
  gap_pct: number | null;
  verdict: 'we_cheaper' | 'they_cheaper' | 'same' | 'no_compare';
  note: string | null;
};

const audWhole = (n: number | null | undefined) =>
  n == null ? '—' : `AUD ${Math.round(n).toLocaleString('en-AU')}`;
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Sydney' });
const stayDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function outsideVerdict(r: { verdict: string; gap_aud: number | null; gap_pct: number | null }) {
  if (r.verdict === 'no_compare' || r.gap_aud == null) return { text: 'Cannot compare', color: 'var(--c-fg-muted)' };
  if (r.verdict === 'same') return { text: 'Same price', color: 'var(--c-fg-soft)' };
  const amt = `$${Math.abs(Math.round(r.gap_aud)).toLocaleString('en-AU')} (${Math.abs(r.gap_pct ?? 0).toFixed(1)}%)`;
  return r.verdict === 'we_cheaper'
    ? { text: `We're cheaper by ${amt}`, color: 'var(--c-success, #2e7d32)' }
    : { text: `They're cheaper by ${amt}`, color: 'var(--c-danger, #c33)' };
}

function OutsideRates({ hotelId, hotelName, city, country, stay, rates }: {
  hotelId: number;
  hotelName: string;
  city: string | null;
  country: string | null;
  stay: { checkIn: string; checkOut: string; rooms: RoomGuests[] } | null;
  rates: AdminRate[];
}) {
  const [rows, setRows] = useState<OutsideRate[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({ source: 'amadeus', sourceOther: '', room: '', board: 'breakfast', refundable: '' as '' | 'yes' | 'no', price: '', currency: 'AUD', note: '' });

  // Cheapest rate per supplier, and overall, in AUD: what the drawer shows.
  const ours = useMemo(() => {
    const bySupplier = new Map<string, { supplier: string; sell: number; net: number | null; room: string; board: string; refundable: boolean | null }>();
    for (const r of rates) {
      const sell = Number(r.pricing?.aud?.totalAmount);
      if (!(sell > 0)) continue;
      const cur = bySupplier.get(r.supplier);
      if (cur && cur.sell <= sell) continue;
      const net = Number(r.pricing?.net?.aud?.totalAmount);
      bySupplier.set(r.supplier, {
        supplier: r.supplier, sell, net: net > 0 ? net : null,
        room: r.displayRoomName || r.roomGroupName || r.roomTypeName, board: r.ratePlan || 'nomeal', refundable: r.refundable,
      });
    }
    const list = [...bySupplier.values()].sort((a, b) => a.sell - b.sell);
    return { list, best: list[0] || null };
  }, [rates]);

  const load = useCallback(async () => {
    if (!stay) { setRows([]); return; }
    try {
      const qs = new URLSearchParams({ hotelId: String(hotelId), checkIn: stay.checkIn, checkOut: stay.checkOut, limit: '50' });
      const res = await fetch(`/api/admin/outside-rates?${qs}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || j.message || `HTTP ${res.status}`);
      setRows(j.data.rows || []);
      setErr(null);
    } catch (e: any) { setErr(`Could not load logged rates: ${e.message}`); }
  }, [hotelId, stay?.checkIn, stay?.checkOut]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!stay) return;
    setSaving(true); setErr(null);
    try {
      const best = ours.best;
      const res = await fetch('/api/admin/outside-rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotel_id: hotelId, hotel_name: hotelName, city, country,
          check_in: stay.checkIn, check_out: stay.checkOut,
          guests: stay.rooms.map((r) => ({ adults: r.adults, children: r.childrenAges || [] })),
          source: f.source, source_other: f.source === 'other' ? f.sourceOther.trim() : null,
          room_name: f.room.trim() || null, board: f.board || null,
          refundable: f.refundable === '' ? null : f.refundable === 'yes',
          price_total: Number(f.price), currency: f.currency, note: f.note.trim() || null,
          our_sell_aud: best?.sell ?? null, our_net_aud: best?.net ?? null,
          our_supplier: best?.supplier ?? null, our_room_name: best?.room ?? null,
          our_board: best?.board ?? null, our_refundable: best?.refundable ?? null,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || j.message || `HTTP ${res.status}`);
      setF((x) => ({ ...x, room: '', price: '', note: '', sourceOther: '' }));
      setOpen(false);
      await load();
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };

  const remove = async (id: number) => {
    if (!confirm('Delete this logged rate?')) return;
    await fetch(`/api/admin/outside-rates/${id}`, { method: 'DELETE' }).catch(() => null);
    await load();
  };

  if (!stay) {
    return (
      <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginBottom: 14 }}>
        Load rates for this hotel to compare them with Amadeus or another site.
      </div>
    );
  }

  const guests = stay.rooms.reduce((n, r) => n + r.adults, 0);
  const kids = stay.rooms.reduce((n, r) => n + (r.childrenAges?.length || 0), 0);
  const nights = Math.round((Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86400000);
  const cell: React.CSSProperties = { padding: '6px 8px', borderTop: '1px solid var(--c-line)', verticalAlign: 'top' };
  const num: React.CSSProperties = { ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
  const hasAmadeus = rows.some((r) => r.source === 'amadeus');

  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-soft)', marginBottom: 6 }}>
        Our suppliers against other sites, whole stay: {stayDay(stay.checkIn)} to {stayDay(stay.checkOut)} · {nights} night{nights === 1 ? '' : 's'} · {guests} adult{guests === 1 ? '' : 's'}{kids ? `, ${kids} child${kids === 1 ? '' : 'ren'}` : ''}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead>
            <tr style={{ color: 'var(--c-fg-muted)', fontSize: 11, textAlign: 'left' }}>
              <th style={{ padding: '4px 8px' }}>Where</th>
              <th style={{ padding: '4px 8px' }}>Cheapest room</th>
              <th style={{ padding: '4px 8px', textAlign: 'right' }}>Net</th>
              <th style={{ padding: '4px 8px', textAlign: 'right' }}>Client pays</th>
              <th style={{ padding: '4px 8px' }}>Against our cheapest</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ours.list.map((o) => (
              <tr key={o.supplier}>
                <td style={{ ...cell, fontWeight: 600, textTransform: 'capitalize' }}>{o.supplier}</td>
                <td style={cell}>{o.room} <span style={{ color: 'var(--c-fg-muted)' }}>· {outsidePlanLabel(o.board)}{o.refundable === false ? ' · non-refundable' : o.refundable ? ' · refundable' : ''}</span></td>
                <td style={num}>{audWhole(o.net)}</td>
                <td style={num}>{audWhole(o.sell)}</td>
                <td style={{ ...cell, color: 'var(--c-fg-muted)' }}>{ours.best === o ? 'Our cheapest' : ''}</td>
                <td style={cell} />
              </tr>
            ))}
            {!ours.list.length && (
              <tr><td colSpan={6} style={{ ...cell, color: 'var(--c-fg-muted)' }}>None of our suppliers has a price for this stay.</td></tr>
            )}
            {rows.map((r) => {
              const v = outsideVerdict(r);
              return (
                <tr key={r.id} style={{ background: 'var(--c-bg-soft)' }}>
                  <td style={{ ...cell, fontWeight: 600 }}>
                    {r.source_label}
                    <div style={{ fontWeight: 400, fontSize: 11, color: 'var(--c-fg-muted)' }}>
                      logged by {r.logged_by ? r.logged_by.split('@')[0] : 'unknown'}, {shortDay(r.logged_at)}
                    </div>
                  </td>
                  <td style={cell}>
                    {r.room_name || '—'} <span style={{ color: 'var(--c-fg-muted)' }}>· {r.board ? outsidePlanLabel(r.board) : 'meals not given'}{r.refundable === false ? ' · non-refundable' : r.refundable ? ' · refundable' : ''}</span>
                    {r.note && <div style={{ fontSize: 11, color: 'var(--c-fg-soft)', whiteSpace: 'pre-line' }}>{r.note}</div>}
                  </td>
                  <td style={{ ...num, color: 'var(--c-fg-muted)' }} title="Their net is not known">—</td>
                  <td style={num} title={r.fx_note || undefined}>
                    {audWhole(r.price_aud)}
                    {r.currency !== 'AUD' && (
                      <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{r.currency} {Math.round(r.price_total).toLocaleString('en-AU')}</div>
                    )}
                  </td>
                  <td style={{ ...cell, color: v.color, fontWeight: 600 }}>
                    {v.text}
                    <div style={{ fontWeight: 400, fontSize: 11, color: 'var(--c-fg-muted)' }}>
                      ours was {audWhole(r.our_sell_aud)} when logged
                    </div>
                  </td>
                  <td style={cell}>
                    <button className="c-btn" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => void remove(r.id)} title="Delete this logged rate">✕</button>
                  </td>
                </tr>
              );
            })}
            {!hasAmadeus && (
              <tr>
                <td style={{ ...cell, fontWeight: 600 }}>Amadeus</td>
                <td colSpan={5} style={{ ...cell, color: 'var(--c-fg-muted)' }}>Not checked for these dates yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {!open ? (
        <button className="c-btn" style={{ marginTop: 8 }} onClick={() => setOpen(true)}><Plus size={13} /> Log a rate</button>
      ) : (
        <div style={{ marginTop: 10, padding: 12, border: '1px solid var(--c-line)', borderRadius: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <Field label="Where you saw it">
              <select className="c-input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
                {OUTSIDE_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
            {f.source === 'other' && (
              <Field label="Which site?">
                <input className="c-input" value={f.sourceOther} onChange={(e) => setF({ ...f, sourceOther: e.target.value })} placeholder="e.g. Agoda" />
              </Field>
            )}
            <Field label="Room">
              <input className="c-input" value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} placeholder="e.g. Water Villa" />
            </Field>
            <Field label="Meals">
              <select className="c-input" value={f.board} onChange={(e) => setF({ ...f, board: e.target.value })}>
                {MEAL_PLAN_CHOICES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </Field>
            <Field label="Refundable?">
              <select className="c-input" value={f.refundable} onChange={(e) => setF({ ...f, refundable: e.target.value as '' | 'yes' | 'no' })}>
                <option value="">Not sure</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
            <Field label="Total for the stay">
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="c-input" type="number" min="0" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="e.g. 4100" style={{ flex: 1, minWidth: 0 }} />
                <select className="c-input" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} style={{ width: 78 }}>
                  {OUTSIDE_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {f.currency !== 'AUD' && f.currency !== 'USD' && (
                <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>
                  We may not hold a {f.currency} exchange rate. If not, it is saved without an AUD figure and cannot be compared.
                </div>
              )}
            </Field>
          </div>
          <Field label="Note (optional)" style={{ marginTop: 10 }}>
            <textarea className="c-input" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. includes seaplane, 2 nights free" style={{ resize: 'vertical', fontFamily: 'inherit' }} />
          </Field>
          <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 8 }}>
            {ours.best
              ? <>Saved with our cheapest right now: {ours.best.supplier}, {ours.best.room}, net {audWhole(ours.best.net)}, client pays {audWhole(ours.best.sell)}.</>
              : <>We have no price of our own for this stay, so it is saved without one.</>}
            {' '}Prices in another currency are turned into AUD with our exchange rate, buffer included.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button
              className="c-btn c-btn-primary"
              onClick={() => void save()}
              disabled={saving || !(Number(f.price) > 0) || (f.source === 'other' && !f.sourceOther.trim())}
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Save rate
            </button>
            <button className="c-btn" onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
          </div>
        </div>
      )}
      {err && <div style={{ fontSize: 11.5, color: 'var(--c-danger, #c33)', marginTop: 8 }}>{err}</div>}
      <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 6 }}>
        All checks: <a href="/console/hotels/rate-checks" style={{ color: 'inherit', textDecoration: 'underline' }}>Rate checks</a>. Records only; it does not change pricing.
      </div>
    </div>
  );
}

const RATE_SOURCES: Array<{ key: string; label: string }> = [
  { key: 'ratehawk',     label: 'RateHawk' },
  { key: 'expedia',      label: 'Expedia' },
  { key: 'hotel_direct', label: 'Hotel direct' },
  { key: 'hummingbird',  label: 'Hummingbird' },
  // Signature is a benchmark, like Expedia: we can see their rate but cannot
  // book it here, so it is worth recording when theirs is the better one.
  { key: 'signature',    label: 'Signature' },
  // Strong in the Maldives on their contracted properties (Tina, 11 Dec 2026).
  { key: 'luxury_escapes', label: 'Luxury Escapes' },
];
// The API's better_sources only takes the sellers we integrate with (a DB
// check). The others go as named outside sellers; ticking Signature used to
// fail with "unknown source(s)".
const INTEGRATED_SOURCES = new Set(['ratehawk', 'expedia', 'hotel_direct', 'hummingbird']);

type RateObservation = {
  id: number;
  hotel_id: number | string;
  better_sources: string[];
  /** Sellers we do not integrate with, named by whoever saw the rate. */
  other_sources?: string[] | null;
  note: string | null;
  observed_by: string | null;
  observed_at: string;
};

/**
 * Manual rate-comparison log for one hotel. Own endpoint, own state — it never
 * touches the control PUT, so nothing here can break saving the rest of the
 * drawer.
 *
 * Append-only on purpose: each row is what someone saw on a given day, not a
 * setting. Rates move, so the date is part of the fact — hence "checked 15 Jul",
 * never a bare "Expedia is cheaper". Records only; drives no pricing today.
 */
function RateComparisonLog({ hotelId, userEmail }: { hotelId: number; userEmail: string }) {
  const [rows, setRows] = useState<RateObservation[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  // Free-typed sellers: Klook, Agoda, a consortium rate. The interesting answer
  // is often none of our four, and those were ending up buried in the note
  // where nothing could count them.
  const [otherOn, setOtherOn] = useState(false);
  const [otherName, setOtherName] = useState('');
  const [knownOthers, setKnownOthers] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const res = await fetch(`/api/admin/rate-observations?hotelId=${hotelId}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setRows(Array.isArray(data) ? data : []);
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, [hotelId]);

  useEffect(() => { load(); }, [load]);

  // Names anyone has used before, so the same seller is not recorded as
  // "Klook", "klook" and "KLOOK " and counted three times.
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/admin/rate-observations/providers', { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        if (Array.isArray(j)) setKnownOthers(j.map((p: any) => String(p.name)).filter(Boolean));
      } catch { /* suggestions are a convenience, never a blocker */ }
    })();
  }, []);

  const save = async () => {
    setSaving(true); setErr(null);
    try {
      const res = await fetch('/api/admin/rate-observations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotel_id: hotelId,
          better_sources: sources.filter((k) => INTEGRATED_SOURCES.has(k)),
          other_sources: [
            ...sources.filter((k) => !INTEGRATED_SOURCES.has(k)).map((k) => RATE_SOURCES.find((x) => x.key === k)?.label || k),
            ...(otherOn && otherName.trim() ? [otherName.trim()] : []),
          ],
          note: note.trim() || null,
          observed_by: userEmail || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setSources([]); setNote(''); setOtherOn(false); setOtherName('');
      await load();
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };

  const remove = async (id: number) => {
    try {
      await fetch(`/api/admin/rate-observations?id=${id}`, { method: 'DELETE' });
      await load();
    } catch { /* leave the row; a failed delete is not worth breaking the drawer */ }
  };

  const label = (k: string) => RATE_SOURCES.find(s => s.key === k)?.label || k;
  const when = (iso: string) =>
    new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-soft)', marginBottom: 6 }}>
        Which “from” rate was better? Tick one or more.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
        {RATE_SOURCES.map((s) => (
          <label key={s.key} style={checkLabelStyle}>
            <input
              type="checkbox"
              checked={sources.includes(s.key)}
              onChange={(e) => setSources(
                e.target.checked
                  ? Array.from(new Set([...sources, s.key]))
                  : sources.filter(k => k !== s.key)
              )}
            />
            {s.label}
          </label>
        ))}
        <label style={checkLabelStyle}>
          <input type="checkbox" checked={otherOn} onChange={(e) => setOtherOn(e.target.checked)} />
          Other
        </label>
        {otherOn && (
          <>
            <input
              className="c-input"
              list="fc-known-sellers"
              value={otherName}
              onChange={(e) => setOtherName(e.target.value)}
              placeholder="Which one? e.g. Klook"
              title="The seller that was cheaper. Kept as a name so we can count it later — pick from the list when it is one we have seen before."
              style={{ width: 190, fontSize: 12.5 }}
            />
            <datalist id="fc-known-sellers">
              {knownOthers.map((n) => <option key={n} value={n} />)}
            </datalist>
          </>
        )}
      </div>
      <Field label="Note (optional)" style={{ marginTop: 10 }}>
        {/* A comparison is rarely one sentence: which room, which dates, what
            their rate included. A single line meant all of that ran together or
            got left out. Enter adds a line; the button saves. */}
        <textarea
          className="c-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={4}
          placeholder={'e.g. Klook cheapest on every date checked\nDeluxe King, 12-15 Nov, AUD 210/nt vs our 246\nTheirs is room only, ours includes breakfast'}
          style={{ resize: 'vertical', minHeight: 72, lineHeight: 1.5, fontFamily: 'inherit' }}
        />
      </Field>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
        <button
          className="c-btn"
          onClick={save}
          disabled={saving || (!sources.length && !note.trim() && !(otherOn && otherName.trim()))}
        >
          {saving ? 'Saving…' : 'Log comparison'}
        </button>
        <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
          Dated and attributed to you. Recorded for reference — it does not change pricing.
        </span>
      </div>
      {err && <div style={{ fontSize: 11.5, color: 'var(--c-danger, #c33)', marginTop: 8 }}>{err}</div>}

      <div style={{ marginTop: 14 }}>
        {loading && !rows.length ? (
          <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>Loading…</div>
        ) : !rows.length ? (
          <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>No comparisons logged yet.</div>
        ) : (
          rows.map((r) => (
            <div key={r.id} style={{
              display: 'flex', alignItems: 'baseline', gap: 8, padding: '6px 0',
              borderTop: '1px solid var(--c-line)', fontSize: 12.5, flexWrap: 'wrap'
            }}>
              <span style={{ fontWeight: 600 }}>
                {[...r.better_sources.map(label), ...(r.other_sources || [])].join(' + ') || '—'}
              </span>
              {r.note && (
                <span style={{ color: 'var(--c-fg-soft)', whiteSpace: 'pre-line' }}>{r.note}</span>
              )}
              <span style={{ marginLeft: 'auto', color: 'var(--c-fg-muted)', fontSize: 11, whiteSpace: 'nowrap' }}>
                {when(r.observed_at)}{r.observed_by ? ` · ${r.observed_by.split('@')[0]}` : ''}
              </span>
              <button
                className="c-btn"
                style={{ padding: '1px 6px', fontSize: 10 }}
                onClick={() => remove(r.id)}
                title="Delete this entry"
              >
                ✕
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function ManageGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-fg-muted)', marginBottom: 14, paddingBottom: 8, borderBottom: '1px solid var(--c-line)' }}>{title}</div>
      {children}
    </div>
  );
}

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={style}>
      <label className="c-label">{label}</label>
      {children}
    </div>
  );
}

// At-a-glance state pill on a result card: surfaces a non-active network
// status and/or a "RateHawk off" flag so Tina sees managed hotels without
// opening the drawer.
function ControlBadge({ control }: { control: HotelControl }) {
  const s = control.network_status;
  const labels: Array<{ text: string; color: string; title?: string; blocked?: boolean }> = [];
  // Our quality tier — surfaced even on otherwise-active hotels. Driven off
  // TIER_LABELS so adding a tier does not mean remembering to badge it: 3★+ and
  // 4★+ were invisible in the list until this stopped naming tiers one by one.
  if (control.luxury_tier && TIER_LABELS[control.luxury_tier]) {
    labels.push({
      text: TIER_LABELS[control.luxury_tier],
      color: '#9a6a00',
      title: 'Our quality tier, not an official star classification',
    });
  }
  if (s === 'paused')  labels.push({ text: 'Paused',  color: '#b45309' });
  if (s === 'hidden')  labels.push({ text: 'Hidden',  color: '#6b7280' });
  if (s === 'deleted') labels.push({ text: 'Deleted', color: '#b91c1c' });
  // One "No <Supplier>" badge per blocked supplier (generalizes "No RateHawk").
  // The internal note (the "why we blocked it" reason) rides along as a tooltip
  // so a consultant can see the rationale on hover without opening Manage.
  const blockReason = (control.internal_notes || '').trim();
  for (const key of blockedSuppliersOf(control)) {
    const known = BLOCKABLE_SUPPLIERS.find(b => b.key === key);
    const name = known ? known.label : (key.charAt(0).toUpperCase() + key.slice(1));
    // A blocked supplier is a WARNING, not a brand tag — render it red with a
    // ⊘ icon so a consultant instantly sees "this supplier is switched off here"
    // instead of a subtle purple chip that reads like a normal supplier badge.
    labels.push({
      text: `${name} blocked`,
      color: '#b91c1c',
      blocked: true,
      title: blockReason ? `Blocked — ${blockReason}` : `${name} is blocked for this hotel (won't be sold)`,
    });
  }
  if (labels.length === 0) return null;
  return (
    <>
      {labels.map((l) => (
        <span key={l.text} title={l.title} style={{
          display: 'inline-flex', alignItems: 'center', gap: 3,
          fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase',
          color: l.color,
          // Blocked = solid-ish red fill so it stands out from the soft brand chips.
          border: `1px solid ${l.color}${l.blocked ? '66' : '33'}`,
          background: `${l.color}${l.blocked ? '1f' : '11'}`,
          padding: '2px 8px', borderRadius: 999, cursor: l.title ? 'help' : undefined
        }}>{l.blocked && <Ban size={11} />}{l.text}</span>
      ))}
    </>
  );
}

function MultiSupplierCard({ h, control, onOpen, onPrefetch, onCancelPrefetch, showUnavailable }: { h: HotelHit; control?: HotelControl; onOpen: (supplier: string | null) => void; onPrefetch?: () => void; onCancelPrefetch?: () => void; showUnavailable: boolean }) {
  // Use the per-supplier quotes when present; otherwise synthesise a single
  // quote from the legacy priced fields so single-supplier hotels render in
  // the same card (one unified layout for the whole list).
  const quotes: Quote[] = (h.priced?.quotes && h.priced.quotes.length > 0)
    ? h.priced.quotes
    : (h.priced?.available ? [{
        supplier: h.priced.supplier || null, available: true,
        sellNightly: h.priced.sellNightly, sellTotal: h.priced.sellTotal,
        sellNightlyAud: h.priced.sellNightlyAud, sellTotalAud: h.priced.sellTotalAud, atHotelAud: h.priced.atHotelAud, fxRate: h.priced.fxRate,
        // Without these a single-supplier hotel — most of the list — lost the
        // AUD net and the marker saying the AUD is the supplier's own, so the
        // card printed USD under an AUD headline.
        netNightlyAud: h.priced.netNightlyAud, netTotalAud: h.priced.netTotalAud,
        audSource: h.priced.audSource,
        netNightly: h.priced.netNightly, netTotal: h.priced.netTotal, markupPct: h.priced.markupPct,
        cardPct: h.priced.cardPct,
        currency: h.priced.currency, ratePlan: h.priced.ratePlan,
        refundable: h.priced.refundable, breakfastIncluded: h.priced.breakfastIncluded,
        cancellationDeadlineUtc: h.priced.cancellationDeadlineUtc,
        supplierCancellationDeadlineUtc: h.priced.supplierCancellationDeadlineUtc,
        cancellationWindowClosed: h.priced.cancellationWindowClosed,
        cancellationBufferDays: h.priced.cancellationBufferDays,
        ratesCount: h.priced.ratesCount,
        transferLabel: h.priced.transferLabel ?? null,
      }] : []);
  // The result-card headline is a "From" price, so it must be the cheapest
  // available sell quote. Recommendation scoring stays in the detail room table.
  const best = quotes
    .filter(q => q.available)
    .sort((a, b) => cardTotal(a) - cardTotal(b))[0];
  // Maldives: lead with the package TOTAL, not per-night (per-night is still in
  // the "Why this price?" breakdown). Transfer/meal make nightly misleading there.
  const isMaldives = /maldives/i.test(h.country || '');

  // The card is a plain container, not a <button>: it holds its own buttons
  // ("Why this price?" and its close), and a button inside a button is invalid
  // and unreachable by keyboard. The hotel name is the real button for keyboard
  // and screen-reader users; the container click stays so a mouse user can hit
  // anywhere on the card, as before.
  return (
    <article
      onClick={() => onOpen(null)}
      onMouseEnter={onPrefetch}
      onMouseLeave={onCancelPrefetch}
      className="c-card"
      style={{
        display: 'grid', gridTemplateColumns: '150px 1fr auto', gap: 16, alignItems: 'stretch',
        padding: 12, width: '100%', textAlign: 'left', cursor: 'pointer',
        background: 'var(--c-bg)', border: '1px solid var(--c-line)',
        opacity: best ? 1 : 0.6,
        position: 'relative', overflow: 'visible'
      }}
    >
      {/* Image */}
      <div style={{ width: 150, height: 104, borderRadius: 8, overflow: 'hidden', background: 'var(--c-bg-soft)', backgroundImage: resolveImg(h.image, '240x240') ? `url(${viaResizer(resolveImg(h.image, '240x240'), 400)})` : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }} />

      {/* Hotel info */}
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpen(null); }}
          style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, textAlign: 'left', padding: 0, border: 0, background: 'none', color: 'var(--c-fg)', fontFamily: 'inherit', cursor: 'pointer', alignSelf: 'flex-start' }}
        >{h.name}</button>
        <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MapPin size={12} /> {[h.city, h.country].filter(Boolean).join(', ')}
          </span>
          {!!h.starRating && (
            // Floor, never round. This used to round, so a 4.5 showed as five
            // filled stars — indistinguishable from a genuine five, and exactly
            // the "everything looks 5 star" complaint that prompted the
            // override. Four stars plus a visible ½ is honest at this size; a
            // half-star glyph is too fussy in a dense list.
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              {Array.from({ length: Math.floor(h.starRating) }).map((_, i) => (
                <Star key={i} size={11} fill="var(--c-accent)" style={{ color: 'var(--c-accent)' }} />
              ))}
              {h.starRating % 1 >= 0.5 && (
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--c-accent)', marginLeft: 1 }}>½</span>
              )}
            </span>
          )}
        </div>
        {/* Supplier-count chip + best-rate badges (per-supplier breakdown is in the drawer) */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 'auto' }}>
          {(controlFlagged(control) || !!control?.luxury_tier) && <ControlBadge control={control!} />}
          {/* One chip per supplier this property exists under (h.sources), shown
              always — RateHawk-only → "RateHawk", HB-only → "Hummingbird", both →
              both chips. Console is cug, so supplier disclosure is allowed here. */}
          {Array.isArray(h.sources) && h.sources.map((s) => {
            const meta = BLOCKABLE_SUPPLIERS.find(b => b.key === String(s).toLowerCase());
            const label = meta?.label || String(s);
            const color = meta?.color || 'var(--c-fg-soft)';
            return (
              <span key={s} style={{ fontSize: 11, fontWeight: 600, color, background: 'var(--c-bg-soft)', border: `1px solid ${color}33`, borderRadius: 999, padding: '2px 9px' }}>
                {label}
              </span>
            );
          })}
          {best?.roomTypeName && <span style={{ fontSize: 11.5, color: 'var(--c-fg)' }}>{best.roomTypeName}</span>}
          {/* Offer badge — the card "from" price already reflects this promo (nett). */}
          {best?.offers?.[0]?.name && (
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-success)' }}>
              ★ {best.offers[0].name}{best.offers[0].code ? ` · ${best.offers[0].code}` : ''}
            </span>
          )}
          {/* Deal on another room (or supplier) than the "From" price — with its own price. */}
          {(() => {
            const deal = h.priced?.bestOffer;
            const name = deal?.offers?.[0]?.name;
            if (!deal || !name || deal.rateKey === best?.rateKey) return null;
            const aud = deal.pricing?.aud?.nightlyAmount;
            const nightly = aud ?? deal.pricing?.sell?.nightlyAmount;
            return (
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-success)' }}>
                ★ {name}{deal.roomTypeName ? `: ${deal.roomTypeName}` : ''}
                {nightly != null ? ` from ${fmtMoney(nightly)} ${aud != null ? 'AUD' : (deal.pricing?.sell?.currency || 'USD')}/nt` : ''}
              </span>
            );
          })()}
          {best && (() => {
            const c = cancellationCopy(best);
            const tone = c.state === 'refundable' ? 'var(--c-success)'
              : c.state === 'unknown' ? 'var(--c-fg-soft)' : 'var(--c-danger)';
            return <span style={{ fontSize: 11.5, color: tone }} title={[c.headline, c.note].filter(Boolean).join(' · ')}>{c.short}</span>;
          })()}
          {best?.breakfastIncluded && <span style={{ fontSize: 11.5, color: 'var(--c-success)' }}>· Breakfast</span>}
          {/* Transfer-bundled note — the card "from" price already includes this transfer. */}
          {best?.transferLabel && <span style={{ fontSize: 11.5, color: 'var(--c-success)' }}>· incl. {best.transferLabel}</span>}
          {/* On-request: this property must confirm before booking — flag it on
              the card so it's obvious before opening the detail. */}
          {h.priced?.onRequest && (
            <span
              title="Supplier must confirm this rate before booking — it is NOT instant and must not be charged until confirmed."
              style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase', color: '#92600a', background: 'rgba(245,177,66,0.18)', border: '1px solid rgba(245,177,66,0.5)', borderRadius: 999, padding: '1px 7px', cursor: 'help' }}
            ><AlertTriangle size={10} /> On request</span>
          )}
        </div>
        {/* Why a supplier is blocked — the consultant's note, shown inline so the
            rationale (e.g. "RateHawk excludes Harbour meals; book via Expedia")
            is visible at a glance, not only on hover or inside Manage. */}
        {blockedSuppliersOf(control).length > 0 && (control?.internal_notes || '').trim() && (
          <div style={{ fontSize: 11.5, color: '#b45309', display: 'flex', gap: 4, alignItems: 'flex-start', maxWidth: 520 }}>
            <span aria-hidden>⚠</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(control!.internal_notes || '').trim()}</span>
          </div>
        )}
      </div>

      {/* Headline price — cheapest/recommended across suppliers */}
      <div style={{ textAlign: 'right', minWidth: 168, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2 }}>
        {!best ? (
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>No rates for these dates</span>
        ) : best.sellNightly == null ? (
          <span style={{ fontSize: 13, color: 'var(--c-fg-soft)', fontStyle: 'italic' }}>Price on request</span>
        ) : (
          <>
            {/* Client price leads, net and markup under it (Tina, Nov 2026:
                "13,078 AUD (net 11,761.09 + 11.2%)"). The whole card opens
                the hotel; the full breakdown lives in the drawer. Shown in the
                currency the supplier invoices: RateHawk bills us in AUD, so
                its USD is a conversion we asked for and is not printed. */}
            {(() => {
              const audIsReal = best.audSource === 'supplier' || best.sellNightlyAud != null;
              const cur = audIsReal ? 'AUD' : (best.currency || 'USD');
              const netUnit  = audIsReal ? (best.netNightlyAud ?? best.netNightly) : best.netNightly;
              const netTotal = audIsReal ? (best.netTotalAud ?? best.netTotal) : best.netTotal;
              const sellUnit  = audIsReal ? (best.sellNightlyAud ?? best.sellNightly) : best.sellNightly;
              // With what the guest pays at the hotel, as on the rate page.
              const atHotel = audIsReal && best.sellTotalAud != null ? (best.atHotelAud ?? 0) : 0;
              const sellTotal = atHotel ? best.sellTotalAud! + atHotel : (audIsReal ? (best.sellTotalAud ?? best.sellTotal) : best.sellTotal);
              // Maldives: the package total is the meaningful figure, per-night
              // is misleading once transfers and meals are in it.
              const sell = isMaldives ? (sellTotal ?? sellUnit) : sellUnit;
              const net = isMaldives ? (netTotal ?? netUnit) : netUnit;
              return (
                <>
                  <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--c-accent)', fontFamily: 'var(--c-mono)', lineHeight: 1.15 }}>
                    {fmtMoney(sell)}<span style={{ fontSize: 11, color: 'var(--c-fg-muted)', fontFamily: 'inherit' }}> {cur}{isMaldives ? ' total' : ' / nt'}</span>
                  </div>
                  {net != null && (
                    <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)', fontFamily: 'var(--c-mono)' }}>
                      (net {fmtMoney(net)}{best.markupPct != null ? ` + ${best.markupPct}%` : ''}{best.cardPct ? ` + ${best.cardPct}% card fee` : ''})
                    </div>
                  )}
                  {!isMaldives && sellTotal != null && sellTotal !== sellUnit && (
                    <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', fontFamily: 'var(--c-mono)' }}>
                      {fmtMoney(sellTotal)} {cur} total
                    </div>
                  )}
                  {atHotel > 0 && (
                    <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
                      total incl. {fmtMoney(atHotel)} {cur} paid at the hotel
                    </div>
                  )}
                </>
              );
            })()}
          </>
        )}
      </div>
    </article>
  );
}

function HotelInfo({ content }: { content: any }) {
  const desc = typeof content.description === 'string'
    ? content.description
    : (Array.isArray(content.description) ? content.description.map((s: any) => s.paragraphs?.join('\n\n') || '').join('\n\n').trim() : null);
  const ag: any[] = Array.isArray(content.amenity_groups) ? content.amenity_groups : [];
  const topAmenities = ag.flatMap(g => Array.isArray(g.amenities) ? g.amenities : []).slice(0, 12);
  const mp = content.metapolicy_struct || {};
  const mpItems: Array<{ k: string; v: string }> = [];
  if (mp.deposit) mpItems.push({ k: 'Deposit', v: 'Required' });
  if (mp.no_show) mpItems.push({ k: 'No-show', v: 'Penalty' });
  if (mp.cot && Array.isArray(mp.cot) && mp.cot.length) mpItems.push({ k: 'Cots', v: 'Available' });
  if (mp.pets && Array.isArray(mp.pets) && mp.pets.length) mpItems.push({ k: 'Pets', v: 'Conditional' });
  if (mp.parking && Array.isArray(mp.parking) && mp.parking.length) mpItems.push({ k: 'Parking', v: 'Available' });
  if (mp.smoking_policy && Array.isArray(mp.smoking_policy) && mp.smoking_policy.length) mpItems.push({ k: 'Smoking', v: 'See policy' });
  if (mp.shuttle && Array.isArray(mp.shuttle) && mp.shuttle.length) mpItems.push({ k: 'Shuttle', v: 'Available' });

  const [descExpanded, setDescExpanded] = useState(false);
  // RateHawk descriptions occasionally contain HTML (<em>X</em>,
  // <strong>X</strong>, <br/>) mixed with markdown. ReactMarkdown
  // escapes raw HTML by default — adding rehype-raw would let it
  // through but pulls a new dep. Cheaper: rewrite the handful of
  // tags suppliers actually emit into their markdown equivalents,
  // then strip anything residual so we never render `<tag>` as
  // visible text.
  // Prefer the API's pre-cleaned markdown (single source of truth, shared with the
  // B2C site + MCP). Fall back to cleaning client-side only for older/cached responses.
  const cleanDesc = (typeof content.description_md === 'string' && content.description_md.trim())
    ? content.description_md.trim()
    : (desc
        ? desc
            .replace(/<\s*(em|i)\s*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '*$2*')
            .replace(/<\s*(strong|b)\s*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '**$2**')
            .replace(/<\s*br\s*\/?\s*>/gi, '\n')
            .replace(/<\s*p\s*>/gi, '\n\n')
            .replace(/<\s*\/\s*p\s*>/gi, '')
            .replace(/<[^>]+>/g, '')
            .replace(/[ \t]*[◘•●◦▪‣►][ \t]*/g, '\n- ')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
        : null);
  const trimmedDesc = cleanDesc && cleanDesc.length > 320 && !descExpanded ? cleanDesc.slice(0, 320) + '…' : cleanDesc;

  return (
    <div style={{ display: 'grid', gap: 14, marginBottom: 12 }}>
      {cleanDesc && (
        <div>
          <SectionLabel>About the property</SectionLabel>
          {/* RateHawk descriptions contain markdown — bold section
              headers (**Location**, **At the hotel**) and bulleted
              lists. Render as markdown not raw text. */}
          <div className="agent-md" style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--c-fg)' }}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{trimmedDesc}</ReactMarkdown>
          </div>
          {cleanDesc.length > 320 && (
            <button onClick={() => setDescExpanded(x => !x)} style={{ marginTop: 4, fontSize: 12, color: 'var(--c-accent)', background: 'none', border: 0, cursor: 'pointer', padding: 0, fontWeight: 600 }}>
              {descExpanded ? 'Show less' : 'Read more'}
            </button>
          )}
        </div>
      )}

      {(content.check_in_time || content.check_out_time || content.phone || content.email || content.address || content.hotel_chain || content.property_type) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          {content.address && (() => {
            // Address shape varies by supplier: RateHawk = string or { text },
            // Hummingbird = object { addressLine1, addressLine2, city, state,
            // zipCode, country, ... }. Always render a STRING — never the raw
            // object (that throws React error #31 and blanks the page).
            const a = content.address;
            const addr = typeof a === 'string'
              ? a
              : (a && typeof a === 'object'
                  ? (typeof a.text === 'string' && a.text
                      ? a.text
                      : [a.addressLine1, a.addressLine2, a.city, a.state, a.zipCode, a.country].filter(Boolean).join(', '))
                  : '');
            if (!addr) return null;
            return (
              <FactCell
                label="Address"
                value={
                  content.latitude && content.longitude ? (
                    <a
                      href={`https://www.google.com/maps?q=${content.latitude},${content.longitude}`}
                      target="_blank" rel="noreferrer"
                      style={{ color: 'var(--c-accent)', textDecoration: 'none', borderBottom: '1px dashed var(--c-line)' }}
                    >{addr}</a>
                  ) : addr
                }
              />
            );
          })()}
          {content.check_in_time && <FactCell label="Check-in"  value={content.check_in_time} />}
          {content.check_out_time && <FactCell label="Check-out" value={content.check_out_time} />}
          {content.phone &&        <FactCell label="Phone"      value={content.phone} />}
          {content.email &&        <FactCell label="Email"      value={content.email} />}
          {content.hotel_chain &&  <FactCell label="Chain"      value={content.hotel_chain} />}
          {content.property_type && <FactCell label="Type"      value={content.property_type} />}
          {content.front_desk_time_start && content.front_desk_time_end && (
            <FactCell label="Front desk" value={`${content.front_desk_time_start}–${content.front_desk_time_end}`} />
          )}
          {content.number_of_rooms && <FactCell label="Rooms"   value={String(content.number_of_rooms)} />}
        </div>
      )}

      {Array.isArray(content.restaurants) && content.restaurants.length > 0 && (
        <div>
          <SectionLabel>Restaurants & bars ({content.restaurants.length})</SectionLabel>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {content.restaurants.slice(0, 8).map((r: any, i: number) => (
              <span key={i} style={{ fontSize: 12, padding: '3px 9px', borderRadius: 999, background: 'var(--c-bg-soft)', border: '1px solid var(--c-line)', color: 'var(--c-fg-soft)' }}>
                {typeof r === 'string' ? r : (r.name || r.title || 'Restaurant')}
              </span>
            ))}
            {content.restaurants.length > 8 && (
              <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>+{content.restaurants.length - 8} more</span>
            )}
          </div>
        </div>
      )}

      {topAmenities.length > 0 && (
        <div>
          <SectionLabel>Top amenities</SectionLabel>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {topAmenities.map((a, i) => (
              <span key={i} style={{ fontSize: 12, padding: '3px 9px', borderRadius: 999, background: 'var(--c-bg-soft)', border: '1px solid var(--c-line)', color: 'var(--c-fg-soft)' }}>{a}</span>
            ))}
          </div>
        </div>
      )}

      {mpItems.length > 0 && (
        <div>
          <SectionLabel>Policies snapshot</SectionLabel>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {mpItems.map((m, i) => (
              <span key={i} style={{ fontSize: 12, padding: '3px 9px', borderRadius: 999, background: 'var(--c-bg)', border: '1px dashed var(--c-line)', color: 'var(--c-fg-soft)' }}>
                <strong style={{ color: 'var(--c-fg)' }}>{m.k}:</strong> {m.v}
              </span>
            ))}
          </div>
          {content.metapolicy_extra_info && (
            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--c-fg-muted)', whiteSpace: 'pre-wrap' }}>{content.metapolicy_extra_info}</div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Rates grouped by room type — RateHawk-style. Each unique
 * roomTypeName becomes a card with its image + amenities,
 * then a small table of rates inside (meals, cancellation,
 * NET, markup, sell, Choose).
 */
// ─── Discount scanner ───────────────────────────────────────────
// Scans how the cheapest Hummingbird discount varies across N monthly
// check-in windows for ONE hotel (Tina: HB discounts run deeper in low
// season, shallower from ~1 Oct). Fetches all windows IN PARALLEL via the
// same rates proxy the drawer uses, then tabulates Gross / Discount % /
// Nett / Offer and highlights the deepest discount. State is local and
// keyed by hotelId via React (the parent remounts this on hotel change by
// passing a `key`), so a new hotel starts clean.

// "13 Jul 2026" from a YYYY-MM-DD string (UTC, no date lib).
function fmtScanDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
// today + n days as YYYY-MM-DD (UTC).
function utcPlusIso(days: number): string {
  const d = new Date();
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return new Date(base + days * 86400000).toISOString().slice(0, 10);
}

type ScanRow = {
  checkIn: string;
  gross: number | null;
  discount: number | null;
  nett: number | null;
  pct: number | null;
  offerName: string | null;
  currency: string | null;
  fxRate: number | null; // USD→AUD, so the scanner can lead with AUD like the rate table
};

function DiscountScanner({
  hotelId, rooms, citizenship, defaultNights
}: {
  hotelId: number;
  rooms: RoomGuests[];
  citizenship: string;
  defaultNights: number;
}) {
  const [nights, setNights] = useState(String(defaultNights));
  const [months, setMonths] = useState(6);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [results, setResults] = useState<ScanRow[] | null>(null);

  async function scan() {
    const pkgNights = Math.max(1, Math.round(Number(nights) || defaultNights || 5));
    const n = Math.max(1, Math.min(12, months));
    setBusy(true);
    setErr(null);
    setResults(null);
    try {
      const guests = JSON.stringify(rooms.map(r => ({ adults: r.adults, children: r.childrenAges || [] })));
      // Build N monthly windows starting ~14 days out: checkIn = today + 30*i + 14.
      const windows = Array.from({ length: n }, (_, i) => {
        const checkIn = utcPlusIso(30 * i + 14);
        const checkOut = utcPlusIso(30 * i + 14 + pkgNights);
        return { checkIn, checkOut };
      });
      const rows = await Promise.all(windows.map(async (w): Promise<ScanRow> => {
        const empty: ScanRow = { checkIn: w.checkIn, gross: null, discount: null, nett: null, pct: null, offerName: null, currency: null, fxRate: null };
        try {
          const qs = new URLSearchParams({
            checkIn: w.checkIn, checkOut: w.checkOut,
            nationalityCode: citizenship, accountType: 'cug', guests
          });
          const res = await fetch(`/api/admin/search/rates/${hotelId}?${qs.toString()}`);
          const json = await res.json();
          if (!json.success) return empty;
          const hbRates: AdminRate[] = (json.data?.rates || []).filter((r: AdminRate) => r.supplier === 'hummingbird');
          if (!hbRates.length) return empty;
          // Cheapest HB rate: min of (gross - discount) when present, else sell total.
          const basisOf = (r: AdminRate) => {
            const g = r.grossTotal ?? 0;
            const d = r.discountAmount ?? 0;
            if (g > 0) return g - d;
            return r.pricing.sell?.totalAmount ?? Infinity;
          };
          const best = hbRates.reduce((a, b) => (basisOf(b) < basisOf(a) ? b : a));
          const gross = best.grossTotal ?? null;
          const discount = best.discountAmount ?? null;
          if (gross == null || !(gross > 0) || discount == null || !(discount > 0)) {
            return { ...empty, currency: best.pricing.currency };
          }
          const nett = gross - discount;
          const pct = Math.round((discount / gross) * 100);
          return {
            checkIn: w.checkIn,
            gross, discount, nett, pct,
            offerName: best.offers?.[0]?.name ?? null,
            currency: best.pricing.currency,
            fxRate: best.pricing.aud?.fxRate ?? null,
          };
        } catch {
          return empty;
        }
      }));
      setResults(rows);
    } catch (e: any) {
      setErr(e?.message || 'Scan failed');
    } finally {
      setBusy(false);
    }
  }

  // Deepest discount % across the scanned windows — its row(s) get the accent.
  const maxPct = useMemo(
    () => (results || []).reduce((m, r) => (r.pct != null && r.pct > m ? r.pct : m), 0),
    [results]
  );

  return (
    <div className="c-card" style={{ padding: '12px 14px', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--c-fg)' }}>Discount scanner</span>
        <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
          How the cheapest Hummingbird discount moves across the year
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginTop: 10 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: 'var(--c-fg-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.04 }}>
          Package nights
          <input
            className="c-input"
            type="number"
            min={1}
            value={nights}
            onChange={(e) => setNights(e.target.value)}
            style={{ width: 90 }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: 'var(--c-fg-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.04 }}>
          Months
          <select className="c-input" value={months} onChange={(e) => setMonths(Number(e.target.value))} style={{ width: 90 }}>
            {[3, 6, 9, 12].map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <button
          className="c-btn c-btn-primary"
          onClick={() => void scan()}
          disabled={busy}
          style={{ padding: '7px 16px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          {busy ? 'Scanning…' : 'Scan discounts'}
        </button>
      </div>

      {err && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--c-danger)' }}>{err}</div>}

      {results && results.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, marginTop: 12 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--c-fg-muted)' }}>
              <th style={thStyle}>Check-in</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Gross</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Discount %</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Nett</th>
              <th style={thStyle}>Offer</th>
            </tr>
          </thead>
          <tbody>
            {results.map((row, i) => {
              const hasRate = row.pct != null;
              const isBest = hasRate && maxPct > 0 && row.pct === maxPct;
              const accent = isBest ? 'var(--c-accent)' : 'var(--c-fg)';
              // AUD primary (converted via the rate's fxRate) with the supplier
              // USD small beneath — matches the rate table. Falls back to USD
              // only when no fxRate is available.
              const money = (v: number | null) => {
                if (v == null) return <>—</>;
                if (row.fxRate) return (
                  <>
                    {fmtMoney(v * row.fxRate)} AUD
                    <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)' }}>{fmtMoney(v)} {row.currency}</div>
                  </>
                );
                return <>{fmtMoney(v)} {row.currency}</>;
              };
              return (
                <tr key={i} style={{ borderTop: '1px solid var(--c-line-soft)', background: isBest ? 'rgba(155,123,51,0.06)' : undefined }}>
                  <td style={{ ...tdStyle, fontFamily: 'var(--c-mono)' }}>{fmtScanDate(row.checkIn)}</td>
                  {hasRate ? (
                    <>
                      <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--c-mono)' }}>
                        {money(row.gross)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--c-mono)', fontWeight: isBest ? 700 : 500, color: accent }}>
                        {row.pct}%
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--c-mono)' }}>
                        {money(row.nett)}
                      </td>
                      <td style={{ ...tdStyle, color: 'var(--c-fg-soft)' }}>{row.offerName || '—'}</td>
                    </>
                  ) : (
                    <td colSpan={4} style={{ ...tdStyle, color: 'var(--c-fg-muted)', fontStyle: 'italic' }}>no HB rate</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Meal × transfer matrix (B2B) ─────────────────────────────────────────────
// The consolidation rules now live in the booking-engine API
// (services/presentRates); the console renders that block via
// adminMatrixFromPresentation below. These two helpers remain for the per-row
// Enhanced filter and cheapest-recommend ordering.
function admIsEnhanced(r: AdminRate): boolean {
  return /enhanced/i.test(String(r.ratePlan || ''));
}
function admSellTotal(r: AdminRate): number {
  return r.pricing?.sell?.totalAmount ?? Infinity;
}
// For ordering across suppliers: Hummingbird sells in USD and RateHawk in AUD,
// so compare the AUD figure the drawer shows, not the raw supplier number.
// That figure includes a RateHawk transfer paid at the resort (Hummingbird's
// is already in its price), so it is added here too. Without it the rows were
// ordered by a number nobody sees: a 22,101 AUD row sat above a 20,031 one
// (The Nautilus, Murali 23 Dec 2026).
function admSellAud(r: AdminRate | undefined): number {
  if (!r) return Infinity;
  const aud = Number((r.pricing as any)?.aud?.totalAmount);
  // Guest pays: room + everything paid at the resort, as the price cell shows.
  return aud > 0 ? aud + (r.transferAtHotel?.aud ?? 0) + (r.taxAtHotel?.aud ?? 0) : admSellTotal(r);
}
// A supplier promo (Hummingbird) gives gross − discount = net. The same markup
// and card fee priced on the gross gives the "was" sell, so every column is
// struck through on the same basis and the saving reads the same in each.
// One place, so the net "was", the sell "was" and the "saved" line agree.
// Amounts are AUD when the rate has an fxRate, else in the rate's currency.
function promoWas(r: AdminRate): {
  cur: string; netWas: number; net: number; sellWas: number; sell: number;
  clientSaves: number; netSaves: number;
} | null {
  const gross = r.grossTotal ?? 0;
  const disc = r.discountAmount ?? 0;
  const nett = gross - disc;
  if (!(disc > 0 && gross > 0 && nett > 0)) return null;
  const ratio = gross / nett;
  const audSell = r.pricing.aud?.totalAmount;
  const audNet = r.pricing.net?.aud?.totalAmount;
  const fx = r.pricing.aud?.fxRate;
  const useAud = typeof audSell === 'number' && typeof audNet === 'number';
  const sell = useAud ? audSell! : r.pricing.sell?.totalAmount;
  const net = useAud ? audNet! : (r.pricing.net?.totalAmount ?? nett);
  if (typeof sell !== 'number') return null;
  const netSaves = useAud ? (fx ? disc * fx : (net * ratio - net)) : disc;
  return {
    cur: useAud ? 'AUD' : (r.pricing.currency || 'USD'),
    net, netWas: net * ratio,
    sell, sellWas: sell * ratio,
    clientSaves: sell * ratio - sell,
    netSaves,
  };
}
const admKey = (meal: string, transfer: string) => `${meal}|${transfer}`;
interface AdminMatrix {
  meals: string[];
  transfers: string[];
  hasTransfers: boolean;
  byCombo: Map<string, AdminRate>;
  defaultMeal: string;
  defaultTransfer: string;
  from: AdminRate;
  /** Supplier promotion behind the "Complimentary ... Upgrade" meal, if named. */
  upgradeOffer: string | null;
}

// Adapt the API's presentation block (services/presentRates) into the
// AdminMatrix shape the table renders, resolving rateKeys against the group's
// rates. Single source of truth.
function adminMatrixFromPresentation(p: any, list: AdminRate[]): AdminMatrix | null {
  if (!p || !Array.isArray(p.options) || !p.options.length) return null;
  const byKey = new Map(list.map((r) => [r.rateKey, r]));
  const byCombo = new Map<string, AdminRate>();
  for (const o of p.options) {
    const r = byKey.get(o.rateKey);
    if (r) byCombo.set(admKey(o.meal, o.transfer), r);
  }
  if (!byCombo.size) return null;
  const from = byKey.get(p.fromRateKey) || Array.from(byCombo.values())[0]!;
  const defOpt = p.options.find((o: any) => o.rateKey === p.defaultRateKey);
  return {
    meals: p.meals, transfers: p.transfers, hasTransfers: p.hasTransfers, byCombo,
    defaultMeal: defOpt?.meal ?? (p.meals[0] || ''),
    defaultTransfer: defOpt?.transfer ?? (p.transfers[0] || ''),
    from,
    upgradeOffer: p.upgradeOffer?.name || null,
  };
}

function RoomGroupedRates({
  rates, onChoose, marginTop = 0, control, rooms = [], roomMap, presentation, b2cSellBySig, b2cAudBySig, b2cReasonBySig, siteStatus = 'loading', oneSupplier = false, country,
  hotelId, hotelName, userEmail, onMarkupSaved
}: {
  rates: AdminRate[];
  onChoose: (r: AdminRate) => void;
  marginTop?: number;
  // Repricing one rate from its own row (Tina, 2026-10-15) writes a markup
  // narrowed to that room and board, so these are what the write needs.
  hotelId?: number;
  hotelName?: string;
  userEmail?: string;
  onMarkupSaved?: () => void;
  // API consolidation block (services/presentRates), looked up per room by name.
  presentation?: any;
  // Non-member cheapest sell per plan sig — drives the "All" vs "Member" tag.
  b2cSellBySig?: Map<string, number>;
  /** AUD total per room + meal plan, only for rates the public hotel page shows. */
  b2cAudBySig?: Map<string, number>;
  b2cReasonBySig?: Map<string, WebsiteReason>;
  siteStatus?: SiteStatus;
  /** The list is filtered to one supplier, so the website's rate may be off screen. */
  oneSupplier?: boolean;
  country?: string;
  // Per-hotel control row (transfer cost) + the search occupancy, so a
  // room-only rate can show the transfer surcharge a transfer-bundled
  // (Hummingbird) rate already includes. Makes the comparison apple-to-apple.
  control?: HotelControl;
  rooms?: RoomGuests[];
  // Cross-supplier canonical room lookup. Keyed by `${supplier}|${normName(roomName)}`.
  // When a rate resolves here, it groups under the canonical key so the HB +
  // RateHawk rates for the same physical room share ONE card.
  roomMap?: Map<string, { key: string; label: string }>;
}) {
  const sp = useSearchParams();
  const showRgDebug = sp.get('debug') === 'rgmatch';
  // Which rate's price is open for editing, by rateKey, plus the write state.
  const [pricingKey, setPricingKey] = useState<string | null>(null);
  // Rate rows whose Details line is open.
  const [openDetails, setOpenDetails] = useState<Set<string>>(new Set());
  const [pricingBusy, setPricingBusy] = useState(false);
  const [pricingErr, setPricingErr] = useState<string | null>(null);
  const [pricedKey, setPricedKey] = useState<string | null>(null);

  // Set a markup on ONE rate: this room, this board. The percentage comes from
  // the price she typed, worked back against the net on the same row, so the
  // figure she wants is the figure that shows.
  async function savePriceForRate(r: AdminRate, pct: number) {
    if (!hotelId) return;
    const roomName = (r.roomTypeName || '').trim();
    if (!roomName) {
      setPricingErr('This rate has no room name to price against.');
      return;
    }
    setPricingBusy(true);
    setPricingErr(null);
    try {
      const res = await fetch(`/api/pricing/markup?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(userEmail ? { 'X-Consultant-Email': userEmail } : {}),
        },
        body: JSON.stringify({
          markup_percentage: pct,
          hotel_name: hotelName || undefined,
          room_name: roomName,
          ...(r.ratePlan ? { rate_plans: [r.ratePlan] } : {}),
        }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.message || j?.error || `HTTP ${res.status}`);
      setPricingKey(null);
      setPricedKey(r.rateKey);
      onMarkupSaved?.();
    } catch (e: unknown) {
      setPricingErr(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setPricingBusy(false);
    }
  }
  // Occupancy totals for the per-rate transfer surcharge (room-only rates).
  const totalAdults   = rooms.reduce((s, r) => s + (r.adults || 0), 0);
  const totalChildren = rooms.reduce((s, r) => s + (r.childrenAges?.length || 0), 0);
  // Per-hotel transfer cost (Tina enters it in Manage → Transfer). Numeric
  // columns arrive as strings — Number() at the edge. Surcharge = the cost of
  // adding the transfer ETG/RateHawk omits, for THIS occupancy.
  const transferAdult = Number(control?.transfer_cost_adult);
  const transferChild = Number(control?.transfer_cost_child);
  const transferCurrency = control?.transfer_currency || 'AUD';
  // Suppliers blocked for THIS hotel (e.g. ['ratehawk']). Their rates still
  // appear in the console by design (so the consultant can see what they're
  // excluding), but we grey + strike them and tag "Blocked" so it's obvious
  // this rate will NOT be sold on the public site.
  const blockedSet = useMemo(() => new Set(blockedSuppliersOf(control)), [control]);
  const hasTransferCost = Number.isFinite(transferAdult) && transferAdult > 0;
  const transferSurcharge = hasTransferCost
    ? Math.round(transferAdult * totalAdults + (Number.isFinite(transferChild) ? transferChild : 0) * totalChildren)
    : null;
  // Group by the precise sub-variant name. roomGroupName is the
  // backend's resolved name from static content — for RateHawk it
  // refines "Ocean Villa" → "Ocean Villa, 1 king bed, ocean view"
  // so each view/bedding/floor combo becomes its own card. Falls
  // back to roomTypeName when no static-content match exists.
  // Group by sub-variant name, then score each rate per group so the
  // table can highlight the recommended option and surface the top-N
  // by default (Valentin, 2026-05-28). Within a group the cheapest
  // rate anchors the score pool — everything else is normalised
  // against it.
  // Compare mode kicks in once the consultant has pulled the Non-Member
  // channel in — it changes how rates are ordered (pair the twins) and how
  // many we surface when collapsed (top plan-pairs, not top rows).
  // Maldives: show package totals only in the rate rows (hide per-night). The
  // per-night figures still live in the list card's "Why this price?" breakdown.
  const isMaldives = /maldives/i.test(country || '');
  const comparing = useMemo(() => rates.some(r => r._channel === 'b2c'), [rates]);
  const groups = useMemo(() => {
    // Each bucket carries its rate list + a display label. The label is the
    // canonical room name when a rate merged via roomMap, else the room's own
    // name — so a merged card titles as the canonical room (e.g. "Villa Suite")
    // and contains BOTH the Hummingbird and RateHawk rate rows.
    const m = new Map<string, { list: AdminRate[]; label: string }>();
    for (const r of rates) {
      // Hide "Enhanced Half/Full Board" variants — they balloon the list and
      // confuse consultants; the standard boards remain.
      if (admIsEnhanced(r)) continue;
      // Try the cross-supplier canonical key first (collapses HB + RateHawk
      // rates for the same physical room into one group), else fall back to
      // the existing per-variant grouping.
      // Pairs are stored by the static room name; a live rate can carry a
      // slightly different name, so try the static match too.
      const sup = (r.supplier || '').toLowerCase();
      const lk = roomMap?.get(`${sup}|${normName(r.roomTypeName)}`)
        || (r.roomGroupName ? roomMap?.get(`${sup}|${normName(r.roomGroupName)}`) : undefined);
      const k = lk?.key || r.displayRoomName || r.roomGroupName || r.roomTypeName || r.rateKey || 'Room';
      const label = lk?.label || r.displayRoomName || r.roomGroupName || r.roomTypeName || r.rateKey || 'Room';
      if (!m.has(k)) m.set(k, { list: [], label });
      m.get(k)!.list.push(r);
    }
    return Array.from(m.entries()).map(([, { list, label: name }]) => {
      // sellBySig: for each plan, the Member + Non-Member sell totals so a row
      // can show "−$X vs non-member" inline. Built from the FULL list (both channels)
      // BEFORE the member/public check below hides the redundant rows.
      const sellBySig = new Map<string, { cug?: number; b2c?: number; cugAud?: number; b2cAud?: number }>();
      for (const r of list) {
        const sig = channelCmpKey(r);
        const cur = sellBySig.get(sig) || {};
        const ch = r._channel === 'b2c' ? 'b2c' : 'cug';
        const s = r.pricing?.sell?.totalAmount;
        if (typeof s === 'number' && (cur[ch] === undefined || s < cur[ch]!)) {
          cur[ch] = s;
          // The AUD the row shows, so the saving reads in the same currency.
          const aud = Number((r.pricing as any)?.aud?.totalAmount);
          cur[ch === 'b2c' ? 'b2cAud' : 'cugAud'] = aud > 0 ? aud : undefined;
        }
        sellBySig.set(sig, cur);
      }

      // Member vs public (Tina): "don't show members rate if it's more
      // expensive than normal rates". A Member row is hidden when its public
      // twin — same supplier, same room (room code AND the rate's own room
      // name, transfer notes ignored), same meal, same refundable/non-
      // refundable — costs the same or less. The room code alone is too coarse:
      // at Sheraton JBR one code covers a Premium Suite, a club-lounge suite and
      // a connecting family room, priced 2,984 to 6,110. When the Member
      // rate is cheaper BOTH stay, so the saving is visible side by side.
      // Public rows are never hidden here, and only RateHawk has two channels,
      // so Hummingbird rows are untouched. Default (Member-only) view: no-op.
      const twinKey = (r: AdminRate) => `${(r.supplier || '').toLowerCase()}|${rgSigOf(r) ?? 'norg'}|${normName((r.roomTypeName || '').replace(TRANSFER_QUALIFIER, ''))}|${planSigOf(r)}|${transferSigOf(r)}`;
      const cheapestPublicTwin = new Map<string, number>();
      for (const r of list) {
        if (r._channel !== 'b2c' || !hasChannelSplit(r.supplier)) continue;
        const sell = admSellAud(r);
        if (!(sell > 0)) continue;
        const k = twinKey(r);
        const cur = cheapestPublicTwin.get(k);
        if (cur === undefined || sell < cur) cheapestPublicTwin.set(k, sell);
      }
      const displayList = list.filter(r => {
        if (r._channel === 'b2c' || !hasChannelSplit(r.supplier)) return true;
        const pub = cheapestPublicTwin.get(twinKey(r));
        return !(pub !== undefined && admSellAud(r) >= pub);
      });

      // Dearer-rate suppression (Tina). Two rates the consultant should never
      // have to see, both scoped to THIS room group and THE SAME meal plan so a
      // cheap entry-level rate can never suppress options on a better room:
      //
      //  1. A non-refundable rate priced at or above the cheapest refundable
      //     one. Giving up free cancellation for no saving is never the right
      //     recommendation, and it made the Ritz-Carlton Singapore card show a
      //     non-refundable rate ~AUD 38 DEARER than the refundable one directly
      //     above it.
      //  2. A Member NON-refundable rate at or above the cheapest public rate
      //     (refundable or not) for the same supplier and meal. The twin check
      //     above pairs like with like, so a member non-refundable was never
      //     compared against a cheaper public refundable rate. A member
      //     REFUNDABLE rate is never hidden behind a public non-refundable one —
      //     free cancellation is worth paying for.
      //
      // Display-only: the API still returns every rate, and a rate is only ever
      // dropped when a strictly better same-room, same-board alternative is
      // visible next to it.
      const visibleList = hideDearer(displayList, admSellAud, hasChannelSplit);

      // Always cheapest first (Tina, Nov 2026: "always place them in order
      // from low to high"). The composite score used to order them, which put
      // a cheaper rate below a dearer one and read as a mistake. The
      // recommended (lead-in) rate is simply the first.
      // Same price: the better meal plan first, so half board at the breakfast
      // price is the lead-in (Nautilus, Murali 23 Dec 2026).
      const ordered: AdminRate[] = [...visibleList].sort((a, b) => {
        const d = admSellAud(a) - admSellAud(b);
        return Math.abs(d) >= 0.01 ? d : boardRank(b as any) - boardRank(a as any);
      });
      const recommendedKey = ordered[0]?.rateKey || null;
      // Distinct suppliers in this (possibly merged) group — drives the
      // subtle "N suppliers" hint on merged cards.
      const supplierCount = new Set(
        list.map(r => (r.supplier || '').toLowerCase()).filter(Boolean)
      ).size;
      // Size in m² for the room-size filter: the first rate that states one
      // (same room across the group). Null when the supplier gives none.
      const sqm = list.find(r => r.roomSize)?.roomSize?.sqmMin ?? null;
      // The cheapest rate the website shows for this room, from the full list:
      // the filters above are for consultants, not for the website.
      let site: { rate: AdminRate; amount: number } | null = null;
      for (const r of list) {
        const amount = sitePriceOf(r, b2cAudBySig);
        if (amount != null && (!site || amount < site.amount)) site = { rate: r, amount };
      }
      return { name, rates: ordered, recommendedKey, sellBySig, supplierCount, sqm, site };
    });
  }, [rates, comparing, roomMap, b2cAudBySig]);
  // Room-size filter (Tina books by size when room names are ambiguous).
  // Rooms with no stated size are hidden while a minimum is set, and counted
  // so it is clear they were not ruled out by size.
  const [minSqm, setMinSqm] = useState(0);
  const [largestFirst, setLargestFirst] = useState(false);
  const anySized = groups.some(g => g.sqm != null);
  const unsizedHidden = minSqm > 0 ? groups.filter(g => g.sqm == null).length : 0;
  const shownGroups = useMemo(() => {
    let out = minSqm > 0 ? groups.filter(g => g.sqm != null && g.sqm >= minSqm) : groups;
    if (largestFirst) out = [...out].sort((a, b) => (b.sqm ?? -1) - (a.sqm ?? -1));
    return out;
  }, [groups, minSqm, largestFirst]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  // Per-room "Matrix" view: pivot this room's rates by meal (rows) × transfer (cols).
  const [matrixView, setMatrixView] = useState<Set<string>>(new Set());
  // Per-room "Compare suppliers" view: suppliers as columns.
  const [supplierView, setSupplierView] = useState<Set<string>>(new Set());
  // Per-room "Why this rate?" selection trace (from the API's presentation block).
  const [whyView, setWhyView] = useState<Set<string>>(new Set());
  // Per-room meal/transfer dropdown selections (keyed by group name). Empty →
  // falls back to the matrix default (cheapest meal + Speedboat).
  const [selMeal, setSelMeal] = useState<Record<string, string>>({});
  const [selTransfer, setSelTransfer] = useState<Record<string, string>>({});
  const presByName = useMemo(() => {
    const m = new Map<string, any>();
    for (const r of (presentation?.rooms || [])) {
      if (r?.name) m.set(r.name, r);
      if (r?.groupKey) m.set(r.groupKey, r);
    }
    return m;
  }, [presentation]);
  // Rooms in price order (Tina, Nov 2026: "always place them in order from
  // low to high"), by the rate each room card shows when collapsed: the
  // meal/transfer default when the room has that choice, else its cheapest.
  const orderedGroups = useMemo(() => {
    const shownPrice = (g: { name: string; rates: AdminRate[] }) => {
      const m = adminMatrixFromPresentation(presByName.get(g.name), g.rates);
      const r = m ? (m.byCombo.get(admKey(m.defaultMeal || '', m.defaultTransfer || '')) || m.from) : g.rates[0];
      const v = admSellAud(r || g.rates[0]);
      return v > 0 ? v : Infinity;
    };
    return largestFirst ? shownGroups : [...shownGroups].sort((a, b) => shownPrice(a) - shownPrice(b));
  }, [shownGroups, presByName, largestFirst]);
  // Room-photos lightbox — opened from a per-room "View photos" button.
  const [photoModal, setPhotoModal] = useState<{ name: string; images: string[] } | null>(null);

  // FX rate surfaced once as a caption next to the heading (the SELL/NET
  // columns show AUD primary). Pulled from the first rate carrying a derived
  // AUD block — display only, never recomputed here.
  const fxRate = useMemo(
    () => rates.find(r => r.pricing?.aud?.fxRate != null)?.pricing?.aud?.fxRate ?? null,
    [rates]
  );
  // Only name a conversion rate when we actually converted.
  //
  // RateHawk contracts our account in AUD and hands us the amount it will
  // bill, which we pass through untouched; the fxRate on those rates is just
  // AUD÷USD computed back from the two figures, and it differs per rate (one
  // NH Maldives search: 53 distinct ratios across 60 rates). Printing one of
  // them as "@ <rate>" read as though we had applied it to the whole list.
  // Hummingbird quotes USD only, so there the configured rate genuinely is
  // applied and worth showing.
  const audConverted = useMemo(() => {
    const withAud = rates.filter(r => r.pricing?.aud?.fxRate != null);
    return withAud.length > 0 && withAud.every(r => r.pricing?.audSource === 'converted');
  }, [rates]);

  // How many nights these totals cover. Everything money-shaped on this panel
  // is a TOTAL, but "total" alone is ambiguous — on a one-night stay it is
  // indistinguishable from a per-night rate, and a consultant reading "568 AUD
  // total" has no way to tell whether that is the night or the stay. Derived
  // from the rates rather than passed in, so it cannot disagree with them.
  const stayNights = useMemo(() => {
    for (const r of rates) {
      const t = r.pricing?.net?.totalAmount;
      const n = r.pricing?.net?.nightlyAmount;
      if (t != null && n != null && n > 0) return Math.max(1, Math.round(t / n));
    }
    return null;
  }, [rates]);
  const nightsLabel = stayNights ? `${stayNights} night${stayNights === 1 ? '' : 's'}` : null;

  return (
    <div style={{ marginTop, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--c-fg)' }}>
          Available rooms ({shownGroups.length}{shownGroups.length !== groups.length ? ` of ${groups.length}` : ''})
        </span>
        {nightsLabel && (
          <span
            title="Every price on this panel is the total for the whole stay, not a nightly rate"
            style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-soft)' }}
          >totals for {nightsLabel}</span>
        )}
        {fxRate != null && (
          <span style={{ fontSize: 11, color: 'var(--c-fg-muted)', fontFamily: 'var(--c-mono)' }}>
            {audConverted ? `Sell + Net shown in AUD @ ${fxRate}` : 'Sell + Net shown in AUD'}
          </span>
        )}
      </div>
      {anySized && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Room size
            <select className="c-select" value={minSqm} onChange={e => setMinSqm(Number(e.target.value))}>
              <option value={0}>Any size</option>
              {[30, 50, 75, 100, 150, 200, 300, 500].map(n => <option key={n} value={n}>{n} m² or more</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={largestFirst} onChange={e => setLargestFirst(e.target.checked)} />
            Largest first
          </label>
          {unsizedHidden > 0 && (
            <span style={{ color: 'var(--c-fg-muted)' }}>
              {unsizedHidden} room{unsizedHidden === 1 ? '' : 's'} with no size from the supplier hidden
            </span>
          )}
        </div>
      )}
      {orderedGroups.map((g) => {
        // Every photo we hold for this room. roomImages carries the full set;
        // roomImage is just the first, which is why a room with 8 photos used
        // to read "1 photo". Deduped because the rates in a group share a room.
        const groupImages = Array.from(new Set(
          g.rates.flatMap(r => [...(r.roomImages || []), r.roomImage])
            .map(u => resolveImg(u, '1024x768'))
            .filter((v): v is string => !!v)
        ));
        const cover = groupImages[0] || null;
        // Facilities for this room. Union across the group's rates: they are
        // the same room, so any rate that matched static content speaks for
        // all of them — a rate that failed to match shouldn't blank the row.
        const groupAmenities = Array.from(new Set(
          g.rates.flatMap(r => r.roomAmenities || [])
        ));
        // Same room across the group, so the first rate that has a size speaks for all.
        const groupSize = g.rates.find(r => r.roomSize)?.roomSize?.label || null;
        // Valentin (2026-05-28): show 3–5 rate options per room with
        // different conditions, not just the cheapest. We surface the
        // top 3 by composite score and collapse the rest behind a
        // toggle. In compare mode we collapse by plan-PAIR instead so the
        // Member + Non-Member twins are never split across the fold.
        const isExpanded = expandedGroups.has(g.name);
        // Meal × transfer matrix for the collapsed (default) view: one row,
        // dropdowns to switch. Skipped in compare mode (which pairs the
        // Member/Non-Member twins instead) and when expanded.
        const matrix = adminMatrixFromPresentation(presByName.get(g.name), g.rates);
        const selM = matrix && selMeal[g.name] && matrix.meals.includes(selMeal[g.name]) ? selMeal[g.name] : (matrix?.defaultMeal || '');
        const selT = matrix && selTransfer[g.name] && matrix.transfers.includes(selTransfer[g.name]) ? selTransfer[g.name] : (matrix?.defaultTransfer || '');
        const selectedRate = matrix ? (matrix.byCombo.get(admKey(selM, selT)) || matrix.from) : null;
        const showMatrix = !comparing && !isExpanded && !!matrix && (matrix.meals.length > 1 || matrix.hasTransfers);
        // A pivot table is worth offering when there's more than one meal or any transfer choice.
        const canMatrix = !!matrix && (matrix.meals.length > 1 || matrix.hasTransfers);
        const inMatrix = matrixView.has(g.name);
        const inSuppliers = supplierView.has(g.name);
        const supplierCount = new Set(g.rates.map((x) => `${x.supplier}|${hasChannelSplit(x.supplier) ? x._channel : ''}`)).size;
        const trace = presByName.get(g.name)?.trace as
          | { considered: number; shown: number; chosen: string; chosenReason: string; hidden: Array<{ option: string; beatenBy: string }> }
          | undefined;
        const inWhy = whyView.has(g.name);
        let visibleRates: AdminRate[];
        if (isExpanded) {
          visibleRates = g.rates;
        } else if (comparing) {
          const sigs: string[] = [];
          visibleRates = g.rates.filter(r => {
            // The website's rate is never behind "show more".
            if (r.rateKey === g.site?.rate.rateKey) return true;
            const sig = planSigOf(r);
            if (!sigs.includes(sig)) {
              if (sigs.length >= 3) return false;
              sigs.push(sig);
            }
            return true;
          });
        } else if (selectedRate) {
          visibleRates = [selectedRate];
        } else {
          visibleRates = g.rates.slice(0, 3);
        }
        const hiddenCount = g.rates.length - visibleRates.length;
        return (
          <div key={g.name} className="c-card" style={{ overflow: 'hidden' }}>
            <div>
              <div style={{ padding: '12px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    {cover && (
                      /* The thumbnail IS the gallery control, with the count
                         sitting on it — the way every booking site does it, and
                         one fewer button competing for the header row. Bigger
                         than the old 64x44 decoration because it now has a job:
                         at that size you couldn't tell a bathroom from a
                         balcony, let alone read a label on top of it. */
                      <button
                        onClick={() => setPhotoModal({ name: g.name, images: groupImages })}
                        title={`View ${groupImages.length} photo${groupImages.length > 1 ? 's' : ''} of ${g.name}`}
                        style={{
                          position: 'relative', width: 104, height: 72, flexShrink: 0,
                          borderRadius: 6, overflow: 'hidden', padding: 0, cursor: 'pointer',
                          border: '1px solid var(--c-line-soft)',
                          backgroundColor: 'var(--c-bg-soft)',
                          backgroundImage: `url(${viaResizer(cover, 400) || cover})`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                        }}
                      >
                        <span style={{
                          position: 'absolute', left: 4, bottom: 4,
                          display: 'inline-flex', alignItems: 'center', gap: 3,
                          fontSize: 10, fontWeight: 700, lineHeight: 1,
                          color: '#fff', background: 'rgba(0,0,0,0.62)',
                          borderRadius: 4, padding: '3px 5px',
                        }}>
                          <ImageIcon size={10} />{groupImages.length}
                        </span>
                      </button>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>{g.name}</div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 2 }}>
                        {(presByName.get(g.name)?.sleeps ?? 0) > 0 && (
                          <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--c-fg-muted)' }}>
                            Sleeps {presByName.get(g.name)!.sleeps}
                          </span>
                        )}
                        {groupSize && (
                          <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--c-fg-muted)' }}>
                            {groupSize}
                          </span>
                        )}
                        {g.supplierCount > 1 && (
                          <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--c-fg-muted)' }}>
                            {g.supplierCount} suppliers
                          </span>
                        )}
                      </div>
                      <RoomAmenities codes={groupAmenities} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    {canMatrix && (
                      <button
                        onClick={() => setMatrixView(s => { const n = new Set(s); n.has(g.name) ? n.delete(g.name) : n.add(g.name); return n; })}
                        title="Show a grid of rates by meal plan × transfer"
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                          fontSize: 11.5, fontWeight: 600,
                          color: inMatrix ? 'var(--c-accent)' : 'var(--c-fg)',
                          background: inMatrix ? 'rgba(155,123,51,0.08)' : 'none',
                          border: inMatrix ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
                          borderRadius: 6, padding: '3px 9px', cursor: 'pointer'
                        }}
                      >
                        ▦ Matrix
                      </button>
                    )}
                    {supplierCount > 1 && (
                      <button
                        onClick={() => setSupplierView(s => { const n = new Set(s); n.has(g.name) ? n.delete(g.name) : n.add(g.name); return n; })}
                        title="Suppliers side by side: net, at resort, our cost, markup, guest pays"
                        aria-pressed={inSuppliers}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                          fontSize: 11.5, fontWeight: 600,
                          color: inSuppliers ? 'var(--c-accent)' : 'var(--c-fg)',
                          background: inSuppliers ? 'rgba(155,123,51,0.08)' : 'none',
                          border: inSuppliers ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
                          borderRadius: 6, padding: '3px 9px', cursor: 'pointer'
                        }}
                      >
                        Compare suppliers
                      </button>
                    )}
                    {trace && (
                      <button
                        onClick={() => setWhyView(s => { const n = new Set(s); n.has(g.name) ? n.delete(g.name) : n.add(g.name); return n; })}
                        title="Why we picked this rate — how many were weighed and which were hidden"
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                          fontSize: 11.5, fontWeight: 600,
                          color: inWhy ? 'var(--c-accent)' : 'var(--c-fg)',
                          background: inWhy ? 'rgba(155,123,51,0.08)' : 'none',
                          border: inWhy ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
                          borderRadius: 6, padding: '3px 9px', cursor: 'pointer'
                        }}
                      >
                        Why this rate?
                      </button>
                    )}
                  </div>
                </div>
                {(g.site || !oneSupplier) && <SiteLine status={siteStatus} site={g.site} />}
                {inWhy && trace && (
                  <div style={{
                    marginBottom: 10, padding: '8px 10px', borderRadius: 6,
                    background: 'var(--c-bg-soft)', border: '1px solid var(--c-line-soft)',
                    fontSize: 11.5, lineHeight: 1.5
                  }}>
                    <div style={{ fontWeight: 600, marginBottom: 3 }}>
                      Weighed {trace.considered} rate{trace.considered !== 1 ? 's' : ''} · showing {trace.shown} · picked{' '}
                      <span style={{ color: 'var(--c-accent)' }}>{trace.chosen}</span> ({trace.chosenReason})
                    </div>
                    {trace.hidden.length > 0 && (
                      <ul style={{ margin: 0, paddingLeft: 16, color: 'var(--c-fg-muted)' }}>
                        {trace.hidden.map((h, i) => (
                          <li key={i}>Hid <strong>{h.option}</strong> — <strong>{h.beatenBy}</strong> is cheaper for the same or better board</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {showMatrix && matrix && (() => {
                  const pillStyle = (active: boolean) => ({
                    fontSize: 11.5, fontWeight: 600, padding: '3px 10px', borderRadius: 999,
                    cursor: 'pointer', whiteSpace: 'nowrap' as const,
                    border: active ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
                    background: active ? 'rgba(155,123,51,0.08)' : 'var(--c-bg)',
                    color: active ? 'var(--c-accent)' : 'var(--c-fg)',
                  });
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                      {matrix.meals.length > 1 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-muted)', minWidth: 52 }}>Meal</span>
                          {matrix.meals.map(mm => (
                            <button key={mm} onClick={() => setSelMeal(s => ({ ...s, [g.name]: mm }))} style={pillStyle(mm === selM)}>{mm}{matrix.upgradeOffer && /^complimentary /i.test(mm) ? ` · ${matrix.upgradeOffer}` : ''}</button>
                          ))}
                        </div>
                      )}
                      {matrix.hasTransfers && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-muted)', minWidth: 52 }}>Transfer</span>
                          {matrix.transfers.map(tt => (
                            <button key={tt} onClick={() => setSelTransfer(s => ({ ...s, [g.name]: tt }))} style={pillStyle(tt === selT)}>{tt}</button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {inSuppliers && <SupplierCompare rates={g.rates} siteAud={b2cAudBySig} hotelId={hotelId} hotelName={hotelName} onSaved={onMarkupSaved} />}
                {inMatrix && matrix && (() => {
                  const cols = matrix.hasTransfers && matrix.transfers.length ? matrix.transfers : [''];
                  const rows = matrix.meals.length ? matrix.meals : [''];
                  const money = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString('en-AU'));
                  const sellOf = (r?: AdminRate) => (r ? (r.pricing?.aud?.totalAmount ?? r.pricing?.sell?.totalAmount ?? null) : null);
                  const netOf = (r?: AdminRate) => (r ? (r.pricing?.net?.aud?.totalAmount ?? r.pricing?.net?.totalAmount ?? null) : null);
                  const matrixCard = cardPctOf([...matrix.byCombo.values()]);
                  return (
                    <div style={{ marginBottom: 12, overflowX: 'auto' }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-muted)', marginBottom: 6 }}>
                        Sell / net for {nightsLabel || 'the stay'} (AUD) — meal plan × transfer
                        {matrixCard > 0 && <span style={{ fontWeight: 400 }}> · sell = net + markup + {matrixCard}% card fee</span>}
                      </div>
                      <table style={{ borderCollapse: 'collapse', fontSize: 12, minWidth: 320, border: '1px solid var(--c-line)' }}>
                        <thead>
                          <tr>
                            <th style={{ ...thStyle, textAlign: 'left', border: '1px solid var(--c-line-soft)', background: 'var(--c-bg-soft)' }}>Meal / Transfer</th>
                            {cols.map((c) => (
                              <th key={c || 'rate'} style={{ ...thStyle, textAlign: 'right', border: '1px solid var(--c-line-soft)', background: 'var(--c-bg-soft)' }}>{c || 'Rate'}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((m) => (
                            <tr key={m || 'meal'}>
                              <td style={{ ...tdStyle, fontWeight: 600, border: '1px solid var(--c-line-soft)' }}>{m || 'Room only'}{matrix.upgradeOffer && /^complimentary /i.test(m) && <div style={{ fontSize: 10.5, fontWeight: 400, color: 'var(--c-fg-muted)' }}>{matrix.upgradeOffer}</div>}</td>
                              {cols.map((c) => {
                                const r = matrix.byCombo.get(admKey(m, c));
                                const sell = sellOf(r);
                                return (
                                  <td key={(m || 'meal') + '|' + (c || 'rate')} style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--c-mono)', border: '1px solid var(--c-line-soft)' }}>
                                    {sell == null ? (
                                      <span style={{ color: 'var(--c-fg-soft)' }}>—</span>
                                    ) : (
                                      <>
                                        <div style={{ fontWeight: 700, color: 'var(--c-accent)' }}>{money(sell)}</div>
                                        <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)' }}>net {money(netOf(r))}</div>
                                      </>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
                {/* The card clips overflow, so the table scrolls inside its own
                    box as a last resort instead of cutting off the action
                    buttons at the panel edge. */}
                <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--c-fg-muted)' }}>
                      <th style={rateThStyle}>Rate</th>
                      <th style={costThStyle} title="Room net, plus transfer and city tax paid at the resort (no markup on those). The website picks the supplier on this.">Our cost</th>
                      <th style={markupBandThStyle}>Markup</th>
                      <th style={sellThStyle} title="Everything the guest pays, at the resort too">Guest pays</th>
                      <th style={thStyle}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRates.map((r, i) => {
                      const isRecommended = r.rateKey === g.recommendedKey;
                      const rowBlocked = blockedSet.has((r.supplier || '').toLowerCase());
                      // On a one-night stay the total and the per-night figure
                      // are the same number, so printing both read as two
                      // prices: "568 AUD total / 405 USD / 568 AUD/nt · 405
                      // USD/nt". Drop the per-night line when it adds nothing.
                      const perNightSameAsTotal =
                        r.pricing.net?.totalAmount != null
                        && r.pricing.net?.nightlyAmount != null
                        && Math.round(r.pricing.net.totalAmount) === Math.round(r.pricing.net.nightlyAmount);
                      const showPerNight = !isMaldives && !perNightSameAsTotal;
                      // Which currency is REAL for this rate.
                      //
                      // RateHawk bills our AU contract in AUD and also returns a
                      // conversion into whatever currency we asked for. We ask
                      // for USD, so every rate carries a USD figure that will
                      // never appear on an invoice: the Nikko rate reading
                      // "USD 1,107" is invoiced as AUD 1,552. Showing that USD
                      // next to the AUD implied two real prices and made
                      // consultants reconcile a number we invented.
                      //
                      // audSource already records which is which: 'supplier'
                      // means the AUD IS their contracted figure (so the other
                      // currency is ours to discard), 'converted' means we did
                      // the FX and their own currency is the real cost — true
                      // for Hummingbird, which genuinely prices in USD.
                      const nativeIsReal = r.pricing?.audSource !== 'supplier';
                      const sitePrice = sitePriceOf(r, b2cAudBySig);
                      // A member rate whose public twin is on the website: the
                      // twin's own row carries the blue price.
                      const memberOfSiteRate = r._channel !== 'b2c' && hasChannelSplit(r.supplier)
                        && !!b2cAudBySig?.has(channelCmpKey(r));
                      const rowBorder = isRecommended
                        ? '1.5px solid var(--c-accent)'
                        : '1px solid var(--c-line-soft)';
                      const rowBg = rowBlocked
                        ? 'rgba(185,28,28,0.05)'
                        : isRecommended ? 'rgba(155,123,51,0.04)' : undefined;
                      // One figure per column: net, paid at the resort, our cost,
                      // markup, guest pays (Murali, 24 Dec 2026). Everything else
                      // (USD, per night, was-prices, card fee, website reason) is
                      // the Details line, built from the cells as they were.
                      const resort = resortExtras(r);
                      const netAud = r.pricing.net?.aud?.totalAmount ?? null;
                      const ourCost = netAud != null ? netAud + resort.extrasAud : null;
                      const guestPays = r.pricing.aud?.totalAmount != null ? r.pricing.aud.totalAmount + resort.extrasAud : null;
                      const costs = visibleRates
                        .map((x) => (x.pricing.net?.aud?.totalAmount != null ? x.pricing.net.aud.totalAmount + resortExtras(x).extrasAud : null))
                        .filter((x): x is number => x != null);
                      const lowestCost = ourCost != null && costs.length > 1 && ourCost <= Math.min(...costs) + 0.5;
                      const markupPct = r.pricing.markup?.value ?? 0;
                      const cardAudRow = typeof r.pricing.cardSurcharge?.aud === 'number' ? r.pricing.cardSurcharge.aud : 0;
                      const markupAud = (typeof r.pricing.aud?.totalAmount === 'number' && netAud != null)
                        ? r.pricing.aud.totalAmount - netAud - cardAudRow : null;
                      const siteReason = r._channel === 'b2c' ? r.websiteReason : b2cReasonBySig?.get(channelCmpKey(r));
                      const siteTag = sitePrice == null && (siteStatus === 'ready' || r.websiteSellable === false) && !memberOfSiteRate && siteReason
                        ? { kind: siteReason.kind, text: SHORT_REASON[siteReason.kind] || 'not on the website', cheaperBy: siteReason.cheaperBy && siteReason.cheaperBy > 0.5 ? siteReason.cheaperBy : null }
                        : null;
                      const detailsOpen = openDetails.has(r.rateKey);
                      const netDetail = (
                        <div style={{ fontFamily: 'var(--c-mono)', lineHeight: 1.35, fontSize: 12 }}>
                          <div style={{ fontFamily: 'var(--c-mono)', lineHeight: 1.35 }}>
                            {/* NET — total-first, decluttered. Primary = AUD total
                                (bold). Secondary = USD total (small/muted). One
                                combined per-night line (AUD/nt · USD/nt). Falls
                                back to USD-only when no AUD block. */}
                            {/* Struck "was" NET — the supplier gross before its
                                promo, on the same basis as the struck sell. */}
                            {(() => {
                              const pw = promoWas(r);
                              if (!pw) return null;
                              return (
                                <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--c-fg-muted)', textDecoration: 'line-through' }}>
                                  was {fmtMoney(pw.netWas)} {pw.cur}
                                </div>
                              );
                            })()}
                            {r.pricing.net?.aud?.totalAmount != null ? (
                              <>
                                {/* Our full cost: net + what the guest pays at the resort.
                                    The website picks suppliers on this figure (Murali, 23 Dec 2026). */}
                                <PriceStack r={r} room={r.pricing.net.aud.totalAmount} totalLabel="our cost" strong={{ fontWeight: 700 }} />
                                {nativeIsReal && (
                                  <div style={{ color: 'var(--c-fg-soft)', fontSize: 11 }}>
                                    {fmtMoney(r.pricing.net?.totalAmount)} {r.pricing.currency}
                                  </div>
                                )}
                                {showPerNight && (
                                  <div style={{ color: 'var(--c-fg-muted)', fontSize: 10.5 }}>
                                    {fmtMoney(r.pricing.net.aud.nightlyAmount ?? undefined)} AUD/nt
                                    {nativeIsReal && <> · {fmtMoney(r.pricing.net?.nightlyAmount)} {r.pricing.currency}/nt</>}
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                <div style={{ fontWeight: 600 }}>
                                  {fmtMoney(r.pricing.net?.totalAmount)} <span style={{ color: 'var(--c-fg-muted)', fontSize: 10.5, fontWeight: 500 }}>{r.pricing.currency} total</span>
                                </div>
                                {showPerNight && (
                                  <div style={{ color: 'var(--c-fg-muted)', fontSize: 10.5 }}>
                                    {fmtMoney(r.pricing.net?.nightlyAmount)} {r.pricing.currency}/nt
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                      const markupDetail = (
                        <div style={{ lineHeight: 1.35, fontSize: 12 }}>
                          {/* Percentage first: it is the number a consultant
                              recognises and compares between rooms. The amount
                              is the consequence, so it sits underneath. */}
                          <div style={{ fontFamily: 'var(--c-mono)', lineHeight: 1.35 }}>
                            {(() => {
                              // 0% or negative is never a pricing decision — it
                              // means no rule matched this rate, or a rule is
                              // mis-scoped. Red so it can't be scrolled past.
                              const pct = r.pricing.markup?.value ?? 0;
                              const broken = !(pct > 0);
                              return (
                                <div
                                  style={{ fontWeight: broken ? 700 : 600, color: broken ? 'var(--c-danger)' : undefined }}
                                  title={broken ? 'No markup applied to this rate — selling at net. Check the pricing rule scope for this hotel.' : undefined}
                                >{pct}%</div>
                              );
                            })()}
                            {(() => {
                              // Which markup priced this rate. A breakfast-only
                              // markup overriding the hotel's figure looked like
                              // an edit that never saved (Amane, Nov 2026).
                              const label = markupScopeLabel(r.pricing.markup?.ruleScope);
                              if (!label) return null;
                              const narrowed = r.pricing.markup?.ruleScope?.kind === 'narrowed';
                              return (
                                <div style={{ fontSize: 10.5, fontFamily: 'var(--c-sans, inherit)', color: narrowed ? '#92600a' : 'var(--c-fg-muted)', fontWeight: narrowed ? 600 : 400 }}>
                                  {label}
                                  {narrowed && <div style={{ fontWeight: 400 }}>overrides hotel %</div>}
                                </div>
                              );
                            })()}
                            {(() => {
                              // The margin in AUD, because that is what the
                              // consultant is paid in and what they compare
                              // between rooms. Taken as AUD sell minus AUD net
                              // rather than the native amount times the rate:
                              // it is then arithmetically the two columns
                              // either side of it, so the row always adds up on
                              // screen. Native amount stays underneath so
                              // nothing is lost.
                              // The card fee is inside sell but goes to the
                              // bank, so it comes off before this is margin.
                              const audSell = r.pricing.aud?.totalAmount;
                              const audNet = r.pricing.net?.aud?.totalAmount;
                              const nativeAmt = r.pricing.markup?.amount;
                              const card = r.pricing.cardSurcharge;
                              const cardAud = typeof card?.aud === 'number' ? card.aud : 0;
                              const audAmt = (typeof audSell === 'number' && typeof audNet === 'number')
                                ? audSell - audNet - cardAud
                                : (typeof nativeAmt === 'number' && r.pricing.aud?.fxRate
                                    ? nativeAmt * r.pricing.aud.fxRate
                                    : null);
                              if (audAmt == null) {
                                return (
                                  <div style={{ color: 'var(--c-fg-soft)', fontSize: 11 }}>
                                    {fmtMoneyWithCode(nativeAmt, r.pricing.currency || 'USD')}
                                  </div>
                                );
                              }
                              return (
                                <>
                                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                                    {fmtMoney(audAmt)} <span style={{ color: 'var(--c-fg-muted)', fontSize: 10.5, fontWeight: 500 }}>AUD</span>
                                  </div>
                                  {nativeIsReal && (
                                    <div style={{ color: 'var(--c-fg-muted)', fontSize: 10.5 }}>
                                      {fmtMoney(nativeAmt)} {r.pricing.currency}
                                    </div>
                                  )}
                                  {card && card.percent > 0 && (
                                    <div style={{ color: 'var(--c-fg-muted)', fontSize: 10.5 }} title="Card fee built into the sell price. Customers never see it.">
                                      + card fee {card.percent}%{cardAud ? ` ${fmtMoney(cardAud)}` : ''}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      );
                      const sellDetail = (
                        <div style={{ lineHeight: 1.35, fontSize: 12, maxWidth: 320, marginLeft: 'auto' }}>
                          <div style={{ fontFamily: 'var(--c-mono)', lineHeight: 1.35 }}>
                            {/* Struck "was" SELL — when a promo applied, apply the
                                same markup ratio to the rack (gross) rate so the
                                consultant sees the pre-offer sell price crossed out.
                                Display only — the row still books at the offer sell
                                price below. AUD when an fxRate exists, else native. */}
                            {(() => {
                              const pw = promoWas(r);
                              if (!pw) return null;
                              const wasLabel = `${fmtMoney(pw.sellWas)} ${pw.cur}`;
                              return (
                                <div style={{
                                  fontSize: 11,
                                  fontWeight: 500,
                                  color: 'var(--c-fg-muted)',
                                  textDecoration: 'line-through'
                                }}>
                                  was {wasLabel}
                                </div>
                              );
                            })()}
                            {/* SELL — total-first, decluttered. Primary = AUD
                                total (bold accent). Secondary = USD total
                                (small/muted). One combined per-night line.
                                Falls back to USD-only when no AUD block.
                                Display only — booking basis is still USD sell. */}
                            {r.pricing.aud?.totalAmount != null ? (
                              <>
                                {/* A RateHawk transfer paid at the resort counts in the
                                    total, the way Hummingbird's bundled transfer does,
                                    so the two suppliers' rows compare like for like
                                    (Tina, 25 Nov 2026). */}
                                {/* Blue = on the website now, every fee in (markup, card
                                    fee, transfer and city tax paid at the resort), with
                                    the supplier named. Only rates the booking engine says
                                    the hotel page shows (Tanmay, 23 Dec 2026: The Nautilus
                                    had a "Website" price the website never showed). */}
                                {/* Same three lines as the net side: room, + paid at the
                                    resort, = guest pays. Blue box = on the website now. */}
                                <PriceStack
                                  r={r}
                                  room={r.pricing.aud.totalAmount ?? 0}
                                  totalLabel="guest pays"
                                  strong={{ ...SELL_FIG, fontWeight: 700, color: 'var(--c-accent)', fontSize: 14 }}
                                  total={sitePrice != null ? <WebsitePrice amount={sitePrice} supplier={r.supplier} /> : undefined}
                                />
                                {sitePrice == null && (siteStatus === 'ready' || r.websiteSellable === false) && !memberOfSiteRate && (
                                  <WebsiteReasonNote
                                    reason={r._channel === 'b2c' ? r.websiteReason : b2cReasonBySig?.get(channelCmpKey(r))}
                                    allInAud={(r.pricing.aud.totalAmount ?? 0) + resortExtras(r).extrasAud}
                                    shownAud={(r.pricing.aud.totalAmount ?? 0) + resortExtras(r).extrasAud}
                                  />
                                )}
                                {nativeIsReal && (
                                  <div style={{ ...SELL_FIG, color: 'var(--c-fg-soft)', fontSize: 11, fontWeight: 500 }}>
                                    {fmtMoney(r.pricing.sell?.totalAmount)} {r.pricing.currency}
                                  </div>
                                )}
                                {showPerNight && (
                                  <div style={{ color: 'var(--c-fg-muted)', fontSize: 10.5 }}>
                                    {fmtMoney(r.pricing.aud.nightlyAmount ?? undefined)} AUD/nt
                                    {nativeIsReal && <> · {fmtMoney(r.pricing.sell?.nightlyAmount)} {r.pricing.currency}/nt</>}
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                <div style={{ ...SELL_FIG, fontWeight: 700, color: 'var(--c-accent)', fontSize: 14 }}>
                                  {fmtMoney(r.pricing.sell?.totalAmount)} {r.pricing.currency} <span style={{ color: 'var(--c-fg-muted)', fontSize: 10.5, fontWeight: 600 }}>total</span>
                                </div>
                                {showPerNight && (
                                  <div style={{ color: 'var(--c-fg-muted)', fontSize: 10.5 }}>
                                    {fmtMoney(r.pricing.sell?.nightlyAmount)} {r.pricing.currency}/nt
                                  </div>
                                )}
                              </>
                            )}
                            {(() => {
                              // Taxes the guest pays at the desk. These are NOT
                              // in the sell price and were only visible after
                              // clicking Choose, so a consultant quoting off
                              // this table understated the trip. Tina,
                              // 2026-09-17: "city tax is not shown in the
                              // front.. we should, as consultants may be reading
                              // that rate to quote over the phone."
                              // One line per charge, named, in the money the
                              // hotel asks for (Tina, Nov 2026: transfer and
                              // city tax separately, with the transfer type).
                              // The at-hotel transfer is already in the AUD total above.
                              const counted = r.pricing.aud != null;
                              const items = (r.taxes?.excluded || []).filter(t =>
                                !(counted && r.transferAtHotel?.aud != null && /transfer/i.test(`${t.type || ''} ${t.name || ''}`))
                                && !(counted && r.taxAtHotel?.aud != null && Number(t.amount) === Number(r.taxAtHotel.amount)
                                  && String(t.currency || '').toUpperCase() === String(r.taxAtHotel.currency || '').toUpperCase()));
                              if (!items.length) return null;
                              const parts = items.map(t =>
                                `${atHotelLabel(t, r.transferAtHotel?.type)} ${fmtMoney(t.amount)} ${String(t.currency || r.pricing.currency).toUpperCase()}`);
                              return (
                                <div
                                  title="Paid by the guest at the hotel, not in the price above"
                                  style={{ fontSize: 10.5, color: 'var(--c-warn)', marginTop: 2, whiteSpace: 'normal' }}
                                >
                                  {parts.map((p, i) => <div key={i}>+ {p}</div>)}
                                  <div>at hotel</div>
                                </div>
                              );
                            })()}
                            {r._channel !== 'b2c' && <MemberPriceLines members={presentation?.members} rateKey={r.rateKey} />}
                            {(() => {
                              // Compare hint: on a Member row, show how much
                              // cheaper (or dearer) it is than its Non-Member twin.
                              if (!comparing || r._channel !== 'cug') return null;
                              const pair = g.sellBySig.get(channelCmpKey(r));
                              const mine = r.pricing.sell?.totalAmount;
                              if (!pair || pair.b2c === undefined || typeof mine !== 'number') return null;
                              // Show the gap in AUD, the currency of the prices on
                              // screen; the supplier currency only if AUD is missing.
                              const inAud = pair.b2cAud !== undefined && pair.cugAud !== undefined;
                              const diff = inAud ? pair.b2cAud! - pair.cugAud! : pair.b2c - mine;
                              const cur = inAud ? 'AUD' : (r.pricing.currency || 'USD');
                              if (Math.abs(diff) < 0.5) return null;
                              const cheaper = diff > 0;
                              return (
                                <div style={{ fontSize: 10.5, fontWeight: 600, marginTop: 2, color: cheaper ? 'var(--c-success)' : 'var(--c-danger)' }}>
                                  {cheaper ? '−' : '+'}{fmtMoneyWithCode(Math.abs(diff), cur)} vs non-member
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      );
                      return (
                      <React.Fragment key={i}>
                      <tr className="c-rate-row" style={{ borderTop: rowBorder, background: rowBg, opacity: rowBlocked ? 0.55 : 1 }}>
                        <td style={rateTdStyle}>{/* Supplier, plan and cancellation in one column: Tina works on a 14" laptop. */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                          {r.supplier && (
                            <span style={{ ...badgeStyle(r.supplier), textDecoration: rowBlocked ? 'line-through' : undefined }}>{supplierName(r.supplier)}</span>
                          )}
                          {rowBlocked && (
                            <span
                              title="Blocked for this hotel — will not be sold on the public site"
                              style={{ marginLeft: 6, padding: '1px 6px', borderRadius: 999, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#b91c1c', background: 'rgba(185,28,28,0.1)', border: '1px solid rgba(185,28,28,0.3)' }}
                            >Blocked</span>
                          )}
                          {/* Member/Non-Member is a RateHawk pool distinction —
                              see hasChannelSplit. Noise on any supplier that
                              quotes a single price. */}
                          {r._channel && hasChannelSplit(r.supplier) && (() => {
                            // "All" when the member (cug) sell == the non-member
                            // (b2c) sell for this plan → no member advantage, so we
                            // only keep "Member" green when it's genuinely cheaper.
                            // The non-member price is auto-fetched on open
                            // (b2cSellBySig), so this shows WITHOUT clicking Compare.
                            // Paired compare-mode rows still use the merged data.
                            const sig = channelCmpKey(r);
                            const memberSell = r.pricing?.sell?.totalAmount;
                            const pair = g.sellBySig.get(sig);
                            // No public price for THIS room+plan means we cannot
                            // say anything about member advantage — badge stays
                            // "Member" rather than borrowing another room's price.
                            const b2cSell = pair?.b2c ?? b2cSellBySig?.get(sig);
                            // A public row whose member twin costs the same reads
                            // "All" too: that member row is hidden as redundant,
                            // and this is the price everyone gets.
                            const cugSell = pair?.cug;
                            const isAll = r._channel === 'cug'
                              ? typeof memberSell === 'number' && typeof b2cSell === 'number' && Math.round(memberSell) === Math.round(b2cSell)
                              : typeof memberSell === 'number' && typeof cugSell === 'number' && Math.round(memberSell) === Math.round(cugSell);
                            return (
                              <span
                                style={channelBadgeStyle(isAll ? 'all' : r._channel!)}
                                title={isAll ? 'Member and non-member price are identical — no member advantage' : undefined}
                              >
                                {isAll ? 'All' : r._channel === 'cug' ? 'Member' : 'Non-Member'}
                              </span>
                            );
                          })()}
                          {isRecommended && (
                            <span style={{
                              fontSize: 9.5, fontWeight: 700, letterSpacing: 0.04, textTransform: 'uppercase',
                              color: 'var(--c-accent)'
                            }}>★ Recommended</span>
                          )}
                        </div>
                        <div>
                          {/* Readable meal name, not the supplier code. No plan at
                              all means room only; a code we have no label for is
                              shown as sent rather than guessed. */}
                          {r.ratePlan ? (MEAL_PLAN_CHOICES.find((c) => c.value === r.ratePlan)?.label || r.ratePlan) : 'Room only'}
                          {/* The property's own rate name, when the supplier
                              sends it. Null today — RateHawk gates it behind
                              room_name_info — so this simply doesn't render
                              until they enable it. */}
                          {r.originalRateName && (
                            <div
                              title="The property's own name for this rate, as shown on the supplier's portal"
                              style={{ marginTop: 2, fontSize: 11, color: 'var(--c-fg-soft)', lineHeight: 1.3 }}
                            >{r.originalRateName}</div>
                          )}
                          {showRgDebug && r.matchTier && r.matchTier !== 'strict' && (
                            <span style={{
                              marginLeft: 6,
                              padding: '1px 5px',
                              borderRadius: 3,
                              fontSize: 10,
                              fontFamily: 'var(--c-mono)',
                              background: 'var(--c-bg-soft)',
                              color: 'var(--c-fg-soft)',
                              border: '1px solid var(--c-line-soft)'
                            }}>{r.matchTier}</span>
                          )}
                          {/* Promo OFFER line — names the Hummingbird promo that
                              produced this price + the saving. Discount is in the
                              rate currency; convert to AUD when an fxRate exists. */}
                          {(r.offers?.length || (r.discountAmount ?? 0) > 0) && (() => {
                            const fx = r.pricing.aud?.fxRate;
                            const cur = r.pricing.currency || 'USD';
                            const disc = r.discountAmount ?? 0;
                            const gross = r.grossTotal ?? 0;
                            const netTot = r.pricing.net?.totalAmount ?? (gross > 0 ? gross - disc : undefined);
                            // What the client saves is the struck sell minus the
                            // sell, so it matches the SELL column. The supplier's
                            // discount on our net is smaller (no markup on it), and
                            // is named as such so the two are never confused.
                            const pw = promoWas(r);
                            const savedLabel = pw
                              ? `client saves ${fmtMoneyWithCode(pw.clientSaves, pw.cur)} · ${fmtMoneyWithCode(pw.netSaves, pw.cur)} off our net`
                              : disc > 0
                                ? (fx
                                    ? `saved ${fmtMoneyWithCode(disc * fx, 'AUD')} off our net`
                                    : `saved ${cur} ${fmtMoney(disc)} off our net`)
                                : '';
                            // Every offer on the deal, not just the first: the
                            // Half Board Dining Offer was hidden behind the first.
                            const name = (r.offers || []).map((o) => [o.name, o.code ? `code ${o.code}` : ''].filter(Boolean).join(' ')).join(' + ') || undefined;
                            const code = undefined;
                            // A better board at the same price from the same
                            // supplier and room: name the extra offer that did it.
                            const upgrade = (() => {
                              const mine = boardRank(r as any);
                              if (mine < 1) return null;
                              const sell = admSellAud(r);
                              const lower = g.rates.find((x) => x !== r && x.supplier === r.supplier && (x as any).transfer === (r as any).transfer
                                && boardRank(x as any) < mine && Math.abs(admSellAud(x) - sell) < 0.01);
                              if (!lower) return null;
                              const theirs = new Set((lower.offers || []).map((o) => o.code || o.name));
                              const extra = (r.offers || []).filter((o) => !theirs.has(o.code || o.name)).map((o) => o.name).filter(Boolean);
                              return `${extra.length ? `${extra.join(' + ')}: ` : ''}${BOARD_NAME[mine]} for the ${BOARD_NAME[boardRank(lower as any)]} price`;
                            })();
                            return (
                              <>
                                <div style={{
                                  marginTop: 3,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: 'var(--c-success)',
                                  lineHeight: 1.3
                                }}>
                                  ★ {[name, code, savedLabel].filter(Boolean).join(' · ')}
                                </div>
                                {upgrade && (
                                  <div style={{ marginTop: 2, fontSize: 11, fontWeight: 600, color: 'var(--c-success)', lineHeight: 1.3 }}>✓ {upgrade}</div>
                                )}
                                {/* Transparent derivation so the NET can be reconciled against a
                                    supplier sheet: it IS the supplier gross minus the campaign
                                    discount, not an arbitrary number. */}
                                {gross > 0 && disc > 0 && netTot != null && (
                                  <div style={{
                                    marginTop: 2,
                                    fontSize: 10.5,
                                    color: 'var(--c-fg-muted)',
                                    lineHeight: 1.3,
                                    fontFamily: 'var(--c-mono)'
                                  }}>
                                    {cur} {fmtMoney(gross)} gross − {fmtMoney(disc)} disc = {fmtMoney(netTot)} net
                                  </div>
                                )}
                              </>
                            );
                          })()}
                          {/* Transfer inclusion tag — make Maldives apple-to-apple.
                              Transfer-bundled (Hummingbird) rates carry r.transfer
                              and the PRICE already includes that transfer. Rates
                              without one show the per-hotel transfer surcharge for
                              this occupancy so the consultant compares like for like.
                              When the hotel has NO transfer data at all we print
                              nothing: this line sits directly under the meal plan, so
                              the old bare "room only" fallback read as a meal and
                              produced "breakfast / room only" on every city hotel —
                              e.g. Ritz-Carlton Singapore, where breakfast IS included.
                              "no transfer" also says what it actually means. */}
                          {r.transfer ? (
                            <div style={{
                              marginTop: 3,
                              fontSize: 11,
                              fontWeight: 600,
                              color: 'var(--c-success)',
                              lineHeight: 1.3
                            }}>
                              ✓ incl. {r.transfer}
                            </div>
                          ) : transferSurcharge != null ? (
                            <div style={{
                              marginTop: 3,
                              fontSize: 11,
                              fontWeight: 600,
                              color: '#9a6a00',
                              lineHeight: 1.3
                            }}>
                              no transfer · +{transferCurrency} {fmtMoney(transferSurcharge)}
                            </div>
                          ) : null}
                        </div>
                        <div style={{ marginTop: 5 }}>
                          {/* On-request rates need supplier confirmation — flag it
                              here (amber) so the consultant treats it as a request,
                              not an instant book. */}
                          {r.onRequest && (
                            <div
                              title="Supplier must confirm this rate before it's booked — it is NOT instant, and must not be charged until confirmed."
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginBottom: 4, padding: '1px 7px', borderRadius: 999, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#92600a', background: 'rgba(245,177,66,0.18)', border: '1px solid rgba(245,177,66,0.5)', cursor: 'help' }}
                            ><AlertTriangle size={10} /> On request</div>
                          )}
                          {r.roomsLeft != null && r.roomsLeft <= 5 && (
                            <div
                              title="Rooms the supplier says are left at this price."
                              style={{ marginBottom: 4, fontSize: 10.5, fontWeight: 700, color: 'var(--c-danger, #b4232a)' }}
                            >Only {r.roomsLeft} left</div>
                          )}
                          {(() => {
                            const c = cancellationCopy(r);
                            const tone = c.state === 'refundable' ? 'var(--c-success)'
                              : c.state === 'unknown' ? 'var(--c-fg-soft)' : 'var(--c-danger)';
                            return (
                              <div style={{ lineHeight: 1.3 }}>
                                <div style={{ color: tone, fontWeight: 600 }}>
                                  {c.state === 'refundable' ? 'Refundable' : c.state === 'unknown' ? 'Terms on request' : 'Non-refundable'}
                                </div>
                                {c.state === 'refundable' && c.supplierLabel && (
                                  <div style={{ fontSize: 11, color: 'var(--c-fg-soft)' }}>{c.supplierLabel}</div>
                                )}
                                {c.state === 'nonrefundable' && c.closedLabel && (
                                  <div style={{ fontSize: 11, color: 'var(--c-fg-soft)' }}>{c.closedLabel}</div>
                                )}
                                {c.note && (
                                  <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)' }}>{c.note}</div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        </td>
                        <td style={costTdStyle}>
                          {/* One column, one line per item: room net, each charge
                              paid at the resort, then our cost (Murali, 24 Dec 2026). */}
                          <div style={{ fontFamily: 'var(--c-mono)', fontSize: 11.5, lineHeight: 1.55 }}>
                            <div>
                              <span style={{ color: 'var(--c-fg-muted)', fontFamily: 'var(--c-sans, inherit)', fontSize: 10.5 }}>room </span>
                              {netAud != null ? fmtMoney(netAud) : <>{fmtMoney(r.pricing.net?.totalAmount)} <span style={{ fontSize: 10.5, color: 'var(--c-fg-muted)' }}>{r.pricing.currency}</span></>}
                            </div>
                            {resort.extras.map((x) => (
                              <div key={x.label}>
                                <span style={{ color: 'var(--c-fg-muted)', fontFamily: 'var(--c-sans, inherit)', fontSize: 10.5 }}>+ {x.label.replace(/ at resort$/, '')} </span>
                                {fmtMoney(x.aud)}
                              </div>
                            ))}
                            {resort.extras.length === 0 && resort.bundled && (
                              <div style={{ color: 'var(--c-fg-muted)', fontFamily: 'var(--c-sans, inherit)', fontSize: 10.5 }}>{resort.bundled}</div>
                            )}
                            {resort.extras.length > 0 && (
                              <div style={{ borderTop: '1px solid var(--c-line-soft)', marginTop: 2, paddingTop: 2, fontWeight: 700, fontSize: 12.5 }}>
                                <span style={{ color: 'var(--c-fg-muted)', fontFamily: 'var(--c-sans, inherit)', fontSize: 10.5, fontWeight: 600 }}>= </span>
                                {ourCost != null ? fmtMoney(ourCost) : '—'}
                              </div>
                            )}
                          </div>
                          {lowestCost && (
                            <div title="Costs us the least of these rates for this room, counting what is paid at the resort"
                              style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--c-success)' }}>lowest cost</div>
                          )}
                        </td>
                        <td style={markupBandTdStyle}>
                          <div style={{ fontFamily: 'var(--c-mono)' }}>
                            <span style={{ fontWeight: 600, color: markupPct > 0 ? undefined : 'var(--c-danger)' }}
                              title={markupPct > 0 ? undefined : 'No markup applied to this rate — selling at net. Check the pricing rule scope for this hotel.'}>{markupPct}%</span>
                            {markupAud != null && <span style={{ color: 'var(--c-fg-muted)' }}> · {fmtMoney(markupAud)}</span>}
                          </div>
                          {r.pricing.markup?.ruleScope?.kind === 'narrowed' && (
                            <div style={{ fontSize: 10.5, fontWeight: 600, color: '#92600a' }}>{markupScopeLabel(r.pricing.markup?.ruleScope)}</div>
                          )}
                        </td>
                        <td style={sellTdStyle}>
                          {sitePrice != null ? (
                            <WebsitePrice amount={sitePrice} supplier={r.supplier} />
                          ) : (
                            <div style={{ ...SELL_FIG, fontFamily: 'var(--c-mono)', fontWeight: 700, color: 'var(--c-accent)', fontSize: 14 }}>
                              {guestPays != null ? fmtMoney(guestPays) : fmtMoney(r.pricing.sell?.totalAmount)}
                              <span style={{ color: 'var(--c-fg-muted)', fontSize: 10.5, fontWeight: 500 }}> {guestPays != null ? 'AUD' : r.pricing.currency}</span>
                            </div>
                          )}
                          {siteTag && (
                            <div style={{ marginTop: 3 }}>
                              <span style={{ display: 'inline-block', padding: '0 6px', borderRadius: 4, fontSize: 10.5, fontWeight: 600, color: REASON_TONE[siteTag.kind].fg, background: REASON_TONE[siteTag.kind].bg }}>
                                {siteTag.text}
                              </span>
                            </div>
                          )}
                          {siteTag?.cheaperBy ? (
                            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--c-danger)' }}>costs us {fmtMoney(siteTag.cheaperBy)} less</div>
                          ) : null}
                        </td>
                        <td style={actionTdStyle}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                          {/* On-request rate → present as a REQUEST, not an instant
                              "Choose". Still proceeds to the booking form (the
                              consultant raises the request), but the amber label +
                              tooltip make clear it isn't confirmed/charged yet. */}
                          <button
                            className={r.onRequest ? 'c-btn' : 'c-btn c-btn-primary'}
                            onClick={() => onChoose(r)}
                            title={r.onRequest ? 'On-request rate — raises a booking request for supplier confirmation; do not charge until confirmed' : undefined}
                            style={r.onRequest
                              ? { padding: '5px 12px', fontSize: 12, color: '#92600a', background: 'rgba(245,177,66,0.15)', border: '1px solid rgba(245,177,66,0.6)', fontWeight: 700 }
                              : { padding: '5px 12px', fontSize: 12 }}
                          >
                            {r.onRequest ? 'Request' : 'Choose'}
                          </button>
                          {/* Reprice THIS rate. Tina sets markups per rate, and
                              until now the only way in was the hotel's Manage
                              panel, which prices every rate at once. */}
                          {hotelId && (
                            <button
                              className="c-btn"
                              style={{ padding: '4px 9px', fontSize: 11 }}
                              title="Set what this rate sells for"
                              onClick={() => {
                                setPricingErr(null);
                                setPricingKey(pricingKey === r.rateKey ? null : r.rateKey);
                              }}
                            >
                              {pricingKey === r.rateKey ? 'Close' : 'Price'}
                            </button>
                          )}
                          <button
                            className="c-btn"
                            style={{ padding: '4px 9px', fontSize: 11 }}
                            aria-expanded={detailsOpen}
                            title="USD, per night, was-prices, card fee and why the website shows what it does"
                            onClick={() => setOpenDetails((cur) => {
                              const next = new Set(cur);
                              if (next.has(r.rateKey)) next.delete(r.rateKey); else next.add(r.rateKey);
                              return next;
                            })}
                          >
                            {detailsOpen ? 'Hide' : 'Details'}
                          </button>
                          </div>
                        </td>
                      </tr>
                      {detailsOpen && (
                        <tr style={{ background: 'var(--c-bg-soft)' }}>
                          <td colSpan={5} style={{ padding: '6px 10px 10px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 16, alignItems: 'start' }}>
                              {[
                                { label: 'Net', body: netDetail },
                                { label: 'Markup', body: markupDetail },
                                { label: 'Sell', body: sellDetail },
                              ].map((x) => (
                                <div key={x.label} style={{ textAlign: 'right' }}>
                                  <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--c-fg-muted)', marginBottom: 2 }}>{x.label}</div>
                                  {x.body}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                      {pricingKey === r.rateKey && (
                        <tr style={{ background: 'var(--c-bg-soft)' }}>
                          <td colSpan={5} style={{ padding: '2px 10px 10px' }}>
                            <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)' }}>
                              {r.roomTypeName}
                              {r.ratePlan ? ` · ${r.ratePlan}` : ''}
                              {r.supplier ? ` · ${supplierName(r.supplier)}` : ''}
                            </div>
                            <PriceToMarkup
                              netAud={r.pricing?.net?.aud?.totalAmount != null ? r.pricing.net.aud.totalAmount + resortExtras(r).extrasAud : null}
                              sellAud={r.pricing?.aud?.totalAmount != null ? admSellAud(r) : null}
                              atResortAud={resortExtras(r).extrasAud}
                              cardPct={r.pricing?.cardSurcharge?.percent ?? 0}
                              actionLabel="Save"
                              busy={pricingBusy}
                              onApply={(pct) => void savePriceForRate(r, pct)}
                            />
                            <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>
                              Applies to {r.roomTypeName}
                              {r.ratePlan ? ` on ${r.ratePlan}` : ''} at this hotel. Other rooms and
                              boards keep the hotel markup.
                            </div>
                            {pricingErr && (
                              <div style={{ fontSize: 11.5, color: '#b91c1c', marginTop: 4 }}>{pricingErr}</div>
                            )}
                          </td>
                        </tr>
                      )}
                      {pricedKey === r.rateKey && pricingKey !== r.rateKey && (
                        <tr>
                          <td colSpan={5} style={{ padding: '0 10px 8px', fontSize: 11.5, color: 'var(--c-success)' }}>
                            Saved. Refreshing the rates.
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                {hiddenCount > 0 && (
                  <button
                    onClick={() => setExpandedGroups(prev => {
                      const next = new Set(prev);
                      next.add(g.name);
                      return next;
                    })}
                    style={{
                      marginTop: 6, fontSize: 11.5, color: 'var(--c-accent)',
                      background: 'none', border: 0, cursor: 'pointer', padding: 0, fontWeight: 600
                    }}
                  >Show {hiddenCount} more rate{hiddenCount > 1 ? 's' : ''}</button>
                )}
                {isExpanded && g.rates.length > 3 && (
                  <button
                    onClick={() => setExpandedGroups(prev => {
                      const next = new Set(prev);
                      next.delete(g.name);
                      return next;
                    })}
                    style={{
                      marginTop: 6, fontSize: 11.5, color: 'var(--c-fg-soft)',
                      background: 'none', border: 0, cursor: 'pointer', padding: 0, fontWeight: 600
                    }}
                  >Show top 3 only</button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* Room-photos lightbox */}
      {photoModal && (
        <div
          onClick={() => setPhotoModal(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: 'var(--c-bg)', borderRadius: 10, maxWidth: 'min(900px, 94vw)', maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 12px 40px rgba(0,0,0,0.4)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--c-line)' }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{photoModal.name}</div>
              <button onClick={() => setPhotoModal(null)} title="Close" style={iconBtnStyle}><X size={14} /></button>
            </div>
            <div style={{ overflowY: 'auto', padding: 16, display: 'grid', gridTemplateColumns: photoModal.images.length > 1 ? 'repeat(auto-fill, minmax(240px, 1fr))' : '1fr', gap: 10 }}>
              {photoModal.images.map((src, i) => (
                <GalleryImage key={src} src={src} alt={`${photoModal.name} ${i + 1}`} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
/** One thing besides the price that changed at prebook (booking-engine prebookChanges). */
type PrebookChange = { field: string; before: unknown; after: unknown; message: string };

/**
 * The terms the consultant was shown for a rate, sent with prebook so the
 * engine can say what changed (cancellation, meal, room, on request). Same
 * fields the booking files as rateSnapshot. `held` is an earlier prebook of
 * the same rate the consultant already accepted: its terms replace the
 * search ones, so an accepted change is not reported again.
 */
function shownTerms(rate: any, held?: { isFreeCancellation?: boolean | null; supplierCancellationDeadlineUtc?: string | null; cancellationPenalties?: unknown; changes?: PrebookChange[] } | null) {
  const t: Record<string, unknown> = {
    refundable: rate.refundable ?? null,
    supplierCancellationDeadlineUtc: rate.supplierCancellationDeadlineUtc ?? rate.cancellationDeadlineUtc ?? null,
    ratePlan: rate.ratePlan ?? null,
    breakfastIncluded: rate.breakfastIncluded ?? null,
    roomTypeName: rate.roomTypeName ?? null,
    availabilityType: rate.availabilityType ?? null,
  };
  if (held) {
    if (typeof held.isFreeCancellation === 'boolean') t.refundable = held.isFreeCancellation;
    if (held.supplierCancellationDeadlineUtc !== undefined) t.supplierCancellationDeadlineUtc = held.supplierCancellationDeadlineUtc;
    if (held.cancellationPenalties) t.cancellationPenalties = held.cancellationPenalties;
    for (const c of held.changes || []) {
      if (c.field === 'meal' && typeof c.after === 'string' && rate.ratePlan) t.ratePlan = c.after;
      if (c.field === 'room' && typeof c.after === 'string') t.roomTypeName = c.after;
      if (c.field === 'availability' && typeof c.after === 'string') t.availabilityType = c.after;
    }
  }
  return t;
}

/**
 * What we quoted, in the currency we quoted it in.
 *
 * RateHawk bills our AU contract in AUD and also hands back a conversion into
 * whatever currency we asked for (we ask USD). The console now quotes the AUD,
 * so the booking must be recorded in AUD too — otherwise the booking row, the
 * bookings list and the confirmation email all say USD while the invoice says
 * AUD, and commission silently comes out null because it is only computed when
 * the sell and net currencies match.
 *
 * audSource 'supplier' means the AUD is RateHawk's own contracted figure.
 * Anything else (Hummingbird) is already quoted in its real currency.
 */
function quotedTotal(
  r: AdminRate,
  prebookPrice?: number | null,
  prebookCurrency?: string | null,
): { amount: number | undefined; currency: string } {
  const inAud = r.pricing?.audSource === 'supplier' && typeof r.pricing.aud?.totalAmount === 'number';
  if (!inAud) {
    return {
      amount: prebookPrice ?? r.pricing.sell?.totalAmount,
      currency: r.pricing.currency || 'USD',
    };
  }
  // The held price arrives in whatever currency the supplier settled it in.
  // Converting one that is already AUD charged the client the rate twice over:
  // a 422 AUD net quoted at 523.28 was sent as 733.64.
  if (prebookPrice != null) {
    const heldIsAud = String(prebookCurrency || '').toUpperCase() === 'AUD';
    const fx = r.pricing.aud?.fxRate || 1;
    return { amount: heldIsAud ? prebookPrice : prebookPrice * fx, currency: 'AUD' };
  }
  return { amount: r.pricing.aud?.totalAmount ?? undefined, currency: 'AUD' };
}

/**
 * Room facilities, as the supplier slugs them.
 *
 * RateHawk ships a per-room `amenities` list ('private-bathroom', 'safe',
 * 'air-conditioning', 'tv', 'hairdryer', 'fridge', …) on the same room record
 * we already read for photos — their own page renders it as the chip row under
 * the room name, and we were dropping it. 22 distinct values observed at Amane
 * Resort Seikai across 146 of 147 rooms.
 *
 * Ordered most-asked first, because the row is capped: a consultant on the
 * phone wants bathroom, aircon, bath, fridge — not 'mirror'. An unlisted slug
 * still renders, de-slugged, with no icon, so a new supplier value shows up as
 * readable text rather than disappearing.
 */
const AMENITY_META: Record<string, { label: string; Icon?: React.ComponentType<{ size?: number }> }> = {
  'private-bathroom':  { label: 'Private bathroom', Icon: ShowerHead },
  'shared-bathroom':   { label: 'Shared bathroom',  Icon: ShowerHead },
  'bath':              { label: 'Bath',             Icon: Bath },
  'shower':            { label: 'Shower',           Icon: ShowerHead },
  'air-conditioning':  { label: 'Air conditioning', Icon: Snowflake },
  'heating':           { label: 'Heating',          Icon: Wind },
  'balcony':           { label: 'Balcony' },
  'with-view':         { label: 'View' },
  'kitchen':           { label: 'Kitchen' },
  'fridge':            { label: 'Fridge',           Icon: Refrigerator },
  'mini-bar':          { label: 'Minibar',          Icon: Wine },
  'tea':               { label: 'Tea / coffee',     Icon: Coffee },
  'safe':              { label: 'Safe',             Icon: Lock },
  'tv':                { label: 'TV',               Icon: Tv },
  'telephone':         { label: 'Telephone',        Icon: Phone },
  'hairdryer':         { label: 'Hairdryer',        Icon: Wind },
  'bathrobe':          { label: 'Bathrobe',         Icon: Shirt },
  'slippers':          { label: 'Slippers' },
  'toiletries':        { label: 'Toiletries',       Icon: Sparkles },
  'towels':            { label: 'Towels' },
  'wardrobe':          { label: 'Wardrobe' },
  'mirror':            { label: 'Mirror' },
};
/** Display order — the chip row is capped, so put the useful ones first. */
const AMENITY_ORDER = [
  'private-bathroom', 'shared-bathroom', 'bath', 'shower', 'air-conditioning',
  'heating', 'balcony', 'with-view', 'kitchen', 'fridge', 'mini-bar', 'tea',
  'safe', 'tv', 'telephone', 'hairdryer', 'bathrobe', 'slippers', 'toiletries',
  'towels', 'wardrobe', 'mirror',
];
function deslug(s: string): string {
  const t = s.replace(/[-_]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * The chip row under a room name — the facilities of THIS room, matching what
 * the supplier's own page shows. Capped at 8 with a "+N" tail so a room with 14
 * facilities doesn't push the rate table off the screen; hovering the tail
 * lists the rest.
 */
function RoomAmenities({ codes }: { codes: string[] }) {
  if (!codes.length) return null;
  const ranked = [...codes].sort((a, b) => {
    const ia = AMENITY_ORDER.indexOf(a); const ib = AMENITY_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const CAP = 8;
  const shown = ranked.slice(0, CAP);
  const rest = ranked.slice(CAP);
  const chip: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 4,
    fontSize: 10.5, fontWeight: 500, color: 'var(--c-fg-soft)',
    background: 'var(--c-bg-soft)', border: '1px solid var(--c-line-soft)',
    borderRadius: 5, padding: '2px 6px', whiteSpace: 'nowrap',
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 5 }}>
      {shown.map((code) => {
        const meta = AMENITY_META[code];
        const Icon = meta?.Icon;
        return (
          <span key={code} style={chip}>
            {Icon ? <Icon size={11} /> : null}{meta?.label || deslug(code)}
          </span>
        );
      })}
      {rest.length > 0 && (
        <span
          style={{ ...chip, color: 'var(--c-fg-muted)', cursor: 'default' }}
          title={rest.map((c) => AMENITY_META[c]?.label || deslug(c)).join(' · ')}
        >+{rest.length} more</span>
      )}
    </div>
  );
}

/**
 * One tile in the room-photos lightbox.
 *
 * Reserves its box up front (4:3) and NEVER disappears. The old plain <img>
 * had no height of its own, so a photo that failed to load collapsed to nothing
 * — which is why a room labelled "4 photos" could render three, with no hint
 * that one was missing. Loads through our resizer (26KB instead of ~200KB at
 * this size), falls back to the supplier original if the resizer can't serve
 * it, and only then shows a visible "photo unavailable" box. The count on the
 * button and the number of tiles on screen now always agree.
 */
function GalleryImage({ src, alt }: { src: string; alt: string }) {
  const resized = viaResizer(src, 800);
  const [stage, setStage] = useState<'resized' | 'original' | 'failed'>(
    resized && resized !== src ? 'resized' : 'original'
  );
  const box: React.CSSProperties = {
    width: '100%', aspectRatio: '4 / 3', borderRadius: 8,
    background: 'var(--c-bg-soft)', border: '1px solid var(--c-line-soft)',
  };
  if (stage === 'failed') {
    return (
      <div style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: 'var(--c-fg-muted)', fontSize: 11 }}>
        <ImageIcon size={14} /> photo unavailable
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={stage === 'resized' ? resized : src}
      alt={alt}
      loading="lazy"
      onError={() => setStage(stage === 'resized' ? 'original' : 'failed')}
      style={{ ...box, objectFit: 'cover', display: 'block' }}
    />
  );
}

const thStyle: React.CSSProperties = { fontWeight: 700, fontSize: 11, letterSpacing: 0.05, textTransform: 'uppercase', padding: '6px 8px', color: 'var(--c-fg-muted)' };
const tdStyle: React.CSSProperties = { padding: '8px 8px', verticalAlign: 'middle', color: 'var(--c-fg)' };
// Plan column: rate-plan strings like "Half Board Dine Around · Transfer YT"
// were getting squeezed into a 1-word-per-line vertical stack because the
// auto-layout table starved the column. Give it room (min/max width) and
// wrap on whole words only (normal, not break-word) so it reads on 1–2 lines.
// max-width keeps it from eating the table when the drawer is narrow, and the
// drawer body already allows horizontal scroll as the final safety net.
const planThStyle: React.CSSProperties = { ...thStyle, minWidth: 200, width: '26%' };
// Money columns must never wrap. A price broken across lines ("568 AUD / total
// / 405 USD") is the single worst thing on this table — it reads as four
// numbers instead of one price, and AUD and USD blur together. Fixed width,
// no wrapping, right-aligned, and tabular figures so digits line up down the
// column and totals are comparable at a glance.
const moneyThStyle: React.CSSProperties = { ...thStyle, textAlign: 'right', whiteSpace: 'nowrap', minWidth: 132 };
const moneyTdStyle: React.CSSProperties = {
  ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap', minWidth: 132,
  fontVariantNumeric: 'tabular-nums',
};
const markupThStyle: React.CSSProperties = { ...thStyle, textAlign: 'right', whiteSpace: 'nowrap', minWidth: 112 };
const markupTdStyle: React.CSSProperties = {
  ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap', minWidth: 112,
  fontVariantNumeric: 'tabular-nums',
};

// ─── Colour: band the money block, don't grade the margin ───────────────────
// Seven columns is a long way for the eye to travel, and the three that matter
// most sit at the far right. So the money block is banded as one region —
// cost → markup → price — with a rule separating it from the rate terms and a
// progressively warmer tint towards the sell price, which is the number the
// consultant actually quotes. The tints are rgba, not solid, so the row-level
// tints (Recommended accent, Blocked red) still show through underneath.
//
// Deliberately NOT colour-coded: the markup percentage. There is no red/amber/
// green band for "good margin" — 6% at Reethi Rah is a deliberate commercial
// decision and 40% at Beppu is normal, so a traffic light there would assert a
// judgement the data can't support. The only colour on markup is for 0% or
// negative, which is never intentional and always worth catching.
const MONEY_BLOCK_EDGE = '1px solid var(--c-line)';
const netTdStyle: React.CSSProperties = {
  ...moneyTdStyle,
  borderLeft: MONEY_BLOCK_EDGE,
  background: 'rgba(0,0,0,0.022)',
};
const netThStyle: React.CSSProperties = {
  ...moneyThStyle,
  borderLeft: MONEY_BLOCK_EDGE,
  background: 'rgba(0,0,0,0.022)',
};
// Notes under the headline sell (transfer paid at hotel, city tax, member
// lines) wrap inside a capped width; the headline figures stay on one line via
// SELL_FIG. Left on nowrap, one long note widened the column until the action
// buttons were pushed past the panel edge and clipped.
const sellTdStyle: React.CSSProperties = {
  ...moneyTdStyle,
  whiteSpace: 'normal',
  maxWidth: 220,
  background: 'rgba(138,106,40,0.06)',
};
const SELL_FIG: React.CSSProperties = { whiteSpace: 'nowrap' };
// At resort / Our cost sit inside the money block, between net and markup.
const resortTdStyle: React.CSSProperties = { ...moneyTdStyle, minWidth: 96, maxWidth: 130, whiteSpace: 'normal', background: 'rgba(0,0,0,0.022)' };
const resortThStyle: React.CSSProperties = { ...moneyThStyle, minWidth: 96, background: 'rgba(0,0,0,0.022)' };
const costTdStyle: React.CSSProperties = { ...moneyTdStyle, minWidth: 150, whiteSpace: 'nowrap', background: 'rgba(0,0,0,0.035)' };
const costThStyle: React.CSSProperties = { ...moneyThStyle, minWidth: 104, background: 'rgba(0,0,0,0.035)' };

/** The total a guest sees on the public website for a rate, all fees in.
 *  Always blue on a blue background, so it is never mixed up with net,
 *  member or supplier figures. */
function WebsitePrice({ amount, supplier }: { amount: number; supplier?: string }) {
  return (
    <div title="What the public sees on the website: markup, card fee, and any transfer or city tax paid at the hotel are all in"
      style={{
        display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end',
        padding: '3px 8px', borderRadius: 6,
        background: '#e8f0fe', border: '1px solid #aecbfa', color: '#1a56db', whiteSpace: 'nowrap',
      }}>
      <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: '#2f5fc4' }}>
        Website{supplier ? ` · ${supplierName(supplier)}` : ''}
      </span>
      <span style={{ fontSize: 14.5, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
        {fmtMoney(amount)} <span style={{ fontSize: 10.5, fontWeight: 600 }}>AUD</span>
      </span>
    </div>
  );
}
/** One line per room: what the website shows for it, or that it shows nothing. */
function SiteLine({ status, site }: { status: SiteStatus; site: { rate: AdminRate; amount: number } | null }) {
  const muted = (text: string) => <div style={{ fontSize: 12, color: 'var(--c-fg-soft)', marginBottom: 8 }}>{text}</div>;
  if (status === 'loading') return muted('Checking the website price…');
  if (status === 'failed') return muted('Website price not available right now.');
  if (!site) return muted('Not on the website for these dates.');
  const { rate, amount } = site;
  const plan = rate.ratePlan ? (MEAL_PLAN_CHOICES.find((c) => c.value === rate.ratePlan)?.label || rate.ratePlan) : 'Room only';
  return (
    <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginBottom: 8 }}>
      <strong style={{ color: '#1a56db' }}>On the website: {fmtMoney(amount)} AUD</strong>
      {' · '}{supplierName(rate.supplier)}{' · '}{plan}{rate.onRequest ? ' · On request' : ''}
    </div>
  );
}
// Choose / Price stacked, so the column is one button wide.
const actionTdStyle: React.CSSProperties = { ...tdStyle, textAlign: 'right', width: 1, whiteSpace: 'nowrap', paddingLeft: 10 };
const sellThStyle: React.CSSProperties = {
  ...moneyThStyle,
  background: 'rgba(138,106,40,0.06)',
  color: 'var(--c-accent)',
};
const markupBandTdStyle: React.CSSProperties = { ...markupTdStyle, background: 'rgba(0,0,0,0.012)' };
const markupBandThStyle: React.CSSProperties = { ...markupThStyle, background: 'rgba(0,0,0,0.012)' };
// Supplier + Member/Non-Member are two badges that belong on one line;
// "NON-" / "MEMBER" split across rows made every row two lines taller.
const supplierTdStyle: React.CSSProperties = { ...tdStyle, whiteSpace: 'nowrap', minWidth: 118 };
const cancelTdStyle: React.CSSProperties = { ...tdStyle, minWidth: 150, maxWidth: 210, lineHeight: 1.3 };
const rateTdStyle: React.CSSProperties = { ...tdStyle, minWidth: 240, maxWidth: 380, whiteSpace: 'normal', lineHeight: 1.35 };
const rateThStyle: React.CSSProperties = { ...thStyle, minWidth: 240 };
const planTdStyle: React.CSSProperties = { ...tdStyle, minWidth: 200, maxWidth: 320, whiteSpace: 'normal', wordBreak: 'normal', overflowWrap: 'normal', lineHeight: 1.35 };

// Loading placeholder for the rate table — shows the room-card shell
// (image + title + a few rate rows) while the supplier call is in flight,
// plus an "about" block skeleton if the hotel content hasn't landed yet.
// Keeps the drawer feeling populated instead of a lone spinner.
function RatesSkeleton({ hasContent }: { hasContent: boolean }) {
  const bar = (w: string | number, h = 12): React.CSSProperties => ({
    width: w, height: h, borderRadius: 4, background: 'var(--c-bg-soft)'
  });
  return (
    <div className="animate-pulse" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {!hasContent && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 4 }}>
          <div style={bar('40%', 16)} />
          <div style={bar('92%')} />
          <div style={bar('85%')} />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--c-fg-soft)', fontSize: 13 }}>
        <Loader2 size={14} className="animate-spin" /> Loading rooms…
      </div>
      {[0, 1, 2].map(i => (
        <div key={i} className="c-card" style={{ overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 0 }}>
            <div style={{ width: 160, minHeight: 120, background: 'var(--c-bg-soft)' }} />
            <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={bar('55%', 14)} />
              {[0, 1].map(j => (
                <div key={j} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <div style={bar(80)} />
                  <div style={bar(90)} />
                  <div style={bar(70)} />
                  <div style={{ ...bar(60), marginLeft: 'auto' }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.06, textTransform: 'uppercase', color: 'var(--c-fg-muted)', marginBottom: 6 }}>
      {children}
    </div>
  );
}
/**
 * Right-side slide-out booking form. Hotel info + rate table stay
 * visible on the left while the consultant fills customer details.
 * Width capped at 480px on desktop, full width on mobile.
 */
function BookingSidebar(props: {
  hotel: HotelHit | null;
  rate: AdminRate;
  checkIn: string;
  checkOut: string;
  rooms: RoomGuests[];
  citizenship: string;
  custFirst: string; setCustFirst: (s: string) => void;
  custLast:  string; setCustLast:  (s: string) => void;
  custEmail: string; setCustEmail: (s: string) => void;
  custPhone: string; setCustPhone: (s: string) => void;
  extraRoomGuests: Array<{ firstName: string; lastName: string }>;
  setExtraRoomGuests: (g: Array<{ firstName: string; lastName: string }>) => void;
  busy: boolean;
  error: string | null;
  result: any;
  prebookBusy: boolean;
  prebookErr: string | null;
  /** Re-runs the rate search for this hotel, ignoring the cache, and closes the
   *  panel so the consultant lands back on a current list. */
  onRefreshRates?: () => void;
  refreshingRates?: boolean;
  prebook: {
    prebookHash: string;
    priceChanged: boolean;            // truthful delta — informational
    supplierFlaggedChange: boolean;   // strict — gates the banner
    originalPrice?: number | null;
    newPrice?: number | null;
    currency?: string | null;
    isFreeCancellation?: boolean | null;
    partnerOrderId?: string;
    supplier?: string;
    supplierNetPrice?: number | null;
    skipped?: string;
    changes?: PrebookChange[];
  } | null;
  acceptedNewPrice: boolean;
  onAcceptNewPrice: () => void;
  canSubmit: boolean;
  /** true / false / null (supplier did not say), after prebook. */
  refundableNow: boolean | null;
  /** The supplier's free-cancellation deadline, never our buffered one. */
  freeCancelUntilUtc: string | null;
  termsAck: boolean;
  onTermsAck: (v: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
  onBookAnother: () => void;
}) {
  const r = props.rate;
  /**
   * The supplier's side of a sell price.
   *
   * We are invoiced the net and we hold the net; the client's total is ours to
   * charge. Both the held-rate line and the Confirm button read this one
   * function so they can never state different money for the same booking.
   * Markup is a percentage of net, so net is the total less that percentage; a
   * fixed markup subtracts instead. Null when we cannot say.
   */
  const netOfSell = (amount?: number | null): number | null => {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
    const mk = r.pricing?.markup;
    // Sell = net + markup, then the card fee on top of that. Back the card
    // fee out first or the "net" we state is short by the fee's markup share.
    const card = Number(r.pricing?.cardSurcharge?.percent) || 0;
    const markedUp = amount / (1 + card / 100);
    if (mk?.type === 'percentage' && Number(mk.value) > 0) return markedUp / (1 + Number(mk.value) / 100);
    if (typeof mk?.amount === 'number') return markedUp - mk.amount;
    return null;
  };
  const totalAdults = props.rooms.reduce((s, x) => s + x.adults, 0);
  const totalChildren = props.rooms.reduce((s, x) => s + x.childrenAges.length, 0);
  return (
    <>
      {/* dimmed backdrop */}
      <div
        onClick={props.onClose}
        style={{
          position: 'fixed', inset: 0,
          background: 'rgba(15, 15, 15, 0.34)',
          zIndex: 70
        }}
      />
      <aside
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: 'min(480px, 100vw)',
          background: 'var(--c-bg)',
          borderLeft: '1px solid var(--c-line)',
          boxShadow: '-16px 0 36px rgba(0,0,0,0.10)',
          display: 'flex', flexDirection: 'column',
          zIndex: 80
        }}
      >
        {/* header */}
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--c-line)', background: 'var(--c-bg-soft)', display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              {props.result
                ? (r.onRequest ? 'Request submitted' : 'Booking confirmed')
                : (r.onRequest ? 'Request on behalf of customer' : 'Book on behalf of customer')}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {props.hotel?.name} · {props.checkIn} → {props.checkOut}
            </div>
          </div>
          <button onClick={props.onClose} style={{ ...iconBtnStyle, padding: 6 }} aria-label="Close">
            <ArrowLeft size={14} />
          </button>
        </div>

        {/* body */}
        <div style={{ flex: 1, overflow: 'auto', padding: 18 }}>
          {/* rate summary */}
          <div className="c-card" style={{ padding: 12, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{r.roomTypeName}</div>
            <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)', marginBottom: 10 }}>
              {r.ratePlan} · {r.refundable == null
                ? <span style={{ color: 'var(--c-fg-soft)' }}>Terms on request</span>
                : r.refundable
                  ? <span style={{ color: 'var(--c-success)' }}>Refundable</span>
                  : <span style={{ color: 'var(--c-danger)' }}>Non-refundable</span>} · {supplierName(r.supplier)}
            </div>
            {/* ETG cert §6 — full tax transparency for B2B.
                Sell total already contains supplier-included taxes
                (included_by_supplier:true). We show those inline as
                "of which" rows for consultant transparency, then
                excluded taxes as separate line items added on top. */}
            {(() => {
              // Quote in the currency RateHawk will actually invoice.
              // Their AU contract bills AUD (payment_types[0].currency_code);
              // the USD we also receive is a conversion we asked for and
              // appears on no invoice. audSource 'supplier' marks the rates
              // where the AUD is theirs, not ours.
              const nativeIsReal = r.pricing?.audSource !== 'supplier';
              const inAud = !nativeIsReal && typeof r.pricing.aud?.totalAmount === 'number';
              const cur = inAud ? 'AUD' : (r.pricing.currency || 'USD');
              const sellTotal = inAud
                ? (r.pricing.aud?.totalAmount || 0)
                : (r.pricing.sell?.totalAmount || 0);
              const netTotal = inAud
                ? (r.pricing.net?.aud?.totalAmount ?? null)
                : (r.pricing.net?.totalAmount ?? null);
              const included = r.taxes?.included || [];
              // Every excluded tax is settled at the property — excludedAtHotel
              // is the foreign-currency subset of this same list, so listing
              // both printed "1,000 JPY + 1,000 JPY" for one city tax.
              const excluded = r.taxes?.excluded || [];
              // Taxes come back in the rate's own currency. When we quote AUD,
              // the rate's currency is a conversion we asked for, so a tax in
              // it has to move by the same ratio or the VAT line reads USD
              // under an AUD total. A tax in any other currency (a city tax in
              // yen) is real local money and stays as it is.
              const taxScale = inAud && r.pricing.sell?.totalAmount
                ? sellTotal / r.pricing.sell.totalAmount
                : 1;
              const rateCur = String(r.pricing.currency || '').toUpperCase();
              const inDisplayCur = (t: { currency?: string }) =>
                !t.currency || String(t.currency).toUpperCase() === rateCur;
              const hasIncluded = included.length > 0;
              const hasExcluded = excluded.length > 0;
              // Card fee sits inside sell (engine addCardFee). Shown on its
              // own line and kept out of the markup so the box adds up.
              const card = r.pricing.cardSurcharge;
              const cardPct = Number(card?.percent) || 0;
              const cardAmt = cardPct > 0
                ? (inAud ? (typeof card?.aud === 'number' ? card.aud : null) : (card?.amount ?? null))
                : 0;
              const markupAmount = netTotal != null
                ? sellTotal - netTotal - (cardAmt || 0)
                : (r.pricing.markup?.amount ?? null);
              const markupPct = r.pricing.markup?.value ?? null;
              const prettify = (t: { name?: string; type?: string }) =>
                String(t.name || t.type || 'Tax').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
              const row = (label: React.ReactNode, value: React.ReactNode, style: React.CSSProperties = {}) => (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, color: 'var(--c-fg-soft)', ...style }}>
                  <span>{label}</span>
                  <span style={{ fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>{value}</span>
                </div>
              );
              return (
                <div style={{ display: 'grid', gap: 6 }}>
                  {/* Net first. On the trade side the consultant is working out
                      margin, so what we are invoiced leads and the client's
                      price is the conclusion. */}
                  {netTotal != null && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                      <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                        Supplier net <span style={{ color: 'var(--c-fg-muted)' }}>(what we are invoiced)</span>
                      </span>
                      <span style={{ fontSize: 19, fontWeight: 700, color: 'var(--c-accent)', fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>
                        {fmtMoney(netTotal)} {cur}
                      </span>
                    </div>
                  )}
                  {hasIncluded && included.map((t, i) => (
                    <div key={`inc-${i}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--c-fg-muted)', paddingLeft: 12 }}>
                      <span>↳ {prettify(t)} <span style={{ fontStyle: 'italic' }}>(already in the rate)</span></span>
                      <span style={{ fontFamily: 'var(--c-mono)' }}>
                        {inDisplayCur(t)
                          ? <>{fmtMoney((t.amount || 0) * taxScale)} {cur}</>
                          : <>{fmtMoney(t.amount)} {String(t.currency).toUpperCase()}</>}
                      </span>
                    </div>
                  ))}
                  {/* What we add and what the client pays, boxed off from the
                      cost above so the two are never read as one running total. */}
                  <div style={{
                    marginTop: 4, padding: '8px 10px', borderRadius: 7,
                    border: '1px solid var(--c-line)', background: 'var(--c-bg-soft)',
                    display: 'grid', gap: 5,
                  }}>
                    {markupAmount != null && row(
                      <>+ Markup{markupPct != null ? ` ${markupPct}%` : ''}</>,
                      <>{fmtMoney(markupAmount)} {cur}</>
                    )}
                    {cardPct > 0 && row(
                      <>+ Card fee {cardPct}%</>,
                      <>{cardAmt != null ? `${fmtMoney(cardAmt)} ${cur}` : 'in price'}</>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                      <span style={{ fontSize: 12, color: 'var(--c-fg-soft)', fontWeight: 600 }}>
                        Total we charge the client
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--c-fg)', fontFamily: 'var(--c-mono)', whiteSpace: 'nowrap' }}>
                        {fmtMoney(sellTotal)} {cur}
                      </span>
                    </div>
                  </div>
                  {hasExcluded && excluded.map((t, i) => <React.Fragment key={`ex-${i}`}>{row(
                    i === 0 ? `Plus, at the hotel: ${atHotelLabel(t, r.transferAtHotel?.type)}` : atHotelLabel(t, r.transferAtHotel?.type),
                    // Same rule as the included taxes: a fee quoted in the
                    // currency we asked RateHawk for is our money in disguise
                    // and converts with the rate. A fee in any other currency
                    // is what the property actually charges at the desk.
                    inDisplayCur(t)
                      ? `${fmtMoney((t.amount || 0) * taxScale)} ${cur}`
                      : `${fmtMoney(t.amount)} ${String(t.currency).toUpperCase()}`,
                    { color: 'var(--c-warn)', paddingLeft: i === 0 ? 0 : 12 }
                  )}</React.Fragment>)}
                  {hasExcluded && (
                    <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', paddingLeft: 12 }}>
                      Settled at the property
                    </div>
                  )}
                  {!hasIncluded && !hasExcluded && (
                    <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', textAlign: 'right' }}>
                      Includes taxes & fees (supplier did not return a breakdown)
                    </div>
                  )}
                </div>
              );
            })()}
            {/* Net and markup now lead the breakdown above, so this line
                carries occupancy only. */}
            <div style={{ marginTop: 6, fontSize: 11, color: 'var(--c-fg-muted)', textAlign: 'right' }}>
              {totalAdults} adult{totalAdults !== 1 ? 's' : ''}{totalChildren ? ` · ${totalChildren} child${totalChildren !== 1 ? 'ren' : ''}` : ''}
            </div>
          </div>

          {/* Prebook status — ETG cert §1.1 ─────────────────────────
              Verifying availability + surfacing any price change
              BEFORE the consultant fills the form. */}
          {props.prebookBusy && (
            <div style={{ padding: '10px 14px', background: 'var(--c-bg-soft)', border: '1px solid var(--c-line)', borderRadius: 6, fontSize: 13, color: 'var(--c-fg-soft)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Loader2 size={14} className="animate-spin" />
              Verifying rate with supplier…
            </div>
          )}
          {props.prebookErr && (() => {
            const f = friendlyRateError(props.prebookErr);
            const btn: React.CSSProperties = {
              background: 'none', border: '1px solid #fecaca', borderRadius: 5, color: 'var(--c-danger)',
              padding: '5px 10px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
            };
            return (
              <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, fontSize: 13, color: 'var(--c-danger)', marginBottom: 12 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>This rate is no longer bookable</div>
                <div style={{ lineHeight: 1.5, color: '#9f1239' }}>{f.message}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  {props.onRefreshRates && (
                    <button onClick={props.onRefreshRates} disabled={props.refreshingRates} style={{ ...btn, opacity: props.refreshingRates ? 0.6 : 1 }}>
                      {props.refreshingRates ? 'Refreshing…' : 'Refresh rates'}
                    </button>
                  )}
                  <button onClick={props.onClose} style={btn}>Pick another</button>
                </div>
              </div>
            );
          })()}
          {!!props.prebook?.changes?.length && (
            // What changed besides the price. Not blocking on its own: the
            // consultant accepts, then books as usual.
            <div style={{
              marginBottom: 14, borderRadius: 10, border: '1px solid #E8DCC4',
              background: 'linear-gradient(180deg, #FDFAF0 0%, #FAF4E2 100%)', padding: '14px 16px 12px'
            }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 700,
                letterSpacing: '0.08em', color: '#9B7B33', textTransform: 'uppercase', marginBottom: 8
              }}>
                <AlertTriangle size={12} /> The supplier changed this rate
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#3F2F0E', lineHeight: 1.5 }}>
                {props.prebook.changes.map((c, i) => <li key={`${c.field}-${i}`}>{c.message}</li>)}
              </ul>
              {!props.acceptedNewPrice && !props.prebook.supplierFlaggedChange && (
                <button
                  onClick={props.onAcceptNewPrice}
                  style={{
                    width: '100%', marginTop: 12, padding: '10px 14px', borderRadius: 8,
                    background: '#9B7B33', color: 'white', border: 0, fontWeight: 600, fontSize: 13, cursor: 'pointer'
                  }}
                >
                  Accept the new terms
                </button>
              )}
              {!props.acceptedNewPrice && props.prebook.supplierFlaggedChange && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#7A6635' }}>Accepting the new net below accepts these too.</div>
              )}
            </div>
          )}
          {props.prebook?.supplierFlaggedChange && !props.acceptedNewPrice && (
            // Premium price-change banner — ported from B2C ReserveSidebar
            // for consistency across audiences. Same cert evidence on
            // both flows. Brand-gold accent, serif numbers, single
            // primary CTA.
            <div style={{
              marginBottom: 14,
              borderRadius: 10,
              border: '1px solid #E8DCC4',
              background: 'linear-gradient(180deg, #FDFAF0 0%, #FAF4E2 100%)',
              padding: '16px 16px 14px',
              boxShadow: '0 1px 2px rgba(155, 123, 51, 0.08)'
            }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 6,
                fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em',
                color: '#9B7B33', textTransform: 'uppercase', marginBottom: 10
              }}>
                <AlertTriangle size={12} /> Rate updated by supplier
              </div>
              <div style={{
                display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
                paddingBottom: 10, marginBottom: 10, borderBottom: '1px solid #E8DCC4'
              }}>
                <span style={{ fontSize: 12.5, color: '#7A6635' }}>Previous net</span>
                <span style={{
                  fontSize: 13.5, color: '#9C8B5D',
                  textDecoration: 'line-through', fontFamily: 'Georgia, serif'
                }}>
                  {fmtMoney(netOfSell(props.prebook.originalPrice) ?? props.prebook.originalPrice ?? undefined)} {props.prebook.currency}
                </span>
              </div>
              <div style={{
                display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
                marginBottom: 12
              }}>
                <span style={{ fontSize: 13, color: '#3F2F0E', fontWeight: 600 }}>New net</span>
                <span style={{
                  fontSize: 22, color: '#3F2F0E', fontWeight: 600,
                  fontFamily: 'Georgia, serif', letterSpacing: '-0.01em'
                }}>
                  {fmtMoney(netOfSell(props.prebook.newPrice) ?? props.prebook.newPrice ?? undefined)} {props.prebook.currency}
                </span>
              </div>
              {/* The client's price follows the new net, at the same markup.
                  Here for information: the number being agreed is the net. */}
              <div style={{
                display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
                marginBottom: 12, fontSize: 12, color: '#7A6635'
              }}>
                <span>Client price becomes</span>
                <span style={{ fontFamily: 'var(--c-mono)' }}>
                  {fmtMoney(props.prebook.newPrice ?? undefined)} {props.prebook.currency}
                </span>
              </div>
              <button
                onClick={props.onAcceptNewPrice}
                style={{
                  width: '100%', padding: '10px 14px', borderRadius: 8,
                  background: '#9B7B33', color: 'white', border: 0,
                  fontWeight: 600, fontSize: 13, cursor: 'pointer'
                }}
              >
                Accept new net of {fmtMoney(netOfSell(props.prebook.newPrice) ?? props.prebook.newPrice ?? undefined)} {props.prebook.currency}
              </button>
            </div>
          )}
          {props.prebook && !props.prebook.supplierFlaggedChange && !props.prebook.skipped && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 12px', borderRadius: 6, marginBottom: 12,
              background: '#FAF7EE', borderLeft: '3px solid #9B7B33',
              fontSize: 12, color: '#5C4A1F'
            }}>
              <CheckCircle2 size={13} style={{ color: '#9B7B33' }} />
              {(() => {
                // What the supplier holds is their rate, not our sell price.
                const held = (props.prebook.newPrice ?? props.prebook.originalPrice) ?? undefined;
                const net = netOfSell(held);
                return net != null
                  ? <>Rate held at <strong style={{ color: '#3F2F0E' }}>net {fmtMoney(net)} {props.prebook.currency}</strong></>
                  : <>Rate held at <strong style={{ color: '#3F2F0E' }}>{fmtMoney(held)} {props.prebook.currency}</strong></>;
              })()}
            </div>
          )}

          {/* HELD FOR APPROVAL view */}
          {props.result?.pendingApproval && (
            <div style={{ padding: '12px 14px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 6, fontSize: 13.5, lineHeight: 1.5 }}>
              <div style={{ fontWeight: 700, color: '#92400e', marginBottom: 4 }}>Sent for approval. Nothing is booked yet.</div>
              <div>{props.result.message}</div>
              <div style={{ marginTop: 6 }}>Approval #{props.result.approvalId}. An admin approves or rejects it on <a href="/console/approvals" style={{ textDecoration: 'underline' }}>Approvals</a>; the price is checked again then. Don&apos;t confirm it to the client until it is approved.</div>
            </div>
          )}

          {/* SUCCESS view */}
          {props.result && !props.result.pendingApproval && (
            <div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 6, color: 'var(--c-success)', fontSize: 13.5, fontWeight: 700, marginBottom: 14 }}>
                <CheckCircle2 size={16} /> {r.onRequest ? 'Request submitted' : 'Booking confirmed'}
                {r.onRequest && (
                  <span style={{ display: 'block', marginTop: 4, fontSize: 11.5, fontWeight: 500, color: 'var(--c-warn)' }}>
                    Awaiting hotel confirmation — do not charge the client yet.
                  </span>
                )}
              </div>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <Row label="Status"           value={String(props.result.status || '—')} />
                <Row label="Supplier order"   value={String(props.result.bookingId || props.result.confirmationNumber || '—')} />
                <Row label="Partner order"    value={String(props.result.partnerOrderId || '—')} mono />
                <Row label="Internal booking" value={String(props.result.internalBookingId || '—')} mono />
                <Row label="Total"            value={`${props.result.totalAmount || '—'} ${props.result.currency || ''}`} />
                <Row label="Guest"            value={`${props.result.guestInfo?.firstName || ''} ${props.result.guestInfo?.lastName || ''}`} />
                {/* ETG cert §9 — multi-room composition. Read from
                    the rooms[] state (true per-room) rather than the
                    supplier echo, which only carries the lead-guest
                    block. Matches what the consultant entered. */}
                {(() => {
                  const totalAdults   = props.rooms.reduce((s, r) => s + (r.adults || 0), 0);
                  const totalChildren = props.rooms.reduce((s, r) => s + ((r.childrenAges || []).length), 0);
                  const composition = [
                    `${totalAdults}A`,
                    totalChildren > 0 ? `${totalChildren}C` : null,
                    `${props.rooms.length} room${props.rooms.length === 1 ? '' : 's'}`
                  ].filter(Boolean).join(' · ');
                  return <Row label="Guests & rooms" value={composition} />;
                })()}
              </div>
            </div>
          )}

          {/* FORM view */}
          {!props.result && (
            <>
              {props.error && (
                <div style={{ marginBottom: 12, padding: '10px 12px', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, color: 'var(--c-danger)', fontSize: 13, display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <AlertTriangle size={14} style={{ marginTop: 2, flexShrink: 0 }} />
                  <span>{props.error}</span>
                </div>
              )}
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--c-fg-soft)', textTransform: 'uppercase', letterSpacing: 0.05, marginBottom: 10 }}>
                Customer details
              </div>
              <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr' }}>
                <div>
                  <label style={labelStyle}>First name</label>
                  <input style={inputStyle} value={props.custFirst} onChange={(e) => props.setCustFirst(e.target.value)} placeholder="First" />
                </div>
                <div>
                  <label style={labelStyle}>Last name</label>
                  <input style={inputStyle} value={props.custLast} onChange={(e) => props.setCustLast(e.target.value)} placeholder="Last" />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={labelStyle}>Email</label>
                  <input style={inputStyle} type="email" value={props.custEmail} onChange={(e) => props.setCustEmail(e.target.value)} placeholder="customer@example.com" />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={labelStyle}>Phone</label>
                  <input style={inputStyle} type="tel" value={props.custPhone} onChange={(e) => props.setCustPhone(e.target.value)} placeholder="+61 ..." />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={labelStyle}>Citizenship</label>
                  <div style={{ ...inputStyle, background: 'var(--c-bg-soft)', color: 'var(--c-fg-soft)' }}>
                    {props.citizenship} (set on search)
                  </div>
                </div>
              </div>

              {/* ETG cert §5 — per-room lead-guest names. Only shown
                  for multi-room bookings. */}
              {props.extraRoomGuests.length > 0 && (
                <>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--c-fg-soft)', textTransform: 'uppercase', letterSpacing: 0.05, marginTop: 16, marginBottom: 6 }}>
                    Lead guest in each additional room
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginBottom: 10, lineHeight: 1.5 }}>
                    Hotels require a real name for the lead guest in each room. The customer above is the lead guest in Room 1.
                  </div>
                  {props.extraRoomGuests.map((rg, i) => (
                    <div key={i} style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-soft)', marginBottom: 6 }}>Room {i + 2}</div>
                      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr' }}>
                        <div>
                          <label style={labelStyle}>First name</label>
                          <input
                            style={inputStyle}
                            value={rg.firstName}
                            onChange={(e) => props.setExtraRoomGuests(props.extraRoomGuests.map((x, j) => j === i ? { ...x, firstName: e.target.value } : x))}
                            placeholder="First"
                          />
                        </div>
                        <div>
                          <label style={labelStyle}>Last name</label>
                          <input
                            style={inputStyle}
                            value={rg.lastName}
                            onChange={(e) => props.setExtraRoomGuests(props.extraRoomGuests.map((x, j) => j === i ? { ...x, lastName: e.target.value } : x))}
                            placeholder="Last"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>

        {/* footer / action */}
        <div style={{ padding: 14, borderTop: '1px solid var(--c-line)', display: 'flex', gap: 8 }}>
          {props.result ? (
            <>
              <button className="c-btn" onClick={props.onBookAnother} style={{ flex: 1, justifyContent: 'center' }}>
                Book another rate
              </button>
              <button className="c-btn c-btn-primary" onClick={props.onClose} style={{ flex: 1, justifyContent: 'center' }}>
                Done
              </button>
            </>
          ) : (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {props.refundableNow === false && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.45, color: 'var(--c-danger)', fontWeight: 600, padding: '8px 10px', border: '1px solid var(--c-danger)', borderRadius: 6 }}>
                <input type="checkbox" checked={props.termsAck} onChange={(e) => props.onTermsAck(e.target.checked)} style={{ marginTop: 2 }} />
                <span>I understand this rate is non-refundable. The full amount is charged and can&apos;t be refunded.</span>
              </label>
            )}
            {props.refundableNow == null && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.45, color: 'var(--c-fg-soft)', padding: '8px 10px', border: '1px solid var(--c-line)', borderRadius: 6 }}>
                <input type="checkbox" checked={props.termsAck} onChange={(e) => props.onTermsAck(e.target.checked)} style={{ marginTop: 2 }} />
                <span>Cancellation terms not confirmed by the supplier. I&apos;ve checked them.</span>
              </label>
            )}
            {props.refundableNow === true && props.freeCancelUntilUtc && (
              <div style={{ fontSize: 12, color: 'var(--c-success)' }}>
                Free cancellation until {fmtCancelDate(props.freeCancelUntilUtc)}
              </div>
            )}
            <button
              className="c-btn c-btn-primary"
              onClick={props.onConfirm}
              // Gated on canSubmit: must have a prebookHash AND the
              // consultant must have accepted any price change. Without
              // a hash the booking would 400 at the supplier; without
              // accepting price change ETG §1.1 would flag the booking.
              disabled={props.busy || !props.canSubmit}
              title={!props.canSubmit
                ? (props.refundableNow !== true && !props.termsAck ? 'Tick the box above to continue' : 'Verifying rate or awaiting price-change confirmation')
                : ''}
              style={{ justifyContent: 'center', opacity: props.canSubmit ? 1 : 0.6 }}
            >
              {props.busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {props.busy ? 'Booking…' : (() => {
                // Use the prebook-locked newPrice whenever it's
                // present — silent shifts must show on the Confirm
                // button so the consultant sees the real total. Was
                // gated on priceChanged before, which hid moves
                // RateHawk didn't flip the banner flag for.
                // This button must read the same number we POST as
                // expectedTotalAmount, so it asks quotedTotal rather than
                // re-deriving it — the duplicate arithmetic here was one FX
                // multiply away from disagreeing with the booking. It adds
                // nothing to the rate: excluded taxes are settled at the
                // property and are itemised above.
                const q = quotedTotal(r, props.prebook?.newPrice, props.prebook?.currency);
                // Tina, 29 Sep: the supplier invoices us the net, so that is
                // the number to confirm against. The client's total is already
                // above, under "Total we charge the client" — repeating it here
                // made the button read like the amount we pay.
                //
                // Derived from the quoted total rather than read off the rate,
                // so a price change at prebook moves both together: markup is a
                // percentage of net, so net is the quoted total less that
                // percentage. A fixed markup subtracts instead.
                const net = netOfSell(q.amount);
                const verb = r.onRequest ? 'Send request' : 'Confirm';
                return net != null
                  ? `${verb} · Net ${fmtMoney(net)} ${q.currency}`
                  : `${verb} · ${fmtMoney(q.amount)} ${q.currency}`;
              })()}
            </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

function FactCell({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ background: 'var(--c-bg-soft)', border: '1px solid var(--c-line-soft)', borderRadius: 6, padding: '8px 10px' }}>
      <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', textTransform: 'uppercase', letterSpacing: 0.04, fontWeight: 700, marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 13, color: 'var(--c-fg)' }}>{value}</div>
    </div>
  );
}

/* ------- Work the markup % back from the price you want to sell at ------- */
/**
 * Setting a markup means deciding what a stay should sell for, then working the
 * percentage back out on a calculator. This does that arithmetic, in the shape
 * Tina asked for on 2026-10-15: "adjust price ___ to $___ based on net $___,
 * the mark up is ___% (=(selling price - net)/net)".
 *
 * Both figures are pre-filled and both can be changed. The price starts at
 * what the stay sells for now and the net at what it costs us, which are the
 * two numbers already on screen; typing over either is the point, because the
 * rate she is pricing is not always the cheapest one loaded.
 *
 * A markup below zero is a real answer, not an error. She prices some rates
 * under what they came in at, and an earlier version of this refused to hand
 * that number over: "I'm selling at a lower rate, it should be negative".
 *
 * Totals for the searched stay, in AUD, matching "our cost" and "guest pays"
 * on the rate rows: what the guest pays at the resort is in both.
 */
function PriceToMarkup({ netAud, sellAud, atResortAud = 0, cardPct = 0, actionLabel = 'Use', busy, onApply }: {
  netAud?: number | null;
  sellAud?: number | null;
  /** Part of both figures the guest pays at the resort: no markup on it. */
  atResortAud?: number;
  /** Card fee the engine adds on top of the markup; backed out so the price
      typed is the price that shows. */
  cardPct?: number;
  actionLabel?: string;
  busy?: boolean;
  onApply: (pct: number) => void;
}) {
  const asMoney = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n.toFixed(2) : '';
  };
  const [price, setPrice] = useState(() => asMoney(sellAud));
  const [net, setNet] = useState(() => asMoney(netAud));
  // Re-prime whenever new figures arrive (another hotel, or a Re-check with
  // new dates). Typing never changes these props, so nothing half-typed is
  // lost; the old "touched" latch kept the first stay's figures after the
  // dates changed (Tina, Waldorf, Nov 2026).
  useEffect(() => {
    setPrice(asMoney(sellAud));
    setNet(asMoney(netAud));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellAud, netAud]);

  const netNum = Number(net);
  const priceNum = Number(price);
  const ready = Number.isFinite(netNum) && netNum > 0 && price !== '' && Number.isFinite(priceNum);
  const card = Number(cardPct) > 0 ? Number(cardPct) : 0;
  const pct = ready ? markupForPrice(priceNum, netNum, atResortAud, card) : null;

  const money = (set: (v: string) => void, value: string, label: string) => (
    <input
      className="c-input" type="number" step="0.01" aria-label={label}
      style={{ maxWidth: 104 }} placeholder="A$" value={value}
      onChange={(e) => set(e.target.value)}
    />
  );

  return (
    <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--c-line)' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
        <span>Guest pays</span>
        {money(setPrice, price, 'Price it should sell at, AUD')}
        <span>based on our cost</span>
        {money(setNet, net, 'What the stay costs us, AUD')}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6, fontSize: 12 }}>
        <span>The markup is</span>
        <span className="c-mono" style={{ fontSize: 14, fontWeight: 700, color: pct != null && pct < 0 ? '#b45309' : 'var(--c-fg)' }}>
          {pct == null ? '—' : `${pct}%`}
        </span>
        {pct != null && (
          <button type="button" className="c-btn" style={{ padding: '3px 10px', fontSize: 11 }}
            disabled={busy} onClick={() => onApply(pct)}>
            {busy ? 'Saving…' : actionLabel}
          </button>
        )}
        {pct != null && pct < 0 && (
          <span style={{ fontSize: 11, color: '#b45309' }}>below net</span>
        )}
        {card > 0 && (
          <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>plus {card}% card fee on top</span>
        )}
      </div>
      {pct != null && (
        <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>
          At {pct}% the guest pays {fmtMoney(Math.round(priceAtMarkup(pct, netNum, atResortAud, card)))} AUD
          {atResortAud > 0 ? `, incl. ${fmtMoney(Math.round(atResortAud))} at the resort (no markup on that)` : ''}
        </div>
      )}
      {!(Number.isFinite(Number(netAud)) && Number(netAud) > 0) && (
        <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>
          Nothing is loaded to start from. Search dates for this hotel, or type the net yourself.
        </div>
      )}
    </div>
  );
}

// Suggested room pairs for the open hotel. Each one is the same room from
// Hummingbird and RateHawk until someone says otherwise; until it is
// confirmed, the two rates stay on separate cards.
function RoomMatchCheck({ pairs, onReview }: {
  pairs: Array<{ id: number; hb_room_name: string; rh_room_name: string }>;
  onReview: (row: { id: number; hb_room_name: string; rh_room_name: string }, status: 'confirmed' | 'rejected') => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ border: '1px solid var(--c-line)', borderRadius: 8, padding: '8px 12px', margin: '12px 0', background: 'var(--c-bg)' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{ all: 'unset', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
      >
        {open ? '▾' : '▸'} {pairs.length} room match{pairs.length === 1 ? '' : 'es'} to check
        <span style={{ fontWeight: 400, color: 'var(--c-fg-soft)' }}> · same room at both suppliers?</span>
      </button>
      {open && (
        <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
          {pairs.map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, flexWrap: 'wrap' }}>
              <span style={{ flex: '1 1 260px' }}>
                {p.hb_room_name} <span style={{ color: 'var(--c-fg-soft)' }}>(Hummingbird)</span>
                {' = '}
                {p.rh_room_name} <span style={{ color: 'var(--c-fg-soft)' }}>(RateHawk)</span>
              </span>
              <button className="c-btn c-btn-primary" onClick={() => onReview(p, 'confirmed')}>Same room</button>
              <button className="c-btn" onClick={() => onReview(p, 'rejected')}>Different</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
