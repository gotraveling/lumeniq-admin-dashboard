'use client';

/**
 * Fare insights: what a route costs and why, for one route and cabin.
 * Market prices come from Google Flights fares we fetched (a price guide,
 * never sold); sold fares from Odoo VTO statements; how busy the route is
 * from BITRE; when Australians travel from ABS. Every section names its
 * source. Data: GET /api/flights/insights (flight-engine-api, BigQuery).
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { TrendingUp, Plane, Users, Receipt, MapPin, Clock, Info } from 'lucide-react';
import { AirlineLogo } from '../search/_fare';

const CABINS: [string, string][] = [['business', 'Business'], ['first', 'First'], ['premium_economy', 'Premium economy'], ['economy', 'Economy']];
const CITY: Record<string, string> = {
  SYD: 'Sydney', MEL: 'Melbourne', BNE: 'Brisbane', PER: 'Perth', ADL: 'Adelaide', LHR: 'London', CDG: 'Paris', FCO: 'Rome',
  ATH: 'Athens', BCN: 'Barcelona', AMS: 'Amsterdam', MUC: 'Munich', ZRH: 'Zurich', MXP: 'Milan', VCE: 'Venice', LIS: 'Lisbon',
  EDI: 'Edinburgh', IST: 'Istanbul', DXB: 'Dubai', DOH: 'Doha', SIN: 'Singapore', HKG: 'Hong Kong', HND: 'Tokyo Haneda',
  NRT: 'Tokyo Narita', DPS: 'Bali', AKL: 'Auckland', LAX: 'Los Angeles', JFK: 'New York', YVR: 'Vancouver', EZE: 'Buenos Aires',
  GRU: 'São Paulo', SCL: 'Santiago',
};
const city = (c: string) => CITY[c] || c;
const money = (n?: number | null) => (typeof n === 'number' ? `$${Math.round(n).toLocaleString('en-AU')}` : '—');
const hrs = (m?: number | null) => (m ? `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m` : '—');
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-AU', { month: 'short', year: '2-digit' });

type RouteRow = { origin: string; destination: string; cabin: string; offers: number };

async function get(path: string) {
  const r = await fetch(`/api/flights/insights${path}`, { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`);
  return j.data;
}

export default function FareInsightsPage() {
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [q, setQ] = useState({ origin: 'SYD', destination: 'LHR', cabin: 'business' });
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { get('/routes').then(setRoutes).catch((e) => setErr(e.message)); }, []);
  useEffect(() => {
    setBusy(true); setErr(null);
    get(`?origin=${q.origin}&destination=${q.destination}&cabin=${q.cabin}`).then(setD).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  }, [q]);

  const origins = useMemo(() => [...new Set(routes.map((r) => r.origin))], [routes]);
  const dests = useMemo(() => [...new Set(routes.filter((r) => r.origin === q.origin && r.cabin === q.cabin).map((r) => r.destination))].sort((a, b) => city(a).localeCompare(city(b))), [routes, q.origin, q.cabin]);
  const set = (k: keyof typeof q, v: string) => {
    const next = { ...q, [k]: v };
    if (k !== 'destination' && !routes.some((r) => r.origin === next.origin && r.cabin === next.cabin && r.destination === next.destination)) {
      const first = routes.find((r) => r.origin === next.origin && r.cabin === next.cabin);
      if (first) next.destination = first.destination;
    }
    setQ(next);
  };

  const m = d?.market;
  const s = m?.summary;
  const maxMedian = Math.max(1, ...(m?.byCarrier || []).map((c: any) => c.median));
  const title = `${city(q.origin)} → ${city(q.destination)}`;

  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Fare insights</h1>
          <p className="c-page-sub" style={{ maxWidth: '78ch' }}>
            What a route costs, which airline and hub is cheapest, which months are dear, and how busy the route is.
            Each section says where its numbers come from.
          </p>
        </div>
      </div>

      <div className="c-card c-ins-bar">
        <div><label className="c-label" htmlFor="i-from">From</label>
          <select id="i-from" className="c-select" value={q.origin} onChange={(e) => set('origin', e.target.value)}>
            {(origins.length ? origins : [q.origin]).map((o) => <option key={o} value={o}>{city(o)} ({o})</option>)}
          </select></div>
        <div><label className="c-label" htmlFor="i-to">To</label>
          <select id="i-to" className="c-select" value={q.destination} onChange={(e) => set('destination', e.target.value)}>
            {(dests.length ? dests : [q.destination]).map((o) => <option key={o} value={o}>{city(o)} ({o})</option>)}
          </select></div>
        <div><span className="c-label">Cabin</span>
          <div className="c-seg" role="radiogroup" aria-label="Cabin">
            {CABINS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={q.cabin === k} className={q.cabin === k ? 'on' : ''} onClick={() => set('cabin', k)}>{l}</button>)}
          </div></div>
        <Link href={`/console/flights/search`} className="c-btn" style={{ marginLeft: 'auto', alignSelf: 'end' }}>Search this route</Link>
      </div>

      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}

      <section className={`c-card c-ins-head${busy ? ' is-busy' : ''}`} aria-busy={busy}>
        <div className="title">{title} <span>{CABINS.find(([k]) => k === q.cabin)?.[1]} · return, per person</span></div>
        <div className="stats">
          <Stat icon={<TrendingUp size={13} />} label="Typical market fare" value={money(s?.median)} sub={s ? `middle half ${money(s.p25)} – ${money(s.p75)}` : undefined} />
          <Stat icon={<Plane size={13} />} label="Cheapest seen" value={money(s?.cheapest)} sub={m?.byCarrier?.[0] ? `${[...m.byCarrier].sort((a: any, b: any) => a.cheapest - b.cheapest)[0].name}` : undefined} />
          <Stat icon={<Receipt size={13} />} label="What we sold" value={d?.sold?.summary?.trips ? money(d.sold.summary.median) : '—'}
            sub={d?.sold ? (d.sold.summary?.trips ? `median of ${d.sold.summary.trips} trips` : 'no trips on this route yet') : 'loading from Odoo'} accent />
          <Stat icon={<Info size={13} />} label="Based on" value={`${s?.offers ?? 0} fares`} sub={s ? `${s.dates} travel dates · Google Flights, ${s.fetched}` : undefined} />
        </div>
      </section>

      <div className="c-ins-grid">
        <Section icon={<Plane size={15} />} title="Which airline is cheapest" source="Google Flights fares we fetched. A price guide, never sold.">
          {(m?.byCarrier || []).length === 0 ? <Empty /> : (
            <div className="c-ins-airlines">
              {m.byCarrier.map((c: any) => (
                <div key={c.carrier} className="row">
                  <AirlineLogo code={c.carrier} size={22} />
                  <div className="name">{c.name}<span>{c.offers} fares · {hrs(c.duration)}</span></div>
                  <div className="bar" aria-hidden><i style={{ width: `${(c.median / maxMedian) * 100}%` }} /></div>
                  <div className="num"><strong>{money(c.median)}</strong><span>from {money(c.cheapest)}</span></div>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section icon={<Clock size={15} />} title="By month of travel" source="Google Flights, by departure month. Typical fare and cheapest.">
          {(m?.byMonth || []).length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={m.byMonth.map((r: any) => ({ ...r, label: monthLabel(r.month) }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eee" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tickFormatter={(v) => `$${Math.round(v / 1000)}k`} tick={{ fontSize: 12 }} width={44} />
                <Tooltip formatter={(v: number, n: string) => [money(v), n === 'median' ? 'Typical' : 'Cheapest']} />
                <Bar dataKey="median" fill="#8a6a28" radius={[3, 3, 0, 0]} />
                <Bar dataKey="cheapest" fill="#d9c79f" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Section>

        <Section icon={<MapPin size={15} />} title="Via which hub" source="Google Flights, by first connection.">
          <MiniTable rows={(m?.byHub || []).map((h: any) => [h.hub, `${h.offers}`, money(h.median), money(h.cheapest)])} head={['Via', 'Fares', 'Typical', 'Cheapest']} />
        </Section>

        <Section icon={<Clock size={15} />} title="Stops and departure time" source="Google Flights.">
          <MiniTable rows={(m?.byStops || []).map((r: any) => [r.stops === 0 ? 'Non-stop' : `${r.stops} stop${r.stops > 1 ? 's' : ''}`, `${r.offers}`, money(r.median), hrs(r.duration)])} head={['Stops', 'Fares', 'Typical', 'Journey']} />
          <div style={{ height: 12 }} />
          <MiniTable rows={(m?.byDepartTime || []).map((r: any) => [r.slot, `${r.offers}`, money(r.median)])} head={['Leaving', 'Fares', 'Typical']} />
        </Section>

        <Section icon={<Receipt size={15} />} title="What we sold" source="Odoo VTO statements: real fares, latest version of each trip. No personal details." wide>
          {!d?.sold ? <div className="c-field-help">The Odoo fares are being extracted now. They appear here once loaded.</div>
            : !d.sold.recent?.length ? <div className="c-field-help">No sold trips on this route and cabin yet.</div> : (
              <table className="c-table">
                <thead><tr><th>Sold</th><th>Route</th><th>Airlines</th><th>Cabin</th><th style={{ textAlign: 'right' }}>Per person</th></tr></thead>
                <tbody>{d.sold.recent.map((r: any, i: number) => (
                  <tr key={i}><td>{r.sold_on}</td><td className="c-code">{r.route}</td><td>{r.carriers}</td><td>{r.cabin}</td><td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{money(r.total_per_pax)}</td></tr>
                ))}</tbody>
              </table>
            )}
        </Section>

        <Section icon={<Users size={15} />} title={`How busy ${city(q.origin)} – ${city(q.destination)} is`} source={d?.places?.port ? `BITRE: passengers leaving ${d.places.auPort} for ${d.places.port}, monthly. Counts direct and same-flight-number services.` : 'BITRE only covers cities with a direct or same-flight service from Australia.'}>
          {(d?.traffic || []).length === 0 ? <Empty text="No BITRE route data for this pair." /> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={d.traffic.map((r: any) => ({ ...r, label: monthLabel(r.month) }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eee" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={11} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} tick={{ fontSize: 12 }} width={40} />
                <Tooltip formatter={(v: number) => [Math.round(v).toLocaleString('en-AU'), 'Passengers out']} />
                <Line dataKey="pax_out" stroke="#8a6a28" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Section>

        <Section icon={<Users size={15} />} title={`When Australians travel to ${d?.places?.country || 'this country'}`} source="ABS: Australians returning from a short trip, by month. Departures are 1–4 weeks earlier.">
          {(d?.demand || []).length === 0 ? <Empty text="No ABS series for this destination." /> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={d.demand.map((r: any) => ({ ...r, label: monthLabel(r.month) }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eee" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={11} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} tick={{ fontSize: 12 }} width={40} />
                <Tooltip formatter={(v: number) => [Math.round(v).toLocaleString('en-AU'), 'Australians returning']} />
                <Line dataKey="people" stroke="#1c6b5c" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Section>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, accent, icon }: { label: string; value: string; sub?: string; accent?: boolean; icon?: React.ReactNode }) {
  return (
    <div>
      <div className="c-chip-label" style={{ display: 'flex', gap: 5, alignItems: 'center' }}>{icon}{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: accent ? 'var(--c-accent)' : undefined }}>{value}</div>
      {sub && <div className="c-field-help">{sub}</div>}
    </div>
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

function MiniTable({ head, rows }: { head: string[]; rows: string[][] }) {
  if (!rows.length) return <Empty />;
  return (
    <table className="c-table c-ins-mini">
      <thead><tr>{head.map((h, i) => <th key={h} style={i ? { textAlign: 'right' } : undefined}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={j ? { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } : { fontWeight: 500 }}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

const Empty = ({ text = 'No fares for this route and cabin yet.' }: { text?: string }) => <div className="c-field-help">{text}</div>;
