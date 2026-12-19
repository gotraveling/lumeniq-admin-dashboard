'use client';

/**
 * Fare insights: what we sold on each route, on which airlines, and what our
 * fare search should also look for. Prices are what WE sold, so nothing here
 * is called the cheapest. Our own data only: VTO invoices and Amadeus
 * lookups out of Odoo. Prices typed into consultant notes are not used.
 * Data: GET /api/flights/insights (flight-engine-api src/insights, weekly run).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, LabelList, Legend } from 'recharts';
import { Sparkles, Plane, Receipt, MapPin, Clock, CalendarDays, Layers } from 'lucide-react';
import { AirlineLogo } from '../search/_fare';

const FIRST_SHOWN = 6;
const money = (n?: number | null) => (typeof n === 'number' ? `$${Math.round(n).toLocaleString('en-AU')}` : '—');
const day = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const monthName = (m: string) => new Date(2000, Number(m) - 1, 1).toLocaleDateString('en-AU', { month: 'short' });
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;
const cabinLabel = (c: string) => (c === 'Mix' ? 'First + Business' : c);

type Insight = { title: string; detail: string; search: string; group: string | null; cabin: string | null; route: { from: string; to: string } | null; sales: number; isNew?: boolean; evidence: { key: string; text: string; dates: { from: string; to: string } }[] };
type Slice = { label: string; sold: number; typical: number; cheapest: number };
type Combo = { combo: string; carriers: string[]; name: string; sold: number; typical: number; cheapest: number; cheapestRoute: string; cheapestOn: string; last: string; via: string[]; gap: number | null; amadeus: { typical: number; fares: number } | null };

export default function FareInsightsPage() {
  const [q, setQ] = useState({ group: 'Europe', cabin: 'Business', from: '', to: '' });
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
            Fares FirstClass has booked, from our VTO invoices and Odoo: which airlines, which connections, when clients travel and book. Our own sales only.
            {d?.updated && <> Updated {day(new Date(d.updated).toLocaleDateString('en-CA'))}, then every Monday.</>}
            {' '}<Link className="c-allfares-link" href="/console/flights/fares">See all fares</Link>
          </p>
        </div>
      </div>

      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {d === undefined && !err && <div className="c-loading">Loading…</div>}
      {d === null && <div className="c-card c-empty"><div className="c-empty-title">No insights yet</div>The first weekly run hasn’t finished.</div>}

      {d && (<>
        <section aria-labelledby="ins-ai" style={{ marginBottom: 22 }}>
          <h2 id="ins-ai" className="c-ins-h"><Sparkles size={16} />AI insights: routes, connections and travel patterns</h2>
          <div className="c-ins-cards">
            {(allInsights ? insights : insights.slice(0, FIRST_SHOWN)).map((i) => <InsightCard key={i.title} i={i} onRoute={(x) => { setQ(x); document.getElementById('ins-pick')?.scrollIntoView({ behavior: 'smooth' }); }} />)}
          </div>
          {insights.length > FIRST_SHOWN && (
            <button type="button" className="c-btn" style={{ marginTop: 12 }} onClick={() => setAllInsights(!allInsights)}>{allInsights ? 'Show fewer' : `Show all ${insights.length}`}</button>
          )}
          <p className="c-field-help" style={{ margin: '10px 0 0', maxWidth: '90ch' }}>
            AI picks and words these. Every figure is worked out from our sales first, and an insight with a figure or airline that isn’t in the data is thrown away. These are prices we sold at. Another airline may sell for less today.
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
                    <button type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => setQ({ group: r.group, cabin: c, from: '', to: '' })}>
                      <strong>{money(cell.typical)}</strong><span>{count(cell.sold, 'sale')}</span>
                    </button>) : <span className="none">—</span>}</td>;
                })}</tr>
              ))}</tbody>
            </table>
          </div>
        </section>

        <div className={busy ? 'c-ins-busy' : ''} aria-busy={busy}>
          <div className="c-ins-pick" id="ins-pick">
            <div style={{ flex: 1, minWidth: 260 }}>
              <h2>{d.query.to ? `${d.query.from || 'Anywhere'} to ${d.query.to}` : d.query.group}, {cabinLabel(d.query.cabin)}</h2>
              <div className="c-field-help">{d.summary.sold ? <>{count(d.summary.sold, 'sale')}, {day(d.summary.from)} to {day(d.summary.to)} · typically {money(d.summary.typical)} · lowest we sold {money(d.summary.cheapest)}</> : 'No sales here yet.'}</div>
            </div>
            <div><label className="c-label" htmlFor="i-from">Leaving from</label>
              <select id="i-from" className="c-select" value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value })}>
                <option value="">All cities</option>
                {d.cities.map((c: any) => <option key={c.city} value={c.city}>{c.city} ({c.sold})</option>)}
              </select></div>
            <div><label className="c-label" htmlFor="i-to">Staying in</label>
              <select id="i-to" className="c-select" value={q.to} onChange={(e) => setQ({ ...q, to: e.target.value })}>
                <option value="">Anywhere</option>
                {q.to && !d.places.some((c: any) => c.city === q.to) && <option value={q.to}>{q.to} (0)</option>}
                {d.places.map((c: any) => <option key={c.city} value={c.city}>{c.city} ({c.sold})</option>)}
              </select></div>
          </div>

          <div className="c-ins-grid">
            <Section icon={<Plane size={15} />} title="Airline combinations we sold" wide
              source="Our VTO invoices: what clients paid per person. Combinations sold 3 times or more, lowest typical price first; the % is against the typical price above. Flights inside Australia are left out of the combination. “Amadeus priced” is what Amadeus quoted for enquiries, shown from 3 fares.">
              {!combos.length ? <Empty /> : (<>
                <div style={{ overflowX: 'auto' }}>
                  <table className="c-table c-ins-combos">
                    <thead><tr><th>Airlines</th><th>Mostly via</th><th className="r">Sales</th><th className="r">Typical</th><th className="r">Lowest sold</th><th>Its routing</th><th className="r">Amadeus priced</th><th>Last sold</th></tr></thead>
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
                  <button type="button" className="c-btn" style={{ marginTop: 10 }} onClick={() => setAllCombos(!allCombos)}>{allCombos ? 'Show the first 10' : `Show all ${combos.length}, including ones sold once or twice`}</button>
                )}
              </>)}
            </Section>

            <Section icon={<CalendarDays size={15} />} title="Price by month of departure" source="Typical price sold, all years. The number above each bar is how many we sold.">
              <PriceBars rows={(d.months as Slice[]).map((m) => ({ ...m, label: monthName(m.label) }))} />
            </Section>
            <Section icon={<Clock size={15} />} title="Price by how far ahead it was sold" source="Days between the invoice and the first flight. The number above each bar is how many we sold.">
              <PriceBars rows={d.ahead} />
            </Section>
            {d.pattern && <Section icon={<CalendarDays size={15} />} title="When clients book and travel" source="Number of sales in the last 24 months, by the month booked and the month of departure." wide>
              <PatternBars rows={(d.pattern as { label: string; booked: number; left: number }[]).map((m) => ({ ...m, label: monthName(m.label) }))} />
            </Section>}
            <Section icon={<MapPin size={15} />} title="Where they connected" source="Connections under 2 nights, with 3 sales or more, lowest typical price first.">
              <MiniTable head={['Via', 'Sales', 'Typical', 'Lowest sold']} rows={d.hubs} note />
            </Section>
            <Section icon={<MapPin size={15} />} title="Where clients stay" source="2 nights or more, with 3 sales or more. A trip counts once for each city.">
              <MiniTable head={['City', 'Sales', 'Typical', 'Lowest sold']} rows={d.stays} />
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

function InsightCard({ i, onRoute }: { i: Insight; onRoute: (q: { group: string; cabin: string; from: string; to: string }) => void }) {
  return (
    <article className="c-card c-ins-card">
      <div className="tags">
        <span className="c-pill c-pill-muted">{i.group}{i.cabin ? ` · ${cabinLabel(i.cabin)}` : ''}</span>
        <span className={`c-pill ${i.sales < 10 ? 'c-pill-warn' : 'c-pill-muted'}`}>{i.sales < 10 ? 'Only ' : ''}{count(i.sales, 'sale')}{i.route ? ' on this route' : ''}</span>
        {i.isNew && <span className="c-pill c-pill-success">New</span>}
      </div>
      <h3>{i.title}</h3>
      <p>{i.detail}</p>
      {i.search && <p className="act">{i.search}</p>}
      <div className="go">
        {i.route && i.group && i.cabin && <button type="button" className="c-btn" onClick={() => onRoute({ group: i.group!, cabin: i.cabin!, ...i.route! })}>See this route</button>}
      </div>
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
      <BarChart data={rows} margin={{ top: 18, right: 8, left: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#eee" />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
        <YAxis tickFormatter={(v) => `$${Math.round(v / 1000)}k`} tick={{ fontSize: 12 }} width={44} />
        <Tooltip formatter={(v: number, _n: string, p: any) => [`${money(v)} (${count(p.payload.sold, 'sale')})`, 'Typical']} />
        <Bar dataKey="typical" fill="#8a6a28" radius={[3, 3, 0, 0]} maxBarSize={46}><LabelList dataKey="sold" position="top" style={{ fontSize: 11, fill: '#555' }} /></Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function PatternBars({ rows }: { rows: { label: string; booked: number; left: number }[] }) {
  if (!rows.some((r) => r.booked || r.left)) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke="#eee" />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={34} />
        <Tooltip formatter={(v: number, n: string) => [count(v, 'sale'), n]} />
        <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="booked" name="Booked" fill="#8a6a28" radius={[3, 3, 0, 0]} maxBarSize={22} />
        <Bar dataKey="left" name="Left Australia" fill="#2f6f8f" radius={[3, 3, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function MiniTable({ head, rows, note }: { head: string[]; rows: (Slice & { with?: string })[]; note?: boolean }) {
  if (!rows.length) return <Empty />;
  return (
    <table className="c-table c-ins-mini">
      <thead><tr>{head.map((h, i) => <th key={h} className={i ? 'r' : undefined}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.label}><td style={{ fontWeight: 500 }}>{r.label}{note && r.with && <div className="c-field-help" style={{ fontWeight: 400 }}>{r.with}</div>}</td><td className="r">{r.sold}</td><td className="r">{money(r.typical)}</td><td className="r">{money(r.cheapest)}</td></tr>)}</tbody>
    </table>
  );
}

const Empty = () => <div className="c-field-help">Not enough sales to show this yet.</div>;
