'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useConsoleRole } from '@/lib/useConsoleRole';
import { NeedsAttention } from './_needsAttention';

/**
 * /console overview: what needs a person, then today's bookings.
 * The left menu is the way to every section, so this page doesn't repeat it.
 */

type Booking = {
  bookingId: string;
  status: string;
  supplierId?: string;
  totalAmount: number | null;
  currency?: string;
  createdAt: string;
  guestInfo?: any;
  bookingDetails?: any;
};

// Sydney's calendar day, as the start of that day in UTC.
function sydneyTodayStartIso(): string {
  const now = new Date();
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(now);
  const offset = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', timeZoneName: 'longOffset' })
    .formatToParts(now).find((p) => p.type === 'timeZoneName')?.value.replace('GMT', '') || '+11:00';
  return new Date(`${ymd}T00:00:00${offset}`).toISOString();
}

const STATUS_LABEL: Record<string, string> = {
  confirmed: 'Confirmed',
  awaiting_supplier_confirmation: 'To confirm',
  pending: 'Pending',
  cancelled: 'Cancelled',
};

function guestName(b: Booking): string {
  const g = Array.isArray(b.guestInfo) ? b.guestInfo[0] : b.guestInfo?.guests?.[0] || b.guestInfo;
  return [g?.firstName || g?.first_name, g?.lastName || g?.last_name].filter(Boolean).join(' ');
}

const money = (n: number | null, c?: string) =>
  n == null ? '' : `${c || 'AUD'} ${Math.round(n).toLocaleString('en-AU')}`;

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-AU', { timeZone: 'Australia/Sydney', hour: 'numeric', minute: '2-digit' });

function TodaysBookings() {
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState(false);

  useEffect(() => {
    fetch(`/api/bookings?from=${encodeURIComponent(sydneyTodayStartIso())}&limit=8`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => {
        setRows(j?.data?.bookings || []);
        setTotal(j?.data?.pagination?.total || 0);
      })
      .catch(() => setErr(true));
  }, []);

  const msg = (text: string) => <div style={{ padding: 16, fontSize: 14, color: 'var(--c-fg-soft)' }}>{text}</div>;

  return (
    <section className="c-card" style={{ marginTop: 20 }}>
      <div className="c-card-head">
        <h2 className="c-card-title">Today&apos;s bookings{total > 0 ? ` (${total})` : ''}</h2>
        <Link href="/console/bookings" style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--c-accent)' }}>
          All bookings <ArrowRight size={13} />
        </Link>
      </div>
      {err && msg('Couldn’t load bookings. Refresh to try again.')}
      {!err && rows === null && msg('Loading…')}
      {!err && rows?.length === 0 && msg('No bookings yet today.')}
      {!err && rows && rows.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map((b) => {
            const bd = b.bookingDetails || {};
            const toConfirm = b.status === 'awaiting_supplier_confirmation';
            const guest = guestName(b);
            return (
              <li key={b.bookingId} style={{ borderTop: '1px solid var(--c-line-soft)' }}>
                <Link
                  href="/console/bookings"
                  style={{ display: 'grid', gridTemplateColumns: '64px minmax(0,1fr) auto auto', gap: 16, alignItems: 'baseline', padding: '11px 16px', color: 'inherit', textDecoration: 'none', fontSize: 14 }}
                >
                  <span style={{ color: 'var(--c-fg-muted)', fontVariantNumeric: 'tabular-nums' }}>{time(b.createdAt)}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <span style={{ fontWeight: 600 }}>{bd.hotelName || b.bookingId}</span>
                    {guest && <span style={{ color: 'var(--c-fg-soft)' }}> · {guest}</span>}
                  </span>
                  <span style={{ fontSize: 13, color: toConfirm ? 'var(--c-accent)' : 'var(--c-fg-soft)', fontWeight: toConfirm ? 600 : 450 }}>
                    {STATUS_LABEL[b.status] || b.status}
                  </span>
                  <span style={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right', minWidth: 90 }}>{money(b.totalAmount, b.currency)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function ConsoleHome() {
  const { isAdmin, isRoomMapper } = useConsoleRole();
  return (
    <>
      <div className="c-page-head">
        <h1 className="c-page-title">Overview</h1>
      </div>
      <NeedsAttention show={isAdmin || isRoomMapper} />
      <TodaysBookings />
    </>
  );
}
