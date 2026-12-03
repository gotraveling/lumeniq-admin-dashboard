'use client';

/**
 * Search insights: what people search for on the website and in the console,
 * which dates, how fast, and which hotels keep coming back with nothing.
 * Data: GET /api/admin/search-insights/* (booking-engine search_log,
 * search_price_daily, rate_price_history). Logging started 1 Dec 2026.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';

type Channel = 'all' | 'b2c' | 'console' | 'mcp' | 'job';
type ChannelRow = { channel: string; searches: number; card_reads: number; prebooks: number; bookings: number;
  cache_hit_pct: string | null; zero_results: number; avg_ms: number | null; p95_ms: number | null };
type HotelRow = { hotel_id: number; name: string | null; page_views?: number; in_lists?: number; prebooks?: number;
  searches?: number; dates?: number; first_check_in?: string; last_check_in?: string; last_seen?: string };
type Summary = {
  days: number; channel: string; byChannel: ChannelRow[]; daily: { day: string; channel: string; searches: number }[];
  kinds: { kind: string; n: number }[]; destinations: { label: string; searches: number; people: number }[];
  textQueries: { label: string; searches: number; avg_results: number | null }[]; hotels: HotelRow[];
  checkInMonths: { month: string; searches: number }[]; stayLengths: { nights: number; searches: number }[];
  leadTime: { bucket: string; searches: number }[]; zeroResultHotels: HotelRow[];
  slowest: { ts: string; channel: string; kind: string; endpoint: string; hotel_count: number | null; check_in: string | null;
    nights: number | null; latency_ms: number; cache_hit: boolean | null; results_count: number | null }[];
  outcomes: { page_searches?: number; prebooked?: number; booked?: number };
};
type PriceRow = { day: string; check_in: string; nights: number; supplier: string; price_kind?: string; currency: string; price: number };
type History = { hotelId: number; name: string | null; seen: PriceRow[]; prewarm: PriceRow[] };

const CHANNEL: Record<string, string> = { b2c: 'Website', console: 'Console', mcp: 'Tools (MCP)', job: 'Our jobs', all: 'Website + console + tools' };
const KIND: Record<string, string> = { list: 'List searches', hotel_page: 'Hotel pages', from_price: 'Card price reads', text: 'Text searches',
  month_grid: 'Month grids', prebook: 'Price checks before booking', book: 'Bookings' };
const COLORS: Record<string, string> = { b2c: '#2f6db5', console: '#b5762f', mcp: '#6a4fb3', job: '#7a7a7a' };

const NUM = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } as const;
const MUTED = { fontSize: 13, color: 'var(--c-fg-muted)' } as const;
const n = (v: number | null | undefined) => (v == null ? '—' : Number(v).toLocaleString('en-AU'));
const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-AU', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const dayLabel = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const when = (ts?: string) => (ts ? new Date(ts).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' }) : '');

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 2px' }}>{title}</h2>
      {note && <div style={{ ...MUTED, marginBottom: 8, maxWidth: 860 }}>{note}</div>}
      {children}
    </section>
  );
}
const Empty = () => <div style={MUTED}>Nothing recorded in this period yet.</div>;

function hotelLabel(h: HotelRow) {
  return <>{h.name || `Hotel ${h.hotel_id}`} <span style={{ ...MUTED, fontSize: 12 }}>#{h.hotel_id}</span></>;
}

export default function SearchInsightsPage() {
  const [days, setDays] = useState(7);
  const [channel, setChannel] = useState<Channel>('all');
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hotelId, setHotelId] = useState('');
  const [history, setHistory] = useState<History | null>(null);
  const [histErr, setHistErr] = useState<string | null>(null);
  // Console hotel searches that found nothing or were retried within a minute.
  const [failed, setFailed] = useState<any[] | null>(null);
  useEffect(() => {
    fetch(`/api/admin/search-insights/failed-searches?days=${Math.max(days, 14)}`, { cache: 'no-store' })
      .then(r => r.json()).then(j => setFailed(j?.success ? j.data.searches : [])).catch(() => setFailed([]));
  }, [days]);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/admin/search-insights/summary?days=${days}&channel=${channel}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.message || j.error || 'Could not load');
      setData(j.data);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [days, channel]);
  useEffect(() => { void load(); }, [load]);

  const loadHistory = useCallback(async (id: string) => {
    if (!id) return;
    setHistErr(null); setHistory(null); setHotelId(id);
    try {
      const r = await fetch(`/api/admin/search-insights/price-history?hotelId=${encodeURIComponent(id)}&days=90`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.message || j.error || 'Could not load');
      setHistory(j.data);
    } catch (e: any) { setHistErr(e.message); }
  }, []);

  // Daily volume by channel, one row per day.
  const daily = useMemo(() => {
    const m = new Map<string, Record<string, number | string>>();
    for (const r of data?.daily || []) {
      const row = m.get(r.day) || { day: dayLabel(r.day) };
      row[r.channel] = r.searches;
      m.set(r.day, row);
    }
    return [...m.values()];
  }, [data]);
  const dailyChannels = useMemo(() => [...new Set((data?.daily || []).map(r => r.channel))], [data]);

  // Price history: the cheapest price seen each day, per stay length and kind.
  const historySeries = useMemo(() => {
    if (!history) return { rows: [] as Record<string, number | string>[], keys: [] as string[] };
    const m = new Map<string, Record<string, number | string>>();
    const keys = new Set<string>();
    const add = (day: string, key: string, price: number) => {
      keys.add(key);
      const row = m.get(day) || { day };
      row[key] = row[key] == null ? price : Math.min(Number(row[key]), price);
      m.set(day, row);
    };
    for (const r of history.seen) add(r.day, `${r.nights} nt ${r.price_kind === 'net' ? 'net' : 'sell'} ${r.currency}`, r.price);
    for (const r of history.prewarm) add(r.day, `${r.nights} nt card ${r.currency}`, r.price);
    const rows = [...m.values()].sort((a, b) => String(a.day).localeCompare(String(b.day))).map(r => ({ ...r, day: dayLabel(String(r.day)) }));
    return { rows, keys: [...keys].sort() };
  }, [history]);

  const linkToHistory = (h: HotelRow) => (
    <button type="button" className="c-link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--c-accent, #2f6db5)' }}
      onClick={() => { void loadHistory(String(h.hotel_id)); document.getElementById('price-history')?.scrollIntoView({ behavior: 'smooth' }); }}>
      Prices
    </button>
  );

  return (
    <div style={{ padding: 24, maxWidth: 1400 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Search insights</h1>
        <div style={{ display: 'flex', gap: 12, fontSize: 13 }}>
          <label>Who{' '}
            <select className="c-input" style={{ width: 'auto' }} value={channel} onChange={e => setChannel(e.target.value as Channel)}>
              {(['all', 'b2c', 'console', 'mcp', 'job'] as Channel[]).map(c => <option key={c} value={c}>{CHANNEL[c]}</option>)}
            </select>
          </label>
          <label>Last{' '}
            <select className="c-input" style={{ width: 'auto' }} value={days} onChange={e => setDays(Number(e.target.value))}>
              {[1, 7, 30, 90].map(d => <option key={d} value={d}>{d === 1 ? '24 hours' : `${d} days`}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div style={{ ...MUTED, marginTop: 2, maxWidth: 860 }}>
        Every search on the website and in the console, including ones answered from our saved prices, which never reach a
        supplier. Use it to see what people look for, for which dates, and which hotels come back with no rooms. Recording
        started 1 Dec 2026. Times are Sydney time.
      </div>

      {err && <div className="c-error" style={{ marginTop: 12 }}>{err}</div>}
      {loading && !data && <div style={{ ...MUTED, marginTop: 16 }}>Loading…</div>}

      {data && (
        <>
          <Section title="Who is searching" note="All channels, whatever is picked above. Saved-price share counts list and hotel-page searches answered without asking a supplier.">
            {data.byChannel.length === 0 ? <Empty /> : (
              <div style={{ overflowX: 'auto' }}>
                <table className="c-table">
                  <thead><tr>
                    <th>Who</th><th style={NUM}>Searches</th><th style={NUM}>Card price reads</th><th style={NUM}>Answered from saved prices</th>
                    <th style={NUM}>No results</th><th style={NUM}>Price checks</th><th style={NUM}>Bookings</th><th style={NUM}>Average time</th><th style={NUM}>Slowest 5%</th>
                  </tr></thead>
                  <tbody>{data.byChannel.map(r => (
                    <tr key={r.channel}>
                      <td>{CHANNEL[r.channel] || r.channel}</td><td style={NUM}>{n(r.searches)}</td><td style={NUM}>{n(r.card_reads)}</td>
                      <td style={NUM}>{r.cache_hit_pct == null ? '—' : `${r.cache_hit_pct}%`}</td><td style={NUM}>{n(r.zero_results)}</td>
                      <td style={NUM}>{n(r.prebooks)}</td><td style={NUM}>{n(r.bookings)}</td><td style={NUM}>{ms(r.avg_ms)}</td><td style={NUM}>{ms(r.p95_ms)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Searches per day" note="List searches, hotel pages, text searches and month grids. Card price reads are left out.">
            {daily.length === 0 ? <Empty /> : (
              <div style={{ height: 220 }}>
                <ResponsiveContainer>
                  <BarChart data={daily}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="day" fontSize={12} /><YAxis fontSize={12} allowDecimals={false} /><Tooltip /><Legend />
                    {dailyChannels.map(c => <Bar key={c} dataKey={c} name={CHANNEL[c] || c} stackId="a" fill={COLORS[c] || '#999'} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24 }}>
            <Section title="Check-in months">
              {data.checkInMonths.length === 0 ? <Empty /> : (
                <div style={{ height: 200 }}><ResponsiveContainer>
                  <BarChart data={data.checkInMonths.map(r => ({ ...r, label: monthLabel(r.month) }))}>
                    <XAxis dataKey="label" fontSize={12} /><YAxis fontSize={12} allowDecimals={false} /><Tooltip />
                    <Bar dataKey="searches" name="Searches" fill="#2f6db5" />
                  </BarChart>
                </ResponsiveContainer></div>
              )}
            </Section>
            <Section title="Stay length">
              {data.stayLengths.length === 0 ? <Empty /> : (
                <div style={{ height: 200 }}><ResponsiveContainer>
                  <BarChart data={data.stayLengths.map(r => ({ ...r, label: `${r.nights} nt` }))}>
                    <XAxis dataKey="label" fontSize={12} /><YAxis fontSize={12} allowDecimals={false} /><Tooltip />
                    <Bar dataKey="searches" name="Searches" fill="#b5762f" />
                  </BarChart>
                </ResponsiveContainer></div>
              )}
            </Section>
            <Section title="How far ahead">
              {data.leadTime.length === 0 ? <Empty /> : (
                <div style={{ height: 200 }}><ResponsiveContainer>
                  <BarChart data={data.leadTime}>
                    <XAxis dataKey="bucket" fontSize={11} /><YAxis fontSize={12} allowDecimals={false} /><Tooltip />
                    <Bar dataKey="searches" name="Searches" fill="#6a4fb3" />
                  </BarChart>
                </ResponsiveContainer></div>
              )}
            </Section>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 24 }}>
            <Section title="Most searched hotels" note="Hotel pages opened, and how often the hotel appeared in a searched list.">
              {data.hotels.length === 0 ? <Empty /> : (
                <table className="c-table">
                  <thead><tr><th>Hotel</th><th style={NUM}>Hotel pages</th><th style={NUM}>In lists</th><th style={NUM}>Price checks</th><th /></tr></thead>
                  <tbody>{data.hotels.map(h => (
                    <tr key={h.hotel_id}><td>{hotelLabel(h)}</td><td style={NUM}>{n(h.page_views)}</td><td style={NUM}>{n(h.in_lists)}</td>
                      <td style={NUM}>{h.prebooks ? n(h.prebooks) : ''}</td><td>{linkToHistory(h)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </Section>
            <Section title="Hotels that came back with nothing" note="Searched, but the suppliers offered no rooms. Times = searches; dates = different check-in dates tried.">
              {data.zeroResultHotels.length === 0 ? <Empty /> : (
                <table className="c-table">
                  <thead><tr><th>Hotel</th><th style={NUM}>Times</th><th style={NUM}>Dates</th><th>Check-ins tried</th><th>Last</th></tr></thead>
                  <tbody>{data.zeroResultHotels.map(h => (
                    <tr key={h.hotel_id}><td>{hotelLabel(h)}</td><td style={NUM}>{n(h.searches)}</td><td style={NUM}>{n(h.dates)}</td>
                      <td>{h.first_check_in === h.last_check_in ? dayLabel(h.first_check_in) : `${dayLabel(h.first_check_in)} – ${dayLabel(h.last_check_in)}`}</td>
                      <td style={MUTED}>{when(h.last_seen)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </Section>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 24 }}>
            <Section title="Places searched" note="Destination sent with the search (website lists) or typed as a place.">
              {data.destinations.length === 0 ? <Empty /> : (
                <table className="c-table"><thead><tr><th>Place</th><th style={NUM}>Searches</th><th style={NUM}>People</th></tr></thead>
                  <tbody>{data.destinations.map(r => <tr key={r.label}><td>{r.label}</td><td style={NUM}>{n(r.searches)}</td><td style={NUM}>{n(r.people)}</td></tr>)}</tbody>
                </table>
              )}
            </Section>
            <Section title="Typed searches" note="Text typed into the console hotel search.">
              {data.textQueries.length === 0 ? <Empty /> : (
                <table className="c-table"><thead><tr><th>Text</th><th style={NUM}>Searches</th><th style={NUM}>Average results</th></tr></thead>
                  <tbody>{data.textQueries.map(r => <tr key={r.label}><td>{r.label}</td><td style={NUM}>{n(r.searches)}</td><td style={NUM}>{n(r.avg_results)}</td></tr>)}</tbody>
                </table>
              )}
            </Section>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 24 }}>
            <Section title="What kind of searches">
              {data.kinds.length === 0 ? <Empty /> : (
                <table className="c-table"><thead><tr><th>Kind</th><th style={NUM}>Count</th></tr></thead>
                  <tbody>{data.kinds.map(r => <tr key={r.kind}><td>{KIND[r.kind] || r.kind}</td><td style={NUM}>{n(r.n)}</td></tr>)}</tbody>
                </table>
              )}
              <div style={{ ...MUTED, marginTop: 8 }}>
                Hotel-page searches with an id: {n(data.outcomes.page_searches)}, later price-checked: {n(data.outcomes.prebooked)}, booked: {n(data.outcomes.booked)}.
              </div>
            </Section>
            <Section title="Slowest searches">
              {data.slowest.length === 0 ? <Empty /> : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="c-table">
                    <thead><tr><th>When</th><th>Who</th><th>Kind</th><th style={NUM}>Hotels</th><th>Check-in</th><th style={NUM}>Nights</th><th style={NUM}>Time</th><th>Saved</th></tr></thead>
                    <tbody>{data.slowest.map((r, i) => (
                      <tr key={i}><td style={MUTED}>{when(r.ts)}</td><td>{CHANNEL[r.channel] || r.channel}</td><td>{KIND[r.kind] || r.kind}</td>
                        <td style={NUM}>{n(r.hotel_count)}</td><td>{dayLabel(r.check_in)}</td><td style={NUM}>{n(r.nights)}</td>
                        <td style={NUM}>{ms(r.latency_ms)}</td><td>{r.cache_hit == null ? '' : r.cache_hit ? 'Yes' : 'No'}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </Section>
          </div>
        </>
      )}

      <div id="price-history">
        <Section title="Price history for a hotel"
          note="Cheapest price seen each day, 2 adults. Sell = what searches showed; net = RateHawk's price to us from stored responses; card = the saved price on collection cards. Built nightly.">
          <form onSubmit={e => { e.preventDefault(); void loadHistory(hotelId.trim()); }} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <label>Hotel id{' '}
              <input className="c-input" style={{ width: 160 }} value={hotelId} onChange={e => setHotelId(e.target.value)} placeholder="e.g. 60000145" inputMode="numeric" />
            </label>
            <button className="c-btn" type="submit">Show</button>
          </form>
          {histErr && <div className="c-error" style={{ marginTop: 8 }}>{histErr}</div>}
          {history && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{history.name || `Hotel ${history.hotelId}`}</div>
              {historySeries.rows.length === 0 ? <div style={{ ...MUTED, marginTop: 4 }}>No prices recorded for this hotel in the last 90 days.</div> : (
                <div style={{ height: 260, marginTop: 8 }}>
                  <ResponsiveContainer>
                    <LineChart data={historySeries.rows}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="day" fontSize={12} /><YAxis fontSize={12} /><Tooltip /><Legend />
                      {historySeries.keys.map((k, i) => (
                        <Line key={k} type="monotone" dataKey={k} dot={false} connectNulls
                          stroke={['#2f6db5', '#b5762f', '#6a4fb3', '#2f8f5b', '#a51919', '#555'][i % 6]} />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}
        </Section>
      </div>
      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 4px' }}>Hotel searches that failed</h2>
        <p style={{ ...MUTED, fontSize: 12.5, margin: '0 0 8px' }}>
          Console searches that found nothing, or where the same person searched again within a minute. Last {Math.max(days, 14)} days.
        </p>
        {failed == null ? <div style={MUTED}>Loading…</div> : failed.length === 0 ? <div style={MUTED}>None.</div> : (
          <table className="c-table" style={{ width: '100%', fontSize: 13 }}>
            <thead><tr><th>Searched for</th><th>Found nothing</th><th>Then searched</th><th>Who</th><th>Last</th></tr></thead>
            <tbody>
              {failed.map((f: any) => (
                <tr key={f.query}>
                  <td style={{ fontWeight: 500 }}>{f.query}</td>
                  <td>{f.found_nothing > 0 ? `${f.found_nothing} of ${f.times}` : '—'}</td>
                  <td>{f.then_searched || '—'}</td>
                  <td style={MUTED}>{(f.who || []).map((w: string) => w.split('@')[0]).join(', ')}</td>
                  <td style={MUTED}>{new Date(f.last_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
