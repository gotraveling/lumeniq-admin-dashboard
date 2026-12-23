'use client';

/**
 * /console/hotels/collections — create & curate the editorial hotel collections that
 * render at firstclass.com.au/luxury-hotels/collections/[slug].
 *
 * Reads hit the public hotel-api directly (collections reads are unauthenticated,
 * same convention as the editorial editor). Writes go through /api/admin/collections
 * so the COLLECTIONS_ADMIN_KEY stays server-side.
 *
 * Hotels are pinned by the stable internal hotel_id (survives supplier re-sync),
 * with optional per-hotel editorial/offer overrides layered on top.
 */
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { PromoLinkBuilder } from './PromoLinkBuilder';
import { KeyDatesCard, type KeyDate } from './KeyDatesCard';
import { PlacesEditor } from './PlacesEditor';
import { BrowseHotelsPanel, type BrowsePick } from './BrowseHotelsPanel';
import HotelInterests, { BulkInterestSuggest, InterestsReview } from '@/components/console/HotelInterests';
import { STAR_OPTIONS } from '@/lib/starOptions';
import HotelText from '@/components/HotelText';
import HotelPhotos from '@/components/HotelPhotos';
import { changedFields, collectionChanges, conflictLines, type Conflict } from '@/lib/collectionChanges';
import { FolderOpen, Plus, Trash2, ArrowUp, ArrowDown, Save, X, RefreshCw, ChevronDown, ChevronUp, ChevronRight, Activity } from 'lucide-react';

const HOTEL_API = process.env.NEXT_PUBLIC_HOTEL_API_URL
  || 'https://hotel-api-91901273027.australia-southeast1.run.app';

interface CollectionListRow {
  id: number; slug: string; title: string; subtitle?: string;
  status: 'draft' | 'published'; hotelCount: number; updatedAt?: string;
  type?: string; searchDestination?: string | null; tags?: string[]; previousSlugs?: string[];
  /** Pinned hotel names, and their cities/countries, so the search finds a
   *  collection by what is in it ("ritz", "japan"), not only by its title. */
  hotelNames?: string[]; places?: string[]; ruleText?: string | null;
  /** The country most of its hotels are in; null for theme collections. */
  country?: string | null;
}
/** One competitor price Tina checked for a hotel in this collection. */
interface CompetitorRate {
  name?: string | null; rate?: number | string | null; currency?: string | null;
  includes?: string | null; checkedOn?: string | null;
  audApprox?: number | null;   // worked out by the API, read-only
}
interface CompetitorCheck {
  basis?: string | null;       // "7 nights · Beach Villa · Dec 2026"
  competitors?: CompetitorRate[];
  ourOffer?: { fromUsd?: number | string | null; inclusions?: string | null; audApprox?: number | null };
  saving?: { aud: number; vs?: string | null } | null;
  fx?: { usdAud?: number | null; asAt?: string | null };
}
/** Console-only facts per hotel, from GET /api/collections/:id/admin. */
interface HotelInsight {
  markup: { min: number; max: number; label: string; standard: boolean };
  specials: { source: 'supplier' | 'hotel'; name: string | null; discountPct: number | null; bookBy?: string | null }[];
  rank: number;
}

/** Tina's fixed rank steps. Higher comes first; applies wherever the hotel
 *  appears publicly, not just this collection (it lives on the hotel). */
const RANK_OPTIONS: { value: number; label: string }[] = [
  // Order only. "Secondary" and "Featured" used to be in these labels, and
  // picking "3 · Secondary" to make a card smaller moved the hotel to the TOP
  // (Tina, Lima, Nov 2026). Card size is the Main / Secondary choice beside it.
  { value: 0, label: 'Order: automatic' },
  { value: 1, label: 'Order: 1 · a little higher' },
  { value: 3, label: 'Order: 3 · higher' },
  { value: 5, label: 'Order: 5 · top' },
];

/** Same rules the hotel-api applies, so what she sees is what gets saved. */
function slugify(v: string) {
  return v.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
}

/** Sister properties that should always sit next to each other in a list
 *  (Tina: Joali and Joali Being). Each pattern pulls its later matches up to
 *  sit directly under the first one, within the same section and visibility. */
const SISTER_GROUPS: RegExp[] = [/\bjoali\b/i];
function keepSistersTogether<T extends { name?: string; sectionId?: number | null; hidden?: boolean }>(hotels: T[]): T[] {
  let out = [...hotels];
  for (const re of SISTER_GROUPS) {
    const first = out.findIndex((h) => re.test(h.name || ''));
    if (first < 0) continue;
    const anchor = out[first];
    const same = (h: T) => re.test(h.name || '') && (h.sectionId ?? null) === (anchor.sectionId ?? null) && !!h.hidden === !!anchor.hidden;
    const members = out.filter((h, i) => i > first && same(h));
    if (!members.length) continue;
    const rest = out.filter((h) => !members.includes(h));
    const at = rest.indexOf(anchor) + 1;
    out = [...rest.slice(0, at), ...members, ...rest.slice(at)];
  }
  return out;
}
/** The order the public page shows: main list first, then each section in
 *  turn, Secondary below Main within each, hidden last. Stable, so Tina's
 *  order inside each group is kept. Picking a section on a card moves the card
 *  under that section's heading straight away (Tina, Dec 2026: "not moving"). */
function inPageOrder<T extends { tier?: string; hidden?: boolean; sectionId?: number | null }>(
  hotels: T[], sections: Array<{ id?: number }> | undefined,
): T[] {
  const group = (h: T) => {
    if (h.sectionId == null) return 0;
    const k = (sections || []).findIndex((sec, j) => (sec.id ?? -(j + 1)) === h.sectionId);
    return k < 0 ? 0 : k + 1;
  };
  const rank = (h: T) => (h.hidden ? 1e6 : group(h) * 2 + (h.tier === 'secondary' ? 1 : 0));
  return hotels.map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map((x) => x.h);
}
/** One priced package on a hotel card. Every field is rendered by
 *  CollectionView's PackageBlock — nothing stored that the page ignores. */
interface CollectionPackage {
  summary?: string;        // "Stay 7 nights, pay for 5"
  inclusions?: string;
  ourOffer?: string;       // the headline price, e.g. "US$8,210"
  audApprox?: string;      // "approx AU$11,980"
  hotelRate?: string;      // struck through above ours
  competitorsNote?: string;
  saving?: string;         // rendered as "Save …"
  basis?: string;          // "based on Sep 2026 stay"
}
interface CollectionMarketing {
  recommend_rank?: number | null;
  /** Advertised example stay length for this hotel; overrides the collection's
   *  campaign length. Read here so the month grid prices the length the card
   *  actually shows. */
  package_nights?: number | null;
}
/** Which offer this card advertises. A decision, not a snapshot: no price, no
 *  promo wording and no "was" figure is ever stored — those are resolved live
 *  at render, so a choice survives while the numbers stay current. Keyed on the
 *  travel window and rate shape, because a rate often carries no offer at all
 *  and an offer name is a label the supplier can retitle. */
interface OfferSelection {
  mode: 'auto' | 'manual';
  month?: string;        // 'YYYY-MM'
  nights?: number;
  board?: string;
  transfer?: string;
  offerName?: string;    // display only, never matched on
}
interface CollectionHotel {
  /** The saved row and its stored place; absent until the first save. */
  rowId?: number; sortOrder?: number;
  hotelId?: number; name: string; atoll?: string;
  /** The hotel's photos, for the list. Changed on the hotel, not here. */
  image?: string; images?: string[];
  /** Which group this card sits in; null/absent = the main list. */
  sectionId?: number | null;
  offer?: string; bookBy?: string; editorial?: string; whyThisHotel?: string; customisable?: boolean;
  hidden?: boolean;
  /** 'secondary' = the smaller card, two to a row. Absent = main. */
  tier?: 'secondary';
  /** Already round-tripped through this editor untyped — the load assigns the
   *  API's hotels wholesale and the save sends them back whole, and hotel-api
   *  persists it to collection_hotels.package. There was simply no UI, which is
   *  why Soneva Fushi still reads "[Price — TBC]" on the live collection. */
  packages?: CollectionPackage[];
  marketing?: CollectionMarketing | null;
  offerSelection?: OfferSelection | null;
  competitor?: CompetitorCheck | null;
  /** Set when the rank was changed here; saved to the hotel on Save. */
  rankDirty?: boolean;
  /** Why it is hidden in this collection. Staff only: it comes from the
   *  key-guarded admin read, never from the public one. */
  hiddenReason?: string;
  hiddenReasonBy?: string | null; hiddenReasonAt?: string | null;
  /** Our rating (null = use the supplier's). Lives on the hotel, so it is the
   *  same value as Manage hotel and applies wherever the hotel appears. */
  starRating?: number | null;
  starRatingOverride?: number | null;
  supplierStarRating?: number | null;
  /** Set when the stars were changed here; saved to the hotel on Save. */
  starsDirty?: boolean;
}
/** A saved "Why hidden" note, from GET /api/collections/:id/admin. */
interface HiddenReason {
  hotelId: number | null; name: string; sectionId: number | null;
  reason: string; by: string | null; at: string | null;
}
/** "tina, 20 Dec 2026" under a saved note. */
function hiddenBy(h: CollectionHotel): string {
  if (!h.hiddenReason || !h.hiddenReasonAt) return '';
  const when = new Date(h.hiddenReasonAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  return `Last saved ${h.hiddenReasonBy ? `by ${h.hiddenReasonBy.split('@')[0]}, ` : ''}${when}`;
}
function withHiddenReasons(hotels: CollectionHotel[], reasons: HiddenReason[]): CollectionHotel[] {
  if (!reasons.length) return hotels;
  return hotels.map((h) => {
    const r = reasons.find((x) => (x.hotelId != null ? x.hotelId === h.hotelId : !h.hotelId && x.name === (h.name || ''))
      && (x.sectionId ?? null) === (h.sectionId ?? null));
    return r ? { ...h, hiddenReason: r.reason, hiddenReasonBy: r.by, hiddenReasonAt: r.at } : h;
  });
}
interface NearPlace { id: number; name: string; city?: string | null; kind?: string }
interface CollectionFull {
  id: number; slug: string; title: string; subtitle?: string; heroImage?: string;
  /** Header video; heroImage is its poster (shown while it loads). */
  heroVideo?: string | null;
  /** All header videos in order, at most 3; the first is heroVideo and plays
   *  behind the header, visitors switch to the others with thumbnails. */
  heroVideos?: string[];
  /** Part of the photo the banner shows: 0 top, 100 bottom. Null = middle. */
  heroPosition?: number | null;
  /** Page layout: standard (filters, cards, View More) or brand (one brand:
   *  brand label, compare row, brand story, specialist ending). Absent when the
   *  hotel-api predates it, and then never sent. */
  template?: 'standard' | 'brand' | 'destination';
  intro: string[]; memberBenefit?: string; quoteRef?: string; searchDestination?: string;
  campaignMinStay?: number | null; campaignPackageNights?: number | null;
  campaignAdvertiseFrom?: string | null; campaignAdvertiseTo?: string | null;
  travelGuideLabel?: string; travelGuideUrl?: string; travelGuideIntro?: string; inclusionsNote?: string;
  /** Main place (the Parthenon): each hotel card shows its walk to it, up to
   *  30 minutes. Absent when the hotel-api predates it, and then never sent. */
  nearPlace?: NearPlace | null;
  /** Load More list under the curated hotels (null = off). Absent when the
   *  hotel-api predates it, and then never sent back on save. */
  moreRule?: MoreRule | null;
  /** Important / conference dates under the website's travel window. Absent
   *  when the hotel-api predates it, and then never sent on save. */
  keyDates?: KeyDate[];
  /** Months the cards quote (the prewarm job prices every day in them; the
   *  website and the daily card check read the same). own=false: the default,
   *  May to September. Absent when the hotel-api predates it, and then never sent. */
  lowSeason?: { fromMonth: number; toMonth: number; own: boolean } | null;
  /** Team-only note (never on the website; the AI assistant reads it).
   *  Absent until the hotel-api has the column, and then never sent on save. */
  internalNotes?: string | null;
  status: 'draft' | 'published'; hotels: CollectionHotel[];
  sections?: CollectionSection[];
  tags?: string[];
}
/** A named group on the page, e.g. "Turkish Airlines free stopover hotels". */
interface MoreRule {
  meiliFilters: string[]; minStars: number | null; excludePropertyTypes: string[]; batch: number;
}
/** Small, cheap property types left out of a luxury Load More list by default. */
const MORE_DEFAULT_EXCLUDE = ['Guesthouse', 'BNB', 'Apartment', 'Mini-hotel', 'Cottages_and_Houses'];
/** "country = Maldives" / 'country = "Sri Lanka"' → the country, else null. */
function moreCountry(rule?: MoreRule | null): string | null {
  const f = rule?.meiliFilters || [];
  if (f.length !== 1) return null;
  const m = f[0].match(/^country\s*=\s*"?([^"]+?)"?\s*$/i);
  return m ? m[1] : null;
}

interface CollectionSection {
  /** Absent until saved — the API hands back the id it created. */
  id?: number;
  title: string;
  intro?: string;
}
interface OfferReportMeta {
  id: number; name: string; region: string | null; rowCount: number; offerCount: number; createdAt: string;
}
interface OfferReportRow {
  hotelId: string; hotelName: string; region?: string | null;
  checkIn: string; nights: number;
  promoName: string | null; discountPct: number | null;
  netTotal: number | null; sellTotal: number | null; currency: string | null;
  board: string | null; transfer: string | null; refundable: boolean | null; supplier: string | null;
  packageSummary?: string | null; packageInclusions?: string | null;
}
interface OfferReport extends OfferReportMeta {
  rows: OfferReportRow[];
}
interface AdminRate {
  pricing?: {
    net?: { aud?: { totalAmount?: number }; totalAmount?: number };
    aud?: { totalAmount?: number };
    sell?: { totalAmount?: number };
    currency?: string;
  };
  grossTotal?: number;
  discountAmount?: number;
  offers?: { name?: string | null }[];
  ratePlan?: string | null;
  transfer?: string | null;
  refundable?: boolean | null;
  supplier?: string | null;
}

const BLANK: CollectionFull = {
  id: 0, slug: '', title: '', subtitle: '', heroImage: '',
  intro: [], memberBenefit: '', quoteRef: '', status: 'draft', hotels: [], heroVideos: [],
};

function money(n?: number | null) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return Number(n).toLocaleString('en-AU', { maximumFractionDigits: 0 });
}

function monthLabel(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 7);
  return d.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
}

function marginOf(row?: OfferReportRow) {
  if (!row || row.netTotal == null || row.sellTotal == null) return Number.NEGATIVE_INFINITY;
  return Number(row.sellTotal) - Number(row.netTotal);
}

function promoteRankOf(hotel: CollectionHotel) {
  return Number(hotel.marketing?.recommend_rank || 0);
}

function betterOfferRow(a?: OfferReportRow, b?: OfferReportRow) {
  if (!a) return b;
  if (!b) return a;
  const marginDiff = marginOf(b) - marginOf(a);
  if (marginDiff !== 0) return marginDiff > 0 ? b : a;
  const discountDiff = Number(b.discountPct || 0) - Number(a.discountPct || 0);
  if (discountDiff !== 0) return discountDiff > 0 ? b : a;
  const aSell = Number(a.sellTotal ?? Infinity);
  const bSell = Number(b.sellTotal ?? Infinity);
  return bSell < aSell ? b : a;
}

function packageFromOfferRow(row: OfferReportRow): CollectionPackage {
  const bits = [
    row.promoName || null,
    row.board || null,
    row.transfer || null,
    row.refundable == null ? null : row.refundable ? 'Refundable' : 'Non-refundable',
  ].filter(Boolean);
  // No currency, no price: guessing AUD over a figure that may be the
  // supplier's own currency puts the wrong number on a collection card.
  const price = row.sellTotal == null || !row.currency ? '' : `${money(row.sellTotal)} ${row.currency}`;
  return {
    summary: row.packageSummary || `${row.nights} nights · ${monthLabel(row.checkIn)}`,
    inclusions: row.packageInclusions || bits.join(' · '),
    ourOffer: price,
    basis: [monthLabel(row.checkIn), row.supplier].filter(Boolean).join(' · '),
  };
}

function nextMonths(n = 6) {
  const out: { key: string; checkIn: string }[] = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 15);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({ key, checkIn: `${key}-15` });
  }
  return out;
}

function addNights(iso: string, nights: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + nights);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function boardOf(ratePlan?: string | null) {
  return String(ratePlan || '').split('·')[0].trim() || null;
}

function stayLengthsFor(collection: CollectionFull) {
  const stays = [collection.campaignPackageNights, collection.campaignMinStay, 3, 4]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0);
  return [...new Set(stays)].slice(0, 4);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchRatesRetry(hotelId: number, qs: string, maxTries = 4): Promise<{ rates: AdminRate[]; throttled: boolean }> {
  let throttled = false;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    try {
      const res = await fetch(`/api/admin/search/rates/${hotelId}?${qs}`);
      const json = await res.json().catch(() => ({}));
      const limited = res.status === 429 || json?.error === 'rate_limit' || json?.error === 'endpoint_exceeded_limit';
      if (limited) {
        throttled = true;
        await sleep(1500 * Math.pow(2, attempt) + Math.random() * 1000);
        continue;
      }
      return { rates: json?.data?.rates || [], throttled };
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return { rates: [], throttled };
}

export default function CollectionsPage() {
  const [list, setList] = useState<CollectionListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CollectionFull | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  // null = every country; '' = theme collections (no country).
  const [countryFilter, setCountryFilter] = useState<string | null>(null);
  // The slug as loaded, so a rename can be spotted and warned about.
  const [originalSlug, setOriginalSlug] = useState<string | null>(null);

  // The editor is a mode of this page, not its own route, so the URL never
  // moved off /console/hotels/collections -- you could not link anyone to the
  // collection you were editing, and a refresh dumped you back on the list.
  // Mirror the open collection into ?slug= and restore from it on load.
  // history.replaceState rather than the router: this is a URL bookmark, not a
  // navigation, and it keeps useSearchParams (and its Suspense requirement)
  // out of a page that is already fully client-side.
  // What is saved, to tell whether the open collection has unsaved changes.
  const [savedJson, setSavedJson] = useState('');
  // Fields somebody else had changed, which Save therefore left alone.
  const [conflict, setConflict] = useState<{ by: string; lines: string[] } | null>(null);
  const dirty = useMemo(() => !!editing && JSON.stringify(editing) !== savedJson, [editing, savedJson]);
  const LEAVE = 'You have changes that are not saved. Leave without saving them?';
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    // The console's own links change page without a browser warning.
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || a.getAttribute('href')?.startsWith('#')) return;
      // A full page load brings the browser's own warning.
      if (!confirm(LEAVE)) { e.preventDefault(); e.stopPropagation(); } else window.removeEventListener('beforeunload', unload);
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, [dirty]);

  const syncUrl = useCallback((slug: string | null) => {
    if (typeof window === 'undefined') return;
    const url = slug
      ? `${window.location.pathname}?slug=${encodeURIComponent(slug)}`
      : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await fetch('/api/admin/collections?status=all', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setList(d.collections || []);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  const openEditor = useCallback(async (slug: string) => {
    setBusy(true); setError(null); setConflict(null);
    try {
      const r = await fetch(`${HOTEL_API}/api/collections/${encodeURIComponent(slug)}?includeHidden=true`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      // The internal note is not on the public read; it comes from the
      // key-guarded admin endpoint, and only once the column exists.
      const adm = d.id
        ? await fetch(`/api/admin/collections/${d.id}/admin`, { cache: 'no-store' }).then((x) => x.json()).catch(() => ({}))
        : {};
      const hotels = withHiddenReasons(d.hotels || [], Array.isArray(adm?.hiddenReasons) ? adm.hiddenReasons : []);
      const notes = adm && 'internalNotes' in adm ? { internalNotes: adm.internalNotes ?? '' } : {};
      const next: CollectionFull = { ...BLANK, ...d, ...notes, intro: d.intro || [],
        // An older hotel-api sends only heroVideo: that is the list of one.
        heroVideos: Array.isArray(d.heroVideos) ? d.heroVideos : (d.heroVideo ? [d.heroVideo] : []), hotels: keepSistersTogether(inPageOrder(hotels, d.sections)), tags: d.tags || [] };
      setEditing(next);
      setSavedJson(JSON.stringify(next));
      setOriginalSlug(d.slug || slug);
      syncUrl(d.slug || slug);
    } catch (e) {
      setError((e as Error).message);
      syncUrl(null);   // a bad ?slug= must not leave the URL claiming otherwise
    }
    finally { setBusy(false); }
  }, [syncUrl]);

  // Open straight into the editor when the page is loaded with ?slug=.
  const bootSlug = useRef(false);
  const [focusHotel, setFocusHotel] = useState<number | null>(null);
  useEffect(() => {
    if (bootSlug.current || typeof window === 'undefined') return;
    bootSlug.current = true;
    const q = new URLSearchParams(window.location.search);
    const slug = q.get('slug');
    // &hotel= comes from the "Choose photos" link staff see on the website
    // card (Tina, 15 Dec 2026): open straight onto that hotel.
    const hotel = Number(q.get('hotel'));
    if (Number.isFinite(hotel) && hotel > 0) setFocusHotel(hotel);
    if (slug) void openEditor(slug);
  }, [openEditor]);

  const closeEditor = useCallback(() => { setEditing(null); setConflict(null); syncUrl(null); }, [syncUrl]);
  const cancelEditor = () => { if (!dirty || confirm(LEAVE)) closeEditor(); };

  /** Photos are saved on the hotel as they are picked: show them, nothing to save here. */
  const photosChanged = useCallback((hotelId: number, photos: string[]) => {
    const put = <T extends CollectionFull>(c: T): T => ({ ...c, hotels: c.hotels.map((h) => (h.hotelId === hotelId ? { ...h, image: photos[0], images: photos } : h)) });
    setEditing((e) => (e ? put(e) : e));
    setSavedJson((j) => JSON.stringify(put(JSON.parse(j) as CollectionFull)));
  }, []);

  /** Save a few fields on the hotel itself (hotel_control), nothing else. */
  async function saveControl(h: CollectionHotel, fields: Record<string, unknown>, what: string) {
    const r = await fetch(`/api/admin/control?hotelId=${h.hotelId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, updated_by: 'console:collections' }),
    });
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(`${what} for ${h.name}: ${d.error || `HTTP ${r.status}`}`); }
  }

  async function saveAll() {
    if (!editing) return;
    if (!editing.slug || !editing.title) { setError('Slug and title are required.'); return; }
    setBusy(true); setError(null); setNotice(null); setConflict(null);
    try {
      const metaOf = (c: CollectionFull) => ({
        slug: c.slug, title: c.title, subtitle: c.subtitle,
        heroImage: c.heroImage, heroVideos: c.heroVideos || [], heroPosition: c.heroPosition ?? null, intro: c.intro, memberBenefit: c.memberBenefit,
        quoteRef: c.quoteRef, status: c.status, searchDestination: c.searchDestination,
        campaignMinStay: c.campaignMinStay ?? null,
        campaignPackageNights: c.campaignPackageNights ?? null,
        campaignAdvertiseFrom: c.campaignAdvertiseFrom || null,
        campaignAdvertiseTo: c.campaignAdvertiseTo || null,
        travelGuideLabel: c.travelGuideLabel || null,
        travelGuideUrl: c.travelGuideUrl || null,
        travelGuideIntro: c.travelGuideIntro || null,
        inclusionsNote: c.inclusionsNote || null,
        tags: c.tags || [],
        // Only when the API sent it: an older hotel-api would otherwise have
        // its rule cleared by a save that never saw it.
        ...('moreRule' in c ? { moreRule: c.moreRule ?? null } : {}),
        ...('internalNotes' in c ? { internalNotes: c.internalNotes || null } : {}),
        ...('template' in c ? { template: c.template || 'standard' } : {}),
        ...('nearPlace' in c ? { nearPlaceId: c.nearPlace?.id ?? null } : {}),
        ...('keyDates' in c ? { keyDates: c.keyDates || [] } : {}),
        ...('lowSeason' in c ? {
          lowSeasonFromMonth: c.lowSeason?.own ? c.lowSeason.fromMonth : null,
          lowSeasonToMonth: c.lowSeason?.own ? c.lowSeason.toMonth : null,
        } : {}),
      });
      let base = JSON.parse(savedJson) as CollectionFull;
      const conflicts: Conflict[] = [];
      let last: { lastBy?: string; lastAt?: string } = {};
      const renamed = !!editing.id && !!originalSlug && slugify(editing.slug) !== originalSlug;
      if (renamed && !confirm(
        `Change the web address from\n  /${originalSlug}\nto\n  /${slugify(editing.slug)} ?\n\n`
        + 'The old address keeps working and sends people to the new one, but update any links you control.')) {
        setBusy(false); return;
      }
      let id = editing.id;
      if (id) {
        // Only what changed, with what it was when loaded.
        const d = changedFields<Record<string, unknown>>(metaOf(base), metaOf(editing));
        if (d) {
          const r = await fetch(`/api/admin/collections/${id}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...d.set, was: d.was }),
          });
          const x = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(x.error || `HTTP ${r.status}`);
          if (x.conflicts?.length) { conflicts.push(...x.conflicts); last = x; }
        }
      } else {
        const r = await fetch('/api/admin/collections', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(metaOf(editing)),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        id = d.id as number;
        // It exists now: if the hotels below fail, Save again adds them to it.
        base = { ...editing, id, hotels: [], sections: [] };
        setEditing((e) => (e ? { ...e, id: d.id } : e));
        setSavedJson(JSON.stringify(base));
        setOriginalSlug(slugify(editing.slug));
      }
      const actions = collectionChanges(base as never, editing as never);
      if (actions.length) {
        const r = await fetch(`/api/admin/collections/${id}/changes`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actions }),
        });
        const x = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(x.error || `HTTP ${r.status}`);
        if (x.conflicts?.length) { conflicts.push(...x.conflicts); last = x; }
      }
      // Ranks live on the hotel (hotel_control), not the collection, so each
      // changed one is saved to the hotel. Partial save: only recommend_rank.
      const rankChanges = editing.hotels.filter((h) => h.rankDirty && h.hotelId);
      for (const h of rankChanges) {
        await saveControl(h, { recommend_rank: Number(h.marketing?.recommend_rank || 0) }, 'Rank');
      }
      // Stars too: the same hotel_control field the hotel page writes. A hotel
      // in two lists has two rows carrying the same change, saved once.
      const starChanges = editing.hotels.filter((h, i, all) => h.starsDirty && h.hotelId
        && all.findIndex((x) => x.hotelId === h.hotelId) === i);
      for (const h of starChanges) {
        await saveControl(h, { star_rating_override: h.starRatingOverride ?? null }, 'Star rating');
      }
      setNotice(`Saved "${editing.title}" (${editing.hotels.length} hotels${rankChanges.length ? `, ${rankChanges.length} rank change${rankChanges.length === 1 ? '' : 's'}` : ''}${starChanges.length ? `, ${starChanges.length} star rating change${starChanges.length === 1 ? '' : 's'}` : ''}).`
        + (renamed ? ` New address: /${slugify(editing.slug)} — the old one still works.` : ''));
      // Stay in the collection after Save: reload it so the ids and order are
      // the saved ones. Closing it made Tina reopen it after every save (Dec 2026).
      void loadList();
      await openEditor(conflicts.some((c) => c.field === 'slug') ? (originalSlug || editing.slug) : slugify(editing.slug));
      if (conflicts.length) {
        const at = last.lastAt ? new Date(last.lastAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : '';
        setConflict({ by: `${last.lastBy ? last.lastBy.split('@')[0] : 'somebody else'}${at ? ` at ${at}` : ''}`, lines: conflictLines(conflicts) });
      }
    } catch (e) { setError(`Not saved. ${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  async function remove(row: CollectionListRow) {
    if (!confirm(`Delete collection "${row.title}"? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/collections/${row.id}`, { method: 'DELETE' });
      if (!r.ok) { const d = await r.json(); throw new Error(d.error || `HTTP ${r.status}`); }
      closeEditor();
      setNotice(`Deleted "${row.title}".`);
      await loadList();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  // Every word must match somewhere — title, slug (old ones too), tags,
  // destination, the hotels in it, or where those hotels are. So "japan ski"
  // or "ritz singapore" narrows down, and "ritz" finds every collection with
  // a Ritz-Carlton in it.
  const filtered = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (countryFilter !== null && (c.country || '') !== countryFilter) return false;
      if (!words.length) return true;
      const hay = [
        c.title, c.subtitle, c.slug, ...(c.previousSlugs || []), ...(c.tags || []),
        c.searchDestination, ...(c.hotelNames || []), ...(c.places || []), c.ruleText,
      ].filter(Boolean).join(' ').toLowerCase().replace(/-/g, ' ');
      return words.every((w) => hay.includes(w));
    });
  }, [list, q, statusFilter, countryFilter]);
  // Counts for the filter controls, from the whole list so the numbers do not
  // jump around as you narrow down.
  const statusCounts = useMemo(() => ({
    all: list.length,
    published: list.filter((c) => c.status === 'published').length,
    draft: list.filter((c) => c.status === 'draft').length,
  }), [list]);
  const countries = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of list) n.set(c.country || '', (n.get(c.country || '') || 0) + 1);
    return [...n.entries()].sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b)));
  }, [list]);
  const narrowed = !!q.trim() || statusFilter !== 'all' || countryFilter !== null;
  // Grouped by country, A–Z, so Tina finds "Peru" without scrolling the lot.
  // Collections with no country (themes: Ultra lux, Exclusive offers) go last.
  const groups = useMemo(() => {
    const by = new Map<string, CollectionListRow[]>();
    for (const c of filtered) {
      const k = c.country || '';
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(c);
    }
    for (const rows of by.values()) rows.sort((a, b) => a.title.localeCompare(b.title));
    return [...by.entries()].sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b)));
  }, [filtered]);
  const hotelHits = (c: CollectionListRow) => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return (c.hotelNames || []).filter((n) => words.some((w) => n.toLowerCase().includes(w))).slice(0, 3);
  };

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title"><FolderOpen size={20} style={{ verticalAlign: '-3px', marginRight: 6 }} />Collections</h1>
          <p className="c-page-sub">Curated editorial landing pages (e.g. Maldives Finest). Pinned hotels survive supplier re-sync.</p>
        </div>
        {!editing && (
          <button className="c-btn c-btn-primary" disabled={busy}
            onClick={() => { setEditing({ ...BLANK }); setSavedJson(JSON.stringify(BLANK)); setOriginalSlug(null); setNotice(null); setError(null); setConflict(null); syncUrl(null); }}>
            <Plus size={15} /> New collection
          </button>
        )}
      </div>

      {error && <div className="c-error">Error: {error}</div>}
      {conflict && (
        <div className="c-error" role="alert">
          These were not saved, because they changed after you opened this collection (last change by {conflict.by}). Everything else was saved.
          <ul style={{ margin: '6px 0' }}>{conflict.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          To use yours, type it in again and save.{' '}
          <button className="c-btn" onClick={() => setConflict(null)}>OK</button>
        </div>
      )}
      {notice && <div className="c-card" style={{ borderColor: 'var(--c-success)', color: 'var(--c-success)', padding: 12 }}>{notice}</div>}

      {!editing && (
        <>
          {/* Name filter. The list is past 20 collections and growing, and the
              titles are editorial ("Australia's non-stop Maldives hotel
              ideas"), so scanning for one by eye is the slow part. */}
          {!loading && list.length > 0 && (
            <div className="c-filter-row" style={{ marginBottom: 12, alignItems: 'center' }}>
              <input
                className="c-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search by title, hotel, brand, destination or tag…"
                style={{ maxWidth: 340 }}
              />
              <div className="c-seg" role="group" aria-label="Status">
                {(['all', 'published', 'draft'] as const).map((s) => (
                  <button key={s} aria-pressed={statusFilter === s} onClick={() => setStatusFilter(s)}>
                    {s === 'all' ? 'All' : s === 'published' ? 'Published' : 'Draft'} <span>{statusCounts[s]}</span>
                  </button>
                ))}
              </div>
              <select
                className="c-select"
                aria-label="Country"
                value={countryFilter ?? '*'}
                onChange={(e) => setCountryFilter(e.target.value === '*' ? null : e.target.value)}
                style={{ width: 'auto', minWidth: 170 }}
              >
                <option value="*">All countries</option>
                {countries.map(([k, n]) => (
                  <option key={k || 'themes'} value={k}>{k || 'Themes & others'} ({n})</option>
                ))}
              </select>
              <span style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>
                {narrowed ? `${filtered.length} of ${list.length}` : `${list.length} collection${list.length === 1 ? '' : 's'}`}
              </span>
              {narrowed && (
                <button className="c-btn" onClick={() => { setQ(''); setStatusFilter('all'); setCountryFilter(null); }}>
                  <X size={13} /> Clear
                </button>
              )}
            </div>
          )}
          {loading ? <div className="c-loading">Loading…</div> : (
            list.length === 0 ? <div className="c-empty">No collections yet. Create one to get started.</div> :
            filtered.length === 0 ? <div className="c-empty">No collection matches these filters.</div> : (
              <table className="c-table c-coll-table">
                <thead><tr><th>Collection</th><th>Hotels</th><th>Status</th><th>Updated</th><th></th></tr></thead>
                {groups.map(([country, rows]) => (
                <tbody key={country || 'themes'}>
                  <tr className="c-group-row">
                    <th colSpan={5} scope="colgroup">
                      {country || 'Themes & others'} <span>{rows.length}</span>
                    </th>
                  </tr>
                  {rows.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <button className="c-title-link" onClick={() => openEditor(c.slug)} disabled={busy}>{c.title}</button>
                        <div className="c-mono" style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>/{c.slug}</div>
                        {!!(c.tags || []).length && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                            {(c.tags || []).map((t) => <span key={t} className="c-pill">{t}</span>)}
                          </div>
                        )}
                        {hotelHits(c).length > 0 && (
                          <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 2 }}>
                            Has: {hotelHits(c).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td>{c.hotelCount}</td>
                      <td><span className={`c-pill ${c.status === 'published' ? 'c-pill-success' : 'c-pill-warn'}`}>{c.status}</span></td>
                      <td style={{ whiteSpace: 'nowrap', color: 'var(--c-fg-soft)' }}>
                        {c.updatedAt ? new Date(c.updatedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(new Date(c.updatedAt).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }) : '—'}
                      </td>
                      {/* Click the title to edit. Delete is inside the editor. */}
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <a className="c-btn" href={`https://www.firstclass.com.au/luxury-hotels/collections/${c.slug}?access=firstclass2025`}
                          target="_blank" rel="noreferrer" aria-label={`View ${c.title} on the site`}>View</a>
                        {' '}
                        <a className="c-btn" href={`/console/hotels/rate-sheet?slug=${encodeURIComponent(c.slug)}`}
                          aria-label={`Rate sheet for ${c.title}`}>
                          <Activity size={13} /> Rate sheet
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
                ))}
              </table>
            )
          )}
        </>
      )}

      {editing && (
        <CollectionEditor focusHotel={focusHotel}
          value={editing} onChange={setEditing} onSave={saveAll} onCancel={cancelEditor} busy={busy} dirty={dirty} onPhotosChanged={photosChanged}
          onDelete={editing.id ? () => remove({ id: editing.id!, title: editing.title } as CollectionListRow) : undefined}
          originalSlug={originalSlug}
        />
      )}
    </>
  );
}

function CollectionEditor({ value, onChange, onSave, onPhotosChanged, onCancel, onDelete, busy, dirty, originalSlug, focusHotel }: {
  value: CollectionFull;
  dirty: boolean;
  onPhotosChanged: (hotelId: number, photos: string[]) => void;
  /** Open this hotel's drawer on load (deep link from the website). */
  focusHotel?: number | null;
  onChange: (v: CollectionFull) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete?: () => void;
  busy: boolean;
  originalSlug: string | null;
}) {
  // Markup / specials / rank per hotel. Read-only facts from the API; the
  // rank is editable on the row and saved to the hotel on Save.
  const [insights, setInsights] = useState<Record<string, HotelInsight>>({});
  useEffect(() => {
    if (!value.id) return;
    let alive = true;
    fetch(`/api/admin/collections/${value.id}/admin`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (alive && d && d.hotels) setInsights(d.hotels); })
      .catch(() => {});
    return () => { alive = false; };
  }, [value.id]);
  const rankOf = (h: CollectionHotel): number => {
    if (h.rankDirty) return Number(h.marketing?.recommend_rank || 0);
    const fromApi = h.hotelId ? insights[h.hotelId]?.rank : undefined;
    return Number(fromApi ?? h.marketing?.recommend_rank ?? 0) || 0;
  };
  const [tagText, setTagText] = useState((value.tags || []).join(', '));
  const [reports, setReports] = useState<OfferReportMeta[]>([]);
  const [reportId, setReportId] = useState('');
  const [applyingReport, setApplyingReport] = useState(false);
  const [runningOffers, setRunningOffers] = useState<{ done: number; total: number } | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const set = (patch: Partial<CollectionFull>) => onChange({ ...value, ...patch });
  const setHotel = (i: number, patch: Partial<CollectionHotel>) => {
    const hotels = value.hotels.map((h, j) => (j === i ? { ...h, ...patch } : h));
    // Switching Main/Secondary or the section moves the card to its group straight away.
    set({ hotels: ('tier' in patch || 'sectionId' in patch) ? inPageOrder(hotels, value.sections) : hotels });
  };
  // The rating is the hotel's, so every card of that hotel here changes with it.
  const setStars = (hotelId: number, v: string) => {
    const override = v === '' ? null : Number(v);
    set({ hotels: value.hotels.map((h) => (h.hotelId === hotelId
      ? { ...h, starRatingOverride: override, starRating: override ?? h.supplierStarRating ?? null, starsDirty: true } : h)) });
  };
  const starOptions = (h: CollectionHotel) => (
    <>
      <option value="">{h.supplierStarRating != null ? `${h.supplierStarRating} ★ supplier` : 'Supplier’s stars'}</option>
      {STAR_OPTIONS.map((v) => <option key={v} value={v}>{v} ★</option>)}
    </>
  );
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir; if (j < 0 || j >= value.hotels.length) return;
    const next = [...value.hotels]; [next[i], next[j]] = [next[j], next[i]]; set({ hotels: next });
  };
  const removeHotel = (i: number) => set({ hotels: value.hotels.filter((_, j) => j !== i) });
  const setPkg = (hi: number, pi: number, patch: Partial<CollectionPackage>) =>
    setHotel(hi, { packages: (value.hotels[hi].packages || []).map((p, j) => (j === pi ? { ...p, ...patch } : p)) });
  const addPkg = (hi: number) => setHotel(hi, { packages: [...(value.hotels[hi].packages || []), {}] });
  const removePkg = (hi: number, pi: number) =>
    setHotel(hi, { packages: (value.hotels[hi].packages || []).filter((_, j) => j !== pi) });
  // The collection's own fields (hero, intro, campaign dates, travel guide...)
  // sit under More settings, closed even on a new collection: Title, Slug and
  // Add hotels are all Tina uses when she starts one (Dec 2026).
  const [metaOpen, setMetaOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState((value.sections || []).length > 0);

  // Section-aware: the same hotel can sit in two groups, and two rows sharing
  // a key would open and collapse together.
  const rowKey = (h: CollectionHotel, i: number) =>
    (h.hotelId ? `id:${h.hotelId}:${h.sectionId ?? 'main'}` : `idx:${i}`);
  const [interestsReload, setInterestsReload] = useState(0);
  const [reviewReload, setReviewReload] = useState(0);
  // One hotel open at a time, in a drawer on the right (the pattern Bookings
  // and B2B Search use). Inline expanding rows turned the list into a wall of
  // forms and you lost your place (Murali, Dec 2026).
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const toggleRow = (k: string) => setOpenKey((cur) => (cur === k ? null : k));
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !focusHotel) return;
    const i = value.hotels.findIndex((h) => h.hotelId === focusHotel);
    if (i < 0) return;
    focused.current = true;
    setOpenKey(rowKey(value.hotels[i], i));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusHotel, value.hotels]);
  useEffect(() => {
    if (!openKey) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenKey(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openKey]);

  // New hotels go in above the hidden ones. Appended at the very end they sat
  // under the "Hidden / check rates later" heading until Save re-sorted them,
  // so they looked hidden when they were not (Tina, Dec 2026).
  const insertVisible = (list: CollectionHotel[], added: CollectionHotel[]) => {
    const firstHidden = list.findIndex((h) => h.hidden);
    return inPageOrder(firstHidden < 0 ? [...list, ...added] : [...list.slice(0, firstHidden), ...added, ...list.slice(firstHidden)], value.sections);
  };
  const addHotel = (h: CollectionHotel) => {
    // A hotel you just added has nothing filled in, so open it straight away
    // rather than making you hunt for it at the bottom and click again.
    const at = value.hotels.findIndex((x) => x.hidden);
    setOpenKey(h.hotelId ? `id:${h.hotelId}:main` : `idx:${at < 0 ? value.hotels.length : at}`);
    set({ hotels: insertVisible(value.hotels, [h]) });
  };
  // Several at once from the Browse panel. Same row shape as the single
  // search adds, in one update so none overwrite each other. Left collapsed:
  // opening ten forms at once buries the list.
  // Browse sidebar open/closed, remembered per browser. Closed gives the form
  // the full width; the panel stays mounted so its search is kept.
  // Closed until Add hotels is clicked, so an empty panel doesn't split the page.
  const [browseOpen, setBrowseOpen] = useState(false);
  const toggleBrowse = (open: boolean) => setBrowseOpen(open);
  // Where the next batch from Browse lands: card size and section, picked in
  // the panel's footer. "Add hotels" on a section presets its section.
  const [addTier, setAddTier] = useState<'' | 'secondary'>('');
  const [addSection, setAddSection] = useState('');
  const [browseFocus, setBrowseFocus] = useState(0);
  const openAdd = (sectionId: string) => {
    setAddSection(sectionId);
    toggleBrowse(true);
    setBrowseFocus((n) => n + 1);
  };
  const addHotels = (picks: BrowsePick[]) => {
    if (!picks.length) return;
    const sectionId = addSection === '' ? null : Number(addSection);
    set({ hotels: insertVisible(value.hotels, picks.map((p) => ({
      hotelId: p.hotelId, name: p.name, atoll: p.city, customisable: false,
      ...(addTier === 'secondary' ? { tier: 'secondary' as const } : {}),
      ...(sectionId != null ? { sectionId } : {}),
    }))) });
  };
  // Sections are matched by id, or by a negative placeholder until first save.
  const groupOf = (h: CollectionHotel) => h.sectionId ?? null;
  const groupName = (sid: number | null) => {
    if (sid == null) return 'Main list';
    const k = (value.sections || []).findIndex((sec, j) => (sec.id ?? -(j + 1)) === sid);
    return k >= 0 ? (value.sections![k].title || `Section ${k + 1}`) : 'Main list';
  };
  // Browse greys out only hotels already in the list being added to. A hotel
  // in another list can be added again: Tina wants the same hotel under two
  // headings sometimes (Dec 2026). The database allows one row per hotel per list.
  const inCollection = useMemo(() => {
    const target = addSection === '' ? null : Number(addSection);
    return new Set(value.hotels.filter((h) => groupOf(h) === target)
      .map((h) => Number(h.hotelId)).filter((n) => Number.isFinite(n) && n > 0));
  }, [value.hotels, addSection]);
  const alsoIn = useMemo(() => {
    const m = new Map<number, string>();
    for (const h of value.hotels) {
      const id = Number(h.hotelId);
      if (!Number.isFinite(id) || id <= 0 || inCollection.has(id)) continue;
      const name = groupName(groupOf(h));
      m.set(id, m.has(id) ? `${m.get(id)}, ${name}` : name);
    }
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.hotels, value.sections, inCollection]);
  // Moving a card between lists. A list that already holds this hotel is
  // not offered, since one hotel can sit in each list once.
  const takenIn = (h: CollectionHotel, sid: number | null) =>
    !!h.hotelId && value.hotels.some((o) => o !== h && String(o.hotelId) === String(h.hotelId) && groupOf(o) === sid);
  const visibleCount = value.hotels.filter((h) => !h.hidden).length;
  const hiddenCount = value.hotels.length - visibleCount;
  const applyRows = (rows: OfferReportRow[], sourceName: string) => {
    const byHotel = new Map<string, OfferReportRow>();
    for (const row of rows || []) {
      if (!row.hotelId || row.sellTotal == null) continue;
      byHotel.set(String(row.hotelId), betterOfferRow(byHotel.get(String(row.hotelId)), row)!);
    }
    let matched = 0;
    const nextHotels = value.hotels.map((hotel, originalIndex) => {
        const row = hotel.hotelId == null ? undefined : byHotel.get(String(hotel.hotelId));
        if (!row) return { hotel, originalIndex, row };
        matched += 1;
        return {
          originalIndex,
          row,
          hotel: {
            ...hotel,
            offer: row.promoName || hotel.offer,
            packages: [packageFromOfferRow(row), ...(hotel.packages || []).slice(1)],
          },
        };
    }).sort((a, b) => {
      const hidden = Number(Boolean(a.hotel.hidden)) - Number(Boolean(b.hotel.hidden));
      if (hidden !== 0) return hidden;
      const promote = promoteRankOf(b.hotel) - promoteRankOf(a.hotel);
      if (promote !== 0) return promote;
      const matchedDiff = Number(Boolean(b.row)) - Number(Boolean(a.row));
      if (matchedDiff !== 0) return matchedDiff;
      const marginDiff = marginOf(b.row) - marginOf(a.row);
      if (marginDiff !== 0) return marginDiff;
      return a.originalIndex - b.originalIndex;
    }).map((x) => x.hotel);

    set({ hotels: nextHotels });
    setReportNotice(`Applied ${matched} hotel${matched === 1 ? '' : 's'} from "${sourceName}". Use ↑/↓ for manual tweaks, then Save.`);
  };
  const applyReport = async () => {
    if (!reportId) return;
    setApplyingReport(true); setReportNotice(null); setReportError(null);
    try {
      const res = await fetch(`/api/admin/search/offer-reports/${reportId}`, { cache: 'no-store' });
      const report = await res.json() as OfferReport;
      if (!res.ok) throw new Error((report as { error?: string }).error || `HTTP ${res.status}`);
      applyRows(report.rows || [], report.name);
    } catch (e) {
      setReportError(e instanceof Error ? e.message : 'Could not apply offer report.');
    } finally {
      setApplyingReport(false);
    }
  };
  // "Fetch prices now": prices the SAVED collection's hotels so its cards show
  // "from" prices straight away, drafts included (the overnight job only
  // covers published collections).
  const [fetchingPrices, setFetchingPrices] = useState(false);
  const [pricesMsg, setPricesMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fetchPricesNow = async () => {
    if (!value.id || !originalSlug) return;
    setFetchingPrices(true); setPricesMsg(null);
    try {
      const r = await fetch(`/api/admin/collections/prices/${encodeURIComponent(originalSlug)}`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setPricesMsg({ ok: false, text: d?.message || (d?.error === 'no_hotels_in_collection'
          ? 'The saved collection has no hotels yet. Save first.' : 'Could not fetch prices. Try again.') });
      } else {
        const hotels = Number(d.hotels) || 0;
        const priced = Number(d.upserts) || 0;
        setPricesMsg(priced > 0
          ? { ok: true, text: `Prices fetched for ${hotels} hotel${hotels === 1 ? '' : 's'} (${priced} stays priced). Cards show them within about 5 minutes.` }
          : { ok: false, text: `No supplier had rooms for these hotels in the next 60 days.` });
      }
    } catch {
      setPricesMsg({ ok: false, text: 'Could not fetch prices. Try again.' });
    } finally { setFetchingPrices(false); }
  };

  const runCollectionOffers = async () => {
    const linked = value.hotels.filter((h) => Number.isFinite(Number(h.hotelId)));
    if (!linked.length) {
      setReportError('Add at least one linked hotel before running collection offers.');
      return;
    }
    const months = nextMonths(6);
    const stays = stayLengthsFor(value);
    const total = linked.length * months.length * stays.length;
    const rows: OfferReportRow[] = [];
    setRunningOffers({ done: 0, total }); setReportNotice(null); setReportError(null);
    try {
      const guests = JSON.stringify([{ adults: 2, children: [] }]);
      const combos = linked.flatMap((hotel) => months.flatMap((month) =>
        stays.map((nights) => ({ hotel, checkIn: month.checkIn, nights }))
      ));
      let idx = 0;
      async function worker(): Promise<void> {
        const combo = combos[idx++];
        if (!combo) return;
        const checkOut = addNights(combo.checkIn, combo.nights);
        const qs = new URLSearchParams({ checkIn: combo.checkIn, checkOut, guests, accountType: 'cug' });
        const { rates } = await fetchRatesRetry(Number(combo.hotel.hotelId), qs.toString());
        if (rates.length) {
          const best = rates.reduce((a, b) => {
            const sa = a?.pricing?.sell?.totalAmount ?? Infinity;
            const sb = b?.pricing?.sell?.totalAmount ?? Infinity;
            return sb < sa ? b : a;
          });
          const gross = Number(best.grossTotal) || 0;
          const disc = Number(best.discountAmount) || 0;
          rows.push({
            hotelId: String(combo.hotel.hotelId),
            hotelName: combo.hotel.name || `Hotel #${combo.hotel.hotelId}`,
            region: value.searchDestination || combo.hotel.atoll || null,
            checkIn: combo.checkIn,
            nights: combo.nights,
            promoName: best.offers?.[0]?.name ?? null,
            discountPct: gross > 0 && disc > 0 ? Math.round((disc / gross) * 100) : 0,
            // Net and sell must share one currency basis — the margin between
            // them is meaningless otherwise.
            ...(best.pricing?.aud?.totalAmount != null && best.pricing?.net?.aud?.totalAmount != null
              ? { netTotal: best.pricing.net.aud.totalAmount, sellTotal: best.pricing.aud.totalAmount, currency: 'AUD' }
              : { netTotal: best.pricing?.net?.totalAmount ?? null,
                  sellTotal: best.pricing?.sell?.totalAmount ?? null,
                  currency: best.pricing?.currency ?? null }),
            board: boardOf(best.ratePlan),
            transfer: best.transfer ?? null,
            refundable: typeof best.refundable === 'boolean' ? best.refundable : null,
            supplier: best.supplier ?? null,
          });
        }
        setRunningOffers((p) => p ? { ...p, done: p.done + 1 } : p);
        return worker();
      }
      await Promise.all(Array.from({ length: Math.min(3, combos.length) }, () => worker()));
      const name = `${value.title || value.slug || 'Collection'} · collection offers · ${months.length}mo · ${stays.join('/')}n`;
      const res = await fetch('/api/admin/search/offer-reports', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          region: value.searchDestination || value.title || null,
          params: { months: months.map((m) => m.key), stayLengths: stays, hotelIds: linked.map((h) => Number(h.hotelId)), adults: 2 },
          rows,
        }),
      });
      const saved = await res.json();
      if (!res.ok) throw new Error(saved.error || `HTTP ${res.status}`);
      applyRows(rows, name);
      setReportId(saved.id ? String(saved.id) : '');
      fetch('/api/admin/search/offer-reports', { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => setReports(j.reports || []))
        .catch(() => {});
    } catch (e) {
      setReportError(e instanceof Error ? e.message : 'Could not run collection offers.');
    } finally {
      setRunningOffers(null);
    }
  };

  useEffect(() => {
    let alive = true;
    fetch('/api/admin/search/offer-reports', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (alive) setReports(j.reports || []); })
      .catch(() => { if (alive) setReports([]); });
    return () => { alive = false; };
  }, []);

  return (
    // The editor on the left, "Browse hotels" as a sidebar on the right that
    // stays in view the whole time (Murali: it was lost at the foot of the form).
    // overflow visible: .c-card's overflow:hidden would stop the hotel name bars
    // sticking while the page scrolls.
    <div className={`c-coll-editor${browseOpen ? '' : ' is-closed'}`}>
    <div className="c-card" style={{ padding: 18, display: 'grid', gap: 18, overflow: 'visible', minWidth: 0 }}>
      {/* Stays at the top while you scroll, so Save is always one click away. */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10,
        position: 'sticky', top: 0, zIndex: 5, background: 'var(--c-bg)', margin: '-18px -18px 0', padding: '14px 18px',
        borderBottom: '1px solid var(--c-line)', borderRadius: '8px 8px 0 0' }}>
        <strong style={{ fontSize: 16 }}>{value.id ? `Edit: ${value.title || value.slug}` : 'New collection'}</strong>
        <div>
          {/* View from inside the editor too: Tina looked for it here, the
              list's View is out of sight once a collection is open. Shows the
              saved page, so save first to see edits. */}
          {!!value.id && !!value.slug && (
            <><a className="c-btn" href={`https://www.firstclass.com.au/luxury-hotels/collections/${value.slug}?access=firstclass2025`}
              target="_blank" rel="noreferrer">View page</a>{' '}</>
          )}
          {dirty && <span role="status" className="c-pill c-pill-warn" style={{ marginRight: 6 }}>Not saved yet</span>}
          <button className="c-btn" onClick={onCancel} disabled={busy}><X size={14} /> {dirty ? 'Cancel' : 'Close'}</button>{' '}
          <button className="c-btn c-btn-primary" onClick={onSave} disabled={busy}><Save size={14} /> {busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>





      {/* The three fields Tina uses on every collection, always in view. Everything
          else sits under More settings at the foot (Dec 2026: the editor was too busy). */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 0.6fr', gap: 12, alignItems: 'start' }}>
        <Field label="Title"><input className="c-input" value={value.title} onChange={(e) => set({ title: e.target.value })} placeholder="The Maldives, Reimagined" /></Field>
        <Field label="Slug (web address)">
          <input className="c-input" value={value.slug}
            onChange={(e) => set({ slug: e.target.value.toLowerCase() })}
            onBlur={() => set({ slug: slugify(value.slug) })}
            placeholder="e.g. luxury hotel collections in singapore" />
          {value.id && originalSlug && slugify(value.slug) !== originalSlug ? (
            <span style={{ fontSize: 11.5, color: 'var(--c-warn)' }}>
              New address on Save: /luxury-hotels/collections/{slugify(value.slug) || '…'}. The old address
              (/{originalSlug}) keeps working, but update links you control.
            </span>
          ) : null}
        </Field>
        <Field label="Status">
          <select className="c-select" value={value.status} onChange={(e) => set({ status: e.target.value as 'draft' | 'published' })}>
            <option value="draft">Draft (hidden)</option>
            <option value="published">Published (live)</option>
          </select>
        </Field>
      </div>

      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <div>
            <div className="c-label">Hotels ({value.hotels.length})</div>
            <div style={{ color: 'var(--c-fg-muted)', fontSize: 12, marginTop: 2 }}>
              {visibleCount} on the page{hiddenCount ? ` · ${hiddenCount} hidden` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button className="c-btn c-btn-primary" onClick={() => openAdd('')} style={{ fontSize: 14, padding: '8px 14px' }}>
              <Plus size={15} /> Add hotels
            </button>
          </div>
        </div>
        <details style={{ margin: '4px 0 8px' }}>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--c-fg-soft)' }}>Prices &amp; offers tools</summary>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
            <button className="c-btn" onClick={fetchPricesNow}
              disabled={fetchingPrices || !value.id || !originalSlug}
              title={value.id ? 'Price the saved hotels now so the page cards show from prices (next 60 days). Save first if you changed the list.' : 'Save the collection first'}>
              <RefreshCw size={13} /> {fetchingPrices ? 'Fetching prices… (a few minutes)' : 'Fetch prices now'}
            </button>
            <button className="c-btn c-btn-primary" onClick={runCollectionOffers} disabled={!!runningOffers || applyingReport || value.hotels.length === 0}>
              <RefreshCw size={13} /> {runningOffers ? `${runningOffers.done}/${runningOffers.total}` : 'Run collection offers'}
            </button>
            <select className="c-select" value={reportId} onChange={(e) => setReportId(e.target.value)} style={{ minWidth: 280 }}>
              <option value="">Apply saved report…</option>
              {reports.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.offerCount} offers · {new Date(r.createdAt).toLocaleDateString('en-AU')}
                </option>
              ))}
            </select>
            <button className="c-btn" onClick={applyReport} disabled={!reportId || applyingReport || value.hotels.length === 0}>
              {applyingReport ? 'Applying…' : 'Apply saved'}
            </button>
            <button className="c-btn" onClick={() => addHotel({ name: '', customisable: false })}
              title="Add an enquiry-only entry with no linked hotel">+ Manual entry</button>
          </div>
        </details>
        <details style={{ margin: '4px 0 8px' }}>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--c-fg-soft)' }}>Interests tools</summary>
          <BulkInterestSuggest hotels={value.hotels} slug={originalSlug || undefined} onSaved={() => setInterestsReload((n) => n + 1)} />
        </details>
        <InterestsReview hotels={value.hotels} slug={originalSlug || undefined} reloadKey={reviewReload} onChanged={() => setInterestsReload((n) => n + 1)} />
        {pricesMsg && <div style={{ color: pricesMsg.ok ? 'var(--c-success)' : 'var(--c-warning, #b45309)', fontSize: 12, marginBottom: 8 }}>{pricesMsg.text}</div>}
        {reportNotice && <div style={{ color: 'var(--c-success)', fontSize: 12, marginBottom: 8 }}>{reportNotice}</div>}
        {reportError && <div style={{ color: 'var(--c-danger)', fontSize: 12, marginBottom: 8 }}>Report error: {reportError}</div>}
        {/* One compact row per hotel; clicking it opens the hotel's fields in a
            drawer on the right. Keyed by hotelId so moving a row keeps its drawer. */}
        <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {value.hotels.map((h, i) => {
            const key = rowKey(h, i);
            const isOpen = openKey === key;
            const thumb = h.image || h.images?.[0] || '';
            const pkgCount = h.packages?.length || 0;
            const firstPrice = h.packages?.find((p) => p.ourOffer)?.ourOffer || '';
            return (
            <div key={i} style={{ display: 'grid', gap: 8 }}>
            {h.hidden && (i === 0 || !value.hotels[i - 1]?.hidden) && (
              <div className="c-label" style={{ marginTop: 6 }}>Hidden / check rates later</div>
            )}
            {/* Section heading above the first card of each section. */}
            {!h.hidden && h.sectionId != null && (i === 0 || value.hotels[i - 1]?.sectionId !== h.sectionId) && (
              <div className="c-label" style={{ marginTop: 10 }}>{groupName(h.sectionId)}</div>
            )}
            <div className="c-card" style={{
              padding: 0,
              display: 'grid',
              gap: 0,
              opacity: h.hidden ? 0.72 : 1,
              outline: isOpen ? '2px solid var(--c-accent, #7a6a45)' : 'none',
              outlineOffset: -1,
            }}>
              {/* Listing row: photo left, identity right. Click anywhere on it
                  to open the full form. The reorder/remove buttons stop the
                  click so they don't toggle the row out from under you. */}
              <div
                role="button"
                tabIndex={0}
                aria-haspopup="dialog"
                onClick={() => toggleRow(key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleRow(key); }
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: 10,
                  cursor: 'pointer',
                  background: 'var(--c-bg)',
                  borderRadius: 6,
                }}
              >
                <span style={{
                  flex: 'none',
                  width: 20, height: 20, borderRadius: 999,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 11, fontWeight: 700,
                  background: 'var(--c-accent, #7a6a45)', color: '#fff',
                }}>{i + 1}</span>
                {thumb ? (
                  <img src={thumb} alt="" loading="lazy"
                    style={{ flex: 'none', width: 72, height: 48, objectFit: 'cover', borderRadius: 5, border: '1px solid var(--c-line)' }} />
                ) : (
                  <span style={{
                    flex: 'none', width: 72, height: 48, borderRadius: 5,
                    border: '1px dashed var(--c-line)', display: 'inline-flex',
                    alignItems: 'center', justifyContent: 'center',
                    fontSize: 10, color: 'var(--c-fg-muted)',
                  }}>no image</span>
                )}
                <div style={{ minWidth: 0, flex: 1, display: 'grid', gap: 2 }}>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px', minWidth: 0 }}>
                    <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      {h.name || '(unnamed)'}
                    </strong>
                    {h.hotelId
                      ? <span className="c-mono" style={{ flex: 'none', fontSize: 11, color: 'var(--c-fg-muted)' }}>#{h.hotelId}</span>
                      : <span className="c-pill c-pill-warn" style={{ flex: 'none' }}>enquiry-only</span>}
                    {h.hidden ? <span className="c-pill c-pill-warn" style={{ flex: 'none' }}>hidden</span> : null}
                    {h.hotelId ? (
                      <select className="c-select" aria-label={`Star rating for ${h.name || 'hotel'}`}
                        title="Our star rating. Same as on the hotel page, so it applies everywhere this hotel appears."
                        style={{ flex: 'none', width: 'auto', padding: '1px 6px', fontSize: 12, height: 24 }}
                        value={h.starRatingOverride != null ? String(h.starRatingOverride) : ''}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        onChange={(e) => setStars(Number(h.hotelId), e.target.value)}>
                        {starOptions(h)}
                      </select>
                    ) : null}
                    {/* Card size, changeable right here like the list menu next
                        to it, so it is not one drawer per hotel (Tina, Dec 2026). */}
                    <select className="c-select" aria-label={`Card size for ${h.name || 'hotel'}`}
                      title="Main: large photo, full row. Secondary: smaller, two to a row."
                      style={{ flex: 'none', width: 'auto', padding: '1px 6px', fontSize: 12, height: 24 }}
                      value={h.tier === 'secondary' ? 'secondary' : ''}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      onChange={(e) => setHotel(i, { tier: e.target.value === 'secondary' ? 'secondary' : undefined })}>
                      <option value="">Main</option>
                      <option value="secondary">Secondary</option>
                    </select>
                    {/* Which list the card shows under, changeable right here
                        so moving a hotel into a section is one pick. */}
                    {!!(value.sections || []).length && (
                      <select className="c-select" aria-label={`List for ${h.name || 'hotel'}`}
                        title="Move this hotel to another list"
                        style={{ flex: 'none', width: 'auto', maxWidth: 240, padding: '1px 6px', fontSize: 12, height: 24 }}
                        value={h.sectionId == null ? '' : String(h.sectionId)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        onChange={(e) => setHotel(i, { sectionId: e.target.value === '' ? null : Number(e.target.value) })}>
                        <option value="" disabled={takenIn(h, null)}>Main list</option>
                        {(value.sections || []).map((sec, si) => {
                          const sid = sec.id ?? -(si + 1);
                          return (
                            <option key={sec.id ?? `new-${si}`} value={sid} disabled={takenIn(h, sid)}>
                              {sec.title || `Section ${si + 1}`}{takenIn(h, sid) ? ' (already there)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    )}
                    {rankOf(h) > 0 ? <span className="c-pill c-pill-muted" style={{ flex: 'none' }}>Order {rankOf(h)}</span> : null}
                  </div>
                  {h.hidden ? (
                    <input className="c-input" aria-label={`Why ${h.name || 'this hotel'} is hidden`}
                      placeholder="Why hidden? Usually the rate is no good"
                      title={hiddenBy(h) || 'Staff only, never on the website'}
                      style={{ maxWidth: 420, padding: '2px 8px', fontSize: 12, height: 26 }} maxLength={500}
                      value={h.hiddenReason || ''}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      onChange={(e) => setHotel(i, { hiddenReason: e.target.value })} />
                  ) : null}
                  <HotelFacts insight={h.hotelId ? insights[h.hotelId] : undefined} />
                  <div style={{ fontSize: 12, color: 'var(--c-fg-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {[h.atoll, h.offer].filter(Boolean).join(' · ') || 'No location or offer text yet'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
                    {pkgCount} package{pkgCount === 1 ? '' : 's'}
                    {pkgCount > 0 && firstPrice ? ` · ${firstPrice}` : ''}
                  </div>
                </div>
                <span style={{ flex: 'none', color: 'var(--c-fg-muted)', display: 'inline-flex' }}>
                  <ChevronRight size={16} />
                </span>
              </div>
            </div>
              {/* Outside the card: the card's opacity (hidden hotels) would
                  otherwise fade the drawer and trap it under the page. */}
              {isOpen && (
              <>
              <div onClick={() => setOpenKey(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.32)', zIndex: 99 }} />
              <div role="dialog" aria-modal="true" aria-label={`Edit ${h.name || 'hotel'}`} style={{
                position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(720px, 100vw)',
                background: 'var(--c-bg)', borderLeft: '1px solid var(--c-line)',
                boxShadow: '-12px 0 32px rgba(0,0,0,0.18)', zIndex: 100, overflowY: 'auto',
              }}>
              <div style={{ position: 'sticky', top: 0, zIndex: 3, background: 'var(--c-bg)', borderBottom: '1px solid var(--c-line)',
                padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{h.name || '(unnamed)'}</div>
                  <div style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>{dirty ? <strong style={{ color: 'var(--c-warn)' }}>Not saved yet. Click Save.</strong> : 'All saved.'} Photos save as you pick them; the hotel page text has its own button.</div>
                </div>
                <button className="c-btn" title="Move up the list" aria-label="Move up" disabled={i === 0}
                  onClick={() => { move(i, -1); if (!h.hotelId) setOpenKey(`idx:${i - 1}`); }}><ArrowUp size={13} /></button>
                <button className="c-btn" title="Move down the list" aria-label="Move down" disabled={i === value.hotels.length - 1}
                  onClick={() => { move(i, 1); if (!h.hotelId) setOpenKey(`idx:${i + 1}`); }}><ArrowDown size={13} /></button>
                <button className="c-btn" onClick={() => setOpenKey(null)}>Done</button>
                <button className="c-btn c-btn-primary" onClick={onSave} disabled={busy}><Save size={14} /> {busy ? 'Saving…' : 'Save'}</button>
                <button className="c-btn" onClick={() => setOpenKey(null)} aria-label="Close" style={{ padding: '4px 6px' }}><X size={16} /></button>
              </div>
              <div style={{ padding: 18, display: 'grid', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Field label="Display name"><input className="c-input" value={h.name} onChange={(e) => setHotel(i, { name: e.target.value })} /></Field>
                {/* Which group this card appears under. A hotel can be added
                    twice, once per group, when it belongs in both. */}
                {!!(value.sections || []).length && (
                  <Field label="Section">
                    <select
                      className="c-select"
                      value={h.sectionId == null ? '' : String(h.sectionId)}
                      onChange={(e) => setHotel(i, { sectionId: e.target.value === '' ? null : Number(e.target.value) })}
                    >
                      <option value="">Main list</option>
                      {(value.sections || []).map((sec, si) => (
                        // Unsaved sections have no id yet: a negative
                        // placeholder by position, swapped for the real id on
                        // save, so a hotel assigned before the first save is
                        // not silently dropped back to the main list.
                        <option key={sec.id ?? `new-${si}`} value={sec.id ?? -(si + 1)}>
                          {sec.title || `Section ${si + 1}`}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field label="Atoll / location"><input className="c-input" value={h.atoll || ''} onChange={(e) => setHotel(i, { atoll: e.target.value })} /></Field>
                {!h.hotelId && <Field label="Image URL"><input className="c-input" value={h.image || ''} onChange={(e) => setHotel(i, { image: e.target.value })} /></Field>}
                <Field label="Offer text"><input className="c-input" value={h.offer || ''} onChange={(e) => setHotel(i, { offer: e.target.value })} /></Field>
                <Field label="Book by"><input className="c-input" value={h.bookBy || ''} onChange={(e) => setHotel(i, { bookBy: e.target.value })} /></Field>
                <Field label="Customisable">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={!!h.customisable} onChange={(e) => setHotel(i, { customisable: e.target.checked })} /> packages can be tailored
                  </label>
                </Field>
                {h.hotelId ? (
                  <Field label="Order on the page">
                    <select className="c-input" value={rankOf(h)}
                      title="Higher comes first and overrides specials and markup. Without a rank: hotels with a special first, then highest markup. Applies wherever this hotel appears."
                      onChange={(e) => setHotel(i, {
                        rankDirty: true,
                        marketing: { ...(h.marketing || {}), recommend_rank: Number(e.target.value) },
                      })}>
                      {RANK_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      {![0, 1, 3, 5].includes(rankOf(h)) && <option value={rankOf(h)}>{rankOf(h)} (old value)</option>}
                    </select>
                  </Field>
                ) : null}
                <Field label="Card on the page">
                  <select className="c-input" value={h.tier || ''} onChange={(e) => setHotel(i, { tier: e.target.value === 'secondary' ? 'secondary' : undefined })}>
                    <option value="">Main · large photo, full row</option>
                    <option value="secondary">Secondary · listing row, small photo</option>
                  </select>
                </Field>
                <Field label="Collection visibility">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={!!h.hidden} onChange={(e) => setHotel(i, { hidden: e.target.checked })} /> hidden / check rates later
                  </label>
                </Field>
                {h.hidden && (
                  <Field label="Why hidden (staff only)">
                    <textarea className="c-input" rows={2} maxLength={500} value={h.hiddenReason || ''}
                      placeholder="Usually because the rate is no good"
                      onChange={(e) => setHotel(i, { hiddenReason: e.target.value })} />
                    {hiddenBy(h) && <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{hiddenBy(h)}</div>}
                  </Field>
                )}
                {h.hotelId ? (
                  <Field label="Star rating (same as the hotel page)">
                    <select className="c-input" value={h.starRatingOverride != null ? String(h.starRatingOverride) : ''}
                      onChange={(e) => setStars(Number(h.hotelId), e.target.value)}>
                      {starOptions(h)}
                    </select>
                  </Field>
                ) : null}
                <Field label="Editorial blurb"><textarea className="c-input" rows={2} value={h.editorial || ''} onChange={(e) => setHotel(i, { editorial: e.target.value })} /></Field>
                <Field label="Why this hotel (optional — shown on the card only when filled)"><textarea className="c-input" rows={3} value={h.whyThisHotel || ''} onChange={(e) => setHotel(i, { whyThisHotel: e.target.value })} /></Field>
                {h.hotelId && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <Field label="Interests (same list as Manage hotel)">
                      <HotelInterests hotelId={Number(h.hotelId)} reloadKey={interestsReload} onSaved={() => setReviewReload((n) => n + 1)} />
                    </Field>
                  </div>
                )}
                {h.hotelId && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <HotelPhotos key={h.hotelId} hotelId={Number(h.hotelId)} startOpen={focusHotel === h.hotelId}
                      onChange={(photos) => onPhotosChanged(h.hotelId!, photos)} />
                  </div>
                )}
                {h.hotelId && (
                  <OfferSelector
                    hotelId={h.hotelId}
                    packageNights={h.marketing?.package_nights ?? value.campaignPackageNights ?? null}
                    selection={h.offerSelection}
                    onChange={(sel) => setHotel(i, { offerSelection: sel })}
                  />
                )}
                {h.hotelId ? (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <Field label="Hotel page text (same wherever the hotel appears)"><HotelText hotelId={Number(h.hotelId)} /></Field>
                  </div>
                ) : null}
              </div>

              <CompetitorEditor value={h.competitor || null} onChange={(c) => setHotel(i, { competitor: c })} />

              {/* Packages — the priced offers the card renders. Free text on
                  purpose: these are marketing lines ("Stay 7 nights, pay for 5",
                  "from US$7,390"), not amounts the engine computes, and the page
                  prints them verbatim. A blank field is simply omitted. */}
              <div style={{ borderTop: '1px solid var(--c-line)', paddingTop: 10, display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="c-label">Packages &amp; pricing ({(h.packages || []).length})</span>
                  <button className="c-btn" onClick={() => addPkg(i)}>+ Add package</button>
                </div>
                {(h.packages || []).map((p, pi) => (
                  <div key={pi} className="c-card" style={{ padding: 10, display: 'grid', gap: 8, background: 'var(--c-bg-soft)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="c-label">Package {pi + 1}</span>
                      <button className="c-btn c-btn-danger" onClick={() => removePkg(i, pi)}><Trash2 size={12} /></button>
                    </div>
                    <Field label="Summary — the headline line">
                      <input className="c-input" value={p.summary || ''} placeholder="Stay 7 nights, pay for 5"
                        onChange={(e) => setPkg(i, pi, { summary: e.target.value })} />
                    </Field>
                    <Field label="Inclusions">
                      <textarea className="c-input" rows={2} value={p.inclusions || ''}
                        onChange={(e) => setPkg(i, pi, { inclusions: e.target.value })} />
                    </Field>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <Field label="Our offer — the headline price">
                        <input className="c-input" value={p.ourOffer || ''} placeholder="US$8,210"
                          onChange={(e) => setPkg(i, pi, { ourOffer: e.target.value })} />
                      </Field>
                      <Field label="Approx local currency">
                        <input className="c-input" value={p.audApprox || ''} placeholder="approx AU$11,980"
                          onChange={(e) => setPkg(i, pi, { audApprox: e.target.value })} />
                      </Field>
                      <Field label="Hotel / competitor rate — struck through">
                        <input className="c-input" value={p.hotelRate || ''} placeholder="AU$9,832"
                          onChange={(e) => setPkg(i, pi, { hotelRate: e.target.value })} />
                      </Field>
                      <Field label="Where that rate is from">
                        <input className="c-input" value={p.competitorsNote || ''} placeholder="Luxury Escapes & Expedia both higher"
                          onChange={(e) => setPkg(i, pi, { competitorsNote: e.target.value })} />
                      </Field>
                      <Field label="Saving — shown as “Save …”">
                        <input className="c-input" value={p.saving || ''} placeholder="$1,500"
                          onChange={(e) => setPkg(i, pi, { saving: e.target.value })} />
                      </Field>
                      <Field label="Basis — small print">
                        <input className="c-input" value={p.basis || ''} placeholder="based on Sep 2026 stay"
                          onChange={(e) => setPkg(i, pi, { basis: e.target.value })} />
                      </Field>
                    </div>
                  </div>
                ))}
                {(h.packages || []).length === 0 && (
                  <div className="c-empty" style={{ padding: '10px 12px', fontSize: 12 }}>
                    No packages — this card shows no price.
                  </div>
                )}
              </div>
              {/* Remove lives here, behind a second click: in the row it sat
                  beside the open arrow and went with no warning (Dec 2026). */}
              <div style={{ borderTop: '1px solid var(--c-line-soft)', paddingTop: 14, marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {confirmRemove === key ? (
                  <>
                    <span style={{ fontSize: 13 }}>Remove {h.name || 'this hotel'} from this collection?</span>
                    <button className="c-btn c-btn-danger" onClick={() => { setConfirmRemove(null); setOpenKey(null); removeHotel(i); }}>Yes, remove</button>
                    <button className="c-btn" onClick={() => setConfirmRemove(null)}>Cancel</button>
                  </>
                ) : (
                  <button className="c-btn c-btn-ghost c-btn-danger" onClick={() => setConfirmRemove(key)}>
                    <Trash2 size={13} /> Remove from collection
                  </button>
                )}
              </div>
            </div>
            </div>
            </>
            )}
            </div>
            );
          })}
          {value.hotels.length === 0 && <div className="c-empty">No hotels yet. Click Add hotels.</div>}
        </div>
      </div>
      {/* Named groups on the page. Most collections have none; Istanbul has
          one for the hotels Turkish Airlines gives business class. A hotel
          picks its group on its own row below. */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <button type="button" onClick={() => setSectionsOpen((o) => !o)} aria-expanded={sectionsOpen}
            style={{ all: 'unset', cursor: 'pointer', display: 'grid', gap: 2 }}>
            <span className="c-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Sections ({(value.sections || []).length}) {sectionsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </span>
            <span style={{ color: 'var(--c-fg-muted)', fontSize: 12 }}>
              Optional extra headings below the main list. Hotels without a section stay in the main list.
            </span>
          </button>
          <button className="c-btn" onClick={() => { setSectionsOpen(true); set({ sections: [...(value.sections || []), { title: '', intro: '' }] }); }}>
            <Plus size={13} /> Add section
          </button>
        </div>
        {sectionsOpen && (value.sections || []).map((sec, i) => (
          <div key={sec.id ?? `new-${i}`} className="c-coll-section">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input className="c-input c-input-quiet" style={{ flex: 1, fontWeight: 600, fontSize: 14 }} aria-label="Section heading" placeholder="Heading, e.g. Turkish Airlines free stopover hotels"
                value={sec.title}
                onChange={(e) => {
                  const next = [...(value.sections || [])];
                  next[i] = { ...next[i], title: e.target.value };
                  set({ sections: next });
                }} />
              <button className="c-btn c-btn-ghost" title="Add hotels straight into this section"
                onClick={() => openAdd(sec.id != null ? String(sec.id) : String(-(i + 1)))}>
                <Plus size={13} /> Add hotels
              </button>
              <button className="c-btn c-btn-ghost c-btn-danger" title="Remove section" aria-label="Remove section"
                onClick={() => {
                  const removed = value.sections?.[i];
                  const next = (value.sections || []).filter((_, j) => j !== i);
                  // Its hotels return to the main list rather than disappearing.
                  const hotels = value.hotels.map((h) => (
                    (removed?.id != null && h.sectionId === removed.id) || h.sectionId === -(i + 1)
                      ? { ...h, sectionId: null } : h
                  ));
                  set({ sections: next, hotels: inPageOrder(hotels, next) });
                }}>
                <Trash2 size={13} />
              </button>
            </div>
            <textarea className="c-input c-input-quiet" rows={1} aria-label="Line under the heading" style={{ resize: 'vertical', fontSize: 13 }}
              placeholder="Line under the heading, e.g. Turkish Airlines offers these free stopover hotels for business class travellers for 2 nights. Book your additional nights here."
              value={sec.intro || ''}
              onChange={(e) => {
                const next = [...(value.sections || [])];
                next[i] = { ...next[i], intro: e.target.value };
                set({ sections: next });
              }} />
            {(() => {
              const sid = sec.id ?? -(i + 1);
              const names = value.hotels.filter((h) => h.sectionId === sid).map((h) => h.name || '(unnamed)');
              return (
                <div style={{ fontSize: 12, color: 'var(--c-fg-soft)', marginTop: 6 }}>
                  {names.length
                    ? <>{names.length} hotel{names.length === 1 ? '' : 's'}: {names.join(', ')}</>
                    : 'No hotels yet. Move one here with the list menu on its card above, or use Add hotels.'}
                </div>
              );
            })()}
          </div>
        ))}
      </div>

      {'keyDates' in value && <KeyDatesCard value={value.keyDates || []} onChange={(keyDates) => set({ keyDates })} />}

      <div
        role="button"
        tabIndex={0}
        aria-expanded={metaOpen}
        onClick={() => setMetaOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMetaOpen((o) => !o); } }}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          padding: '8px 10px', cursor: 'pointer', borderRadius: 6,
          border: '1px solid var(--c-line)', background: 'var(--c-bg-soft, #f6f4ef)',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <strong style={{ fontSize: 13 }}>More settings</strong>
          <span style={{ fontSize: 12, color: 'var(--c-fg-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Hero, intro, campaign dates, travel guide, promotion link, internal note
          </span>
        </span>
        <span style={{ color: 'var(--c-fg-muted)', display: 'inline-flex', flex: 'none' }}>
          {metaOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </span>
      </div>

      {metaOpen && (
      <div className="c-settings">
        {'template' in value && (
        <SettingsGroup title="Template">
          <Field label="Page layout" help="Brand: for a collection of one brand's resorts (Soneva). No filter sidebar; adds a side-by-side compare of the resorts, a brand story strip and a “Talk to a specialist” ending. Destination: popular places down the side (Bali: Ubud, Seminyak …); picking one shows the hotels within a chosen distance, nearest first, with a map.">
            <select className="c-select" value={value.template || 'standard'} onChange={(e) => set({ template: e.target.value === 'brand' ? 'brand' : e.target.value === 'destination' ? 'destination' : 'standard' })}>
              <option value="standard">Standard</option>
              <option value="brand">Brand</option>
              <option value="destination">Destination</option>
            </select>
          </Field>
        </SettingsGroup>
        )}

        {value.template === 'destination' && value.id != null && (
        <SettingsGroup title="Places" help="Popular places on the Destination page, from Wikidata, ranked by Wikipedia views. Changes here save at once.">
          <PlacesEditor collectionId={value.id} />
        </SettingsGroup>
        )}

        <SettingsGroup title="Page text">
          <Field label="Subtitle"><input className="c-input" value={value.subtitle || ''} onChange={(e) => set({ subtitle: e.target.value })} /></Field>
          <Field label="Intro" help="Leave a blank line between paragraphs.">
            <IntroEditor
              key={value.id ?? 'new'}
              intro={value.intro || []}
              onChange={(intro) => set({ intro })}
            />
          </Field>
          <Field label="Offers include line" help="Shows above the hotels, e.g. All our Maldives offers include breakfast, transfers to your resort and city tax. Leave empty for none."><input className="c-input" value={value.inclusionsNote || ''} onChange={(e) => set({ inclusionsNote: e.target.value })} /></Field>
          <Field label="Member benefit line"><input className="c-input" value={value.memberBenefit || ''} onChange={(e) => set({ memberBenefit: e.target.value })} /></Field>
          <div className="c-settings-pair">
            <Field label="Travel guide button text"><input className="c-input" value={value.travelGuideLabel || ''} onChange={(e) => set({ travelGuideLabel: e.target.value })} placeholder="Best of Maldives Travel Guide" /></Field>
            <Field label="Travel guide link" help="Opens in a new tab."><input className="c-input" value={value.travelGuideUrl || ''} onChange={(e) => set({ travelGuideUrl: e.target.value })} placeholder="https://firstclass.com.au/destination/…" /></Field>
            <Field label="Travel guide intro" help="Shows at the top of the travel guide box, above the button. Leave empty for the button only."><textarea className="c-input" rows={3} value={value.travelGuideIntro || ''} onChange={(e) => set({ travelGuideIntro: e.target.value })} /></Field>
          </div>
        </SettingsGroup>

        <SettingsGroup title="Hero">
          <HeroImageField value={value.heroImage || ''} videos={value.heroVideos || []} slug={value.slug}
            title={value.title} position={value.heroPosition ?? null} onPositionChange={(n) => set({ heroPosition: n })}
            onChange={(url) => set({ heroImage: url, heroPosition: null })} onVideosChange={(list) => set({ heroVideos: list, heroVideo: list[0] || null })} />
        </SettingsGroup>

        <SettingsGroup title="Search & listing">
          <Field label="Destination name" help="Shown as “Discover Maldives like never before” and used by the search box at the top of the page.">
            <input className="c-input" value={value.searchDestination || ''} onChange={(e) => set({ searchDestination: e.target.value })} placeholder="Maldives" />
          </Field>
          {'nearPlace' in value && <NearPlaceField value={value.nearPlace ?? null} city={value.searchDestination || ''}
            onChange={(nearPlace) => set({ nearPlace })} />}
          {'moreRule' in value && <MoreRuleField value={value.moreRule ?? null} destination={value.searchDestination || ''}
            onChange={(moreRule) => set({ moreRule })} />}
        </SettingsGroup>

        {/* Advertised-package campaign — drives the collection cards' "from $X ·
            N nights · stays till <date>". Leave blank for no campaign. Enter the
            advertise cutoff (e.g. 30 Sep) even if the offer terms run later. */}
        <SettingsGroup title="Campaign" help="Drives the cards’ “from $X · N nights · stays till” line. Leave blank for no campaign.">
          <div className="c-settings-pair">
            <Field label="Minimum stay (nights)">
              <input className="c-input" type="number" min={1} value={value.campaignMinStay ?? ''}
                onChange={(e) => set({ campaignMinStay: e.target.value === '' ? null : Number(e.target.value) })} placeholder="4" />
            </Field>
            <Field label="Package nights" help="The from price is for this many nights.">
              <input className="c-input" type="number" min={1} value={value.campaignPackageNights ?? ''}
                onChange={(e) => set({ campaignPackageNights: e.target.value === '' ? null : Number(e.target.value) })} placeholder="7" />
            </Field>
            <Field label="Advertise stays from">
              <input className="c-input" type="date" value={(value.campaignAdvertiseFrom || '').slice(0, 10)}
                onChange={(e) => set({ campaignAdvertiseFrom: e.target.value || null })} />
            </Field>
            <Field label="Advertise stays until">
              <input className="c-input" type="date" value={(value.campaignAdvertiseTo || '').slice(0, 10)}
                onChange={(e) => set({ campaignAdvertiseTo: e.target.value || null })} />
            </Field>
          </div>
        </SettingsGroup>

        {'lowSeason' in value && <LowSeasonField value={value.lowSeason ?? null} onChange={(lowSeason) => set({ lowSeason })} />}

        <SettingsGroup title="Internal">
          {'internalNotes' in value && (
            <Field label="Internal note" help="Team and AI assistant only. Never shown on the website.">
              <textarea className="c-input" rows={2} value={value.internalNotes || ''}
                onChange={(e) => set({ internalNotes: e.target.value })}
                placeholder="Pinetrees Lodge — not on RateHawk yet, we can book it direct." />
            </Field>
          )}
          <div className="c-settings-pair">
            <Field label="Tags" help="Comma separated: destination, brand, interest.">
              <input className="c-input" value={tagText}
                onChange={(e) => setTagText(e.target.value)}
                onBlur={() => {
                  const tags = [...new Set(tagText.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))];
                  setTagText(tags.join(', ')); set({ tags });
                }}
                placeholder="japan, ski, luxury" />
            </Field>
            <Field label="Quote / reference"><input className="c-input" value={value.quoteRef || ''} onChange={(e) => set({ quoteRef: e.target.value })} /></Field>
          </div>
          {!!value.id && !!value.slug && <PromoLinkBuilder slug={value.slug} />}
        </SettingsGroup>
      </div>
      )}

      {/* Delete lives here, at the foot of the editor, not on the list: a list
          row put it one misclick from Rate sheet. */}
      {!!value.id && onDelete && (
        <div style={{ borderTop: '1px solid var(--c-line-soft)', paddingTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 12.5, color: 'var(--c-fg-soft)' }}>
            Taking it off the site for now? Set Status to draft and save instead.
          </span>
          <button className="c-btn c-btn-danger" onClick={onDelete} disabled={busy}>
            <Trash2 size={14} /> Delete collection
          </button>
        </div>
      )}
    </div>
    <BrowseHotelsPanel inCollection={inCollection} alsoIn={alsoIn} onAdd={addHotels}
      onClose={() => toggleBrowse(false)} hidden={!browseOpen} focusKey={browseFocus}
      placement={
        <div style={{ display: 'grid', gridTemplateColumns: (value.sections || []).length ? '1fr 1fr' : '1fr', gap: 6 }}>
          <select className="c-select" aria-label="Add as" value={addTier}
            onChange={(e) => setAddTier(e.target.value === 'secondary' ? 'secondary' : '')}>
            <option value="">Add as Main card</option>
            <option value="secondary">Add as Secondary card</option>
          </select>
          {!!(value.sections || []).length && (
            <select className="c-select" aria-label="Add to section" value={addSection}
              onChange={(e) => setAddSection(e.target.value)}>
              <option value="">Into Main list</option>
              {(value.sections || []).map((sec, si) => (
                <option key={sec.id ?? `new-${si}`} value={String(sec.id ?? -(si + 1))}>
                  Into {sec.title || `Section ${si + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>
      } />
    </div>
  );
}

/** One month's cheapest warmed rate for a hotel, from
 *  /api/admin/search/rates-by-month. Candidates only — never written anywhere. */
interface MonthRate {
  month: string;            // 'YYYY-MM'
  checkIn?: string;
  nights?: number;
  fromTotal?: number;
  fromNightly?: number;
  supplierWasTotal?: number | null;
  currency?: string;
  board?: string | null;
  transfer?: string | null;
  offerName?: string | null;
  freeCancellation?: boolean;
}

/**
 * Which offer a card advertises.
 *
 * Stores a DECISION, never a price. "February 2027, 4 nights, full board" is
 * resolved against the live rates when the page renders, so the choice
 * persists while the numbers stay current — the old Apply-report button copied
 * the promo wording and price of the moment into the collection, and a card
 * could still read "Up to 20% off" long after that offer ended.
 *
 * Keyed on the travel window and rate shape rather than the offer, because a
 * rate often has no offer at all (Soneva Secret's September row and Soneva
 * Jani's October row both come back with no offer name) and an offer's name is
 * a label the supplier can retitle.
 *
 * Candidates come from the warmed rate cache, so opening this costs nothing and
 * hits no supplier. Running a fresh scan widens the net; it still only proposes.
 */
/** Stay lengths worth trying. Maldives resorts commonly gate their best
 *  offers behind 7 nights, which is why a collection configured for 4 finds
 *  none of them — see the Joali Being / Soneva cases. */
const STAY_LENGTHS = [3, 4, 5, 7, 10];

function OfferSelector({ hotelId, packageNights, selection, onChange }: {
  hotelId: number;
  packageNights?: number | null;
  selection?: OfferSelection | null;
  onChange: (sel: OfferSelection) => void;
}) {
  const [rows, setRows] = useState<MonthRate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mode = selection?.mode === 'manual' ? 'manual' : 'auto';

  // Stay length to LOOK at, separate from the stay length this hotel's card is
  // priced for. Tina can try 7 nights to see whether an offer appears without
  // committing the card to a 7-night basis; `stored` is the committed value.
  const [los, setLos] = useState<number>(packageNights || 4);
  const [stored, setStored] = useState<number | null>(packageNights ?? null);
  const [savingNights, setSavingNights] = useState(false);
  const [nightsNote, setNightsNote] = useState<string | null>(null);

  const load = useCallback(async (nights: number) => {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({ hotelIds: String(hotelId), months: '12' });
      if (nights) qs.set('los', String(nights));
      const r = await fetch(`/api/admin/rates-by-month?${qs.toString()}`, { cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setRows(j?.results?.[String(hotelId)]?.months || []);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'could not load rates');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [hotelId]);

  // Commit the stay length this hotel's card prices at. hotel_control's PUT is
  // a partial upsert, so sending package_nights alone leaves every other
  // control field (markup, transfers, visibility) untouched. Note this is a
  // PER-HOTEL setting, not per-collection — it follows the hotel everywhere.
  const saveNights = async () => {
    setSavingNights(true); setNightsNote(null);
    try {
      const r = await fetch(`/api/admin/control?hotelId=${hotelId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package_nights: los }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setStored(los);
      setNightsNote(`Card now prices ${los} nights for this hotel.`);
    } catch (e: unknown) {
      setNightsNote(e instanceof Error ? e.message : 'could not save');
    } finally {
      setSavingNights(false);
    }
  };

  // The picked window, if it is still in the warmed set. When it is not, the
  // selection has lapsed — the offer ended or the window aged out — and the
  // card falls back to auto until someone chooses again.
  const picked = selection?.mode === 'manual' && rows
    ? rows.find((r) => r.month === selection.month)
    : undefined;
  const lapsed = selection?.mode === 'manual' && rows !== null && !picked;

  return (
    <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--c-line)', paddingTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="c-label">Offer shown on the card</span>
        <button type="button" className="c-btn"
          style={{ fontSize: 11, padding: '3px 8px', background: mode === 'auto' ? 'var(--c-accent)' : undefined, color: mode === 'auto' ? '#fff' : undefined }}
          onClick={() => onChange({ mode: 'auto' })}>
          Auto — best current offer
        </button>
        <button type="button" className="c-btn" style={{ fontSize: 11, padding: '3px 8px' }}
          onClick={() => load(los)} disabled={loading}>
          {loading ? 'loading…' : rows ? 'Reload months' : 'Find offers…'}
        </button>
        {mode === 'manual' && selection?.month && (
          <span style={{ fontSize: 11, color: lapsed ? 'var(--c-warning, #b45309)' : 'var(--c-fg-muted)' }}>
            {lapsed
              ? `pinned ${selection.month} is no longer available — showing Auto until you repick`
              : `pinned ${selection.month}${selection.nights ? ` · ${selection.nights}n` : ''}${selection.board ? ` · ${selection.board}` : ''}`}
          </span>
        )}
      </div>

      {/* Stay length. Looking at a length and pricing the card at it are two
          different decisions, so they are two different controls: the chips
          re-query, "Use Nn on the card" commits. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>Stay length</span>
        {STAY_LENGTHS.map((n) => (
          <button key={n} type="button" className="c-btn"
            style={{
              fontSize: 11, padding: '2px 8px',
              background: n === los ? 'var(--c-accent)' : undefined,
              color: n === los ? '#fff' : undefined,
            }}
            onClick={() => { setLos(n); setNightsNote(null); load(n); }}
            disabled={loading}>
            {n}n{n === stored ? ' ✓' : ''}
          </button>
        ))}
        {los !== stored && (
          <button type="button" className="c-btn" style={{ fontSize: 11, padding: '2px 8px' }}
            onClick={saveNights} disabled={savingNights}>
            {savingNights ? 'saving…' : `Use ${los}n on the card`}
          </button>
        )}
        <span style={{ fontSize: 10.5, color: 'var(--c-fg-muted)' }}>
          {stored ? `card prices ${stored}n` : 'card follows the collection default'}
        </span>
      </div>
      {nightsNote && <div style={{ fontSize: 11, color: 'var(--c-fg-soft)', marginTop: 3 }}>{nightsNote}</div>}

      {err && <div style={{ fontSize: 11, color: 'var(--c-warning, #b45309)', marginTop: 4 }}>{err}</div>}

      {rows && rows.length === 0 && !loading && (
        <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>
          No warmed rates for this hotel at {los} nights — try another stay length, or run the collection prewarm.
        </div>
      )}

      {rows && rows.length > 0 && (
        <div style={{ marginTop: 6, display: 'grid', gap: 2 }}>
          {rows.map((r) => {
            const on = mode === 'manual' && selection?.month === r.month;
            // The warmed row carries its own currency — assuming USD would
            // mislabel a RateHawk price that is contracted in AUD.
            const cur = r.currency || null;
            const was = cur && r.supplierWasTotal && r.fromTotal && r.supplierWasTotal > r.fromTotal
              ? ` (was ${cur} ${Math.round(r.supplierWasTotal).toLocaleString()})` : '';
            return (
              <button key={r.month} type="button" className="c-btn"
                style={{
                  justifyContent: 'space-between', textAlign: 'left', fontSize: 11.5,
                  background: on ? 'var(--c-accent)' : undefined, color: on ? '#fff' : undefined,
                }}
                onClick={() => onChange({
                  mode: 'manual',
                  month: r.month,
                  nights: r.nights ?? los ?? undefined,
                  board: r.board ?? undefined,
                  transfer: r.transfer ?? undefined,
                  // Display only — the name on the page is always read live.
                  offerName: r.offerName ?? undefined,
                })}>
                <span>
                  {r.month}{r.nights ? ` · ${r.nights}n` : ''}{r.board ? ` · ${r.board}` : ''}
                  {r.offerName ? ` · ${r.offerName}` : ' · no offer'}
                </span>
                <span className="c-mono">
                  {r.fromTotal != null && cur ? `${cur} ${Math.round(r.fromTotal).toLocaleString()}` : '—'}{was}
                </span>
              </button>
            );
          })}
          <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 2 }}>
            Cheapest warmed check-in per month at {los} nights. Only the choice is saved — the price and offer name on the page are read live.
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Header image and video: paste a link, upload one, or pick an earlier upload.
 * An uploaded or picked video becomes the header video, an image the header
 * image — which is also the video's poster, shown while it loads. Uploads land
 * in a folder named after the collection's slug, and the picker lists them by
 * folder with this collection's first.
 */
const HERO_VIDEOS_MAX = 3;

function HeroImageField({ value, videos, slug, title, position, onPositionChange, onChange, onVideosChange }: {
  value: string; videos: string[]; slug: string; title: string;
  position: number | null; onPositionChange: (n: number | null) => void;
  onChange: (url: string) => void; onVideosChange: (list: string[]) => void;
}) {
  type Upload = { folder: string; url: string; kind?: 'image' | 'video' };
  const [open, setOpen] = useState(false);
  const [uploads, setUploads] = useState<Upload[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const loadUploads = async () => {
    const r = await fetch('/api/admin/collections/hero-image', { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    setUploads(d.images || []);
  };

  const toggle = async () => {
    setOpen((o) => !o);
    if (uploads || busy) return;
    setBusy(true); setError('');
    try { await loadUploads(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load uploads'); }
    finally { setBusy(false); }
  };

  // A picked or uploaded video joins the end of the list (up to 3).
  const addVideo = (url: string) => {
    if (videos.includes(url)) return;
    if (videos.length >= HERO_VIDEOS_MAX) { setError(`Up to ${HERO_VIDEOS_MAX} hero videos. Remove one first.`); return; }
    setError('');
    onVideosChange([...videos, url]);
  };
  const moveVideo = (i: number, by: -1 | 1) => {
    const next = [...videos];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onVideosChange(next);
  };
  const use = (u: { url: string; kind?: string }) => (u.kind === 'video' ? addVideo(u.url) : onChange(u.url));

  const upload = async (file: File) => {
    setBusy(true); setError('');
    try {
      const r = await fetch(`/api/admin/collections/hero-image?folder=${encodeURIComponent(slug)}`, {
        method: 'POST', headers: { 'Content-Type': file.type }, body: file,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) throw new Error(d.error || (r.status === 413 ? 'File is too large (videos 30 MB, images 10 MB)' : `HTTP ${r.status}`));
      use(d);
      if (uploads) await loadUploads();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const folders = useMemo(() => {
    const by = new Map<string, Upload[]>();
    for (const u of uploads || []) by.set(u.folder, [...(by.get(u.folder) || []), u]);
    const mine = slug ? slug.toLowerCase() : '';
    return [...by.entries()].sort(([a], [b]) => (a === mine ? -1 : b === mine ? 1 : a.localeCompare(b)));
  }, [uploads, slug]);

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <span className="c-label">Hero image &amp; video</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <input className="c-input" style={{ flex: 1, minWidth: 200 }} value={value} onChange={(e) => onChange(e.target.value)}
          placeholder="Paste an image link, or upload" aria-label="Hero image link" />
        <button type="button" className="c-btn" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Working…' : 'Upload'}</button>
        <span style={{ fontSize: 12, color: 'var(--c-fg-muted)', whiteSpace: 'nowrap' }}>(1 MB, 3:1)</span>
        <button type="button" className="c-btn" onClick={toggle}>{open ? 'Close' : 'Pick from uploads'}</button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
      </div>
      <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
        Upload a photo (JPEG, PNG, WebP, 10 MB) or a video (MP4, WebM, 30 MB). Up to {HERO_VIDEOS_MAX} videos: the first plays behind the header and visitors switch to the others with small thumbnails. The photo shows while a video loads and for visitors who turn off motion.
      </span>
      {value && (
        <div style={{ display: 'grid', gap: 6, maxWidth: 720 }}>
          {/* Same shape and shading as the banner on a laptop (1440 x 546), so a
              photo can be tried here before it is saved (Tina, 20 Dec 2026). */}
          <div style={{ position: 'relative', aspectRatio: '1440 / 546', borderRadius: 4, overflow: 'hidden', background: 'var(--c-line)' }}>
            <img src={value} alt="Banner preview" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: `50% ${position ?? 50}%` }} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,.65), rgba(0,0,0,.25), rgba(0,0,0,.15))' }} />
            <div style={{ position: 'absolute', left: 16, right: 16, top: '38%', textAlign: 'center', color: '#fff', fontFamily: 'Georgia, serif', fontSize: 24, textShadow: '0 1px 3px rgba(0,0,0,.55)' }}>{title}</div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--c-fg-muted)' }}>
            <span>Show top</span>
            <input type="range" min={0} max={100} step={5} value={position ?? 50} style={{ flex: 1 }} aria-label="Part of the photo the banner shows"
              onChange={(e) => onPositionChange(Number(e.target.value))} />
            <span>Show bottom</span>
          </label>
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
            Preview of the banner on a laptop. Nothing changes on the site until you save.{videos.length ? ' Visitors see the video over this photo.' : ''}
          </span>
        </div>
      )}
      {videos.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
            Hero videos ({videos.length} of {HERO_VIDEOS_MAX}). The first plays when the page opens.
          </span>
          {videos.map((v, i) => (
            <div key={v} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 16, fontSize: 12, color: 'var(--c-fg-muted)', textAlign: 'right' }}>{i + 1}</span>
              <video src={v} poster={value || undefined} muted loop autoPlay={i === 0} playsInline preload="metadata" aria-label={`Hero video ${i + 1} preview`}
                style={{ width: 80, height: 48, objectFit: 'cover', borderRadius: 4, background: 'var(--c-line)' }} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={v}>
                {i === 0 ? 'Plays first: ' : ''}{v.split('/').pop()}
              </span>
              <button type="button" className="c-btn" title="Play earlier" aria-label={`Move video ${i + 1} up`} disabled={i === 0}
                onClick={() => moveVideo(i, -1)}><ArrowUp size={13} /></button>
              <button type="button" className="c-btn" title="Play later" aria-label={`Move video ${i + 1} down`} disabled={i === videos.length - 1}
                onClick={() => moveVideo(i, 1)}><ArrowDown size={13} /></button>
              <button type="button" className="c-btn" onClick={() => { setError(''); onVideosChange(videos.filter((x) => x !== v)); }}>Remove</button>
            </div>
          ))}
        </div>
      )}
      {videos.length > 0 && !value && <div style={{ color: 'var(--c-danger)', fontSize: 12 }}>Add a hero image too — it shows while the video loads.</div>}
      {error && <div style={{ color: 'var(--c-danger)', fontSize: 12 }}>{error}</div>}
      {open && !uploads && busy && <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>Loading uploads…</div>}
      {open && uploads && uploads.length === 0 && <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>Nothing uploaded yet.</div>}
      {open && folders.map(([folder, items]) => (
        <div key={folder} style={{ display: 'grid', gap: 4 }}>
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{folder}</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 6 }}>
            {items.map((u) => {
              const picked = u.url === value || videos.includes(u.url);
              const tile = { width: '100%', height: 80, objectFit: 'cover' as const, display: 'block', borderRadius: 3 };
              return (
                <button key={u.url} type="button" onClick={() => use(u)} title={u.kind === 'video' ? 'Use as hero video' : 'Use as hero image'}
                  style={{ position: 'relative', padding: 0, border: picked ? '3px solid var(--c-accent, #7a6a45)' : '1px solid var(--c-line)', borderRadius: 4, cursor: 'pointer', background: 'none' }}>
                  {u.kind === 'video'
                    ? <video src={`${u.url}#t=0.1`} muted playsInline preload="metadata" style={tile} />
                    : <img src={u.url} alt="" loading="lazy" style={tile} />}
                  {u.kind === 'video' && (
                    <span style={{ position: 'absolute', left: 4, bottom: 4, fontSize: 10, padding: '1px 5px', borderRadius: 3, background: 'rgba(0,0,0,.65)', color: '#fff' }}>Video</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Intro paragraphs.
 *
 * The textarea holds the text you typed, verbatim. The parent stores intro as
 * an ARRAY of paragraphs, and this used to be the textarea's value directly:
 * split on blank lines, trim each, drop the empties, join back with a blank
 * line. Every keystroke made that round trip, and anything the round trip
 * removed never reached the screen.
 *
 * Which is why you could not type a space at the end of a paragraph. The trim
 * removed it, so the value React re-rendered with was identical to the value
 * before the keystroke; React then reset the textarea to that string and the
 * caret jumped to the end of the text. Same for pressing Enter for a new
 * paragraph — the empty line was dropped before you could type into it.
 *
 * So the raw text lives here and only the SAVED shape is parsed. Keyed on the
 * collection id by the parent, so switching collections remounts this with the
 * right text instead of the seed fighting what is being typed.
 */
/**
 * Pasted HTML down to the tags the collection page renders: paragraphs, h3,
 * lists, bold and italic. Each top-level block becomes its own paragraph, so a
 * blank line separates them like typed text. '' when there is nothing to keep.
 */
function pastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!)).replace(/\s+/g, ' ');
    if (n.nodeType !== Node.ELEMENT_NODE) return '';
    const el = n as HTMLElement;
    const inner = Array.from(el.childNodes).map(inline).join('');
    const tag = el.tagName.toLowerCase();
    const weight = el.style.fontWeight;
    if (tag === 'b' || tag === 'strong' || weight === 'bold' || Number(weight) >= 600) return inner.trim() ? `<strong>${inner}</strong>` : inner;
    if (tag === 'i' || tag === 'em') return inner.trim() ? `<em>${inner}</em>` : inner;
    if (tag === 'br') return ' ';
    return inner;
  };
  const blocks: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = inline(n).trim();
      if (t) blocks.push(`<p>${t}</p>`);
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName === 'LI')
        .map((li) => inline(li).trim()).filter(Boolean);
      if (items.length) blocks.push(`<${tag}>${items.map((t) => `<li>${t}</li>`).join('')}</${tag}>`);
    } else if (/^h[1-6]$/.test(tag)) {
      const t = inline(el).replace(/<\/?strong>/g, '').trim();
      if (t) blocks.push(`<h3>${t}</h3>`);
    } else if (tag === 'p') {
      const t = inline(el).trim();
      if (t) blocks.push(`<p>${t}</p>`);
    } else {
      Array.from(el.childNodes).forEach(walk);
    }
  };
  Array.from(doc.body.childNodes).forEach(walk);
  if (!blocks.some((b) => /<(ul|ol|h3|strong|em)>/.test(b))) return ''; // plain text: let the browser paste it
  // A list keeps its heading in the same paragraph, so the page shows them together.
  return blocks.join('\n\n').replace(/(<h3>.*?<\/h3>)\n\n(?=<[uo]l>)/g, '$1');
}

function IntroEditor({ intro, onChange }: { intro: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(() => (intro || []).join('\n\n'));
  const update = (next: string) => {
    setText(next);
    // Blank line = new paragraph. A single newline inside a paragraph stays
    // as a soft break. Trimming and dropping empties is right for what we
    // STORE — it just can't be allowed to rewrite what is on screen.
    onChange(next.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean));
  };
  return (
    <textarea
      className="c-input"
      rows={3}
      value={text}
      onChange={(e) => update(e.target.value)}
      onPaste={(e) => {
        // A textarea only takes the plain copy, which turns Gemini's bullets
        // into "*" and drops the bold. Take the formatted copy instead and keep
        // the headings, lists and bold the page knows how to show.
        const html = e.clipboardData.getData('text/html');
        const kept = html ? pastedHtml(html) : '';
        if (!kept) return;
        e.preventDefault();
        const el = e.currentTarget;
        update(text.slice(0, el.selectionStart) + kept + text.slice(el.selectionEnd));
      }}
    />
  );
}

/** Markup (green, red when it is a markdown) and current specials, one line
 *  under the hotel name. Console-only — markup never reaches the public page. */
function HotelFacts({ insight }: { insight?: HotelInsight }) {
  if (!insight) return null;
  const { markup, specials } = insight;
  const bits: React.ReactNode[] = [];
  if (markup.max < 0) {
    bits.push(<span key="m" className="c-pill c-pill-danger" title="Markdown from Pricing Rules: sold below cost.">Markdown {markup.label}</span>);
  } else {
    bits.push(
      <span key="m" className={`c-pill ${markup.min < 0 ? 'c-pill-danger' : 'c-pill-success'}`}
        title={markup.standard ? 'The standard markup: this hotel has no rule of its own.' : 'Markup from Pricing Rules. A range means rate plans carry different markups.'}>
        Markup {markup.label}
      </span>
    );
  }
  specials.slice(0, 3).forEach((s, k) => {
    const label = [s.name, s.discountPct ? `−${s.discountPct}%` : null].filter(Boolean).join(' ') || 'Discounted rate';
    bits.push(
      <span key={`s${k}`} className="c-pill c-pill-success"
        title={s.source === 'hotel' ? `Promotion on the hotel${s.bookBy ? `, book by ${s.bookBy}` : ''}` : 'Supplier offer on current rates'}>
        Special: {label}
      </span>
    );
  });
  if (!bits.length) return null;
  return <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>{bits}</div>;
}

const COMPETITOR_CURRENCIES = ['AUD', 'USD', 'EUR', 'GBP', 'SGD', 'NZD', 'JPY', 'AED', 'THB', 'HKD'];
const audText = (n?: number | null) => (n == null ? '' : `approx AU$${Math.round(n).toLocaleString('en-AU')}`);

/** Competitor rate check for one hotel in this collection. What Tina types is
 *  stored; the AUD figures and the saving are worked out by the API when the
 *  collection loads (at today's rate), so they show after Save. */
function CompetitorEditor({ value, onChange }: { value: CompetitorCheck | null; onChange: (v: CompetitorCheck) => void }) {
  const v: CompetitorCheck = value || {};
  const list = v.competitors || [];
  const setRow = (k: number, patch: Partial<CompetitorRate>) =>
    onChange({ ...v, saving: null, competitors: list.map((c, j) => (j === k ? { ...c, ...patch, audApprox: null } : c)) });
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div style={{ borderTop: '1px solid var(--c-line)', paddingTop: 10, display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="c-label">Competitor rates ({list.length})</span>
        <button className="c-btn" onClick={() => onChange({ ...v, competitors: [...list, { currency: 'AUD', checkedOn: today }] })}>+ Add competitor</button>
      </div>
      <Field label="The stay every price below is for (same dates, nights, room)">
        <input className="c-input" value={v.basis || ''} placeholder="7 nights · Beach Villa · Dec 2026"
          onChange={(e) => onChange({ ...v, basis: e.target.value })} />
      </Field>
      {list.map((c, k) => (
        <div key={k} style={{ display: 'grid', gridTemplateColumns: '1.3fr 0.9fr 0.7fr 1.6fr 0.9fr auto', gap: 6, alignItems: 'end' }}>
          <Field label="Competitor">
            <input className="c-input" list="competitor-names" value={c.name || ''} placeholder="Hotel direct"
              onChange={(e) => setRow(k, { name: e.target.value })} />
          </Field>
          <Field label="Their rate">
            <input className="c-input" inputMode="decimal" value={c.rate ?? ''} placeholder="9832"
              onChange={(e) => setRow(k, { rate: e.target.value })} />
          </Field>
          <Field label="Currency">
            <select className="c-select" value={c.currency || 'AUD'} onChange={(e) => setRow(k, { currency: e.target.value })}>
              {COMPETITOR_CURRENCIES.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
          <Field label="What it includes">
            <input className="c-input" value={c.includes || ''} placeholder="Breakfast, no transfers"
              onChange={(e) => setRow(k, { includes: e.target.value })} />
          </Field>
          <Field label="Checked on">
            <input className="c-input" type="date" value={c.checkedOn || ''} onChange={(e) => setRow(k, { checkedOn: e.target.value })} />
          </Field>
          <button className="c-btn c-btn-danger" title="Remove"
            onClick={() => onChange({ ...v, saving: null, competitors: list.filter((_, j) => j !== k) })}><Trash2 size={12} /></button>
          {c.currency && c.currency !== 'AUD' && c.audApprox != null && (
            <span style={{ gridColumn: '2 / 4', fontSize: 11, color: 'var(--c-fg-muted)' }}>{audText(c.audApprox)}</span>
          )}
        </div>
      ))}
      <datalist id="competitor-names">
        <option value="Hotel direct" /><option value="Luxury Escapes" /><option value="Expedia" /><option value="Booking.com" />
      </datalist>
      <div style={{ display: 'grid', gridTemplateColumns: '0.8fr 2fr', gap: 6 }}>
        <Field label="Our offer — from (USD)">
          <input className="c-input" inputMode="decimal" value={v.ourOffer?.fromUsd ?? ''} placeholder="5500"
            onChange={(e) => onChange({ ...v, saving: null, ourOffer: { ...(v.ourOffer || {}), fromUsd: e.target.value, audApprox: null } })} />
          {v.ourOffer?.audApprox != null && <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{audText(v.ourOffer.audApprox)}</span>}
        </Field>
        <Field label="Our inclusions">
          <input className="c-input" value={v.ourOffer?.inclusions || ''} placeholder="Half board, seaplane transfers, US$100 spa credit"
            onChange={(e) => onChange({ ...v, ourOffer: { ...(v.ourOffer || {}), inclusions: e.target.value } })} />
        </Field>
      </div>
      {v.saving ? (
        <div style={{ fontSize: 12, color: v.saving.aud >= 0 ? 'var(--c-success)' : 'var(--c-danger)' }}>
          {v.saving.aud >= 0
            ? `Saving approx AU$${v.saving.aud.toLocaleString('en-AU')} vs ${v.saving.vs || 'the cheapest competitor'}`
            : `We are approx AU$${Math.abs(v.saving.aud).toLocaleString('en-AU')} dearer than ${v.saving.vs || 'the cheapest competitor'}`}
          {v.fx?.usdAud ? ` · US$1 = AU$${v.fx.usdAud}` : ''}
        </div>
      ) : (list.length > 0 || v.ourOffer?.fromUsd) ? (
        <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}>The saving is worked out when you Save — reopen the collection to see it (needs our offer and at least one competitor rate).</div>
      ) : null}
    </div>
  );
}

/**
 * The collection's main place, picked from the Near a place list (airports,
 * venues, sights). Hotel cards on the website show their walk to it when it
 * is 30 minutes or less; walk and drive times are fetched on Save.
 */
function NearPlaceField({ value, city, onChange }: {
  value: NearPlace | null; city: string; onChange: (v: NearPlace | null) => void;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<NearPlace[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const term = q.trim() || (open ? city.split(',')[0].trim() : '');
    if (!term) { setHits([]); return; }
    const t = setTimeout(() => {
      fetch(`/api/admin/places/search?q=${encodeURIComponent(term)}&limit=12`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => setHits((d.places || []).map((p: NearPlace & { city?: string }) => ({ id: p.id, name: p.name, city: p.city, kind: p.kind }))))
        .catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, open, city]);
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <span className="c-label">Main place</span>
      {value ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span><strong>{value.name}</strong>{value.city ? ` · ${value.city}` : ''}</span>
          <button type="button" className="c-btn c-btn-ghost" onClick={() => { onChange(null); setOpen(true); }}>Change</button>
          <button type="button" className="c-btn c-btn-ghost c-btn-danger" onClick={() => onChange(null)}>Remove</button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input className="c-input" value={q} placeholder="Parthenon, Colosseum, an airport or venue…"
            onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => setQ(e.target.value)} />
          {open && hits.length > 0 && (
            <div className="c-card" style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', marginTop: 4, padding: 4, maxHeight: 280, overflow: 'auto' }}>
              {hits.map((h) => (
                <button key={h.id} type="button" className="c-btn c-btn-ghost"
                  style={{ display: 'flex', width: '100%', justifyContent: 'space-between', color: 'inherit' }}
                  onMouseDown={(e) => { e.preventDefault(); onChange(h); setQ(''); setOpen(false); }}>
                  <span>{h.name}</span>
                  <span className="c-field-help">{[h.kind, h.city].filter(Boolean).join(' · ')}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <span className="c-field-help">
        Each hotel card shows its walk to this place when it is 30 minutes or less. Not in the list? Add it on the{' '}
        <a href="/console/near" target="_blank" rel="noreferrer">Near a place</a> page.
      </span>
    </div>
  );
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DEFAULT_LOW_SEASON = { fromMonth: 5, toMonth: 9 };

/** Low season months: blank = the default, May to September. A season can run
 *  across the new year (November to March). */
function LowSeasonField({ value, onChange }: {
  value: { fromMonth: number; toMonth: number; own: boolean } | null;
  onChange: (v: { fromMonth: number; toMonth: number; own: boolean }) => void;
}) {
  const own = !!value?.own;
  const from = own ? value!.fromMonth : null;
  const to = own ? value!.toMonth : null;
  const pick = (which: 'fromMonth' | 'toMonth', raw: string) => {
    if (raw === '') { onChange({ ...DEFAULT_LOW_SEASON, own: false }); return; }
    const base = own ? { fromMonth: value!.fromMonth, toMonth: value!.toMonth } : { ...DEFAULT_LOW_SEASON };
    onChange({ ...base, [which]: Number(raw), own: true });
  };
  const select = (which: 'fromMonth' | 'toMonth', v: number | null) => (
    <select className="c-input" value={v ?? ''} onChange={(e) => pick(which, e.target.value)}>
      <option value="">{which === 'fromMonth' ? 'May (default)' : 'September (default)'}</option>
      {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
    </select>
  );
  return (
    <SettingsGroup title="Low season" help="The months the cards quote a stay in. Prices for every day in them are refreshed automatically. Leave blank for May to September.">
      <div className="c-settings-pair">
        <Field label="From">{select('fromMonth', from)}</Field>
        <Field label="To" help={own && from! > to! ? 'Runs across the new year.' : undefined}>{select('toMonth', to)}</Field>
      </div>
    </SettingsGroup>
  );
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
      <span className="c-label">{label}</span>
      {children}
      {help && <span className="c-field-help">{help}</span>}
    </label>
  );
}

/** A titled block in More settings: the light tint sections use, no borders. */
function SettingsGroup({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <section className="c-settings-group">
      <div>
        <h3 className="c-settings-title">{title}</h3>
        {help && <p className="c-field-help" style={{ margin: '2px 0 0' }}>{help}</p>}
      </div>
      {children}
    </section>
  );
}


/**
 * "Load More" under the curated hotels (Tina, Nov 2026): more hotels in one
 * country, rated N stars and up, cheapest first. Hotels already on the page,
 * hidden or paused hotels and hotels switched off in Hotel Visibility never
 * show. A rule typed some other way (not a single country) is kept as it is.
 */
function MoreRuleField({ value, destination, onChange }: {
  value: MoreRule | null; destination: string; onChange: (r: MoreRule | null) => void;
}) {
  const on = !!value;
  const country = moreCountry(value);
  const custom = on && country == null;
  const make = (patch: Partial<{ country: string; minStars: number | null; batch: number }>): MoreRule => {
    const c = patch.country ?? country ?? destination;
    return {
      meiliFilters: custom && patch.country === undefined ? value!.meiliFilters : [`country = "${String(c).replace(/"/g, '')}"`],
      minStars: patch.minStars !== undefined ? patch.minStars : (value?.minStars ?? 4),
      excludePropertyTypes: value?.excludePropertyTypes ?? MORE_DEFAULT_EXCLUDE,
      batch: patch.batch ?? value?.batch ?? 10,
    };
  };
  return (
    <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 12 }}>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, fontWeight: 600 }}>
        <input type="checkbox" checked={on} disabled={!on && !destination}
          onChange={(e) => onChange(e.target.checked ? make({ country: destination }) : null)} />
        Load More button under the hotels — more hotels in a country, cheapest first
      </label>
      {!on && !destination && (
        <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 4 }}>Set the search destination above first.</div>
      )}
      {on && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginTop: 10 }}>
          <Field label={custom ? 'Which hotels (custom rule)' : 'Country'}>
            {custom
              ? <input className="c-input" value={value!.meiliFilters.join(' AND ')} readOnly />
              : <input className="c-input" value={country || ''} onChange={(e) => onChange(make({ country: e.target.value }))} placeholder="Maldives" />}
          </Field>
          <Field label="Stars and up">
            <select className="c-input" value={value!.minStars ?? ''} onChange={(e) => onChange(make({ minStars: e.target.value === '' ? null : Number(e.target.value) }))}>
              <option value="">Any</option>
              {[3, 4, 4.5, 5].map((n) => <option key={n} value={n}>{n}★</option>)}
            </select>
          </Field>
          <Field label="Hotels per click">
            <input className="c-input" type="number" min={1} max={50} value={value!.batch}
              onChange={(e) => onChange(make({ batch: Math.max(1, Math.min(50, Number(e.target.value) || 10)) }))} />
          </Field>
          <div style={{ gridColumn: '1 / -1', fontSize: 12, color: 'var(--c-fg-muted)' }}>
            Leaves out hotels already on this page, hidden or paused hotels, hotels with no photos
            {value!.excludePropertyTypes.length ? `, and ${value!.excludePropertyTypes.join(', ').replace(/_/g, ' ')}` : ''}.
            Prices for new hotels arrive with the next price refresh (every 6 hours).
          </div>
        </div>
      )}
    </div>
  );
}
