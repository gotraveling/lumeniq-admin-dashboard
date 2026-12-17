'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Play, Plane, ListChecks, Filter, Network, Clock, GitCompareArrows, BadgePercent, ListOrdered, Eye,
  CircleCheck, CircleX, Info, Users, Briefcase,
} from 'lucide-react';
import { stageOf, CABIN_LABEL, api } from '../_shared';

// Flight search for staff: same engine and rules the website will use, with
// the net, markup and every rule that touched each fare. The customer view is
// the exact response a customer gets (toB2C on the engine), not a UI filter.

const money = (n?: number) => (typeof n === 'number' ? `$${n.toLocaleString('en-AU', { maximumFractionDigits: 0 })}` : '—');

function Itinerary({ o }: { o: any }) {
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      {(o.slices || []).map((s: any, si: number) => (
        <div key={si} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
          <span className="c-chip-label" style={{ width: 34 }}>{si === 0 ? 'Out' : 'Back'}</span>
          {s.segments.map((g: any, gi: number) => (
            <span key={gi} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              {gi > 0 && <span aria-hidden style={{ color: 'var(--c-fg-muted)' }}>›</span>}
              <span className="c-code">{g.marketingAirline?.code}{g.flightNumber}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{g.origin?.code}–{g.destination?.code}</span>
              {g.cabin && g.cabin !== o.cabin && <span className="c-pill c-pill-warn">{CABIN_LABEL[g.cabin] || g.cabin}</span>}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

const WHY_ICON: Record<string, any> = { ndc: GitCompareArrows, markup: BadgePercent, rank: ListOrdered, display: Eye, filter: Filter, source: Network, window: Clock };

export default function FlightSearchPage() {
  const [q, setQ] = useState({ origin: 'SYD', destination: 'HND', departDate: '2027-04-10', returnDate: '2027-04-24', cabin: 'business', tripType: 'RT', adults: 1, audience: 'b2c' });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'staff' | 'customer'>('staff');
  const [coverage, setCoverage] = useState<any[]>([]);

  useEffect(() => { api('/coverage').then((j) => setCoverage(j.data.routes || [])).catch(() => {}); }, []);
  const run = async (query = q) => {
    try { setBusy(true); setErr(null); const j = await api('/search', { method: 'POST', body: JSON.stringify(query) }); setRes(j.data); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const set = (k: string, v: any) => setQ({ ...q, [k]: v });
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  // One click per thing worth trying: each one shows a rule at work.
  const EXAMPLES: { label: string; q: Partial<typeof q> }[] = [
    { label: 'Japan: JL / QF / NH first', q: { origin: 'SYD', destination: 'HND', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'London first: NDC vs GDS', q: { origin: 'SYD', destination: 'LHR', cabin: 'first', departDate: '2027-07-07', returnDate: '2027-07-21' } },
    { label: 'Buenos Aires: LATAM +$495', q: { origin: 'SYD', destination: 'BUE', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'Rome: long connections removed', q: { origin: 'MEL', destination: 'FCO', cabin: 'business', departDate: '2027-05-12', returnDate: '2027-05-26' } },
    { label: 'Inside 48 hours: blocked', q: { origin: 'SYD', destination: 'SIN', cabin: 'business', departDate: day(1), returnDate: day(8) } },
  ];
  const routes = [...new Set(coverage.map((r) => `${r.origin}–${r.destination}`))].sort();
  const offers = res ? (view === 'staff' ? res.offers : res.b2cOffers) : [];

  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Flight search</h1>
          <p className="c-page-sub" style={{ maxWidth: '78ch' }}>
            Search as staff to see the net, markup and the rules behind every fare, then switch to what the customer sees.
            To change what happens here, edit <Link href="/console/flights" style={{ color: 'var(--c-accent)' }}>Flight rules</Link>.
          </p>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: 'var(--c-fg-soft)', marginBottom: 12 }}>
        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>Prices are Google Flights samples, not our Amadeus or consolidator fares. They are here so you can see what each rule does.</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <span className="c-chip-label">Try an example:</span>
        {EXAMPLES.map((e) => (
          <button key={e.label} className="c-btn" disabled={busy} onClick={() => { const next = { ...q, tripType: 'RT', adults: 1, ...e.q }; setQ(next); run(next); }}>{e.label}</button>
        ))}
      </div>

      <div className="c-card" style={{ padding: 16, marginBottom: 16 }}>
        <form onSubmit={(e) => { e.preventDefault(); run(); }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(118px, 1fr))', gap: 10, alignItems: 'end' }}>
            <div><label className="c-label" htmlFor="t-from">From</label><input id="t-from" className="c-input" style={{ fontFamily: 'var(--c-mono)' }} value={q.origin} maxLength={3} onChange={(e) => set('origin', e.target.value.toUpperCase())} /></div>
            <div><label className="c-label" htmlFor="t-to">To</label><input id="t-to" className="c-input" style={{ fontFamily: 'var(--c-mono)' }} value={q.destination} maxLength={3} onChange={(e) => set('destination', e.target.value.toUpperCase())} /></div>
            <div><label className="c-label" htmlFor="t-dep">Depart</label><input id="t-dep" className="c-input" type="date" value={q.departDate} onChange={(e) => set('departDate', e.target.value)} /></div>
            <div><label className="c-label" htmlFor="t-ret">Return</label><input id="t-ret" className="c-input" type="date" value={q.returnDate} disabled={q.tripType !== 'RT'} onChange={(e) => set('returnDate', e.target.value)} /></div>
            <div><label className="c-label" htmlFor="t-cab">Cabin</label>
              <select id="t-cab" className="c-select" value={q.cabin} onChange={(e) => set('cabin', e.target.value)}>
                {['economy', 'premium_economy', 'business', 'first'].map((c) => <option key={c} value={c}>{CABIN_LABEL[c]}</option>)}
              </select></div>
            <div><label className="c-label" htmlFor="t-trip">Trip</label>
              <select id="t-trip" className="c-select" value={q.tripType} onChange={(e) => set('tripType', e.target.value)}><option value="RT">Return</option><option value="OW">One way</option></select></div>
            <div><label className="c-label" htmlFor="t-ad">Adults</label><input id="t-ad" className="c-input" type="number" min={1} max={9} value={q.adults} onChange={(e) => set('adults', Number(e.target.value))} /></div>
            <div><label className="c-label" htmlFor="t-as">Search as</label>
              <select id="t-as" className="c-select" value={q.audience} onChange={(e) => set('audience', e.target.value)}><option value="b2c">Website</option><option value="cug">Consultant</option></select></div>
            <button type="submit" className="c-btn c-btn-primary" disabled={busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
              <Play size={14} /> {busy ? 'Searching…' : 'Search'}
            </button>
          </div>
        </form>
        <div className="c-field-help" style={{ marginTop: 10 }}>
          <strong style={{ fontWeight: 600 }}>Routes with sample data:</strong> {routes.length ? routes.join(', ') : 'loading…'}
        </div>
      </div>

      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {res && (
        <>
          <div className="c-card" style={{ marginBottom: 16 }}>
            <div className="c-card-head" style={{ flexWrap: 'wrap', gap: 12, justifyContent: 'flex-start' }}>
              <span className="c-pill c-pill-muted"><Plane size={12} /> {res.simulated ? 'Simulation (Google Flights data)' : res.supplier}</span>
              <span className="c-pill c-pill-muted">{res.searches.length} {res.searches.length === 1 ? 'search' : 'searches'} run</span>
              <span className="c-pill c-pill-success"><CircleCheck size={12} /> {res.offers.length} fares shown</span>
              <span className={`c-pill ${res.removed.length ? 'c-pill-danger' : 'c-pill-muted'}`}><CircleX size={12} /> {res.removed.length} removed</span>
              <span className="c-chip-label">Searches today: {res.lookToBook.searches} · limits Amadeus {res.lookToBook.limits.amadeus}, HitchHiker {res.lookToBook.limits.hitchhiker}</span>
            </div>
            {res.warnings?.length > 0 && <div className="c-error" style={{ margin: '12px 16px 0' }}>{res.warnings.join(' ')}</div>}
            <div style={{ padding: '12px 16px 14px' }}>
              <h3 style={{ fontSize: 13, margin: '0 0 8px', fontWeight: 650 }}>Rules that fired</h3>
              {res.trace.length === 0 ? <div className="c-field-help">None.</div> : (
                <ul className="c-why" style={{ fontSize: 13 }}>
                  {res.trace.map((t: any, i: number) => {
                    const st = stageOf(t.stage); const I = st?.icon || ListChecks;
                    return <li key={i}><I size={14} aria-hidden /><span><strong style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{st?.label}</strong> · {t.rule}: {t.effect}</span></li>;
                  })}
                </ul>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 12, flexWrap: 'wrap' }}>
            <div className="c-seg" role="tablist" aria-label="Result view">
              <button role="tab" aria-pressed={view === 'staff'} aria-selected={view === 'staff'} onClick={() => setView('staff')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Briefcase size={14} /> Staff view</button>
              <button role="tab" aria-pressed={view === 'customer'} aria-selected={view === 'customer'} onClick={() => setView('customer')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Users size={14} /> What the customer sees</button>
            </div>
            {view === 'customer' && <span className="c-field-help">No net, markup, channel or fare type is sent to customers.</span>}
          </div>

          <div className="c-card" style={{ marginBottom: 16, overflowX: 'auto' }}>
            {offers.length === 0 ? (
              <div style={{ padding: '16px', fontSize: 13, color: 'var(--c-fg-soft)' }}>No fares left after the rules. See what was removed below.</div>
            ) : (
              <table className="c-table">
                <thead>
                  <tr>
                    <th className="num" style={{ width: 36 }}>#</th>
                    <th>Airline</th>
                    <th>Flights</th>
                    <th>Cabin</th>
                    {view === 'staff' && <><th>Channel</th><th>Fare</th><th className="num">Net</th><th className="num">Markup</th></>}
                    <th className="num">Price</th>
                    {view === 'staff' && <th style={{ minWidth: 220 }}>Why it's here</th>}
                  </tr>
                </thead>
                <tbody>
                  {offers.map((o: any, i: number) => {
                    const fb = o.slices?.[0]?.segments?.[0]?.fareBasis;
                    return (
                      <tr key={o.id}>
                        <td className="num" style={{ color: 'var(--c-fg-soft)' }}>{i + 1}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <span className="c-code">{o.validatingCarrier?.code}</span>
                            <span style={{ fontSize: 13 }}>{o.validatingCarrier?.name}</span>
                          </div>
                        </td>
                        <td><Itinerary o={o} /></td>
                        <td>
                          <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                            <span className="c-pill c-pill-muted">{CABIN_LABEL[o.cabin] || o.cabin}</span>
                            {o.mixedCabin && <span className="c-pill c-pill-warn">Mixed cabin</span>}
                          </div>
                        </td>
                        {view === 'staff' && <>
                          <td><span className={`c-pill ${o.channel === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{o.channel === 'EDIFACT' ? 'GDS (EDIFACT)' : o.channel}</span></td>
                          <td>
                            <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                              <span className={`c-pill ${o.fareType === 'published' ? 'c-pill-muted' : 'c-pill-success'}`} style={{ textTransform: 'capitalize' }}>{o.fareType}</span>
                              {fb && <span className="c-code" title="Fare basis">{fb}</span>}
                            </div>
                          </td>
                          <td className="num">{money(o.pricing?.net)}</td>
                          <td className="num">+{money(o.pricing?.markup)}</td>
                        </>}
                        <td className="num">
                          <strong style={{ fontSize: 14 }}>{money(o.price?.total?.amount)}</strong>
                          {q.adults > 1 && <div className="c-field-help">{money(o.price?.perPassenger?.amount)} per adult</div>}
                        </td>
                        {view === 'staff' && (
                          <td>
                            <ul className="c-why">
                              {(o.appliedRules || []).map((r: any, k: number) => {
                                const I = WHY_ICON[r.type] || CircleCheck;
                                return <li key={k}><I size={13} aria-hidden /><span>{r.effect}</span></li>;
                              })}
                            </ul>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {view === 'staff' && res.removed.length > 0 && (
            <section className="c-card" aria-labelledby="removed-title">
              <div className="c-card-head" style={{ justifyContent: 'flex-start', gap: 8 }}>
                <CircleX size={15} style={{ color: 'var(--c-danger)' }} aria-hidden />
                <h3 id="removed-title" className="c-card-title" style={{ fontSize: 13.5 }}>Removed by rules ({res.removed.length})</h3>
              </div>
              <table className="c-table">
                <thead><tr><th>Airline</th><th>Channel</th><th>Rule</th><th>Why</th></tr></thead>
                <tbody>{res.removed.map((r: any, i: number) => (
                  <tr key={i}>
                    <td><span className="c-code">{r.carrier}</span></td>
                    <td><span className={`c-pill ${r.channel === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{r.channel === 'EDIFACT' ? 'GDS (EDIFACT)' : r.channel}</span></td>
                    <td style={{ fontWeight: 500 }}>{r.rule}</td>
                    <td className="c-field-help" style={{ fontSize: 12.5 }}>{r.why}</td>
                  </tr>
                ))}</tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}

