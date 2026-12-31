'use client';

/**
 * Amadeus prices: every search, price and quote consultants get in Amadeus, from
 * every computer with the Chrome plugin, in one place.
 * Data: /api/admin/amadeus/* (amadeus-collector service).
 */

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import JustBookedForm from './JustBookedForm';
import { justBookedFrom, airlineName, cabinLabel, cabinOf, priceNotes, datesText, findSession, groupTrips, answerText, questionText, isScroll, lowestByTrip, money, day, sessionLink, span, stopsOf, typedLabel, when, type Lowest, type Row } from '@/lib/amadeusView';

type View = 'lowest' | 'questions' | 'pricing' | 'sessions' | 'fares' | 'availability' | 'computers' | 'records';

const PATH = '/console/flights/amadeus';
const TABS: Array<{ key: View; label: string }> = [{ key: 'lowest', label: 'Lowest prices' }, { key: 'sessions', label: 'Sessions' }];
/** For checking and setting up, not for everyday use. */
const MORE: Array<{ key: View; label: string }> = [
  { key: 'questions', label: 'Assistant questions' }, { key: 'pricing', label: 'Every price' }, { key: 'fares', label: 'Fare lists' }, { key: 'availability', label: 'Seats' }, { key: 'computers', label: 'Computers' }, { key: 'records', label: 'Raw data' },
];
const ALL = [...TABS, ...MORE];
const SEARCH: Partial<Record<View, string>> = {
  lowest: 'Route, airline code or cabin, e.g. SYD LON SQ',
  questions: 'Person, city or cabin',
  pricing: 'Route, airline, flight or fare basis, e.g. SYD PAR MU',
  fares: 'Route, airline or fare basis, e.g. SYD LON',
  availability: 'Route or flight, e.g. PVG SYD',
  records: 'Text the consultant sent',
};
const EMPTY: Record<View, string> = {
  lowest: 'No prices yet.', questions: 'Nobody has asked the assistant about Amadeus prices yet.', pricing: 'No prices yet.', sessions: 'No sessions yet.', fares: 'No fare lists yet.', availability: 'No seats yet.', computers: 'No computers yet.', records: 'Nothing yet.',
};
const KIND: Record<string, string> = { screen: 'Screen text', fetch: 'Page data', xhr: 'Page data', ws: 'Page data' };
const n = (v: unknown) => Number(v || 0);
const count = (v: unknown, one: string, many = `${one}s`) => `${n(v).toLocaleString('en-AU')} ${n(v) === 1 ? one : many}`;
const muted = { color: 'var(--c-fg-muted)' } as const;

const flights = (r: Row) => (r.segments || []).map((f: Row) =>
  [f.flight, f.class, [f.from, f.to].filter(Boolean).join('-'), [day(f.date, false), String(f.dep || '').replace(/^(\d{2})(\d{2})$/, '$1:$2')].filter(Boolean).join(' ')].filter(Boolean).join(' · ')).join('\n');

/** Is this computer really sending prices, or only connected? */
const status = (c: Row): { ok: boolean; label: string; text: string } => {
  const old = c.version ? '' : ' It has the first version of the plugin, which misses the booking screen. Install the new one.';
  if (n(c.pricing)) return { ok: true, label: 'Recording prices', text: `Last price ${when(c.last_price)}` };
  if (n(c.useful) || n(c.availability)) return { ok: false, label: 'No prices yet', text: `Amadeus pages are coming in, last at ${when(c.last_useful || c.at)}, with no prices in them.${old}` };
  return { ok: false, label: 'Nothing yet', text: `The plugin is installed. Nothing from the booking screen so far.${old}` };
};
const skipped = (c: Row) => (c.pages || []).filter((p: Row) => String(p.note).startsWith('skipped')).map((p: Row) => `${p.url} (${String(p.note).replace('skipped: ', '')})`).join('\n');

type Col = { label: string; get: (r: Row) => string | number; num?: boolean; wrap?: boolean };
const COLS: Record<'fares' | 'availability' | 'records' | 'questions', Col[]> = {
  questions: [
    { label: 'Asked', get: r => when(r.at) }, { label: 'Person', get: r => r.person }, { label: 'Looked for', get: r => questionText(r.asked), wrap: true },
    { label: 'Answer', get: r => answerText(r), wrap: true },
  ],
  fares: [
    { label: 'Route', get: r => `${r.origin}-${r.destination}` }, { label: 'Airline', get: r => r.airline || '' }, { label: 'Class', get: r => r.class || '' },
    { label: 'Return', get: r => money(r.currency, r.return), num: true }, { label: 'One way', get: r => money(r.currency, r.one_way), num: true },
    { label: 'Fare basis', get: r => r.fare_basis }, { label: 'Refund', get: r => (r.non_refundable ? 'Non-refundable' : 'See rules') },
    { label: 'Travel date', get: r => day(r.depart) }, { label: 'Seen', get: r => when(r.at) }, { label: 'Computer', get: r => r.computer },
  ],
  availability: [
    { label: 'Departs', get: r => day(r.depart) }, { label: 'Flight', get: r => r.flight }, { label: 'Route', get: r => [r.origin, r.destination].filter(Boolean).join('-') },
    { label: 'Leaves', get: r => r.dep_time || '' }, { label: 'Seats by class', get: r => Object.entries(r.seats || {}).map(x => x.join('')).join(' '), wrap: true },
    { label: 'Seen', get: r => when(r.at) }, { label: 'Computer', get: r => r.computer },
  ],
  records: [
    { label: 'Seen', get: r => when(r.at) }, { label: 'Computer', get: r => r.computer }, { label: 'From', get: r => KIND[r.kind] || r.kind },
    { label: 'Page', get: r => r.url, wrap: true }, { label: 'Sent', get: r => r.request, wrap: true }, { label: 'Characters', get: r => n(r.size).toLocaleString('en-AU'), num: true },
  ],
};

/** One step of a session in plain words. */
const step = (e: Row): { label: string; text: string } => {
  const d = e.data || {};
  if (e.type === 'command') return { label: typedLabel(e.txt), text: e.txt };
  if (e.type === 'price') return { label: e.txt === 'Quote' ? 'Price' : e.txt, text: [money(d.currency, d.total) || 'Total not shown', stopsOf(d).join(' – ') || d.route, d.fare_basis].filter(Boolean).join(' · ') };
  if (e.type === 'search') return { label: e.txt === 'Fare option' ? 'Fares offered' : e.txt, text: [`${d.part === 'true' ? 'one way ' : ''}from ${money(d.currency, d.low)}`, String(d.stops || '').replaceAll('-', ' – '), datesText(d.dates || [])].filter(Boolean).join(' · ') };
  if (e.type === 'fares') return { label: 'Fares seen', text: [e.txt, d.airline, count(d.count, 'fare'), d.low != null && `return from ${money(d.currency, d.low)}`, day(d.depart)].filter(Boolean).join(' · ') };
  if (e.type === 'seats') return { label: 'Seats seen', text: [e.txt, count(d.count, 'flight'), day(d.depart)].filter(Boolean).join(' · ') };
  return { label: 'Itinerary', text: [e.txt, day(d.depart)].filter(Boolean).join(' · ') };
};

export default function AmadeusPricesPage() {
  const params = useSearchParams(), router = useRouter();
  const sessionId = params.get('session') || '';
  const view: View = sessionId ? 'sessions' : ALL.find(t => t.key === params.get('view'))?.key || 'lowest';
  const [cabin, setCabin] = useState('');
  const [oneWay, setOneWay] = useState(false);
  const [computer, setComputer] = useState('');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [computers, setComputers] = useState<Row[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [shown, setShown] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [raw, setRaw] = useState<Row | null>(null);
  const [steps, setSteps] = useState<Row[] | null>(null);
  const [booked, setBooked] = useState<Row | null>(null);
  const latest = useRef('');

  const get = useCallback(async (path: string) => {
    const r = await fetch(`/api/admin/amadeus/${path}`, { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || 'Could not load');
    return j;
  }, []);

  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 350); return () => clearTimeout(t); }, [typed]);

  const load = useCallback(async () => {
    const mine = `${view}|${computer}|${q}`;
    latest.current = mine;
    try {
      const p = new URLSearchParams({ computer: view === 'computers' ? '' : computer, q: SEARCH[view] ? q : '' });
      const [list, pcs] = await Promise.all([get(`${view}?${p}`), get('computers')]);
      if (latest.current !== mine) return;
      setRows(list); setShown(view); setComputers(pcs); setErr(null);
    } catch (e: any) { if (latest.current === mine) setErr(e.message); }
  }, [view, computer, q, get]);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const post = async (path: string, body?: object) => {
    const r = await fetch(`/api/admin/amadeus/${path}`, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || 'That did not work');
    return j;
  };
  const rename = async (id: string, was: string, name: string) => {
    if (!name.trim() || name.trim() === was) return;
    try { await post('rename', { id, name }); await load(); } catch (e: any) { setErr(e.message); }
  };
  const again = async () => {
    setMsg('Reading everything again…');
    try { const j = await post('reprocess'); setMsg(`${j.records} records read again`); await load(); }
    catch (e: any) { setMsg(null); setErr(e.message); }
  };
  const showRaw = async (id?: string) => {
    if (!id) return;
    try { setRaw(await get(`record?id=${encodeURIComponent(id)}`)); } catch (e: any) { setErr(e.message); }
  };
  const ready = rows !== null && shown === view;
  const current = sessionId && ready ? findSession(rows, sessionId) : undefined;
  const showSteps = async (x: Row) => {
    try { setSteps(await get(`session?${new URLSearchParams({ computer: x.device, from: x.at, to: x.ended })}`)); } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { setSteps(null); }, [sessionId]);

  const prices = () => groupTrips(rows!).map(t => (
    <section key={t.key} className="c-card" style={{ marginBottom: 16 }}>
      <div className="c-card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong style={{ fontSize: 15 }}>{t.stops.join(' – ')}</strong>
          <span style={{ ...muted, marginLeft: 10, fontSize: 13 }}>{t.dates.map((d, i) => day(d, i === t.dates.length - 1)).join(' → ')}</span>
        </div>
        <span style={{ fontSize: 13 }}>{count(t.rows.length, 'price')}{t.low != null && <> · {t.rows.length > 1 ? 'from ' : ''}<strong>{money(t.currency, t.low)}</strong></>}</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="c-table">
          <thead><tr>{['Total', 'Airline', 'Class', 'Flights', 'Fare basis', 'Ticket by', 'Seen'].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i} onClick={() => showRaw(r.record_id)} style={{ cursor: 'pointer' }}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <strong>{money(r.currency, r.total) || 'Not shown'}</strong>
                  {r.base != null && <div style={{ ...muted, fontSize: 12 }}>Fare {money(r.base_currency, r.base)}</div>}
                  {r.what && r.what !== 'Quote' && <div style={{ ...muted, fontSize: 12 }}>{r.what}{r.info?.part ? ', one way' : ''}</div>}
                </td>
                <td>{[...new Set((r.segments || []).map((f: Row) => String(f.flight || '').slice(0, 2)))].join(', ')}</td>
                <td>{r.classes || (r.info?.rebook ? 'Needs another class' : '')}{r.info?.cabin && <div style={{ ...muted, fontSize: 12 }}>{cabinLabel(r)}</div>}</td>
                <td style={{ whiteSpace: 'pre', fontSize: 13 }}>{flights(r)}</td>
                <td>{r.fare_basis}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{day(r.ticket_by)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{when(r.at)}<div style={{ ...muted, fontSize: 12 }}>{r.computer}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  ));

  const price = (r: Row) => <><strong style={{ whiteSpace: 'nowrap' }}>{money(r.currency, r.total)}</strong>{priceNotes(r).map(n => <div key={n} style={{ ...muted, fontSize: 12 }}>{n}</div>)}</>;
  const nowrap = { whiteSpace: 'nowrap' } as const;
  const bookedButton = (r: Row) => justBookedFrom(r) && <button className="c-btn" title="Send this trip to the website's Just Booked review" onClick={() => setBooked(r)}>Just Booked</button>;

  const lowest = () => {
    // Latest seen first; prices seen at the same time stay cheapest first.
    const list = rows!.filter(r => !!r.info.part === oneWay && (!cabin || cabinOf(r) === cabin)).sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
    if (!list.length) return <div style={{ ...muted, fontSize: 13 }}>No prices match.</div>;
    return (
      <section className="c-card" style={{ overflowX: 'auto' }}>
        <table className="c-table">
          <thead><tr>{['Trip', 'Lowest per adult', 'Airline', 'Cabin', 'Travel dates', 'Seen', '', ''].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
          <tbody>{list.map((r, i) => (
            <tr key={i}>
              <td style={nowrap}><strong>{r.info.stops.replaceAll('-', ' – ')}</strong></td>
              <td>{price(r)}</td><td>{airlineName(r.info.airline)}</td><td>{cabinLabel(r)}</td>
              <td style={nowrap}>{datesText(r.info.dates)}</td><td style={nowrap}>{when(r.at)}</td>
              <td style={nowrap}><Link href={sessionLink(r.device, r.at)} style={{ color: 'var(--c-accent)' }}>Open session</Link></td>
              <td style={nowrap}>{bookedButton(r)}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
    );
  };

  const best = (t: Lowest) => (
    <div key={t.key} style={{ marginTop: 8, fontSize: 14 }}>
      <strong>{t.stops.join(' – ')}</strong>{t.oneWay && <span style={muted}> one way</span>}
      {t.best.map((r, i) => (
        <div key={i} style={{ marginTop: 2 }}>
          Lowest {cabinOf(r).toLowerCase() || 'price'}: <strong>{money(r.currency, r.total)}</strong> {airlineName(r.info.airline)} <span style={muted}>{datesText(r.info.dates)}{priceNotes(r).map(n => `, ${n[0].toLowerCase()}${n.slice(1)}`).join('')}</span>
        </div>
      ))}
    </div>
  );
  const tripsOf = (x: Row) => { const all = lowestByTrip(x.quotes || []), whole = all.filter(t => !t.oneWay); return { all, main: whole.length ? whole : all }; };

  const sessions = () => {
    const priced = rows!.filter(x => (x.quotes || []).length), rest = rows!.length - priced.length;
    return (
      <>
        {priced.map(x => {
          const { main } = tripsOf(x);
          return (
            <section key={`${x.device}|${x.at}`} className="c-card" style={{ marginBottom: 12, padding: '14px 16px' }}>
              <div><strong>{span(x.at, x.ended)}</strong><span style={{ ...muted, marginLeft: 10 }}>{x.computer}</span></div>
              {main.slice(0, 3).map(best)}
              {main.length > 3 && <div style={{ ...muted, fontSize: 13, marginTop: 8 }}>and {count(main.length - 3, 'more trip')}</div>}
              <div style={{ marginTop: 10, fontSize: 13 }}><Link href={sessionLink(x.device, x.at)} style={{ color: 'var(--c-accent)' }}>Open session</Link></div>
            </section>
          );
        })}
        {rest > 0 && <p style={{ ...muted, fontSize: 13 }}>{count(rest, 'session')} with no prices not shown.</p>}
      </>
    );
  };

  const oneSession = (x: Row) => {
    const { all } = tripsOf(x), list = steps?.filter(e => e.type !== 'command' || !isScroll(e.txt));
    return (
      <>
        <h2 style={{ fontSize: 17, fontWeight: 600, margin: '0 0 2px' }}>{span(x.at, x.ended)}</h2>
        <div style={{ ...muted, fontSize: 13, marginBottom: 14 }}>{x.computer}</div>
        {!all.length && <div style={{ ...muted, fontSize: 13 }}>No prices in this session.</div>}
        {all.map(t => (
          <section key={t.key} className="c-card" style={{ marginBottom: 14 }}>
            <div className="c-card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 15 }}>{t.stops.join(' – ')}</strong>
              <span style={{ ...muted, fontSize: 13 }}>{t.oneWay ? 'One way only, not a return price' : 'Lowest for each airline and cabin'}</span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="c-table">
                <thead><tr>{['Airline', 'Lowest per adult', 'Cabin', 'Travel dates', 'Booking class', 'Fare basis', ''].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                <tbody>{t.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{airlineName(r.info.airline)}</td><td>{price(r)}</td><td>{cabinLabel(r)}</td>
                    <td style={nowrap}>{datesText(r.info.dates)}</td><td>{r.classes}</td><td>{r.fare_basis}</td>
                    <td style={nowrap}>{bookedButton(r)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        ))}
        <button className="c-btn" onClick={() => (steps ? setSteps(null) : showSteps(x))}>{steps ? 'Hide steps' : 'Show every step'}</button>
        {list && (
          <section className="c-card" style={{ marginTop: 12, maxHeight: 560, overflow: 'auto' }}>
            <table className="c-table"><tbody>
              {list.map((e, i) => {
                const y = step(e);
                return (
                  <tr key={i} onClick={() => showRaw(e.record_id)} style={{ cursor: 'pointer' }}>
                    <td style={{ ...nowrap, ...muted }}>{when(e.at)}</td>
                    <td style={{ ...nowrap, fontWeight: e.type === 'price' ? 700 : 500 }}>{y.label}</td>
                    <td style={{ overflowWrap: 'anywhere' }}>{y.text}</td>
                  </tr>
                );
              })}
            </tbody></table>
          </section>
        )}
      </>
    );
  };

  const computerList = () => rows!.map(c => {
    const s = status(c), skip = skipped(c);
    return (
      <section key={c.id} className="c-card" style={{ marginBottom: 12, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <input key={c.computer} className="c-input" style={{ width: 220 }} aria-label="Computer name" defaultValue={c.computer} maxLength={80}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => rename(c.id, c.computer, e.target.value)} />
          <span className={`c-pill ${s.ok ? 'c-pill-success' : 'c-pill-warn'}`}>{s.label}</span>
          <span style={{ fontSize: 13 }}>{s.text}</span>
        </div>
        <div style={{ ...muted, fontSize: 13, marginTop: 8 }}>
          {[count(c.pricing, 'price'), count(c.fares, 'fare'), count(c.availability, 'flight checked', 'flights checked'), `last seen ${when(c.at)}`, `plugin ${c.version || 'first version'}`].join(' · ')}
        </div>
        {skip && <div style={{ fontSize: 13, marginTop: 6, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>Pages skipped: {skip}</div>}
      </section>
    );
  });

  const table = (cols: Col[]) => (
    <div style={{ overflowX: 'auto' }}>
      <table className="c-table">
        <thead><tr>{cols.map(c => <th key={c.label} className={c.num ? 'num' : undefined}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows!.map((r, i) => (
            <tr key={i} onClick={() => showRaw(r.record_id)} style={{ cursor: 'pointer' }}>
              {cols.map(c => <td key={c.label} className={c.num ? 'num' : undefined} style={c.wrap ? { minWidth: 190, maxWidth: 420, overflowWrap: 'anywhere' } : { whiteSpace: 'nowrap' }}>{c.get(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const go = (v: View) => { setTyped(''); setQ(''); router.push(`${PATH}?view=${v}`); };
  const technical = MORE.some(t => t.key === view);
  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Amadeus prices</h1>
          <p className="c-page-sub">The lowest prices our consultants found in Amadeus.</p>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div className="c-tabs" role="tablist" style={{ flex: 1, minWidth: 0, overflowX: 'auto' }}>
          {TABS.map(t => (
            <button key={t.key} role="tab" aria-selected={view === t.key} className={`c-tab${view === t.key ? ' is-active' : ''}`}
              style={{ background: 'none', borderTop: 0, borderLeft: 0, borderRight: 0, font: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap' }}
              onClick={() => go(t.key)}>{t.label}</button>
          ))}
        </div>
        <select className="c-select" style={{ width: 'auto' }} aria-label="More" value={technical ? view : ''} onChange={e => go((e.target.value || 'lowest') as View)}>
          <option value="">More</option>
          {MORE.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </div>

      {!sessionId && view !== 'computers' && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
          {SEARCH[view] && <input className="c-input" type="search" style={{ flex: '1 1 260px', maxWidth: 460 }} aria-label="Search" placeholder={SEARCH[view]} value={typed} maxLength={100} onChange={e => setTyped(e.target.value)} />}
          {view === 'lowest' && (
            <>
              <select className="c-select" style={{ width: 'auto' }} aria-label="Cabin" value={cabin} onChange={e => setCabin(e.target.value)}>
                <option value="">All cabins</option><option>Business</option><option>First</option><option value="Business + First">Business and first mixed</option>
              </select>
              <select className="c-select" style={{ width: 'auto' }} aria-label="Return or one way" value={oneWay ? '1' : ''} onChange={e => setOneWay(!!e.target.value)}>
                <option value="">Whole trip</option><option value="1">One direction only</option>
              </select>
            </>
          )}
          {(computers.length > 1 || computer) && (
            <select className="c-select" style={{ width: 'auto' }} aria-label="Computer" value={computer} onChange={e => { setRows(null); setComputer(e.target.value); }}>
              <option value="">All computers</option>
              {computers.map(c => <option key={c.id} value={c.id}>{c.computer}</option>)}
            </select>
          )}
          {view === 'records' && <button className="c-btn" onClick={again} title="After we improve how results are read">Read everything again</button>}
          {view === 'records' && msg && <span style={{ ...muted, fontSize: 13, alignSelf: 'center' }}>{msg}</span>}
        </div>
      )}
      {sessionId && <p style={{ margin: '0 0 14px', fontSize: 13 }}><Link href={`${PATH}?view=sessions`} style={{ color: 'var(--c-accent)' }}>← All sessions</Link></p>}

      {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
      {!ready && !err && <div style={{ ...muted, fontSize: 13 }}>Loading…</div>}
      {ready && sessionId && (current ? oneSession(current) : <div style={{ ...muted, fontSize: 13 }}>This session was not found.</div>)}
      {ready && !sessionId && rows.length === 0 && <div style={{ ...muted, fontSize: 13 }}>{SEARCH[view] && q ? `Nothing found for "${q}".` : EMPTY[view]}</div>}
      {ready && !sessionId && rows.length > 0 && (
        <Fragment key={view}>
          {view === 'lowest' ? lowest() : view === 'pricing' ? prices() : view === 'sessions' ? sessions() : view === 'computers' ? computerList() : table(COLS[view])}
          {technical && view !== 'computers' && rows.length >= (view === 'pricing' ? 1000 : 500) && <p style={{ ...muted, fontSize: 13 }}>Showing the newest {rows.length}. Search to find older ones.</p>}
        </Fragment>
      )}

      {booked && <JustBookedForm row={booked} onClose={() => setBooked(null)} />}

      {raw && (
        <div role="dialog" aria-modal="true" aria-label="Full result" onClick={() => setRaw(null)} onKeyDown={e => { if (e.key === 'Escape') setRaw(null); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'grid', placeItems: 'center', zIndex: 100 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--c-bg)', borderRadius: 8, padding: 20, width: 'min(1000px, 92vw)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong>What Amadeus showed, {raw.at ? when(raw.at) : ''}</strong><button className="c-btn" autoFocus onClick={() => setRaw(null)}>Close</button>
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12, maxHeight: '68vh', overflow: 'auto', margin: 0 }}>
              {raw.request ? `SENT\n${raw.request}\n\n` : ''}{`RESULT\n${String(raw.response || '').replaceAll('\\n', '\n')}`}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
