'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Play, Plane, ListChecks, Filter, Network, Clock, GitCompareArrows, BadgePercent, ListOrdered, Eye,
  CircleCheck, CircleX, Info, Users, Briefcase, Moon, ArrowRightLeft, FlaskConical, Search, Shuffle, Timer, TrendingDown, UserRound, Luggage, Layers, Coins,
} from 'lucide-react';
import { stageOf, CABIN_LABEL, api, Drawer } from '../_shared';
import { parseShortcut, describeShortcut } from './_shortcut';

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
  const [q, setQ] = useState<{ origin: string; destination: string; departDate: string; returnDate: string; cabin: string; tripType: string; adults: number; audience: string; flexDays?: number }>({ origin: 'SYD', destination: 'HND', departDate: '2027-04-10', returnDate: '2027-04-24', cabin: 'business', tripType: 'RT', adults: 1, audience: 'b2c' });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'staff' | 'customer'>('staff');
  const [coverage, setCoverage] = useState<any[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => { api('/coverage').then((j) => setCoverage(j.data.routes || [])).catch(() => {}); }, []);
  const [ages, setAges] = useState('');
  const run = async (query = q, agesText = ages) => {
    const adultAges = agesText.split(/[\s,]+/).map(Number).filter((n) => n >= 12 && n <= 120);
    try { setBusy(true); setErr(null); const j = await api('/search', { method: 'POST', body: JSON.stringify({ ...query, adultAges }) }); setRes(j.data); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const set = (k: string, v: any) => setQ({ ...q, [k]: v });
  // Quick search: one line, as consultants type it into HitchHiker.
  const [quick, setQuick] = useState('');
  const parsed = quick.trim() ? parseShortcut(quick) : null;
  const runQuick = () => {
    if (!parsed) return;
    const next = { ...q, flexDays: undefined, adults: 1, ...parsed, returnDate: parsed.returnDate || q.returnDate } as typeof q;
    setQ(next);
    run(next);
  };
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  // One click per thing worth trying: each one shows a rule at work.
  const EXAMPLES: { label: string; q: Partial<typeof q>; ages?: string }[] = [
    { label: 'Japan: JL / QF / NH first', q: { origin: 'SYD', destination: 'HND', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'London first: NDC vs GDS', q: { origin: 'SYD', destination: 'LHR', cabin: 'first', departDate: '2027-07-07', returnDate: '2027-07-21' } },
    { label: 'Buenos Aires: LATAM +$495', q: { origin: 'SYD', destination: 'BUE', cabin: 'business', departDate: '2027-04-10', returnDate: '2027-04-24' } },
    { label: 'Rome: long connections removed', q: { origin: 'MEL', destination: 'FCO', cabin: 'business', departDate: '2027-05-12', returnDate: '2027-05-26' } },
    { label: 'Europe drill-down: standard vs hubs', q: { origin: 'SYD', destination: 'CDG', cabin: 'business', departDate: '2027-04-14', returnDate: '2027-05-01' } },
    { label: 'Athens: query options (QR/EK/SQ, 1 stop)', q: { origin: 'SYD', destination: 'ATH', cabin: 'business', departDate: '2027-05-20', returnDate: '2027-06-08' } },
    { label: 'Paris, two seniors: Qatar senior fare', q: { origin: 'SYD', destination: 'CDG', cabin: 'business', departDate: '2027-04-14', returnDate: '2027-05-01', adults: 2 }, ages: '62, 58' },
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
          <button key={e.label} className="c-btn" disabled={busy} onClick={() => { const next = { ...q, tripType: 'RT', adults: 1, ...e.q }; const a = e.ages || ''; setQ(next); setAges(a); run(next, a); }}>{e.label}</button>
        ))}
      </div>

      <div className="c-card" style={{ padding: 16, marginBottom: 16 }}>
        <form onSubmit={(e) => { e.preventDefault(); runQuick(); }} style={{ marginBottom: 14 }}>
          <label className="c-label" htmlFor="t-quick">Quick search</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input id="t-quick" className="c-input" autoFocus autoComplete="off" spellCheck={false} aria-describedby="t-quick-help"
              style={{ fontFamily: 'var(--c-mono)', fontSize: 15, maxWidth: 360, textTransform: 'uppercase' }}
              placeholder="sydlon1103/2503 j" value={quick} onChange={(e) => setQuick(e.target.value)} />
            <button type="submit" className="c-btn c-btn-primary" disabled={!parsed || busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Play size={14} /> Search</button>
          </div>
          <div id="t-quick-help" className="c-field-help" style={{ marginTop: 6, minHeight: 18 }} aria-live="polite">
            {parsed ? <strong style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{describeShortcut(parsed, CABIN_LABEL)}</strong>
              : quick.trim() ? <span style={{ color: 'var(--c-danger)' }}>Not a shortcut yet: from, to and a date, like sydlon1103</span>
              : <>Route and date, then any of: <span className="c-code">/2503</span> return date · <span className="c-code">10n</span> nights · <span className="c-code">ow</span> one way · <span className="c-code">y w j f</span> cabin · <span className="c-code">2a</span> adults · <span className="c-code">+3</span> flexible days. Enter to search.</>}
          </div>
        </form>
        <div className="c-label" style={{ marginBottom: 6 }}>Or fill in</div>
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
            <div><label className="c-label" htmlFor="t-ages">Adult ages</label><input id="t-ages" className="c-input" placeholder="Optional, e.g. 62, 58" value={ages} onChange={(e) => setAges(e.target.value)} /></div>
            <div><label className="c-label" htmlFor="t-as">Search as</label>
              <select id="t-as" className="c-select" value={q.audience} onChange={(e) => set('audience', e.target.value)}><option value="b2c">Website</option><option value="cug">Consultant</option></select></div>
            <button type="submit" className="c-btn c-btn-primary" disabled={busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
              <Play size={14} /> {busy ? 'Searching…' : 'Search'}
            </button>
          </div>
        </form>
        <div className="c-field-help" style={{ marginTop: 6 }}>
          <strong style={{ fontWeight: 600 }}>Routes with sample data:</strong> {routes.length ? routes.join(', ') : 'loading…'}
        </div>
      </div>

      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {res && (
        <>
          <div className="c-card" style={{ marginBottom: 16 }}>
            <div className="c-card-head" style={{ flexWrap: 'wrap', gap: 12, justifyContent: 'flex-start' }}>
              <span className="c-pill c-pill-muted"><Plane size={12} /> {res.simulated ? 'Simulation (Google Flights data)' : res.supplier}</span>
              <span className={`c-pill ${res.queryRule ? 'c-pill-accent' : 'c-pill-muted'}`} title="The query rule that chose the searches">
                <ListChecks size={12} /> {res.queryRule ? <>Rule: {res.queryRule.name}</> : 'No query rule matched: standard search'}
              </span>
              <span className="c-pill c-pill-muted">{res.searches.length} {res.searches.length === 1 ? 'search' : 'searches'} run</span>
              <span className="c-pill c-pill-success"><CircleCheck size={12} /> {res.offers.length} fares shown</span>
              <span className={`c-pill ${res.removed.length ? 'c-pill-danger' : 'c-pill-muted'}`}><CircleX size={12} /> {res.removed.length} removed</span>
              <span className="c-chip-label">Searches today: {res.lookToBook.searches} · limits Amadeus {res.lookToBook.limits.amadeus}, HitchHiker {res.lookToBook.limits.hitchhiker}</span>
            </div>
            {res.warnings?.length > 0 && <div className="c-error" style={{ margin: '12px 16px 0' }}>{res.warnings.join(' ')}</div>}
            <div style={{ padding: '12px 16px 14px' }}>
              <h3 style={{ fontSize: 13, margin: '0 0 8px', fontWeight: 650 }}>Rules that fired</h3>
              {res.trace.filter((t: any) => t.stage !== 'merge').length === 0 ? <div className="c-field-help">None.</div> : (
                <ul className="c-why" style={{ fontSize: 13 }}>
                  {res.trace.filter((t: any) => t.stage !== 'merge').map((t: any, i: number) => {
                    const st = stageOf(t.stage); const I = st?.icon || ListChecks;
                    return <li key={i}><I size={14} aria-hidden /><span><strong style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{st?.label}</strong> · {t.rule}: {t.effect}</span></li>;
                  })}
                </ul>
              )}
            </div>
          </div>

          {view === 'staff' && <SearchesCard res={res} />}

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
                    {view === 'staff' && <th style={{ minWidth: 220 }}>Why it’s here</th>}
                  </tr>
                </thead>
                <tbody>
                  {offers.map((o: any, i: number) => {
                    const fb = o.slices?.[0]?.segments?.[0]?.fareBasis;
                    return (
                      <tr key={o.id} onClick={() => setOpenId(o.id)} style={{ cursor: 'pointer' }}
                        tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(o.id); }}
                        aria-label={`Open fare ${i + 1}: ${o.validatingCarrier?.name || ''} ${money(o.price?.total?.amount)}`}>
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
                          <td><span className={`c-pill ${o.channel === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{o.channel === 'EDIFACT' ? 'GDS' : o.channel}</span></td>
                          <td>
                            <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                              <span className={`c-pill ${o.fareType === 'published' ? 'c-pill-muted' : o.fareType === 'two one-ways' ? 'c-pill-warn' : 'c-pill-success'}`} style={{ textTransform: 'capitalize' }}>{o.fareType}</span>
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
                              {o.foundBy?.length > 0 && (
                                <li><Search size={13} aria-hidden /><span>Found by {o.foundBy.join(', ')}{o.drillDownOnly && <> <span className="c-pill c-pill-accent">Drill-down only</span></>}</span></li>
                              )}
                              {o.pairNote && <li><Shuffle size={13} aria-hidden /><span>{o.pairNote}</span></li>}
                              {o.seniorNote && <li><UserRound size={13} aria-hidden /><span>{o.seniorNote}</span></li>}
                              {o.conditions && <li><Luggage size={13} aria-hidden /><span>{o.fareFamily?.name ? `${o.fareFamily.name}: ` : ''}{o.conditions.bagsLabel || 'bags unknown'}, {o.conditions.refundable ? 'refundable' : 'non-refundable'}</span></li>}
                              {o.offeredBy?.length > 1 && <li><Network size={13} aria-hidden /><span>Also offered by {o.offeredBy.filter((v: any) => !(v.source === o.sourceLabel && v.carrier === o.validatingCarrier?.code)).map((v: any) => `${v.source}${v.carrier !== o.validatingCarrier?.code ? ` as ${v.carrier}` : ''}`).join(', ')}</span></li>}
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

          {openId && (() => {
            const o = offers.find((x: any) => x.id === openId);
            return o ? <FareDetail rule={res?.queryRule?.name} o={o} staff={view === 'staff'} adults={q.adults} onClose={() => setOpenId(null)} /> : null;
          })()}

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
                    <td><span className={`c-pill ${r.channel === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{r.channel === 'EDIFACT' ? 'GDS' : r.channel}</span></td>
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


const hm = (iso?: string) => (iso ? iso.slice(11, 16) : '');
const dmy = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const dur = (m?: number) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '');

function FareDetail({ o, staff, adults, onClose, rule }: { o: any; staff: boolean; adults: number; onClose: () => void; rule?: string }) {
  const route = `${o.slices?.[0]?.origin?.code}–${o.slices?.[0]?.destination?.code}`;
  return (
    <Drawer
      width={720}
      icon={<Plane size={16} />}
      title={<>{o.validatingCarrier?.name || o.validatingCarrier?.code} · {route}</>}
      subtitle={staff ? 'Staff view: net, markup and every rule that touched this fare.' : 'What the customer sees for this fare.'}
      onClose={onClose}
      actions={<strong style={{ fontSize: 17, fontVariantNumeric: 'tabular-nums' }}>{money(o.price?.total?.amount)}</strong>}
    >
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>
        <span className="c-pill c-pill-muted">{CABIN_LABEL[o.cabin] || o.cabin}</span>
        {o.mixedCabin && <span className="c-pill c-pill-warn">Mixed cabin</span>}
        <span className="c-pill c-pill-muted">{o.stops === 0 ? 'Non-stop' : `${o.stops} stop${o.stops > 1 ? 's' : ''} each way`}</span>
        {o.fareFamily?.name && <span className="c-pill c-pill-muted">{o.fareFamily.name}</span>}
        {staff && <span className={`c-pill ${o.channel === 'NDC' || o.channel === 'WEB' ? 'c-pill-accent' : 'c-pill-muted'}`}>{o.channel === 'EDIFACT' ? 'GDS' : o.channel}</span>}
        {staff && o.fareType && <span className={`c-pill ${o.fareType === 'published' ? 'c-pill-muted' : 'c-pill-success'}`} style={{ textTransform: 'capitalize' }}>{o.fareType}</span>}
      </div>

      {staff && (o.foundBy?.length > 0 || o.sourceLabel) && (
        <section style={{ marginBottom: 22 }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: '0 0 8px' }}>Where it came from</h3>
          <ul className="c-why" style={{ fontSize: 13, gap: 6 }}>
            {o.sourceLabel && <li><Network size={14} aria-hidden /><span>Source: <strong style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{o.sourceLabel}</strong>{o.profile ? <> (profile <span className="c-code">{o.profile}</span>)</> : null}</span></li>}
            {rule && <li><ListChecks size={14} aria-hidden /><span>Rule: {rule}</span></li>}
            {o.foundBy?.length > 0 && <li><Search size={14} aria-hidden /><span>Found by: {o.foundBy.join(', ')}{o.drillDownOnly ? ' (the standard search alone did not return it)' : ''}</span></li>}
            {o.pairNote && <li><Shuffle size={14} aria-hidden /><span>Two one-way tickets: {o.pairNote}</span></li>}
            {o.seniorNote && <li><UserRound size={14} aria-hidden /><span>Senior pricing: {o.seniorNote}</span></li>}
            {o.codeshare && <li><Plane size={14} aria-hidden /><span>Codeshare: {o.slices.flatMap((sl: any) => sl.segments).filter((g: any) => g.operatingAirline).slice(0, 2).map((g: any) => `${g.marketingAirline.code}${g.flightNumber} is ${g.operatingAirline.code}${g.operatingFlightNumber || ''}`).join(', ')}</span></li>}
            {o.originalPrice && <li><Coins size={14} aria-hidden /><span>Priced in {o.originalPrice.currency} {o.originalPrice.amount.toLocaleString('en-AU')}, converted at {o.originalPrice.rate}</span></li>}
            {o.offeredBy?.length > 1 && o.offeredBy.map((v: any, k: number) => (
              <li key={k}><Network size={14} aria-hidden /><span>{v.source}{v.carrier ? ` as ${v.carrier}` : ''}: {money(v.price)}{v.cost && v.cost !== v.price ? ` (cost to us ${money(v.cost)})` : ''}</span></li>
            ))}
          </ul>
        </section>
      )}

      {o.conditions && (
        <section style={{ marginBottom: 22 }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: '0 0 8px' }}>Fare conditions{o.fareFamily?.name ? ` · ${o.fareFamily.name}` : ''}</h3>
          <ul className="c-why" style={{ fontSize: 13, gap: 6 }}>
            <li><Luggage size={14} aria-hidden /><span>{o.conditions.bagsLabel || 'Bags not stated'}</span></li>
            <li><CircleCheck size={14} aria-hidden /><span>{o.conditions.refundable ? 'Refundable' : 'Non-refundable'} · {o.conditions.changeable ? (o.conditions.changeFee ? `changes ${money(o.conditions.changeFee.amount)}` : 'free changes') : 'no changes'}</span></li>
            {o.conditions.includes?.length > 0 && <li><Info size={14} aria-hidden /><span>Includes {o.conditions.includes.join(' and ')}</span></li>}
            {staff && o.ticketingDeadline && <li><Clock size={14} aria-hidden /><span>Ticket by {dmy(o.ticketingDeadline)} (GDS fare, not held)</span></li>}
            {staff && !o.ticketingDeadline && o.expiresAt && o.channel === 'NDC' && <li><Clock size={14} aria-hidden /><span>NDC offer, held until it expires</span></li>}
          </ul>
          {o.fareOptions?.length > 0 && (
            <table className="c-table" style={{ marginTop: 10, border: '1px solid var(--c-line-soft)', borderRadius: 8 }}>
              <thead><tr><th>Other fares on these flights</th><th>Bags</th><th>Refund</th><th className="num">Price</th></tr></thead>
              <tbody>
                {o.fareOptions.map((f: any) => (
                  <tr key={f.id}>
                    <td>{f.brand || 'Fare'}{staff && f.channel ? <span className="c-field-help"> · {f.channel === 'EDIFACT' ? 'GDS' : f.channel}</span> : null}</td>
                    <td>{f.conditions?.bagsLabel || '–'}</td>
                    <td>{f.conditions ? (f.conditions.refundable ? 'Yes' : 'No') : '–'}</td>
                    <td className="num">{money(f.sell)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {staff && o.pricing && (
        <section style={{ marginBottom: 22 }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: '0 0 8px' }}>Price</h3>
          <table className="c-table" style={{ border: '1px solid var(--c-line-soft)', borderRadius: 8 }}>
            <tbody>
              <tr><td>Fare</td><td className="num">{money(o.price?.base?.amount)}</td></tr>
              <tr><td>Taxes</td><td className="num">{money(o.price?.taxes?.amount)}</td></tr>
              <tr><td style={{ fontWeight: 600 }}>Net (what we pay)</td><td className="num" style={{ fontWeight: 600 }}>{money(o.pricing.net)}</td></tr>
              {o.commission && <tr><td>Commission back ({o.commission.pct}% of fare)</td><td className="num">−{money(o.commission.amount)}</td></tr>}
              {o.commission && <tr><td>Cost to us</td><td className="num">{money(o.agencyCost)}</td></tr>}
              <tr><td>Markup</td><td className="num">+{money(o.pricing.markup)}</td></tr>
              <tr><td style={{ fontWeight: 700 }}>Customer pays{adults > 1 ? ` (${adults} adults)` : ''}</td><td className="num" style={{ fontWeight: 700 }}>{money(o.price?.total?.amount)}</td></tr>
              {adults > 1 && <tr><td>Per adult</td><td className="num">{money(o.price?.perPassenger?.amount)}</td></tr>}
            </tbody>
          </table>
        </section>
      )}
      {!staff && (
        <section style={{ marginBottom: 22 }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: '0 0 8px' }}>Price</h3>
          <div style={{ fontSize: 14 }}><strong>{money(o.price?.total?.amount)}</strong>{adults > 1 && <span className="c-field-help"> · {money(o.price?.perPassenger?.amount)} per adult</span>}</div>
        </section>
      )}

      {(o.slices || []).map((s: any, si: number) => (
        <section key={si} style={{ marginBottom: 22 }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: '0 0 8px', display: 'flex', gap: 8, alignItems: 'baseline' }}>
            {si === 0 ? 'Outbound' : 'Return'} <span className="c-field-help">{dmy(s.segments?.[0]?.departAt)}{s.durationMinutes ? ` · ${dur(s.durationMinutes)}` : ''}</span>
          </h3>
          <div style={{ border: '1px solid var(--c-line-soft)', borderRadius: 8 }}>
            {s.segments.map((g: any, gi: number) => {
              const lay = s.layovers?.[gi];
              return (
                <div key={gi}>
                  <div style={{ padding: '10px 14px', display: 'grid', gridTemplateColumns: '92px 1fr auto', gap: 12, alignItems: 'start' }}>
                    <div style={{ fontVariantNumeric: 'tabular-nums' }}>
                      <div style={{ fontWeight: 600 }}>{hm(g.departAt)} – {hm(g.arriveAt)}</div>
                      <div className="c-field-help">{dur(g.durationMinutes)}</div>
                    </div>
                    <div>
                      <div style={{ fontWeight: 600 }}>{g.origin?.code} → {g.destination?.code}</div>
                      <div className="c-field-help">
                        {g.marketingAirline?.name} {g.marketingAirline?.code}{g.flightNumber}
                        {g.operatingAirline ? ` · operated by ${g.operatingAirline.name || g.operatingAirline.code}` : ''}
                        {g.aircraftName ? ` · ${g.aircraftName}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
                      <span className={`c-pill ${g.cabin !== o.cabin ? 'c-pill-warn' : 'c-pill-muted'}`}>{CABIN_LABEL[g.cabin] || g.cabin}</span>
                      {staff && (g.bookingClass || g.fareBasis) && (
                        <span style={{ display: 'flex', gap: 4 }}>
                          {g.bookingClass && <span className="c-code" title="Booking class">{g.bookingClass}</span>}
                          {g.fareBasis && <span className="c-code" title="Fare basis">{g.fareBasis}</span>}
                        </span>
                      )}
                    </div>
                  </div>
                  {lay && (
                    <div style={{ padding: '7px 14px', background: 'var(--c-bg-soft)', borderTop: '1px solid var(--c-line-soft)', borderBottom: '1px solid var(--c-line-soft)',
                      fontSize: 12.5, color: 'var(--c-fg-soft)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span>Connect in <strong style={{ color: 'var(--c-fg)' }}>{lay.airport}</strong> · {dur(lay.minutes)}</span>
                      {lay.overnight && <span className="c-pill c-pill-warn"><Moon size={11} /> Overnight</span>}
                      {lay.airportChange && <span className="c-pill c-pill-danger"><ArrowRightLeft size={11} /> Airport change</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {staff && (
        <section style={{ marginBottom: 22 }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: '0 0 8px' }}>Rules applied</h3>
          {(o.appliedRules || []).length === 0 ? <div className="c-field-help">No rule changed this fare.</div> : (
            <ul className="c-why" style={{ fontSize: 13, gap: 6 }}>
              {o.appliedRules.map((r: any, k: number) => {
                const st = stageOf(r.type); const I = st?.icon || CircleCheck;
                return (
                  <li key={k}><I size={14} aria-hidden />
                    <span><strong style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{r.rule}</strong>{st ? <span> · {st.label}</span> : null}<br />{r.effect}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {staff && o.simulated && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: 'var(--c-fg-soft)' }}>
          <FlaskConical size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Simulation: flights, times and price come from Google Flights. Filled in by the simulator: {(o.synthesisedFields || []).join(', ')}.</span>
        </div>
      )}
    </Drawer>
  );
}

const KIND_LABEL: Record<string, string> = { senior: 'Senior fare', standard: 'Standard', drill: 'Drill-down', expand: 'Extra search', 'pair-out': 'One-way out', 'pair-back': 'One-way back' };

/** Every search sent, per source, and what the drill-down found beyond the standard one. */
function SearchesCard({ res }: { res: any }) {
  const c = res.comparison;
  return (
    <section className="c-card" style={{ marginBottom: 16 }} aria-labelledby="searches-title">
      <div className="c-card-head" style={{ justifyContent: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
        <Search size={15} aria-hidden />
        <h3 id="searches-title" style={{ fontSize: 13.5, fontWeight: 650, margin: 0 }}>Searches sent</h3>
        <span className="c-field-help">{res.searches.length} searches, {res.searches.reduce((n: number, s: any) => n + (s.sources || []).filter((x: any) => x.status !== 'skipped').length, 0)} calls · {(res.ms / 1000).toFixed(1)}s total</span>
      </div>
      {res.merging?.lines?.length > 0 && (
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--c-line-soft)' }}>
          <div className="c-label" style={{ marginBottom: 4 }}>Merging: {res.merging.faresIn} fares in, {res.merging.faresOut} distinct</div>
          <ul className="c-why" style={{ fontSize: 12.5 }}>
            {res.merging.lines.map((l: string) => <li key={l}><Layers size={13} aria-hidden /><span>{l}</span></li>)}
          </ul>
        </div>
      )}
      {c && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, padding: '14px 16px', borderBottom: '1px solid var(--c-line-soft)' }}>
          <Stat label="Standard search alone" value={`${c.standard.fares} fares`} sub={`${c.standard.airlines.join(', ') || 'none'}${c.standard.cheapest ? ` · from ${money(c.standard.cheapest)}` : ''}`} />
          <Stat label="With drill-down" value={`${c.drillDown.fares} fares`} sub={`${c.drillDown.airlines.join(', ') || 'none'}${c.drillDown.cheapest ? ` · from ${money(c.drillDown.cheapest)}` : ''}`} />
          <Stat label="Found only by drill-down" value={String(c.onlyFoundByDrillDown)} sub={`${c.cheaperThanStandard} cheaper than the standard best`} accent />
          <Stat label="Saving on the best fare" value={c.saving ? money(c.saving) : '$0'} sub={c.saving ? 'drill-down beat the standard best' : 'standard already had the cheapest'} icon={<TrendingDown size={13} aria-hidden />} />
        </div>
      )}
      <table className="c-table">
        <thead><tr><th>Search</th><th>Type</th><th>Sent to</th><th className="num">Fares</th><th>Added to the results</th></tr></thead>
        <tbody>
          {res.searches.map((s: any, i: number) => (
            <tr key={i}>
              <td>
                <div style={{ fontWeight: 500 }}>{s.reason}</div>
                {s.options && <div className="c-field-help">{s.options}</div>}
                {s.kept?.maxElapsedMinutes && <div className="c-field-help">MCRE max elapsed {s.kept.maxElapsedMinutes}: kept, not used yet</div>}
              </td>
              <td><span className={`c-pill ${s.kind === 'standard' ? 'c-pill-muted' : 'c-pill-accent'}`}>{KIND_LABEL[s.kind] || s.kind}</span></td>
              <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                {(s.sources || []).map((x: any) => (
                  <div key={x.profile || x.source} style={{ marginBottom: 2 }}>
                    <span className="c-code" title={x.source}>{x.profile || x.source}</span>{' '}
                    {x.status === 'ok' && <span>{x.offers}{x.priceGuide ? ' (price guide)' : ''} <span className="c-field-help">· {(x.ms / 1000).toFixed(1)}s</span></span>}
                    {x.status === 'skipped' && <span className="c-field-help">skipped: {x.note}</span>}
                    {x.status === 'not connected' && <span className="c-pill c-pill-muted">Not connected</span>}
                    {(x.status === 'timeout' || x.status === 'error') && <span className="c-pill c-pill-danger"><Timer size={11} /> {x.status === 'timeout' ? `Timed out ${(x.ms / 1000).toFixed(1)}s` : 'Failed'}</span>}
                    {x.request && <MasterPricerRequest r={x.request} />}
                  </div>
                ))}
              </td>
              <td className="num">{s.offers}</td>
              <td style={{ fontSize: 12.5 }}>
                {s.contributed ? (
                  s.contributed.fares
                    ? <>
                        {s.contributed.fares} shown{s.contributed.onlyHere ? <>, <strong>{s.contributed.onlyHere} only here</strong></> : ''} · from {money(s.contributed.cheapest)}
                        {s.contributed.foundBest && <span className="c-pill c-pill-success" style={{ marginLeft: 6, fontSize: 10.5 }}>Found the cheapest</span>}
                      </>
                    : <span className="c-field-help">Nothing the others didn&apos;t find</span>
                ) : '–'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {res.priceGuide && <PriceGuide g={res.priceGuide} />}
    </section>
  );
}

/** Google's cheapest per airline beside ours: a gap shows where a search is missing fares. */
function PriceGuide({ g }: { g: any }) {
  return (
    <div style={{ padding: '12px 16px', borderTop: '1px solid var(--c-line-soft)' }}>
      <div className="c-label" style={{ marginBottom: 6 }}>Google price guide <span className="c-field-help" style={{ fontWeight: 400 }}>· {g.note}</span></div>
      <table className="c-table" style={{ maxWidth: 520 }}>
        <thead><tr><th>Airline</th><th className="num">Google</th><th className="num">Ours</th><th className="num">Gap</th></tr></thead>
        <tbody>
          {g.byAirline.map((r: any) => (
            <tr key={r.carrier}>
              <td><span className="c-code">{r.carrier}</span></td>
              <td className="num">{money(r.google)}</td>
              <td className="num">{r.ours === null ? <span className="c-field-help">not found</span> : money(r.ours)}</td>
              <td className="num">{r.ours === null ? '–' : <span style={{ color: r.ours > r.google ? 'var(--c-danger)' : undefined }}>{r.ours > r.google ? '+' : ''}{money(r.ours - r.google)}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The Master Pricer message this search sent, read-only, so it can be checked against Amadeus's spec. */
function MasterPricerRequest({ r }: { r: any }) {
  return (
    <details style={{ marginTop: 4 }}>
      <summary className="c-field-help" style={{ cursor: 'pointer' }}>Request sent</summary>
      <div className="c-field-help" style={{ margin: '6px 0' }}>
        {r.message} → {r.replySummary}
        {r.unsent?.length > 0 && <> · Checked on the results, no Master Pricer field: {r.unsent.join('; ')}{r.checkedAfter ? ` (${r.checkedAfter} removed)` : ''}</>}
      </div>
      <pre style={{ maxHeight: 320, maxWidth: 520, overflow: 'auto', fontSize: 11, background: 'var(--c-bg-soft, #f6f6f4)', padding: 8, borderRadius: 6, whiteSpace: 'pre' }}>{r.requestXml}</pre>
    </details>
  );
}

function Stat({ label, value, sub, accent, icon }: { label: string; value: string; sub?: string; accent?: boolean; icon?: ReactNode }) {
  return (
    <div>
      <div className="c-chip-label" style={{ display: 'flex', gap: 5, alignItems: 'center' }}>{icon}{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: accent ? 'var(--c-accent, inherit)' : undefined }}>{value}</div>
      {sub && <div className="c-field-help">{sub}</div>}
    </div>
  );
}
