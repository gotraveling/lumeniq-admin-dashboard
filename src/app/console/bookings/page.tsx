'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';
import { CheckCircle2, Clock, XCircle, AlertTriangle, Search, X } from 'lucide-react';

interface Booking {
  internalBookingId: string;
  bookingId: string;
  status: string;
  supplierId: string;
  // The number on the supplier's invoice (RateHawk's order id), for reconciling.
  supplierReference?: string | null;
  // The hotel's own confirmation number (HCN): what the guest quotes at the
  // front desk. Often arrives a day or two after booking.
  hotelConfirmation?: string | null;
  // The confirmation from whoever RateHawk booked through. Not the hotel's.
  supplierConfirmation?: string | null;
  guestInfo: any;
  contactInfo?: any;
  bookingDetails: any;
  priceBreakdown?: any;
  commissionAmount?: number | null;
  totalAmount: number | null;
  // Price agreed with the client when the consultant quoted something other
  // than totalAmount (rounded, discounted). null = charge totalAmount.
  clientPrice?: number | null;
  currency: string;
  confirmationNumber: string;
  cancellationNumber?: string | null;
  specialRequests?: string | null;
  payment?: {
    status: 'unpaid' | 'deposit' | 'paid' | 'refunded';
    amount?: number | null;
    currency?: string | null;
    method?: string | null;
    reference?: string | null;
    note?: string | null;
    at?: string | null;
    by?: string | null;
  } | null;
  createdAt: string;
  updatedAt?: string | null;
  cancelledAt?: string | null;
  // Enriched client-side from hotel-api:
  hotelName?: string;
  hotelCity?: string;
  hotelCountry?: string;
}

type StatusFilter = 'all' | 'confirmed' | 'awaiting_supplier_confirmation' | 'pending' | 'cancelled';

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'awaiting_supplier_confirmation', label: 'Awaiting supplier' },
  { value: 'pending', label: 'Pending' },
  { value: 'cancelled', label: 'Cancelled' },
];

// All booking-engine timestamps are UTC ISO; consultants are in Sydney.
// Centralise the formatters so every column reads the same way.
const TZ = 'Australia/Sydney';
const fmtStayDate = (iso?: string) => {
  if (!iso) return '?';
  try {
    return new Intl.DateTimeFormat('en-AU', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso));
  } catch { return iso.slice(0, 10); }
};
const amount = (n: number) =>
  new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
// Short form for the list, where the same currency repeats down the column and
// spelling it out on every line is what pushed the table too wide to read.
const fmtCreatedShort = (iso?: string) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date(iso));
  } catch { return iso.slice(0, 10); }
};
const fmtCreatedAt = (iso?: string) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date(iso)) + ' AEST';
  } catch { return iso; }
};

// The cancellation step in force right now, from the penalty ladder captured
// when the rate was sold. Shared by the list and the panel so the "Cancel by"
// on a row is the same date the panel quotes.
function currentPenalty(b: Pick<Booking, 'bookingDetails' | 'currency'>) {
  const ladder = b.bookingDetails?.rateTerms?.cancellationPenalties;
  if (!Array.isArray(ladder) || !ladder.length) return null;
  const now = Date.now();
  // The last step whose "from" has passed, else the opening one.
  const step = ladder.filter((p: any) => !p.from || Date.parse(p.from) <= now).pop() || ladder[0];
  if (!step || step.amount == null) return null;
  return { amount: Number(step.amount), currency: step.currency || b.currency, until: step.until || null };
}

// Refundable or not, as the supplier stated it when the rate was booked
// (RateHawk: free_cancellation_before). Shown even when no penalty ladder was
// captured, which is the usual case for a non-refundable rate.
/** The booked hotel in Search, with the same dates and party, so rebooking is one click. */
function hotelSearchHref(b: any): string | null {
  const id = b.bookingDetails?.hotelId ?? b.hotelId;
  if (!id) return null;
  const sp = b.bookingDetails?.searchParams || {};
  const q = new URLSearchParams({ hotelId: String(id) });
  if (b.supplierId) q.set('supplier', String(b.supplierId));
  if (sp.checkIn) q.set('checkIn', String(sp.checkIn).slice(0, 10));
  if (sp.checkOut) q.set('checkOut', String(sp.checkOut).slice(0, 10));
  for (const g of (Array.isArray(sp.guests) ? sp.guests : [])) {
    const kids = (g.children || []).map((c: any) => (typeof c === 'object' ? c?.age : c)).filter((n: any) => Number.isFinite(Number(n)));
    q.append('r', `${g.adults || 2}${kids.length ? '|' + kids.join(',') : ''}`);
  }
  return `/console/hotels/search?${q}`;
}

function refundTerms(b: Pick<Booking, 'bookingDetails'>): { text: string; nonRefundable: boolean } | null {
  const t = b.bookingDetails?.rateTerms;
  if (!t) return null;
  const deadline = t.supplierCancellationDeadlineUtc;
  if (t.refundable === false || (!deadline && /non.?refundable/i.test(t.cancellationPolicy || ''))) {
    return { text: 'Non-refundable', nonRefundable: true };
  }
  if (deadline) {
    return { text: `Refundable until ${new Date(deadline).toLocaleDateString('en-AU', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' })}`, nonRefundable: false };
  }
  return t.refundable === true ? { text: 'Refundable', nonRefundable: false } : null;
}

// A booking still waiting on the supplier is not live yet, so there is nothing
// to cancel, resend or reprice.
const isActive = (status: string) => status !== 'cancelled' && status !== 'awaiting_supplier_confirmation';

// The free-cancellation deadline, only while it can still be used. A passed
// deadline is history, not something to act on.
function cancelBy(b: Booking): string | null {
  if (!isActive(b.status)) return null;
  const p = currentPenalty(b);
  if (!p || p.amount > 0 || !p.until) return null;
  const t = Date.parse(p.until);
  return Number.isFinite(t) && t > Date.now() ? p.until : null;
}

const WEEK_MS = 7 * 86400000;
// YYYY-MM-DD in Sydney, so "today" turns over at the consultant's midnight,
// not UTC's, and compares directly with the stored check-in dates.
const todaySydney = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const stayDay = (iso?: string) => String(iso || '').slice(0, 10);

type View = 'all' | 'upcoming' | 'action' | 'cancelled';
const VIEW_OPTIONS: Array<{ value: View; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'action', label: 'Needs action' },
  { value: 'cancelled', label: 'Cancelled' },
];

const isUpcoming = (b: Booking, today: string) =>
  isActive(b.status) && stayDay(b.bookingDetails?.searchParams?.checkIn) >= today;

// "Needs action" is deliberately narrow: only things a consultant can do
// something about today, on a stay that is not over yet. That is a booking
// still waiting on the supplier, a confirmed booking the client has not paid
// in full, or free cancellation ending within 7 days.
function needsAction(b: Booking, today: string) {
  const sp = b.bookingDetails?.searchParams || {};
  const end = stayDay(sp.checkOut || sp.checkIn);
  if (!end || end < today) return false;
  if (b.status === 'awaiting_supplier_confirmation') return true;
  const pay = b.payment?.status || 'unpaid';
  if (b.status === 'confirmed' && (pay === 'unpaid' || pay === 'deposit')) return true;
  const cb = cancelBy(b);
  return !!cb && Date.parse(cb) - Date.now() <= WEEK_MS;
}

export default function ConsoleBookingsPage() {
  const [user, loading] = useAuthState(auth);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<View>('all');
  // The button that opened the panel, so closing it puts keyboard focus back
  // where the consultant was instead of at the top of the page.
  const openerRef = useRef<HTMLElement | null>(null);
  const openRow = (rowId: string, opener: HTMLElement | null) => {
    openerRef.current = opener;
    setOpenId(rowId);
  };
  const closePanel = useCallback(() => {
    setOpenId(null);
    const el = openerRef.current;
    if (el) requestAnimationFrame(() => el.focus());
  }, []);

  // Extracted so the detail panel can refresh the list after a mutation
  // (cancel / guest edit) without a full page reload.
  const loadBookings = useCallback(async () => {
    try {
      const res = await fetch('/api/bookings');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const list: Booking[] = json?.data?.bookings || [];
      setBookings(list);
      // Enrich each booking with hotel name in parallel — bookings
      // list endpoint doesn't always populate hotelName, and the
      // consultant scan-read is much faster with property names
      // than with bare numeric hotel ids.
      enrichWithHotelNames(list, setBookings);
    } catch (e: any) {
      setError(e?.message || 'Failed to load bookings');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      setBusy(false);
      setError('Sign in to view bookings.');
      return;
    }
    loadBookings();
  }, [user, loading, loadBookings]);

  const today = todaySydney();
  const inView = useCallback((b: Booking, v: View) =>
    v === 'all' ? true
      : v === 'upcoming' ? isUpcoming(b, today)
      : v === 'action' ? needsAction(b, today)
      : b.status === 'cancelled', [today]);

  // Counts are of the whole list, not the filtered one, so they answer "how
  // much is waiting" regardless of what the search box holds.
  const viewCounts = useMemo(() => {
    const c: Record<View, number> = { all: 0, upcoming: 0, action: 0, cancelled: 0 };
    bookings.forEach((b) => VIEW_OPTIONS.forEach((o) => { if (inView(b, o.value)) c[o.value]++; }));
    return c;
  }, [bookings, inView]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = bookings.filter((b) => {
      if (!inView(b, view)) return false;
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (supplierFilter !== 'all' && b.supplierId !== supplierFilter) return false;
      if (!s) return true;
      const haystack = [
        b.bookingId, b.internalBookingId, b.confirmationNumber, b.supplierReference, b.hotelConfirmation,
        b.guestInfo?.firstName, b.guestInfo?.lastName, b.guestInfo?.email,
        b.bookingDetails?.hotelId, b.hotelName, b.hotelCity
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(s);
    });
    // Upcoming and Needs action are worked through in arrival order; All
    // keeps the newest-booked-first order the list arrives in.
    if (view === 'upcoming' || view === 'action') {
      list.sort((a, b) => stayDay(a.bookingDetails?.searchParams?.checkIn)
        .localeCompare(stayDay(b.bookingDetails?.searchParams?.checkIn)));
    }
    return list;
  }, [bookings, search, statusFilter, supplierFilter, view, inView]);

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    bookings.forEach((b) => b.supplierId && set.add(b.supplierId));
    return ['all', ...Array.from(set)];
  }, [bookings]);

  // Looked up in the full list, not the filtered one: typing in the search box
  // used to close the panel the moment the open booking stopped matching.
  const openBooking = bookings.find(b => (b.internalBookingId || b.bookingId) === openId) || null;

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Bookings</h1>
          <p className="c-page-sub">
            {busy ? 'Loading…' : `${filtered.length} of ${bookings.length} ${bookings.length === 1 ? 'booking' : 'bookings'}`}
          </p>
        </div>
      </div>

      <div className="c-filter-row">
        <div className="c-seg" role="group" aria-label="Show">
          {VIEW_OPTIONS.map((o) => (
            <button key={o.value} type="button" aria-pressed={view === o.value} onClick={() => setView(o.value)}>
              {o.label} <span>{viewCounts[o.value]}</span>
            </button>
          ))}
        </div>
        <div style={{ flex: '1 1 240px', minWidth: 240, position: 'relative' }}>
          <Search
            size={14}
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--c-fg-muted)' }}
          />
          <input
            className="c-input"
            placeholder="Search booking ref, supplier ref, email, hotel name or id…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 30 }}
          />
        </div>
        <div>
          <select className="c-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div>
          <select className="c-select" value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}>
            {suppliers.map((s) => (
              <option key={s} value={s}>{s === 'all' ? 'All suppliers' : s}</option>
            ))}
          </select>
        </div>
      </div>

      {error && <div className="c-error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="c-card">
        {busy ? (
          <div className="c-loading">Loading bookings…</div>
        ) : filtered.length === 0 ? (
          <div className="c-empty">
            <div className="c-empty-title">No bookings match.</div>
            <div>Try clearing the filters or check back after a fresh test booking.</div>
          </div>
        ) : (
          <table className="c-table">
            <thead>
              {/* Six columns, not eleven. Each cell groups the things a
                  consultant reads together, so the table stops fighting for
                  width and the money stays legible instead of being squeezed
                  into two narrow columns beside the supplier name. */}
              <tr>
                <th>Booking</th>
                <th>Guest</th>
                <th>Hotel</th>
                <th>Stay</th>
                <th style={{ textAlign: 'right' }}>Money</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((b) => {
                const guest = b.guestInfo || {};
                const rowId = b.internalBookingId || b.bookingId;
                const hotelId = b.bookingDetails?.hotelId;
                const checkIn = b.bookingDetails?.searchParams?.checkIn;
                const checkOut = b.bookingDetails?.searchParams?.checkOut;
                const nights = (() => {
                  if (!checkIn || !checkOut) return null;
                  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
                  if (!Number.isFinite(ms) || ms <= 0) return null;
                  return Math.round(ms / 86400000);
                })();
                return (
                  <tr key={rowId} style={{ cursor: 'pointer' }}
                    onClick={(e) => openRow(rowId, e.currentTarget.querySelector('button'))}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {/* The Details button was a column of its own for one
                          action the whole row already does. Colouring the
                          reference keeps that discoverable without the column.
                          It is a real button so the keyboard and screen
                          readers can open the booking too; the row click is
                          kept for the mouse. */}
                      <button
                        type="button" className="c-mono"
                        title="Our booking ref. Opens the booking."
                        onClick={(e) => { e.stopPropagation(); openRow(rowId, e.currentTarget); }}
                        style={{ background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer', color: 'var(--c-accent)', fontWeight: 600 }}
                      >
                        {rowId}
                      </button>
                      {/* Supplier and when it was made were columns of their
                          own. They belong to the reference, and nobody sorts
                          or scans by them. */}
                      <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 2 }}>
                        {b.supplierId}
                        {b.createdAt ? ` · ${fmtCreatedShort(b.createdAt)}` : ''}
                      </div>
                      {b.supplierReference && (
                        <div className="c-mono" style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}
                          title="The number on the supplier's invoice">
                          Supplier ref {b.supplierReference}
                        </div>
                      )}
                      {b.hotelConfirmation && (
                        <div className="c-mono" style={{ fontSize: 11.5, color: 'var(--c-fg-muted)' }}
                          title="The hotel's confirmation number: what the guest quotes at the hotel">
                          Hotel conf {b.hotelConfirmation}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{guest.firstName} {guest.lastName}</div>
                      {guest.email && (
                        <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', wordBreak: 'break-word' }}>{guest.email}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {hotelSearchHref(b) ? (
                          <a href={hotelSearchHref(b)!} target="_blank" rel="noopener" title="Open this hotel in Search with the same dates and guests"
                            onClick={(e) => e.stopPropagation()} style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                            {b.hotelName || `Hotel #${hotelId}`}
                          </a>
                        ) : (b.hotelName || '?')}
                      </div>
                      {(b.hotelCity || b.hotelCountry) && (
                        <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                          {[b.hotelCity, b.hotelCountry].filter(Boolean).join(', ')}
                        </div>
                      )}
                      {/* Which room was actually sold. Two bookings at the same
                          hotel on the same dates are different products, and the
                          room is the difference. */}
                      {b.bookingDetails?.rateTerms?.roomTypeName && (
                        <div style={{ fontSize: 12, color: 'var(--c-fg-soft)', marginTop: 2 }}>
                          {b.bookingDetails.rateTerms.roomTypeName}
                          {b.bookingDetails.rateTerms.ratePlan ? ` · ${b.bookingDetails.rateTerms.ratePlan}` : ''}
                        </div>
                      )}
                      {(() => {
                        const rt = refundTerms(b);
                        if (!rt) return null;
                        return (
                          <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: rt.nonRefundable ? 600 : 400, color: rt.nonRefundable ? '#b45309' : 'var(--c-fg-muted)' }}>
                            {rt.text}
                          </div>
                        );
                      })()}
                    </td>
                    <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      <div>{fmtStayDate(checkIn)} → {fmtStayDate(checkOut)}</div>
                      {nights != null && (
                        <div style={{ color: 'var(--c-fg-muted)', fontSize: 11 }}>
                          {nights} {nights === 1 ? 'night' : 'nights'}
                        </div>
                      )}
                    </td>
                    {/* One money column. What the client pays leads because it
                        is the figure read aloud; the cost and the margin sit
                        under it so the three are read as one sum rather than
                        hunted across the row. */}
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      <div className="c-mono" style={{ fontWeight: 700 }}>
                        {(b.clientPrice ?? b.totalAmount) != null ? `${amount((b.clientPrice ?? b.totalAmount) as number)} ${b.currency || 'AUD'}` : '—'}
                      </div>
                      {(() => {
                        const net = b.priceBreakdown?.supplierNet;
                        const margin = b.priceBreakdown?.commissionAmount;
                        const pct = b.priceBreakdown?.commissionPercent;
                        if (net == null) {
                          return (
                            <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 2 }}>
                              cost not recorded
                            </div>
                          );
                        }
                        return (
                          <>
                            <div className="c-mono" style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 2 }}>
                              cost {amount(net)}
                            </div>
                            {/* Green and a plus sign are a claim that we made
                                money. Selling under cost is rare and it is
                                exactly the row that must not read as profit. */}
                            {margin != null && (
                              <div className="c-mono" style={{ fontSize: 11.5, fontWeight: 600, color: Number(margin) < 0 ? '#b91c1c' : '#166534' }}>
                                {Number(margin) < 0 ? '' : '+'}{amount(margin)}{pct != null ? ` · ${pct}%` : ''}
                                {Number(margin) < 0 ? ' under cost' : ''}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <StatusPill status={b.status} />
                      {(() => {
                        const st = b.payment?.status || 'unpaid';
                        const map: Record<string, { text: string; fg: string }> = {
                          unpaid:   { text: 'Not paid', fg: '#b45309' },
                          deposit:  { text: 'Deposit',  fg: '#b45309' },
                          paid:     { text: 'Paid',     fg: '#166534' },
                          refunded: { text: 'Refunded', fg: 'var(--c-fg-muted)' },
                        };
                        const m = map[st] || map.unpaid;
                        return (
                          <div style={{ fontSize: 11.5, fontWeight: 600, color: m.fg, marginTop: 3 }}>{m.text}</div>
                        );
                      })()}
                      {/* The last moment the client can change their mind for
                          free. Warn colour inside a week, when it is something
                          to raise with them now rather than later. */}
                      {(() => {
                        const cb = cancelBy(b);
                        if (!cb) return null;
                        const soon = Date.parse(cb) - Date.now() <= WEEK_MS;
                        return (
                          <div style={{ fontSize: 11.5, marginTop: 2, color: soon ? '#b45309' : 'var(--c-fg-muted)', fontWeight: soon ? 600 : 400 }}
                            title="Free cancellation ends (supplier's terms)">
                            Cancel by {fmtCreatedShort(cb)}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <ReferenceKey />
      </div>

      <BookingDetailSidebar
        booking={openBooking}
        onClose={closePanel}
        onChanged={loadBookings}
      />
    </>
  );
}

/**
 * Background enrichment — for each unique hotelId across the bookings
 * list, fetch hotel content (name, city, country) once and merge
 * back into the rows. Bookings list endpoint doesn't reliably return
 * hotelName, and the bare numeric id is meaningless to consultants
 * during scan-read.
 */
async function enrichWithHotelNames(list: Booking[], setBookings: (next: any) => void) {
  const ids = Array.from(new Set(list.map(b => b.bookingDetails?.hotelId).filter(Boolean)));
  if (ids.length === 0) return;
  const byId = new Map<string, { hotel_name?: string; city?: string; country?: string }>();
  await Promise.all(ids.map(async (id) => {
    try {
      const r = await fetch(`https://hotel-api-91901273027.australia-southeast1.run.app/api/hotels/${id}`);
      if (!r.ok) return;
      const j = await r.json();
      byId.set(String(id), { hotel_name: j.hotel_name, city: j.city, country: j.country });
    } catch {}
  }));
  setBookings((prev: Booking[]) => prev.map(b => {
    const h = byId.get(String(b.bookingDetails?.hotelId));
    return h ? { ...b, hotelName: h.hotel_name, hotelCity: h.city, hotelCountry: h.country } : b;
  }));
}

/**
 * Right-side slide-out booking detail panel. Reuses the same visual
 * pattern as the BookingSidebar on the search page — the consultant
 * can scan the row, click for the deep view, and dismiss without
 * losing the list filter state. Beats a navigation to a dedicated
 * /admin/bookings/:id route when most use is "glance, then back".
 */
function BookingDetailSidebar({ booking, onClose, onChanged }: { booking: Booking | null; onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Who is doing this. Cancelling and marking a payment are the two things most
  // likely to be argued about later, and both used to be recorded as the
  // literal string 'console'.
  const [user] = useAuthState(auth);
  const [detail, setDetail] = useState<any | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [edit, setEdit] = useState<{
    guests: { firstName: string; lastName: string }[];
    arrival: { date: string; airline: string; number: string };
    departure: { date: string; airline: string; number: string };
  }>({ guests: [], arrival: { date: '', airline: '', number: '' }, departure: { date: '', airline: '', number: '' } });
  const [cancelOutcome, setCancelOutcome] = useState<any | null>(null);
  // Every price check ever made against this booking — including the ones that
  // found nothing, which is most of them and is the point.
  const [priceHistory, setPriceHistory] = useState<any | null>(null);
  // What the supplier quoted us for THIS booking, and whether it replaced or was
  // replaced by another one. Separate from priceHistory above: that watches for
  // a cheaper rate from now on, this is the record of what already happened.
  const [money, setMoney] = useState<any | null>(null);

  const id = booking ? (booking.internalBookingId || booking.bookingId) : null;

  // Close on ESC for keyboard-driven consultants, except while the edit form
  // is open: one stray Esc used to throw away half-typed guest names.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !showEdit) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, showEdit]);

  // Move focus into the panel when it opens, so the keyboard and screen
  // readers land on the booking rather than staying on the list behind it.
  useEffect(() => {
    if (id) ref.current?.focus();
  }, [id]);

  // Fetch the FULL booking detail when the panel opens — the list row
  // doesn't carry the margin breakdown or audit history. This is what
  // gives the console parity with the old /admin/bookings/[id] page.
  useEffect(() => {
    setDetail(null); setMsg(null); setShowEdit(false); setCancelOutcome(null);
    if (!id) return;
    let abort = false;
    (async () => {
      try {
        const r = await fetch(`/api/bookings/${id}`);
        const j = await r.json();
        if (!abort && j?.success) setDetail(j.data);
      } catch { /* fall back to the list row */ }
    })();
    void loadHistory();
    void loadMoney();
    return () => { abort = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!booking) return null;
  // Detail (when loaded) enriches/overrides the list row.
  const b: any = { ...booking, ...(detail || {}) };
  const sp = b.bookingDetails?.searchParams || {};
  const guests = sp.guests || [];
  const totalAdults = guests.reduce((s: number, r: any) => s + (r.adults || 0), 0) || sp.adults || 0;
  const totalChildren = guests.reduce((s: number, r: any) => s + (r.children?.length || 0), 0) || (sp.childrenAges?.length ?? sp.children ?? 0);
  const pb = b.priceBreakdown || null;
  const isHB = b.supplierId === 'hummingbird';
  const active = isActive(b.status);
  // "$523" reads as either currency depending on who is looking. Everything
  // here is money from two different sides of a trade, so the code is never
  // optional.
  const fmtMoney = (amt?: number | null, ccy?: string) => {
    if (amt == null) return '—';
    const n = new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      .format(Number(amt));
    return `${n} ${ccy || b.currency || 'AUD'}`;
  };

  // Cancellation economics: prefer the live cancel response, else the
  // 'cancelled' audit event payload persisted on the booking.
  const cancelEv = Array.isArray(b.history) ? [...b.history].reverse().find((e: any) => e.action === 'cancelled') : null;
  // A failed cancel leaves the booking live, so say so plainly until a later
  // attempt succeeds.
  const lastCancelEv = Array.isArray(b.history) ? [...b.history].reverse().find((e: any) => e.action === 'cancelled' || e.action === 'cancel_failed') : null;
  const lastCancelFail = lastCancelEv?.action === 'cancel_failed' ? lastCancelEv : null;
  const co = cancelOutcome || (cancelEv ? cancelEv.payload : null);

  const flash = (ok: boolean, text: string) => setMsg({ ok, text });
  const refresh = async () => {
    onChanged();
    if (!id) return;
    try { const r = await fetch(`/api/bookings/${id}`); const j = await r.json(); if (j?.success) setDetail(j.data); } catch {}
  };

  // What cancelling costs, from the penalty ladder captured when the rate was
  // sold. Reading it beforehand is the whole point: the supplier only tells us
  // the fee once the room is already gone.
  const penaltyNow = currentPenalty(b);

  const handleCancel = async () => {
    const atRisk = b.totalAmount != null ? fmtMoney(b.totalAmount, b.currency) : 'the booking total';
    const cost = penaltyNow
      ? (penaltyNow.amount > 0
          ? `The supplier will charge ${fmtMoney(penaltyNow.amount, penaltyNow.currency)} to cancel this now.`
          : `Free to cancel now${penaltyNow.until ? `, until ${new Date(penaltyNow.until).toLocaleString('en-AU')}` : ''}.`)
      : (isHB
          ? `Hummingbird returns no itemised penalty — if this rate is non-refundable, up to ${atRisk} may be charged.`
          : `A cancellation penalty may apply (the supplier's figure is shown after).`);
    const owed = (b.payment?.status === 'paid' || b.payment?.status === 'deposit')
      ? `\n\nThe client has paid ${fmtMoney(b.payment.amount, b.payment.currency)}. You will need to refund them and record it here.`
      : '';
    if (!confirm(`Cancel ${b.bookingId}?\n\n${cost}${owed}\n\nThis cannot be undone.`)) return;
    const reason = prompt('Cancellation reason (optional, logged in audit):') || '';
    setBusy('cancel');
    try {
      const r = await fetch(`/api/bookings/${id}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, actor: user?.email || 'console' }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.success) { setCancelOutcome(j.data); flash(true, 'Booking cancelled. Guest has been emailed.'); await refresh(); }
      else flash(false, j.error || j.message || `Cancellation failed (${r.status})`);
    } catch { flash(false, 'Network error cancelling booking'); }
    finally { setBusy(null); }
  };

  // Payment is taken on our own terminal, so this only records what happened.
  // Every change is written to the booking history with the consultant's name,
  // because this is the field most likely to be argued about later.
  const savePayment = async (status: 'unpaid' | 'deposit' | 'paid' | 'refunded') => {
    const current = b.payment || {};
    let amount: number | null | undefined;
    let reference = current.reference || '';
    if (status !== 'unpaid') {
      const suggested = status === 'refunded'
        ? (current.amount ?? b.clientPrice ?? b.totalAmount)
        : (b.clientPrice ?? b.totalAmount);
      const entered = prompt(
        status === 'deposit' ? 'Deposit taken (amount):'
        : status === 'refunded' ? 'Amount refunded:'
        : 'Amount taken:',
        suggested != null ? String(suggested) : ''
      );
      if (entered === null) return;
      const n = Number(entered);
      if (!Number.isFinite(n) || n < 0) { flash(false, 'That is not an amount.'); return; }
      amount = n;
      reference = prompt('Receipt or transaction reference (optional):', reference) || '';
    }
    setBusy('payment');
    try {
      const r = await fetch(`/api/bookings/${id}/payment`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-consultant-email': user?.email || '' },
        body: JSON.stringify({ status, amount, currency: b.currency, reference, method: 'terminal' }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.success) { flash(true, status === 'unpaid' ? 'Payment record cleared.' : 'Payment recorded.'); await refresh(); }
      else flash(false, j.error || j.details || `Could not record payment (${r.status})`);
    } catch { flash(false, 'Network error recording payment'); }
    finally { setBusy(null); }
  };

  // The price agreed with the client, when it is not the system's sell price.
  // The sell price stays on the booking; this sits beside it. Blank resets it.
  const saveClientPrice = async () => {
    const entered = prompt(
      'Price agreed with the client (leave blank to use the system price):',
      String(b.clientPrice ?? b.totalAmount ?? '')
    );
    if (entered === null) return;
    const trimmed = entered.trim();
    const n = trimmed === '' ? null : Number(trimmed);
    if (n !== null && (!Number.isFinite(n) || n < 0)) { flash(false, 'That is not an amount.'); return; }
    const amount = n !== null && b.totalAmount != null && Math.abs(n - b.totalAmount) < 0.005 ? null : n;
    setBusy('clientPrice');
    try {
      const r = await fetch(`/api/bookings/${id}/client-price`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-consultant-email': user?.email || '' },
        body: JSON.stringify({ amount }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.success) { flash(true, amount == null ? 'Client price reset to the system price.' : 'Client price saved.'); await refresh(); }
      else flash(false, j.error || j.details || `Could not save client price (${r.status})`);
    } catch { flash(false, 'Network error saving client price'); }
    finally { setBusy(null); }
  };

  // "Is this cheaper today?" on demand. Same comparison the nightly watcher
  // makes, so anything it finds is acted on through the same reviewed path.
  // An on-request booking waits on the supplier. The endpoint to settle it has
  // existed all along; the only screen for it was an unlinked legacy page, so
  // a consultant with a pending hold had nowhere to go.
  const settleOnRequest = async (outcome: 'confirmed' | 'rejected') => {
    const verb = outcome === 'confirmed' ? 'confirm' : 'reject';
    if (!confirm(
      outcome === 'confirmed'
        ? `Confirm ${b.bookingId}?\n\nOnly do this once the supplier has told you the room is held. It sends the guest their confirmation.`
        : `Reject ${b.bookingId}?\n\nThe supplier could not hold this room. The guest is told it did not go ahead.`
    )) return;
    setBusy(verb);
    try {
      const r = await fetch(`/api/bookings/${id}/supplier-confirmation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-consultant-email': user?.email || '' },
        body: JSON.stringify({ outcome, actor: user?.email || 'console' }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.success !== false) { flash(true, j.message || `Booking ${outcome}.`); await refresh(); }
      else flash(false, j.message || j.error || `Could not ${verb} (${r.status})`);
    } catch { flash(false, `Network error trying to ${verb}`); }
    finally { setBusy(null); }
  };

  // Ask the supplier what they think the status is. Useful when a booking was
  // cancelled or changed on their side and the webhook never reached us.
  const syncFromSupplier = async () => {
    setBusy('sync');
    try {
      const r = await fetch(`/api/bookings/${id}/sync-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-consultant-email': user?.email || '' },
        body: JSON.stringify({ actor: user?.email || 'console' }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.success !== false) {
        const st = j.data?.status || j.status;
        flash(true, st ? `Supplier says: ${st}.` : (j.message || 'Status checked.'));
        await refresh();
      } else flash(false, j.message || j.error || `Could not check with the supplier (${r.status})`);
    } catch { flash(false, 'Network error checking with the supplier'); }
    finally { setBusy(null); }
  };

  // The booking's own cost history. The endpoint also fills a missing net from
  // the stored supplier calls, so opening a booking that shows a dash is enough
  // to make the figure appear; reload the detail when it does.
  const loadMoney = async () => {
    if (!id) return;
    setMoney(null);
    try {
      const r = await fetch(`/api/bookings/${id}/history`, { cache: 'no-store' });
      const j = await r.json();
      if (j?.success) {
        setMoney(j.data);
        if (j.data?.recovered) {
          const d = await fetch(`/api/bookings/${id}`).then(x => x.json()).catch(() => null);
          if (d?.success) setDetail(d.data);
        }
      }
    } catch { /* the rest of the panel still works */ }
  };

  const loadHistory = async () => {
    if (!id) return;
    try {
      const r = await fetch(`/api/admin/rebook/history/${id}`, { cache: 'no-store' });
      const j = await r.json();
      if (j?.success) setPriceHistory(j.data);
    } catch { /* the booking still renders without it */ }
  };

  const checkCheaper = async () => {
    setBusy('cheaper');
    try {
      const r = await fetch(`/api/admin/rebook/check/${id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) { flash(false, j.message || j.error || 'Could not check'); return; }
      if (j.data.cheaper) {
        const c = j.data.candidate;
        flash(true, `Cheaper by ${Number(c.saving).toFixed(2)} ${c.currency}. Opening it…`);
        setTimeout(() => { window.location.href = `/console/rebook/${c.action_token}`; }, 900);
      } else {
        flash(true, `No saving: ${j.data.reason}`);
      }
      await loadHistory();
    } catch { flash(false, 'Network error checking for a cheaper rate'); }
    finally { setBusy(null); }
  };

  // The supplier's own voucher — the document the hotel recognises at
  // check-in. RateHawk only; opens in a new tab so it can be printed or
  // saved, which is what the agent portal offers.
  const handleVoucher = async () => {
    setBusy('voucher');
    try {
      const r = await fetch(`/api/bookings/${id}/voucher`);
      // The voucher arrives as PDF bytes; a failure arrives as JSON. Read the
      // content type rather than guessing, so a real error still reaches the
      // consultant instead of opening a blank tab.
      const isPdf = (r.headers.get('content-type') || '').includes('pdf');
      if (r.ok && isPdf) {
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        // Give the new tab time to take the blob before revoking it.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        flash(true, 'Voucher opened in a new tab.');
      } else {
        const j = await r.json().catch(() => ({}));
        flash(false, j?.message || j?.error || `Voucher unavailable (${r.status})`);
      }
    } catch { flash(false, 'Network error fetching the voucher'); }
    finally { setBusy(null); }
  };

  // Our own voucher for the client: same layout as the supplier's, without
  // its "PAID" stamp (which means we paid them, not that the client paid us),
  // without prices and without the supplier's name. Rendered as an HTML page
  // the consultant can print or save as PDF.
  const handleClientVoucher = async () => {
    setBusy('client-voucher');
    try {
      const r = await fetch(`/api/bookings/${id}/client-voucher`);
      const isHtml = (r.headers.get('content-type') || '').includes('text/html');
      if (r.ok && isHtml) {
        const blob = new Blob([await r.text()], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        flash(true, 'Client voucher opened in a new tab.');
      } else {
        const j = await r.json().catch(() => ({}));
        flash(false, j?.message || j?.error || `Client voucher unavailable (${r.status})`);
      }
    } catch { flash(false, 'Network error building the client voucher'); }
    finally { setBusy(null); }
  };

  const handleResend = async () => {
    // Tina clicked this thinking it mailed HER and it went to the client.
    // The label now says who receives it, and it asks first, naming the
    // guest address -- an email to a client cannot be taken back.
    const to = b.guestInfo?.email || 'the guest';
    if (!confirm(`Send the confirmation email to ${to}?\n\nThis goes to the GUEST, not to you.`)) return;
    setBusy('resend');
    try {
      const r = await fetch(`/api/bookings/${id}/resend-confirmation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: user?.email || 'console' }),
      });
      const j = await r.json().catch(() => ({}));
      flash(r.ok, r.ok ? (j.message || 'Confirmation re-sent.') : (j.error || `Resend failed (${r.status})`));
    } catch { flash(false, 'Network error'); }
    finally { setBusy(null); }
  };

  const openEdit = () => {
    const n = sp.adults || 1;
    const g = Array.from({ length: n }, (_, i) =>
      i === 0
        ? { firstName: b.guestInfo?.firstName || '', lastName: b.guestInfo?.lastName || '' }
        : { firstName: '', lastName: '' });
    setEdit({ guests: g, arrival: { date: '', airline: '', number: '' }, departure: { date: '', airline: '', number: '' } });
    setShowEdit(true);
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const named = edit.guests.filter(g => g.firstName.trim() || g.lastName.trim());
    if (!named.length) { flash(false, 'Enter at least one guest name.'); return; }
    const body: any = {
      firstName: edit.guests[0]?.firstName || b.guestInfo?.firstName,
      lastName: edit.guests[0]?.lastName || b.guestInfo?.lastName,
      email: b.guestInfo?.email,
      guests: named.map(g => ({ firstName: g.firstName, lastName: g.lastName, type: 'adult' })),
    };
    if (edit.arrival.date || edit.arrival.number) body.arrivalFlight = edit.arrival;
    if (edit.departure.date || edit.departure.number) body.departureFlight = edit.departure;
    setBusy('edit');
    try {
      const r = await fetch(`/api/bookings/${id}/guest-details`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.success) { flash(true, 'Guest & flight details updated. Guest has been emailed.'); setShowEdit(false); await refresh(); }
      else flash(false, j.message || j.error || `Update failed (${r.status})`);
    } catch { flash(false, 'Network error updating details'); }
    finally { setBusy(null); }
  };

  const inputStyle: React.CSSProperties = { padding: '6px 9px', fontSize: 13, border: '1px solid var(--c-line)', borderRadius: 6, background: 'var(--c-bg)', color: 'var(--c-fg)', width: '100%' };

  return (
    <>
      {/* A click outside does nothing while editing, for the same reason Esc
          does nothing: the form is the work, and it should only go on purpose. */}
      <div onClick={showEdit ? undefined : onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 99 }} />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={`Booking ${b.internalBookingId || b.bookingId}`} tabIndex={-1} style={{
        outline: 'none',
        position: 'fixed', top: 0, right: 0, bottom: 0,
        // 560px was set before the panel carried payment, cancellation terms,
        // price watch and cost history. Those sections wrap at that width and
        // the money lines are the first thing to break across two rows.
        width: 'min(680px, 100vw)',
        background: 'var(--c-bg)', borderLeft: '1px solid var(--c-line)',
        boxShadow: '-12px 0 32px rgba(0,0,0,0.18)',
        zIndex: 100, overflowY: 'auto'
      }}>
        <div style={{ position: 'sticky', top: 0, background: 'var(--c-bg)', borderBottom: '1px solid var(--c-line)', padding: '14px 18px', zIndex: 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 700 }}>Booking</div>
              <div className="c-mono" style={{ fontSize: 14 }}>{b.internalBookingId || b.bookingId}</div>
            </div>
            <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 6, color: 'var(--c-fg-muted)' }}>
              <X size={18} />
            </button>
          </div>
          {/* Action bar */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {b.status === 'awaiting_supplier_confirmation' && (
              <>
                <button
                  className="c-btn c-btn-primary" disabled={!!busy}
                  onClick={() => settleOnRequest('confirmed')}
                  title="The supplier has held the room. Confirms the booking and sends the guest their confirmation."
                  style={{ padding: '5px 11px', fontSize: 12 }}
                >
                  {busy === 'confirm' ? 'Confirming…' : 'Supplier confirmed'}
                </button>
                <button
                  className="c-btn" disabled={!!busy}
                  onClick={() => settleOnRequest('rejected')}
                  title="The supplier could not hold the room."
                  style={{ padding: '5px 11px', fontSize: 12 }}
                >
                  {busy === 'reject' ? 'Rejecting…' : 'Supplier declined'}
                </button>
              </>
            )}
            <button
              className="c-btn" disabled={!!busy} onClick={syncFromSupplier}
              title="Ask the supplier what status they hold for this booking"
              style={{ padding: '5px 11px', fontSize: 12 }}
            >
              {busy === 'sync' ? 'Checking…' : 'Check with supplier'}
            </button>
            {active && (
              <button className="c-btn" disabled={!!busy} onClick={handleResend} style={{ padding: '5px 11px', fontSize: 12 }}>
                {busy === 'resend' ? 'Sending…' : 'Resend email to guest'}
              </button>
            )}
            {b.supplierId === 'ratehawk' && (
              <button
                className="c-btn" disabled={!!busy} onClick={handleVoucher}
                title="Open RateHawk's voucher for this booking. It carries their PAID stamp and their branding, so it is for us, not the client."
                style={{ padding: '5px 11px', fontSize: 12 }}
              >
                {busy === 'voucher' ? 'Fetching…' : 'Supplier voucher'}
              </button>
            )}
            {b.status !== 'cancelled' && (
              <button
                className="c-btn" disabled={!!busy} onClick={handleClientVoucher}
                title="Open the FirstClass voucher to send the client: our logo, no prices, no PAID stamp, no supplier name. Print or save it as PDF."
                style={{ padding: '5px 11px', fontSize: 12 }}
              >
                {busy === 'client-voucher' ? 'Building…' : 'Client voucher'}
              </button>
            )}
            {active && (
              <button
                className="c-btn" disabled={!!busy} onClick={checkCheaper}
                title="Ask the supplier whether the same room is cheaper today. Only useful while the booking is still refundable."
                style={{ padding: '5px 11px', fontSize: 12 }}
              >
                {busy === 'cheaper' ? 'Checking…' : 'Cheaper today?'}
              </button>
            )}
            {active && (
              <button
                className="c-btn" disabled={!!busy || !isHB} onClick={openEdit}
                title={isHB ? 'Edit guest names + flight details' : `${b.supplierId} captures guest names at booking time — no post-booking edit`}
                style={{ padding: '5px 11px', fontSize: 12 }}
              >
                Edit guest / flight
              </button>
            )}
            {active && (() => {
              // Book-new-then-cancel-old is only safe while cancelling the old one is free.
              const t = b.bookingDetails?.rateTerms || {};
              const dl = t.cancellationDeadlineUtc || t.supplierCancellationDeadlineUtc;
              const free = t.refundable === true && dl && Date.parse(String(dl).endsWith('Z') ? dl : dl + 'Z') > Date.now();
              const href = hotelSearchHref(b);
              if (!href) return null;
              return (
                <a className="c-btn" href={free ? `${href}&replaces=${encodeURIComponent(id)}` : undefined}
                  aria-disabled={!free}
                  title={free ? 'Book the new dates in Search. This booking is cancelled once the new one is confirmed.' : 'Only while this booking can still be cancelled free'}
                  style={{ padding: '5px 11px', fontSize: 12, textDecoration: 'none', ...(free ? {} : { opacity: 0.5, pointerEvents: 'none' }) }}>
                  Change dates
                </a>
              );
            })()}
            {active && (
              <button className="c-btn" disabled={!!busy} onClick={handleCancel} style={{ padding: '5px 11px', fontSize: 12, borderColor: '#b91c1c', color: '#b91c1c' }}>
                {busy === 'cancel' ? 'Cancelling…' : 'Cancel booking'}
              </button>
            )}
          </div>
          {msg && (
            <div style={{
              marginTop: 10, padding: '7px 10px', borderRadius: 6, fontSize: 12.5,
              background: msg.ok ? 'rgba(16,185,129,0.10)' : 'rgba(220,38,38,0.08)',
              border: `1px solid ${msg.ok ? '#10b981' : '#dc2626'}`,
              color: msg.ok ? '#065f46' : '#991b1b',
            }}>{msg.text}</div>
          )}
        </div>

        {/* Sections need a clear gap between them now there are a dozen; at 16
            they read as one continuous wall of key/value lines. */}
        <div style={{ padding: '18px 20px 28px', display: 'grid', gap: 22 }}>
          {/* Inline edit form */}
          {showEdit && (
            <form onSubmit={handleEdit} style={{ border: '1px solid var(--c-line)', borderRadius: 8, padding: 14, display: 'grid', gap: 12, background: 'var(--c-bg-soft, transparent)' }}>
              <div style={{ fontSize: 12, fontWeight: 700 }}>Edit guest &amp; flight</div>
              <div style={{ display: 'grid', gap: 6 }}>
                {edit.guests.map((g, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <input style={inputStyle} placeholder={`Guest ${i + 1} first name`} value={g.firstName}
                      onChange={e => setEdit(f => { const guests = [...f.guests]; guests[i] = { ...guests[i], firstName: e.target.value }; return { ...f, guests }; })} />
                    <input style={inputStyle} placeholder="Last name" value={g.lastName}
                      onChange={e => setEdit(f => { const guests = [...f.guests]; guests[i] = { ...guests[i], lastName: e.target.value }; return { ...f, guests }; })} />
                  </div>
                ))}
              </div>
              {(['arrival', 'departure'] as const).map(leg => (
                <div key={leg}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-fg-muted)', marginBottom: 4 }}>{leg} flight (optional)</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr 0.8fr', gap: 6 }}>
                    <input style={inputStyle} type="date" value={edit[leg].date} onChange={e => setEdit(f => ({ ...f, [leg]: { ...f[leg], date: e.target.value } }))} />
                    <input style={inputStyle} placeholder="QF" value={edit[leg].airline} onChange={e => setEdit(f => ({ ...f, [leg]: { ...f[leg], airline: e.target.value } }))} />
                    <input style={inputStyle} placeholder="Flight no." value={edit[leg].number} onChange={e => setEdit(f => ({ ...f, [leg]: { ...f[leg], number: e.target.value } }))} />
                  </div>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="c-btn" style={{ padding: '5px 11px', fontSize: 12 }} onClick={() => setShowEdit(false)}>Cancel</button>
                <button type="submit" className="c-btn c-btn-primary" disabled={busy === 'edit'} style={{ padding: '5px 11px', fontSize: 12 }}>
                  {busy === 'edit' ? 'Saving…' : 'Update details'}
                </button>
              </div>
            </form>
          )}

          <Section label="Status">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <StatusPill status={b.status} />
              {(() => {
                const rt = refundTerms(b);
                if (!rt) return null;
                return (
                  <span style={{ fontSize: 12, fontWeight: 600, color: rt.nonRefundable ? '#b45309' : 'var(--c-fg-soft)' }}
                    title="From the supplier's terms when the rate was booked">
                    {rt.text}
                  </span>
                );
              })()}
              {/* Supplier ref is the number on their invoice (RateHawk's order
                  id). The hotel confirmation is what the guest uses. */}
              {b.supplierReference && (
                <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                  Supplier ref: <span className="c-mono" style={{ color: 'var(--c-fg)' }}>{b.supplierReference}</span>
                </span>
              )}
              <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }} title="What the guest quotes at the hotel">
                Hotel conf:{' '}
                {b.hotelConfirmation
                  ? <span className="c-mono" style={{ color: 'var(--c-fg)' }}>{b.hotelConfirmation}</span>
                  : <span>not sent by the hotel yet (give the guest the supplier ref)</span>}
              </span>
              {b.supplierConfirmation && (
                <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                  Supplier confirmation: <span className="c-mono" style={{ color: 'var(--c-fg)' }}>{b.supplierConfirmation}</span>
                </span>
              )}
            </div>
          </Section>

          <Section label="Hotel">
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              {hotelSearchHref(b) ? (
                <a href={hotelSearchHref(b)!} target="_blank" rel="noopener" title="Open this hotel in Search with the same dates and guests"
                  style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                  {b.hotelName || `Hotel #${b.bookingDetails?.hotelId}`}
                </a>
              ) : b.hotelName}
            </div>
            <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{[b.hotelCity, b.hotelCountry].filter(Boolean).join(', ') || '—'}</div>
            <div className="c-mono" style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 4 }}>id {b.bookingDetails?.hotelId} · {b.supplierId}</div>
          </Section>

          <Section label="Stay">
            <div style={{ fontSize: 14 }}>{fmtStayDate(sp.checkIn)} → {fmtStayDate(sp.checkOut)}</div>
            <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 2 }}>
              {totalAdults} adult{totalAdults === 1 ? '' : 's'}
              {totalChildren > 0 && `, ${totalChildren} child${totalChildren === 1 ? '' : 'ren'}`}
              {sp.rooms ? ` · ${sp.rooms} room${sp.rooms === 1 ? '' : 's'}` : ''}
              {sp.nationalityCode ? ` · ${sp.nationalityCode}` : ''}
            </div>
          </Section>

          <Section label="Pricing &amp; margin">
            {/* Two numbers a consultant needs without arithmetic: what the
                supplier invoices us, and what the client is charged. Net leads;
                the client's side is boxed off so the two are never read as one
                running total. */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                Supplier net {pb?.supplierNet == null ? '' : '(what we are invoiced)'}
              </span>
              <span className="c-mono" style={{ fontSize: 19, fontWeight: 700, color: 'var(--c-accent)', whiteSpace: 'nowrap' }}>
                {pb?.supplierNet != null
                  ? fmtMoney(pb.supplierNet, pb.supplierNetCurrency || pb.sellingCurrency)
                  : 'not recorded'}
              </span>
            </div>
            {(() => {
              // With an agreed client price the margin is what is left of
              // that over the net, so a discount shows as a smaller margin.
              const agreed = b.clientPrice ?? null;
              const netSame = pb?.supplierNet != null
                && (pb.supplierNetCurrency || pb.sellingCurrency || b.currency) === b.currency;
              // The card fee (built into the price, paid to the bank) is not
              // margin. On an agreed price it is that price's share at the
              // same %, since the client still pays by card.
              const cardPct = Number(pb?.cardSurcharge?.percent) || 0;
              const cardFee = agreed != null
                ? Math.round(agreed * cardPct / (100 + cardPct) * 100) / 100
                : (Number(pb?.cardSurcharge?.amount) || 0);
              const margin = agreed != null
                ? (netSame ? agreed - pb.supplierNet - cardFee : null)
                : (pb?.commissionAmount ?? null);
              const marginPct = agreed != null
                ? (netSame && pb.supplierNet > 0 ? Math.round((margin as number) / pb.supplierNet * 1000) / 10 : null)
                : (pb?.commissionPercent ?? null);
              return (
                <div style={{ padding: '8px 10px', borderRadius: 7, border: '1px solid var(--c-line)', background: 'var(--c-bg-soft)', display: 'grid', gap: 5, marginBottom: 8 }}>
                  {margin != null && (
                    <KV k={`Our margin${marginPct != null ? ` (${marginPct}%)` : ''}`} v={fmtMoney(margin, agreed != null ? b.currency : pb.sellingCurrency)} />
                  )}
                  {cardPct > 0 && (
                    <KV k={`Card fee in the price (${cardPct}%)`} v={fmtMoney(cardFee, agreed != null ? b.currency : pb.sellingCurrency)} />
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                    <span style={{ fontSize: 12, color: 'var(--c-fg-soft)', fontWeight: 600 }}>Charge the client</span>
                    <span className="c-mono" style={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {fmtMoney(agreed ?? b.totalAmount, b.currency)}
                    </span>
                  </div>
                  {agreed != null && (
                    <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
                      Agreed with the client. System price was {fmtMoney(b.totalAmount, b.currency)}.
                    </div>
                  )}
                  <div>
                    <button className="c-btn" disabled={busy === 'clientPrice'} onClick={saveClientPrice}>Change client price</button>
                  </div>
                </div>
              );
            })()}
            {/* Has the client paid? Taken offline on our terminal, recorded here
                so the answer is not somebody's memory. */}
            {(() => {
              const pay = b.payment || { status: 'unpaid' };
              const label: Record<string, string> = {
                unpaid: 'Not paid', deposit: 'Deposit taken', paid: 'Paid in full', refunded: 'Refunded',
              };
              const tone: Record<string, { fg: string; bg: string; bd: string }> = {
                unpaid:   { fg: '#92400e', bg: 'rgba(245,158,11,0.10)', bd: '#f59e0b' },
                deposit:  { fg: '#92400e', bg: 'rgba(245,158,11,0.10)', bd: '#f59e0b' },
                paid:     { fg: '#166534', bg: 'rgba(22,101,52,0.08)',  bd: '#16a34a' },
                refunded: { fg: 'var(--c-fg-soft)', bg: 'var(--c-bg-soft)', bd: 'var(--c-line)' },
              };
              const t = tone[pay.status] || tone.unpaid;
              return (
                <div style={{ marginBottom: 8, padding: '8px 10px', borderRadius: 7, border: `1px solid ${t.bd}`, background: t.bg }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: t.fg }}>{label[pay.status] || pay.status}</span>
                    {pay.amount != null && (
                      <span className="c-mono" style={{ fontSize: 13, fontWeight: 700, color: t.fg, whiteSpace: 'nowrap' }}>
                        {fmtMoney(pay.amount, pay.currency || b.currency)}
                      </span>
                    )}
                  </div>
                  {(pay.reference || pay.by || pay.at) && (
                    <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 3 }}>
                      {pay.reference ? `ref ${pay.reference} · ` : ''}
                      {pay.by ? `${pay.by} · ` : ''}
                      {pay.at ? new Date(pay.at).toLocaleString('en-AU') : ''}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    {pay.status !== 'paid' && (
                      <button className="c-btn" disabled={busy === 'payment'} onClick={() => savePayment('paid')}>Mark paid</button>
                    )}
                    {pay.status === 'unpaid' && (
                      <button className="c-btn" disabled={busy === 'payment'} onClick={() => savePayment('deposit')}>Deposit</button>
                    )}
                    {pay.status !== 'unpaid' && pay.status !== 'refunded' && (
                      <button className="c-btn" disabled={busy === 'payment'} onClick={() => savePayment('refunded')}>Refunded</button>
                    )}
                    {pay.status !== 'unpaid' && (
                      <button className="c-btn" disabled={busy === 'payment'} onClick={() => savePayment('unpaid')}>Clear</button>
                    )}
                  </div>
                </div>
              );
            })()}
            {pb?.supplierNet == null && (
              <div style={{ fontSize: 11.5, color: '#92400e', background: 'rgba(245,158,11,0.10)', border: '1px solid #f59e0b', borderRadius: 6, padding: '6px 8px', marginBottom: 8 }}>
                {money
                  ? 'We checked everything we stored for this booking and none of it states the supplier net, so the margin cannot be shown.'
                  : 'Looking for the supplier net…'}
              </div>
            )}
            {/* Where the net came from. Three places can supply it and each
                one can be silent, so naming the source turns a blank margin
                into something answerable. */}
            {pb?.supplierNet != null && (
              <KV k="Net taken from" v={
                <>
                  {pb.netSource === 'supplier' ? 'the supplier\u2019s own booking response'
                    : pb.netSource === 'prebook' ? 'the supplier\u2019s prebook'
                    : pb.netSource === 'supplier_audit' ? 'the supplier\u2019s prebook, read back from our stored call'
                    : pb.netSource === 'rate_decisions' ? 'the rate menu we scored at search time'
                    : pb.netSource === 'rate_snapshot' ? 'the rate as it was quoted'
                    : pb.netSource === 'derived_from_markup' ? 'our own markup rule, worked backwards'
                    : pb.netSource || 'recorded when the booking was made'}
                  {/* A figure we calculated is not a figure the supplier gave
                      us. Saying so here is what stops it being quoted back to
                      them as their own number. */}
                  {pb.netDerived && (
                    <span style={{ color: '#92400e', fontWeight: 600 }}> \u00b7 our calculation, not their figure</span>
                  )}
                </>
              } />
            )}
            {pb?.markupRule && <KV k="Markup rule" v={`${pb.markupRule.name}${pb.markupRule.type === 'percentage' ? ` · ${pb.markupRule.percentage}%` : pb.markupRule.fixedAmount != null ? ` · +${pb.markupRule.fixedAmount}` : ''}`} />}
            {/* Only a like-for-like comparison is a discrepancy. When the two
                figures are in different currencies the difference is the
                currency, not the price, and subtracting them says nothing. */}
            {pb?.expectedTotalAmount != null && pb?.sellingTotal != null
              && (pb.expectedCurrency || '').toUpperCase() === (pb.sellingCurrency || '').toUpperCase()
              && Math.abs(pb.expectedTotalAmount - pb.sellingTotal) > 0.01 && (
              <div style={{ fontSize: 11.5, color: '#92400e', background: 'rgba(245,158,11,0.10)', border: '1px solid #f59e0b', borderRadius: 6, padding: '6px 8px' }}>
                Customer saw {fmtMoney(pb.expectedTotalAmount, pb.expectedCurrency)} at search, booked at {fmtMoney(pb.sellingTotal, pb.sellingCurrency)}.
              </div>
            )}
          </Section>

          {/* Where the cost came from and whether it moved. A rebooked stay is
              two separate bookings, one cancelled, so without the chain below a
              consultant sees two unrelated rows and nothing saying one became
              the other. */}
          {money && (money.quotes?.some((q: any) => q.net != null)
            || money.rebook?.replaces?.length || money.rebook?.replacedBy?.length
            || money.rebook?.open?.length || money.rebook?.closed?.length) && (
            <Section label="Cost history">
              {money.rebook?.replaces?.map((r: any) => (
                <div key={`in-${r.oldBookingId}`} style={{ fontSize: 12, padding: '7px 9px', borderRadius: 6, border: '1px solid #16a34a', background: 'rgba(22,101,52,0.08)', marginBottom: 6 }}>
                  <div style={{ fontWeight: 700, color: '#166534' }}>
                    This booking replaced {r.oldBookingId}
                  </div>
                  <div style={{ color: 'var(--c-fg-soft)', marginTop: 2 }}>
                    Cost went from {fmtMoney(r.oldNet, r.currency)} to {fmtMoney(r.newNet, r.currency)}
                    {r.saving != null && <>, saving {fmtMoney(r.saving, r.currency)}{r.savingPct != null ? ` (${r.savingPct}%)` : ''}</>}.
                    {r.decidedBy ? ` ${r.decidedBy} approved it` : ''}
                    {r.decidedAt ? ` on ${new Date(r.decidedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.
                  </div>
                </div>
              ))}
              {money.rebook?.replacedBy?.map((r: any) => (
                <div key={`out-${r.newBookingId}`} style={{ fontSize: 12, padding: '7px 9px', borderRadius: 6, border: '1px solid var(--c-line)', background: 'var(--c-bg-soft)', marginBottom: 6 }}>
                  <div style={{ fontWeight: 700 }}>
                    Replaced by {r.newBookingId}
                  </div>
                  <div style={{ color: 'var(--c-fg-soft)', marginTop: 2 }}>
                    The guest is held on that booking now. It cost {fmtMoney(r.newNet, r.currency)} against {fmtMoney(r.oldNet, r.currency)} here
                    {r.saving != null && <>, saving {fmtMoney(r.saving, r.currency)}</>}.
                  </div>
                </div>
              ))}
              {money.movement && money.movement.delta !== 0 && (
                <div style={{ fontSize: 11.5, color: '#92400e', background: 'rgba(245,158,11,0.10)', border: '1px solid #f59e0b', borderRadius: 6, padding: '6px 8px', marginBottom: 6 }}>
                  The supplier&rsquo;s price moved while we were booking: first quoted{' '}
                  {fmtMoney(money.movement.firstNet, money.movement.currency)}, confirmed at{' '}
                  {fmtMoney(money.movement.lastNet, money.movement.currency)}.
                </div>
              )}
              <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginBottom: 5 }}>
                Every call we made to the supplier for this booking, from our own stored record of them.
              </div>
              <div style={{ display: 'grid', gap: 3, maxHeight: 220, overflowY: 'auto' }}>
                {money.quotes?.map((q: any, i: number) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
                    <span style={{ color: 'var(--c-fg-muted)', whiteSpace: 'nowrap' }}>
                      {new Date(q.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      {' · '}
                      {q.kind === 'prebook' ? 'price check'
                        : q.kind === 'booking_form' ? 'guest details'
                        : q.kind === 'booking' ? 'booked'
                        : q.kind === 'confirmation' ? 'waiting for confirmation'
                        : q.kind === 'cancellation' ? 'cancelled'
                        : q.kind === 'rate_check' ? 'rate look-up'
                        : q.kind}
                      {q.repeated ? ` (${q.repeated} checks)` : ''}
                      {!q.ok && <span style={{ color: '#b91c1c' }}> · failed</span>}
                    </span>
                    <span className="c-mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {q.net != null ? (
                        <>
                          {fmtMoney(q.net, q.netCurrency)}
                          {/* The same cost in the rate's own currency, for a
                              supplier that really prices in it (Hummingbird
                              quotes USD). RateHawk bills us in AUD; their USD
                              is a conversion we asked the API for and is on no
                              invoice, so it only confused the booking (Tina,
                              Nov 2026). */}
                          {isHB && q.netInRateCurrency != null && q.rateCurrency && q.rateCurrency !== q.netCurrency && (
                            <span style={{ color: 'var(--c-fg-muted)' }}> ({fmtMoney(q.netInRateCurrency, q.rateCurrency)})</span>
                          )}
                        </>
                      ) : (
                        <span style={{ color: 'var(--c-fg-muted)' }}>no price</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {/* Green only where there is a saving that can still be taken. */}
              {money.rebook?.open?.length > 0 && Number(money.rebook.open[0].saving) > 0 && (
                <div style={{ fontSize: 11.5, color: '#166534', fontWeight: 600, marginTop: 6 }}>
                  A cheaper rate is on the table right now, saving{' '}
                  {fmtMoney(money.rebook.open[0].saving, money.rebook.open[0].currency)}. Nobody has decided yet.
                </div>
              )}
              {/* Savings we are not taking, stated plainly so the same one is
                  not chased again. Never green: there is nothing to act on. */}
              {money.rebook?.closed?.length > 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 6 }}>
                  {money.rebook.closed.slice(0, 3).map((r: any, i: number) => (
                    <div key={i}>
                      {r.status === 'lapsed'
                        ? <>A saving of {fmtMoney(r.saving, r.currency)} was found but the free cancellation window closed before anyone acted.</>
                        : r.status === 'dismissed'
                          ? <>A saving of {fmtMoney(r.saving, r.currency)} was looked at and left alone{r.decidedBy ? ` by ${r.decidedBy}` : ''}.</>
                          : <>A saving of {fmtMoney(r.saving, r.currency)} was found and the rate went before it could be booked.</>}
                    </div>
                  ))}
                </div>
              )}
            </Section>
          )}

          {penaltyNow && (
            <Section label="Cancelling">
              <div style={{ fontSize: 13 }}>
                {penaltyNow.amount > 0 ? (
                  <>Cancelling now costs <b>{fmtMoney(penaltyNow.amount, penaltyNow.currency)}</b>.</>
                ) : (
                  <>Free to cancel{penaltyNow.until ? <> until <b>{new Date(penaltyNow.until).toLocaleString('en-AU')}</b></> : null}.</>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--c-fg-muted)', marginTop: 3 }}>
                From the terms captured when this rate was sold. The supplier states the final
                figure only once the room is released.
              </div>
            </Section>
          )}

          {priceHistory?.checks?.length > 0 && (
            <Section label="Price watch">
              <div style={{ fontSize: 12, color: 'var(--c-fg-soft)', marginBottom: 4 }}>
                We pay <b>{fmtMoney(priceHistory.bookedNet, priceHistory.currency)}</b> for this room.
                Each line is the cheapest the same room and board has been since.
              </div>
              <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginBottom: 6 }}>
                {priceHistory.summary.count} check{priceHistory.summary.count === 1 ? '' : 's'}
                {priceHistory.summary.lowestSeen != null && <> · lowest seen {fmtMoney(priceHistory.summary.lowestSeen, priceHistory.currency)}</>}
                {priceHistory.summary.highestSeen != null && <> · highest {fmtMoney(priceHistory.summary.highestSeen, priceHistory.currency)}</>}
                {priceHistory.summary.timesActionable > 0
                  ? <> · {priceHistory.summary.timesActionable} worth acting on</>
                  : <> · never worth moving</>}
              </div>
              <div style={{ display: 'grid', gap: 3, maxHeight: 210, overflowY: 'auto' }}>
                {priceHistory.checks.map((c: any) => (
                  <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
                    <span style={{ color: 'var(--c-fg-muted)', whiteSpace: 'nowrap' }}>
                      {new Date(c.checked_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      {c.source !== 'scan' ? ` · ${c.source}` : ''}
                    </span>
                    {/* Green means act on it. A rate can be cheaper and still
                        not worth moving: under $15 or 2% it is inside the noise,
                        and some will not hold at prebook. Colouring every
                        saving green told a consultant to rebook for $6. */}
                    <span className="c-mono" style={{ textAlign: 'right' }}>
                      {c.best_net != null ? (
                        <>
                          {fmtMoney(c.best_net, c.currency)}
                          {c.saving != null && Number(c.saving) > 0 && (
                            c.actionable ? (
                              <span style={{ color: '#166534', fontWeight: 600 }}> · {fmtMoney(c.saving, c.currency)} less</span>
                            ) : (
                              <span style={{ color: 'var(--c-fg-muted)' }}>
                                {' '}· {fmtMoney(c.saving, c.currency)} less, too small to move
                              </span>
                            )
                          )}
                        </>
                      ) : (
                        <span style={{ color: 'var(--c-fg-muted)' }}>{c.reason || 'nothing comparable'}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section label="Guest">
            <KV k="Name" v={`${b.guestInfo?.firstName || ''} ${b.guestInfo?.lastName || ''}`.trim() || '—'} />
            {b.guestInfo?.email && <KV k="Email" v={b.guestInfo.email} />}
            {b.guestInfo?.phone && <KV k="Phone" v={b.guestInfo.phone} />}
            {b.contactInfo?.address?.country && <KV k="Country" v={b.contactInfo.address.country} />}
          </Section>

          {/* Same names as the list and the key under it. "Supplier ref" here
              used to be bookingId, a different number from the "Supplier ref"
              on the row (the invoice number), under the same name. */}
          <Section label="References">
            <KV k="Our booking ref" v={<span className="c-mono">{b.internalBookingId}</span>} />
            <KV k="Supplier ref" v={b.supplierReference
              ? <span className="c-mono">{b.supplierReference}</span>
              : <span style={{ color: 'var(--c-fg-muted)' }}>not known yet</span>} />
            <KV k="Hotel conf" v={b.hotelConfirmation
              ? <span className="c-mono">{b.hotelConfirmation}</span>
              : <span style={{ color: 'var(--c-fg-muted)' }}>not sent by the hotel yet</span>} />
            {b.supplierConfirmation && <KV k="Supplier confirmation" v={<span className="c-mono">{b.supplierConfirmation}</span>} />}
            {/* bookingId and confirmationNumber carry the same supplier number
                for RateHawk and Hummingbird; show both only if they ever differ. */}
            {(b.bookingId || b.confirmationNumber) && (
              <KV k="Supplier booking #" v={<span className="c-mono">
                {Array.from(new Set([b.bookingId, b.confirmationNumber].filter(Boolean))).join(' / ')}
              </span>} />
            )}
          </Section>

          {b.specialRequests && (
            <Section label="Notes"><div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{b.specialRequests}</div></Section>
          )}

          {b.status !== 'cancelled' && lastCancelFail && (
            <div style={{ fontSize: 13, padding: '10px 12px', borderRadius: 6, background: 'rgba(192,57,43,0.08)', color: 'var(--c-danger, #c0392b)' }}>
              <strong>Not cancelled.</strong> {lastCancelFail.actor} tried on {fmtCreatedAt(lastCancelFail.at)} and the supplier refused. This booking is still live.
            </div>
          )}

          {(b.status === 'cancelled' || co) && (
            <Section label="Cancellation">
              {b.cancellationNumber && <KV k="Cancellation ref" v={<span className="c-mono">{b.cancellationNumber}</span>} />}
              {co?.cancellationFee != null ? (
                <>
                  <KV k="Penalty charged" v={<strong>{fmtMoney(co.cancellationFee, co.cancellationCurrency || co.refundCurrency)}</strong>} />
                  {co.refundAmount != null && <KV k="Refunded" v={fmtMoney(co.refundAmount, co.refundCurrency)} />}
                  {co.originalAmount != null && <KV k="Original" v={fmtMoney(co.originalAmount, co.refundCurrency)} />}
                </>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                  {isHB
                    ? `No itemised penalty returned by Hummingbird. The rate's cancellation policy applied — amount at risk was up to ${fmtMoney(b.totalAmount, b.currency)}.`
                    : 'No penalty detail returned by the supplier.'}
                </div>
              )}
            </Section>
          )}

          <Section label="Timeline">
            <KV k="Created" v={fmtCreatedAt(b.createdAt)} />
            {b.updatedAt && b.updatedAt !== b.createdAt && <KV k="Updated" v={fmtCreatedAt(b.updatedAt)} />}
            {b.cancelledAt && <KV k="Cancelled" v={fmtCreatedAt(b.cancelledAt)} />}
          </Section>

          {Array.isArray(b.history) && b.history.length > 0 && (
            <Section label="Audit timeline">
              <div style={{ display: 'grid', gap: 8 }}>
                {b.history.map((ev: any, i: number) => (
                  <div key={i} style={{ fontSize: 12, borderLeft: `2px solid ${ev.action === 'cancel_failed' ? 'var(--c-danger, #c0392b)' : 'var(--c-line)'}`, paddingLeft: 10 }}>
                    <div style={{ fontWeight: 600, color: ev.action === 'cancel_failed' ? 'var(--c-danger, #c0392b)' : undefined }}>
                      {ev.action === 'cancel_failed' ? 'Cancel attempt failed' : String(ev.action).replace(/_/g, ' ')}
                    </div>
                    {ev.action === 'cancel_failed' && ev.payload?.error && (
                      <div style={{ fontSize: 11 }}>{ev.payload.error}</div>
                    )}
                    {ev.payload?.reason && <div style={{ fontSize: 11 }}>Reason: {ev.payload.reason}</div>}
                    <div style={{ color: 'var(--c-fg-muted)', fontSize: 11 }}>{ev.actor} · {fmtCreatedAt(ev.at)}</div>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-fg-muted)', marginBottom: 7 }}>{label}</div>
      <div style={{ display: 'grid', gap: 6 }}>{children}</div>
    </div>
  );
}
function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    // The label holds its width and the value wraps against the right edge.
    // Without this a long value — "the supplier's prebook, read back from our
    // stored call" — squeezes its own label down to one word per line.
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, fontSize: 13, lineHeight: 1.45 }}>
      <span style={{ color: 'var(--c-fg-muted)', flexShrink: 0 }}>{k}</span>
      <span style={{ color: 'var(--c-fg)', textAlign: 'right', minWidth: 0 }}>{v}</span>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  switch (status) {
    case 'confirmed':
      return <span className="c-pill c-pill-success"><CheckCircle2 size={11} /> Confirmed</span>;
    case 'awaiting_supplier_confirmation':
      return <span className="c-pill c-pill-warn"><Clock size={11} /> Awaiting supplier</span>;
    case 'pending':
      return <span className="c-pill c-pill-warn"><Clock size={11} /> Pending</span>;
    case 'cancelled':
      return <span className="c-pill c-pill-danger"><XCircle size={11} /> Cancelled</span>;
    default:
      return <span className="c-pill c-pill-muted"><AlertTriangle size={11} /> {status}</span>;
  }
}

// What each number on a booking is, and who uses it. Which one to give a
// client should not live in someone's head.
function ReferenceKey() {
  const rows: [string, string, string][] = [
    ['Our booking ref (BK-…)', 'Our own number.', 'Us and the client.'],
    ['Supplier ref', "The supplier's reservation number. RateHawk prints it on their invoice and on the voucher.", 'Reconciling invoices, talking to RateHawk support. The hotel can find the booking by it.'],
    ['Hotel conf', "The hotel's own confirmation number. The hotel sends it to the supplier, usually within 48 hours of booking, sometimes later or never.", 'Give this to the client to quote at the hotel. Until it arrives, give them the supplier ref.'],
    ['Supplier confirmation', 'The confirmation from the company RateHawk booked through. Not the hotel\'s.', 'Only if RateHawk support asks for it.'],
    ['Supplier booking #', "The supplier's internal number for the room. For Hummingbird it is the same number as the supplier ref.", 'Nobody day to day; still searchable.'],
  ];
  return (
    <div style={{ marginTop: 20, fontSize: 12.5 }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>What the numbers mean</div>
      <table className="c-table">
        <thead><tr><th>Number</th><th>What it is</th><th>Use it for</th></tr></thead>
        <tbody>
          {rows.map(([n, what, use]) => (
            <tr key={n}><td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{n}</td><td>{what}</td><td>{use}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
