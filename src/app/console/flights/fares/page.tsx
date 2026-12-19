'use client';

/**
 * All fares: every entry we hold a price for, one line each. Booked (VTO
 * invoice), ticketed (ticket record in Odoo) and quoted (Amadeus price for an
 * enquiry). Loaded once; search, filters and sorting run in the browser.
 * Data: GET /api/flights/fares (flight-engine-api src/insights/fares.js).
 */
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, ArrowUp, ArrowDown, ExternalLink } from 'lucide-react';
import { AirlineLogo } from '../search/_fare';

type Fare = {
  type: 'booked' | 'ticketed' | 'quoted'; on: string | null; lead: string | null; from: string | null; to: string[]; via: string[];
  route: string | null; region: string | null; airlines: { code: string; name: string }[]; cabin: string | null; classes: string[];
  depart: string | null; back: string | null; nights: number | null; pax: number | null; fare: number | null; tax: number | null; price: number;
};
const TYPES = { booked: ['Booked', 'c-pill-success'], ticketed: ['Ticketed', 'c-pill-info'], quoted: ['Quoted', 'c-pill-muted'] } as const;
const PAGE = 100;
const NONE = { type: '', q: '', from: '', to: '', region: '', airline: '', cabin: '', since: '', until: '' };

const money = (n?: number | null) => (typeof n === 'number' ? `$${Math.round(n).toLocaleString('en-AU')}` : '—');
const day = (d?: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const cabinLabel = (c: string | null) => (c === 'Mix' ? 'First + Business' : c || '—');
const odoo = (lead: string) => `https://crm.firstclass.com.au/web#id=${lead}&model=crm.lead&view_type=form`;

const COLS: { key: string; label: string; num?: boolean; by: (f: Fare) => string | number | null }[] = [
  { key: 'on', label: 'Date', by: (f) => f.on },
  { key: 'type', label: 'Type', by: (f) => f.type },
  { key: 'from', label: 'From', by: (f) => f.from },
  { key: 'to', label: 'To', by: (f) => f.to[0] || null },
  { key: 'airline', label: 'Airlines', by: (f) => f.airlines[0]?.name || null },
  { key: 'cabin', label: 'Cabin', by: (f) => f.cabin },
  { key: 'depart', label: 'Travel', by: (f) => f.depart },
  { key: 'pax', label: 'Pax', num: true, by: (f) => f.pax },
  { key: 'fare', label: 'Fare', num: true, by: (f) => f.fare },
  { key: 'tax', label: 'Taxes', num: true, by: (f) => f.tax },
  { key: 'price', label: 'Total pp', num: true, by: (f) => f.price },
];

function options(list: Fare[], keys: (f: Fare) => (string | null)[]) {
  const m = new Map<string, number>();
  for (const f of list) for (const k of new Set(keys(f))) if (k) m.set(k, (m.get(k) || 0) + 1);
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
}

function csv(list: Fare[]) {
  const head = ['Date', 'Type', 'From', 'To', 'Via', 'Route', 'Region', 'Airlines', 'Cabin', 'Booking classes', 'Departs', 'Returns', 'Nights', 'Pax', 'Fare pp', 'Taxes pp', 'Total pp (AUD)', 'Odoo enquiry'];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = list.map((f) => [f.on, TYPES[f.type][0], f.from, f.to.join(', '), f.via.join(', '), f.route, f.region, f.airlines.map((a) => a.name).join(', '), f.cabin ? cabinLabel(f.cabin) : '', f.classes.join(', '), f.depart, f.back, f.nights, f.pax, f.fare, f.tax, f.price, f.lead]);
  const url = URL.createObjectURL(new Blob(['\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `firstclass-fares-${new Date().toLocaleDateString('en-CA')}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

export default function AllFaresPage() {
  const [all, setAll] = useState<Fare[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState(NONE);
  const [sort, setSort] = useState({ key: 'on', up: false });
  const [shown, setShown] = useState(PAGE);
  const q = useDeferredValue(f.q);

  useEffect(() => {
    fetch('/api/flights/fares', { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`); return j.data.fares; })
      .then(setAll).catch((e) => setErr(e.message));
  }, []);
  const set = (x: Partial<typeof NONE>) => { setF({ ...f, ...x }); setShown(PAGE); };

  const lists = useMemo(() => all && {
    from: options(all, (x) => [x.from]), to: options(all, (x) => x.to), region: options(all, (x) => [x.region]),
    airline: options(all, (x) => x.airlines.map((a) => a.name)), cabin: options(all, (x) => [x.cabin]),
  }, [all]);
  const text = useMemo(() => new Map((all || []).map((x) => [x, [x.from, ...x.to, ...x.via, x.route, x.region, ...x.airlines.flatMap((a) => [a.code, a.name]), cabinLabel(x.cabin), x.lead].join(' ').toLowerCase()])), [all]);

  // Everything except the type, so the buttons can show how many of each there are.
  const matched = useMemo(() => {
    const words = q.toLowerCase().split(/[\s,]+/).filter(Boolean);
    return (all || []).filter((x) => (!f.from || x.from === f.from) && (!f.to || x.to.includes(f.to)) && (!f.region || x.region === f.region)
      && (!f.airline || x.airlines.some((a) => a.name === f.airline)) && (!f.cabin || x.cabin === f.cabin)
      && (!f.since || (x.on && x.on >= f.since)) && (!f.until || (x.on && x.on <= f.until)) && words.every((w) => text.get(x)!.includes(w)));
  }, [all, text, q, f.from, f.to, f.region, f.airline, f.cabin, f.since, f.until]);
  const rows = useMemo(() => {
    const by = COLS.find((c) => c.key === sort.key)!.by;
    return matched.filter((x) => !f.type || x.type === f.type).sort((a, b) => {
      const [m, n] = [by(a), by(b)];
      if (m === null || n === null) return m === n ? 0 : m === null ? 1 : -1; // blanks last either way
      return (m < n ? -1 : m > n ? 1 : 0) * (sort.up ? 1 : -1);
    });
  }, [matched, f.type, sort]);
  const filtered = Object.values(f).some(Boolean);

  const pick = (key: 'from' | 'to' | 'region' | 'airline' | 'cabin', label: string, any: string) => (
    <div><label className="c-label" htmlFor={`fa-${key}`}>{label}</label>
      <select id={`fa-${key}`} className="c-select" value={f[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">{any}</option>
        {lists?.[key].map(([v, n]) => <option key={v} value={v}>{key === 'cabin' ? cabinLabel(v) : v} ({n})</option>)}
      </select></div>
  );

  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">All fares</h1>
          <p className="c-page-sub" style={{ maxWidth: '78ch' }}>
            Every fare we hold a price for, per person in AUD. Booked is what the client paid on a VTO invoice. Ticketed is the fare on the ticket in Odoo. Quoted is what Amadeus priced for an enquiry. It isn’t our selling price.
            {' '}<Link className="c-allfares-link" href="/console/flights/insights">See Fare insights</Link>
          </p>
        </div>
        {!!rows.length && <button type="button" className="c-btn" onClick={() => csv(rows)}><Download size={14} />Download {rows.length.toLocaleString('en-AU')}</button>}
      </div>

      {err && <div className="c-error" role="alert">{err}</div>}
      {!all && !err && <div className="c-loading">Loading…</div>}

      {all && (<>
        <div className="c-allfares-bar">
          <div className="search"><label className="c-label" htmlFor="fa-q">Search</label>
            <input id="fa-q" type="search" className="c-input" placeholder="City, airport code, airline, connection" value={f.q} onChange={(e) => set({ q: e.target.value })} /></div>
          {pick('from', 'From', 'Anywhere')}{pick('to', 'To', 'Anywhere')}{pick('region', 'Region', 'All regions')}{pick('airline', 'Airline', 'All airlines')}{pick('cabin', 'Cabin', 'All cabins')}
          <div><label className="c-label" htmlFor="fa-since">Dated from</label><input id="fa-since" type="date" className="c-input" value={f.since} onChange={(e) => set({ since: e.target.value })} /></div>
          <div><label className="c-label" htmlFor="fa-until">Dated to</label><input id="fa-until" type="date" className="c-input" value={f.until} onChange={(e) => set({ until: e.target.value })} /></div>
        </div>
        <div className="c-allfares-sum">
          <div className="c-seg" role="group" aria-label="Type">
            {([['', 'All'], ['booked', 'Booked'], ['ticketed', 'Ticketed'], ['quoted', 'Quoted']] as const).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={f.type === v} className={f.type === v ? 'on' : ''} onClick={() => set({ type: v })}>{label} {(v ? matched.filter((x) => x.type === v).length : matched.length).toLocaleString('en-AU')}</button>
            ))}
          </div>
          {filtered && <button type="button" className="c-btn" onClick={() => { setF(NONE); setShown(PAGE); }}>Clear filters</button>}
        </div>

        <div className="c-card" style={{ overflowX: 'auto' }}>
          <table className="c-table c-allfares">
            <thead><tr>
              {COLS.map((c) => (
                <th key={c.key} className={c.num ? 'num' : undefined} aria-sort={sort.key === c.key ? (sort.up ? 'ascending' : 'descending') : undefined}>
                  <button type="button" onClick={() => setSort({ key: c.key, up: sort.key === c.key ? !sort.up : !(c.num || c.key === 'on' || c.key === 'depart') })}>
                    {c.label}{sort.key === c.key && (sort.up ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </button></th>
              ))}
              <th>Enquiry</th>
            </tr></thead>
            <tbody>{rows.slice(0, shown).map((x, i) => (
              <tr key={i}>
                <td className="nw">{day(x.on)}</td>
                <td><span className={`c-pill ${TYPES[x.type][1]}`}>{TYPES[x.type][0]}</span></td>
                <td className="nw">{x.from || '—'}</td>
                <td><strong>{x.to.join(', ') || '—'}</strong>{!!x.via.length && <div className="c-field-help">via {x.via.join(', ')}</div>}{x.route && <div className="route">{x.route}</div>}</td>
                <td><div className="air">{x.airlines.slice(0, 4).map((a) => <AirlineLogo key={a.code} code={a.code} size={18} />)}<span>{x.airlines.map((a) => a.name).join(', ') || '—'}</span></div></td>
                <td>{cabinLabel(x.cabin)}{!!x.classes.length && <div className="c-field-help">{x.classes.join(', ')} class</div>}</td>
                <td className="nw">{day(x.depart)}{x.back && <div className="c-field-help">to {day(x.back)}{x.nights ? `, ${x.nights} nights` : ''}</div>}</td>
                <td className="num">{x.pax ?? '—'}</td>
                <td className="num">{money(x.fare)}</td>
                <td className="num">{money(x.tax)}</td>
                <td className="num"><strong>{money(x.price)}</strong></td>
                <td>{x.lead ? <a className="nw" href={odoo(x.lead)} target="_blank" rel="noreferrer" aria-label={`Open enquiry ${x.lead} in Odoo`}>{x.lead} <ExternalLink size={11} /></a> : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <div className="c-empty"><div className="c-empty-title">No fares match</div>Clear a filter or try another city.</div>}
        </div>
        {rows.length > shown && <button type="button" className="c-btn" style={{ marginTop: 12 }} onClick={() => setShown(shown + PAGE * 2)}>Show more ({(rows.length - shown).toLocaleString('en-AU')} left)</button>}
        <p className="c-field-help" style={{ margin: '12px 0 0', maxWidth: '90ch' }}>
          Every entry is listed as it was recorded. Very low amounts are usually a change fee or part payment, and the same fare can appear once for each invoice. Fare insights leaves those out, so its counts are lower. A dash means the record doesn’t say.
        </p>
      </>)}
    </div>
  );
}
