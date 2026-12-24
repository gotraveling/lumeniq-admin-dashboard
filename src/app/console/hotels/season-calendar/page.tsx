'use client';

/**
 * Season calendar: when each resort is cheap or dear through the year, by
 * destination (Maldives, Seychelles, Japan...), against Australian school and
 * public holidays, plus how prices moved day to day. Moved off the card-vs-page
 * checks (Murali, 30 Nov 2026): this is for planning, those are for faults.
 *
 * Destinations are every hand-picked collection (published or draft) grouped
 * by country. The booking engine fills each grid in the background, reusing
 * saved card prices first; a new destination fills over a few days.
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import SeasonCalendar from './SeasonCalendar';
import PriceMoves from './PriceMoves';
import BestTime from './BestTime';

type Dest = {
  key: string; label: string; hotels: number; nights: number; sampled: number; total: number;
  collections: { slug: string; title: string; status?: string }[];
};

function SeasonCalendarPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [dests, setDests] = useState<Dest[] | null>(null);
  const [defaultKey, setDefaultKey] = useState('maldives');
  const [err, setErr] = useState<string | null>(null);
  const [days, setDays] = useState(14);
  const [differed, setDiffered] = useState<Set<number>>(new Set());
  // Calendar hotel click -> open that hotel's price line below it.
  const [focus, setFocus] = useState<{ hotelId: number; n: number } | null>(null);

  const dest = params.get('d') || defaultKey;

  useEffect(() => {
    let live = true;
    fetch('/api/admin/card-checks/season-calendar/destinations', { cache: 'no-store' })
      .then(r => r.json().then(j => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!live) return;
        if (!ok || !j.success) throw new Error(j.message || j.error || 'Could not load destinations');
        setDests(j.data.destinations);
        if (j.data.defaultKey) setDefaultKey(j.data.defaultKey);
      })
      .catch(e => live && setErr(e.message));
    return () => { live = false; };
  }, []);

  // Hotels whose card and page disagreed lately, marked in the price list.
  useEffect(() => {
    let live = true;
    fetch(`/api/admin/card-checks?days=${days}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        if (!live || !j?.success) return;
        setDiffered(new Set((j.data.byHotel || []).filter((h: { mismatches: number }) => h.mismatches > 0).map((h: { hotel_id: number }) => h.hotel_id)));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [days]);

  const current = useMemo(() => dests?.find(d => d.key === dest) || null, [dests, dest]);
  const pick = (key: string) => {
    const q = new URLSearchParams(params.toString());
    q.set('d', key);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  return (
    <div style={{ padding: 24, maxWidth: 1400 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Season calendar</h1>
        <label style={{ fontSize: 13, display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          Destination
          <select className="c-input" style={{ width: 'auto', minWidth: 260 }} value={dest} onChange={e => pick(e.target.value)} aria-label="Destination">
            {!dests && <option value={dest}>Loading…</option>}
            {dests?.map(d => (
              <option key={d.key} value={d.key}>
                {d.label} · {d.hotels} hotel{d.hotels === 1 ? '' : 's'} · {d.total ? Math.round((d.sampled / d.total) * 100) : 0}% checked
              </option>
            ))}
          </select>
        </label>
      </div>
      <div style={{ fontSize: 13, color: 'var(--c-fg-muted)', marginTop: 2, maxWidth: 860 }}>
        One grid per destination, built from every collection there, published or draft. Prices fill in
        in the background: saved card prices are copied in straight away, the rest a few weeks at a time.
        {current && current.sampled < current.total && (
          <> {current.label} is {current.sampled.toLocaleString('en-AU')} of {current.total.toLocaleString('en-AU')} checked and still filling in.</>
        )}
      </div>
      {err && <div className="c-error" style={{ marginTop: 12 }}>{err}</div>}

      <BestTime dest={dest} label={current?.label} />

      <SeasonCalendar dest={dest} onPickHotel={id => setFocus(f => ({ hotelId: id, n: (f?.n || 0) + 1 }))} />

      <div style={{ marginTop: 28, display: 'flex', justifyContent: 'flex-end' }}>
        <label style={{ fontSize: 13 }}>
          Price moves over the last{' '}
          <select className="c-input" style={{ width: 'auto' }} value={days} onChange={e => setDays(Number(e.target.value))}>
            {[7, 14, 30, 90].map(d => <option key={d} value={d}>{d} days</option>)}
          </select>
        </label>
      </div>
      <PriceMoves days={days} differed={differed} focus={focus} country={current?.label} />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div style={{ padding: 24, fontSize: 13 }}>Loading…</div>}>
      <SeasonCalendarPage />
    </Suspense>
  );
}
