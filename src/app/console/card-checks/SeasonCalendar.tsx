'use client';

/**
 * Season calendar: what each hotel in a collection costs, week by week, a year
 * out. Hummingbird will not share season calendars, so the booking engine asks
 * the suppliers for one week at a time in the background, a few searches every
 * 20 minutes (GET /api/admin/card-checks/season-calendar). Each row is coloured
 * against that hotel's own cheapest and dearest week, so every row shows its
 * own seasons. Australian school and public holidays sit above the weeks,
 * because our guests travel from Australia (data: ./auHolidays.ts).
 */

import { Fragment, useEffect, useMemo, useState } from 'react';
import { SCHOOL_HOLIDAYS, PUBLIC_HOLIDAYS, HOLIDAYS_CHECKED, type Span } from './auHolidays';

type Cell = {
  checkIn: string; state: 'price' | 'none' | 'unsampled';
  nightlyAud?: number | null; totalAud?: number | null; supplier?: string | null;
  priceValidUntil?: string | null; sampledAt?: string;
};
type Hotel = { hotelId: number; name: string | null; cells: Cell[] };
type Data = {
  collection: { slug: string; title: string }; nights: number; guests: string;
  weeks: { checkIn: string; checkOut: string }[]; hotels: Hotel[];
  progress: { sampled: number; total: number };
};

const COLLECTIONS = [{ slug: 'maldives-finest-luxury-resorts', label: 'Maldives’ Finest' }];
const SUP: Record<string, string> = { ratehawk: 'r.h.', hummingbird: 'h.b.', hotelbeds: 'Hotelbeds' };
const CELL_W = 18;
const NAME_W = 210;

const DAY = 86_400_000;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const plus = (d: string, n: number) => new Date(t(d) + n * DAY).toISOString().slice(0, 10);
const fmt = (d: string, year = false) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const aud = (n?: number | null) => (n == null ? '—' : `A$${Math.round(n).toLocaleString('en-AU')}`);
const ago = (iso?: string) => {
  if (!iso) return '';
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  return h < 1 ? 'under an hour ago' : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`;
};

// Cheap (green) to dear (red), through a pale middle, relative to the row.
const SCALE = ['#2e8b57', '#8cc084', '#e9e3b4', '#eea36b', '#c8452f'];
const tone = (p: number) => SCALE[Math.min(SCALE.length - 1, Math.max(0, Math.floor(p * SCALE.length)))];
const UNSAMPLED = '#e4e4e4';
const NONE = 'repeating-linear-gradient(135deg, #fff 0 3px, #c9c9c9 3px 4.5px)';

/** Holidays touching the week that starts on `checkIn` (Sat to Fri). */
function inWeek(spans: Span[], checkIn: string) {
  const a = t(checkIn), b = t(plus(checkIn, 6));
  return spans.filter(s => t(s.start) <= b && t(s.end) >= a);
}
const spanText = (s: Span) => `${s.name}: ${s.start === s.end ? fmt(s.start, true) : `${fmt(s.start)} – ${fmt(s.end, true)}`}`;

export default function SeasonCalendar({ onPickHotel }: { onPickHotel?: (hotelId: number) => void }) {
  const [slug, setSlug] = useState(COLLECTIONS[0].slug);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showSchool, setShowSchool] = useState(true);

  useEffect(() => {
    let live = true;
    setData(null); setErr(null);
    fetch(`/api/admin/card-checks/season-calendar?collection=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(r => r.json().then(j => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!live) return;
        if (!ok || !j.success) throw new Error(j.message || j.error || 'Could not load');
        setData(j.data);
      })
      .catch(e => live && setErr(e.message));
    return () => { live = false; };
  }, [slug]);

  // Month label over the first week that starts in that month.
  const months = useMemo(() => (data?.weeks || []).map((w, i, all) => {
    const m = w.checkIn.slice(0, 7);
    return i === 0 || all[i - 1].checkIn.slice(0, 7) !== m
      ? new Date(`${w.checkIn}T00:00:00Z`).toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' }) + (m.endsWith('-01') || i === 0 ? ` ${m.slice(2, 4)}` : '')
      : '';
  }), [data]);

  const bands = useMemo(() => {
    const rows: { label: string; spans: Span[]; color: string }[] = [
      { label: 'Public holidays', spans: PUBLIC_HOLIDAYS, color: '#6b4fa3' },
    ];
    if (showSchool) for (const [state, spans] of Object.entries(SCHOOL_HOLIDAYS)) rows.push({ label: `${state} school`, spans, color: '#3f6fb5' });
    return rows;
  }, [showSchool]);

  return (
    <section style={{ marginTop: 28 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Season calendar</h2>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', fontSize: 13 }}>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={showSchool} onChange={e => setShowSchool(e.target.checked)} /> School holidays
          </label>
          {COLLECTIONS.length > 1 && (
            <select className="c-input" style={{ width: 'auto' }} value={slug} onChange={e => setSlug(e.target.value)} aria-label="Collection">
              {COLLECTIONS.map(c => <option key={c.slug} value={c.slug}>{c.label}</option>)}
            </select>
          )}
        </div>
      </div>
      <div style={{ fontSize: 13, color: 'var(--c-fg-muted)', marginTop: 2, maxWidth: 820 }}>
        The cheapest price a guest could book, for a stay starting each Saturday over the next year.
        {data && <> {data.nights} nights, {data.guests}, as the collection cards price it.</>}{' '}
        Each row is coloured against that hotel’s own cheapest and dearest week, so you can see its seasons.
        Prices are checked in the background a few weeks at a time and refreshed about once a week.
        Hover a square for the price; click a hotel to see how its price moved.
      </div>

      {err && <div className="c-error" style={{ marginTop: 10 }}>{err}</div>}
      {!data && !err && <div style={{ marginTop: 12, fontSize: 13, color: 'var(--c-fg-muted)' }}>Loading…</div>}

      {data && (
        <>
          <div style={{ marginTop: 10, display: 'flex', gap: '8px 18px', flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Cheapest {SCALE.map(c => <i key={c} style={{ width: 14, height: 12, background: c, display: 'inline-block' }} />)} Dearest
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 14, height: 12, background: NONE, border: '1px solid #c9c9c9', display: 'inline-block' }} /> Not bookable</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 14, height: 12, background: UNSAMPLED, display: 'inline-block' }} /> Not checked yet</span>
            <span style={{ color: 'var(--c-fg-muted)' }}>
              {data.progress.sampled} of {data.progress.total} checked
              {data.progress.sampled < data.progress.total && ' — still filling in'}
            </span>
          </div>

          <div style={{ marginTop: 10, overflowX: 'auto', paddingBottom: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: `${NAME_W}px repeat(${data.weeks.length}, ${CELL_W}px)`, rowGap: 2, minWidth: NAME_W + data.weeks.length * CELL_W, fontSize: 11 }}>
              {/* Month labels */}
              <div />
              {months.map((m, i) => (
                <div key={`m${i}`} style={{ whiteSpace: 'nowrap', overflow: 'visible', color: 'var(--c-fg-muted)', fontWeight: 600, borderLeft: m ? '1px solid #bbb' : undefined, paddingLeft: 2 }}>{m}</div>
              ))}

              {/* Holiday bands */}
              {bands.map(b => (
                <Fragment key={b.label}>
                  <div style={{ color: 'var(--c-fg-muted)', paddingRight: 6, lineHeight: '10px', fontSize: 10.5 }}>{b.label}</div>
                  {data.weeks.map(w => {
                    const hit = inWeek(b.spans, w.checkIn);
                    return (
                      <div key={w.checkIn} title={hit.length ? hit.map(spanText).join('\n') : undefined}
                        style={{ height: 8, marginTop: 1, background: hit.length ? b.color : 'transparent', opacity: hit.length ? 0.75 : 1 }} />
                    );
                  })}
                </Fragment>
              ))}
              <div style={{ gridColumn: '1 / -1', height: 4 }} />

              {/* Hotels */}
              {data.hotels.map(h => {
                const prices = h.cells.filter(c => c.state === 'price' && c.nightlyAud != null).map(c => c.nightlyAud as number);
                const lo = prices.length ? Math.min(...prices) : 0;
                const hi = prices.length ? Math.max(...prices) : 0;
                return (
                  <Fragment key={h.hotelId}>
                    <button type="button" onClick={() => onPickHotel?.(h.hotelId)} title="Show how this hotel’s price moved"
                      style={{ all: 'unset', cursor: 'pointer', paddingRight: 8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 12.5, fontWeight: 600, lineHeight: '20px' }}>
                      {h.name || `Hotel #${h.hotelId}`}
                      {prices.length > 0 && <span style={{ fontWeight: 400, color: 'var(--c-fg-muted)', fontSize: 11 }}> {aud(lo)}–{aud(hi)}</span>}
                    </button>
                    {h.cells.map(c => {
                      const out = plus(c.checkIn, data.nights);
                      const dates = `${fmt(c.checkIn)} – ${fmt(out, true)} (${data.nights} nights)`;
                      let bg = UNSAMPLED;
                      let tip = `${dates}\nNot checked yet`;
                      if (c.state === 'none') {
                        bg = NONE;
                        tip = `${dates}\nNothing bookable for these dates (sold out, or the stay is too short for the hotel)\nChecked ${ago(c.sampledAt)}`;
                      } else if (c.state === 'price' && c.nightlyAud != null) {
                        bg = tone(hi > lo ? (c.nightlyAud - lo) / (hi - lo) : 0);
                        tip = `${dates}\n${aud(c.nightlyAud)} a night, ${aud(c.totalAud)} total\n${c.supplier ? SUP[c.supplier] || c.supplier : ''}`
                          + (c.priceValidUntil ? ` · supplier holds this price until ${fmt(c.priceValidUntil, true)}` : '')
                          + `\nChecked ${ago(c.sampledAt)}`;
                      }
                      return <div key={c.checkIn} title={tip} style={{ height: 18, marginTop: 1, marginRight: 1, background: bg, borderRadius: 2 }} />;
                    })}
                  </Fragment>
                );
              })}
            </div>
          </div>
          <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--c-fg-muted)' }}>
            Holidays from the state education departments and state public-holiday pages, last checked {HOLIDAYS_CHECKED}. School holiday bands show the week of any stay that touches them.
          </div>
        </>
      )}
    </section>
  );
}
