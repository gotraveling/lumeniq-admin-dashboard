'use client';

/**
 * Fare insights: what we sold, which airline mixes gave the best prices, and
 * what the AI noticed this week. Our own data only: VTO invoices and Amadeus
 * lookups out of Odoo. Prices typed into consultant notes are not used.
 * Data: GET /api/flights/insights (flight-engine-api src/insights, weekly run).
 */
import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Sparkles, Plane, Receipt, MapPin, Clock, CalendarDays, Layers } from 'lucide-react';
import { AirlineLogo } from '../search/_fare';

const FIRST_SHOWN = 6;
const money = (n?: number | null) => (typeof n === 'number' ? `$${Math.round(n).toLocaleString('en-AU')}` : '—');
const day = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const monthName = (m: string) => new Date(2000, Number(m) - 1, 1).toLocaleDateString('en-AU', { month: 'short' });
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;
const cabinLabel = (c: string) => (c === 'Mix' ? 'First + Business' : c);

type Insight = { title: string; detail: string; action: string; group: string | null; cabin: string | null; sales: number; about: 'sales' | 'enquiries'; isNew?: boolean; evidence: { key: string; text: string; dates: { from: string; to: string } }[] };
type Slice = { label: string; sold: number; typical: number; cheapest: number };
type Combo = { combo: string; carriers: string[]; name: string; sold: number; typical: number; cheapest: number; cheapestRoute: string; cheapestOn: string; last: string; via: string[]; gap: number | null; amadeus: { typical: number; fares: number } | null };

export default function FareInsightsPage() {
  const [q, setQ] = useState({ group: 'Europe', cabin: 'Business', from: '' });
  const [d, setD] = useState<any>(undefined);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [allInsights, setAllInsights] = useState(false);
  const [allCombos, setAllCombos] = useState(false);

  useEffect(() => {
    let stale = false;
    setBusy(true); setErr(null); setAllCombos(false);
    fetch(`/api/flights/insights?${new URLSearchParams(q)}`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`); return j.data; })
      .then((x) => { if (!stale) setD(x); })
      .catch((e) => { if (!stale) setErr(e.message); })
      .finally(() => { if (!stale) setBusy(false); });
    return () => { stale = true; };
  }, [q]);

  const insights: Insight[] = d?.insights || [];
  const combos: Combo[] = d?.combos || [];
  // Three sales or more is a pattern; under that it is one client's fare.
  const proven = combos.filter((c) => c.sold >= 3);
  const shown = allCombos ? combos : (proven.length ? proven : combos).slice(0, 10);

  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Fare insights</h1>
          <p className="c-page-sub" style={{ maxWidth: '78ch' }}>
            What we sold, which airline combinations gave the best price, and what AI found in our own fares.
            {d?.updated && <> Updated {day(new Date(d.updated).toLocaleDateString('en-CA'))}, then every Monday.</>}
          </p>
        </div>
      </div>

      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {d === undefined && !err && <div className="c-loading">Loading…</div>}
      {d === null && <div className="c-card c-empty"><div className="c-empty-title">No insights yet</div>The first weekly run hasn’t finished.</div>}

      {d && (<>
        <section aria-labelledby="ins-ai" style={{ marginBottom: 22 }}>
          <h2 id="ins-ai" className="c-ins-h"><Sparkles size={16} />AI insights this week</h2>
          <div className="c-ins-cards">
            {(allInsights ? insights : insights.slice(0, FIRST_SHOWN)).map((i) => <InsightCard key={i.title} i={i} />)}
          </div>
          {insights.length > FIRST_SHOWN && (
            <button type="button" className="c-btn" style={{ marginTop: 12 }} onClick={() => setAllInsights(!allInsights)}>{allInsights ? 'Show fewer' : `Show all ${insights.length}`}</button>
          )}
          <p className="c-field-help" style={{ margin: '10px 0 0', maxWidth: '90ch' }}>
            AI picks and words these. Every figure is worked out from our sales first, and an insight with a figure that isn’t in the data is thrown away. They show what happened, not why, so check the fare before you quote.
          </p>
        </section>

        <section className="c-card" style={{ marginBottom: 14 }} aria-labelledby="ins-groups">
          <div className="c-card-head"><h2 id="ins-groups" className="c-ins-h" style={{ margin: 0 }}><Layers size={16} />Typical price sold, per person</h2><span className="c-field-help">Pick one to see its airlines and sales</span></div>
          <div style={{ overflowX: 'auto' }}>
            <table className="c-table c-ins-matrix">
              <thead><tr><th scope="col">Trip</th>{d.cabins.map((c: string) => <th key={c} scope="col">{cabinLabel(c)}</th>)}</tr></thead>
              <tbody>{d.matrix.map((r: any) => (
                <tr key={r.group}><th scope="row">{r.group}</th>{d.cabins.map((c: string) => {
                  const cell = r.cabins[c];
                  const on = q.group === r.group && q.cabin === c;
                  return <td key={c}>{cell ? (
                    <button type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => setQ({ group: r.group, cabin: c, from: '' })}>
                      <strong>{money(cell.typical)}</strong><span>{count(cell.sold, 'sale')}</span>
                    </button>) : <span className="none">—</span>}</td>;
                })}</tr>
              ))}</tbody>
            </table>
          </div>
        </section>

        <div className={busy ? 'c-ins-busy' : ''} aria-busy={busy}>
          <div className="c-ins-pick">
            <div>
              <h2>{d.query.group}, {cabinLabel(d.query.cabin)}</h2>
              <div className="c-field-help">{d.summary.sold ? <>{count(d.summary.sold, 'sale')}, {day(d.summary.from)} to {day(d.summary.to)} · typically {money(d.summary.typical)} · cheapest {money(d.summary.cheapest)}</> : 'No sales here yet.'}</div>
            </div>
            <div><label className="c-label" htmlFor="i-from">Leaving from</label>
              <select id="i-from" className="c-select" value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value })}>
                <option value="">All cities</option>
                {d.cities.map((c: any) => <option key={c.city} value={c.city}>{c.city} ({c.sold})</option>)}
              </select></div>
          </div>

          <div className="c-ins-grid">
            <Section icon={<Plane size={15} />} title="Best airline combinations" wide
              source="Our VTO invoices: what clients paid per person. Combinations sold 3 times or more, cheapest first; the % is against the typical price above. Flights inside Australia are left out of the combination. “Amadeus priced” is what Amadeus quoted for enquiries, shown from 3 fares.">
              {!combos.length ? <Empty /> : (<>
                <div style={{ overflowX: 'auto' }}>
                  <table className="c-table c-ins-combos">
                    <thead><tr><th>Airlines</th><th>Mostly via</th><th className="r">Sales</th><th className="r">Typical</th><th className="r">Cheapest</th><th>Cheapest routing</th><th className="r">Amadeus priced</th><th>Last sold</th></tr></thead>
                    <tbody>{shown.map((c) => (
                      <tr key={c.combo}>
                        <td><div className="air">{c.carriers.slice(0, 4).map((x) => <AirlineLogo key={x} code={x} size={20} />)}<span>{c.name}</span></div></td>
                        <td>{c.via.join(', ') || '—'}</td>
                        <td className="r">{c.sold}</td>
                        <td className="r"><strong>{money(c.typical)}</strong>{c.sold >= 3 && c.gap !== null && Math.abs(c.gap) >= 0.03 && <div className={c.gap < 0 ? 'down' : 'up'}>{Math.abs(Math.round(c.gap * 100))}% {c.gap < 0 ? 'under' : 'over'}</div>}</td>
                        <td className="r">{money(c.cheapest)}</td>
                        <td><span className="c-code">{c.cheapestRoute}</span><div className="c-field-help">{day(c.cheapestOn)}</div></td>
                        <td className="r">{c.amadeus ? <>{money(c.amadeus.typical)}<div className="c-field-help">{count(c.amadeus.fares, 'fare')}</div></> : '—'}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{day(c.last)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                {combos.length > 10 && (
                  <button type="button" className="c-btn" style={{ marginTop: 10 }} onClick={() => setAllCombos(!allCombos)}>{allCombos ? 'Show the best 10' : `Show all ${combos.length}, including ones sold once or twice`}</button>
                )}
              </>)}
            </Section>

            <Section icon={<CalendarDays size={15} />} title="By month of departure" source="Typical price sold, all years. Hover for the number of sales.">
              <PriceBars rows={(d.months as Slice[]).map((m) => ({ ...m, label: monthName(m.label) }))} />
            </Section>
            <Section icon={<Clock size={15} />} title="How far ahead it was sold" source="Days between the invoice and the first flight.">
              <PriceBars rows={d.ahead} />
            </Section>
            <Section icon={<MapPin size={15} />} title="Cheapest places to connect" source="Connections under 2 nights, with 3 sales or more.">
              <MiniTable head={['Via', 'Sales', 'Typical', 'Cheapest']} rows={d.hubs} />
            </Section>
            <Section icon={<MapPin size={15} />} title="Where clients stay" source="2 nights or more, with 3 sales or more. A trip counts once for each city.">
              <MiniTable head={['City', 'Sales', 'Typical', 'Cheapest']} rows={d.stays} />
            </Section>

            <Section icon={<Receipt size={15} />} title="Latest sales" source={`Our VTO invoices up to ${day(d.soldTo)}. No client details.`} wide>
              {!d.recent.length ? <Empty /> : (
                <div style={{ overflow: 'auto', maxHeight: 460 }}>
                  <table className="c-table c-ins-mini">
                    <thead><tr><th>Sold</th><th>Route</th><th>Airlines</th><th>Departs</th><th className="r">Per person</th></tr></thead>
                    <tbody>{d.recent.map((r: any, i: number) => (
                      <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{day(r.on)}</td><td className="c-code">{r.route}</td><td>{r.carriers.join(', ')}</td><td style={{ whiteSpace: 'nowrap' }}>{day(r.depart)}</td><td className="r">{money(r.price)}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </Section>
          </div>
        </div>
      </>)}
    </div>
  );
}

function InsightCard({ i }: { i: Insight }) {
  return (
    <article className="c-card c-ins-card">
      <div className="tags">
        <span className="c-pill c-pill-muted">{i.group ? `${i.group}${i.cabin ? ` · ${cabinLabel(i.cabin)}` : ''}` : 'All trips'}</span>
        <span className={`c-pill ${i.sales < 10 ? 'c-pill-warn' : 'c-pill-muted'}`}>{i.sales < 10 ? 'Only ' : ''}{count(i.sales, i.about === 'enquiries' ? 'enquiry' : 'sale', i.about)}</span>
        {i.isNew && <span className="c-pill c-pill-success">New</span>}
      </div>
      <h3>{i.title}</h3>
      <p>{i.detail}</p>
      {i.action && <p className="act">{i.action}</p>}
      <details><summary>Where this comes from</summary>
        {i.evidence.map((e) => <p key={e.key}>{e.text}{e.dates?.from && <> Dates: {day(e.dates.from)} to {day(e.dates.to)}.</>}</p>)}
      </details>
    </article>
  );
}

function Section({ icon, title, source, wide, children }: { icon: React.ReactNode; title: string; source: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`c-card c-ins-sec${wide ? ' wide' : ''}`}>
      <h2>{icon}{title}</h2>
      <div className="body">{children}</div>
      <div className="src">{source}</div>
    </section>
  );
}

function PriceBars({ rows }: { rows: Slice[] }) {
  if (!rows.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#eee" />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
        <YAxis tickFormatter={(v) => `$${Math.round(v / 1000)}k`} tick={{ fontSize: 12 }} width={44} />
        <Tooltip formatter={(v: number, _n: string, p: any) => [`${money(v)} (${count(p.payload.sold, 'sale')})`, 'Typical']} />
        <Bar dataKey="typical" fill="#8a6a28" radius={[3, 3, 0, 0]} maxBarSize={46} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function MiniTable({ head, rows }: { head: string[]; rows: Slice[] }) {
  if (!rows.length) return <Empty />;
  return (
    <table className="c-table c-ins-mini">
      <thead><tr>{head.map((h, i) => <th key={h} className={i ? 'r' : undefined}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.label}><td style={{ fontWeight: 500 }}>{r.label}</td><td className="r">{r.sold}</td><td className="r">{money(r.typical)}</td><td className="r">{money(r.cheapest)}</td></tr>)}</tbody>
    </table>
  );
}

const Empty = () => <div className="c-field-help">Not enough sales to show this yet.</div>;
