'use client';

/**
 * "Try it" inside the rule editor: runs one sample search twice, with every
 * saved rule minus this one and with the draft in place, and lists what the
 * draft changed. Nothing is saved; the engine accepts a draft rule list.
 */
import { useState } from 'react';
import { Play, Plus, Minus, ArrowRight } from 'lucide-react';
import { api, type Rule } from './_shared';

// A sample airport for region and country codes, so a rule written for
// "Europe" can still be tried on a real route with simulation data.
const SAMPLE: Record<string, string> = {
  EUROPE: 'LHR', GB: 'LHR', FR: 'CDG', IT: 'FCO', DE: 'MUC', ES: 'BCN', GR: 'ATH', CH: 'ZRH', NL: 'AMS', PT: 'LIS', TR: 'IST',
  MIDDLE_EAST: 'DXB', AE: 'DXB', QA: 'DOH', NORTH_ASIA: 'HND', JP: 'HND', HK: 'HKG', SOUTH_EAST_ASIA: 'SIN', SG: 'SIN',
  NORTH_AMERICA: 'LAX', US: 'LAX', CA: 'YVR', SOUTH_AMERICA: 'SCL', CL: 'SCL', AR: 'EZE', BR: 'GRU',
  INDIAN_SUBCONTINENT: 'DEL', ID: 'DPS', NZ: 'AKL', AU: 'SYD',
};
const pick = (codes: string[] | undefined, fallback: string) => {
  for (const c of codes || []) {
    if (/^[A-Z]{3}$/.test(c)) return c;
    if (SAMPLE[c]) return SAMPLE[c];
  }
  return fallback;
};

const money = (n?: number) => (typeof n === 'number' ? `$${Math.round(n).toLocaleString('en-AU')}` : '—');
const keyOf = (o: any) => `${o.channel}|${o.slices.map((s: any) => s.segments.map((g: any) => `${g.marketingAirline?.code}${g.flightNumber}`).join('-')).join('/')}`;
const label = (o: any) => `${o.validatingCarrier?.name || o.validatingCarrier?.code} ${o.slices?.[0]?.segments?.map((g: any) => `${g.marketingAirline?.code}${g.flightNumber}`).join(' ')}`;

type Run = { offers: any[]; searches: any[]; trace: any[] };

export function TryIt({ draft, rules }: { draft: Rule; rules: Rule[] }) {
  const c = draft.conditions || {};
  const senior = !!(draft.action?.seniorCarriers?.length || draft.action?.seniorFare);
  const [q, setQ] = useState({
    origin: pick(c.origins, 'SYD'),
    destination: pick(c.destinations, 'LHR'),
    cabin: c.cabins?.[0] || 'business',
    departDate: '2027-05-10', returnDate: '2027-05-28',
    adults: senior ? 2 : 1, ages: senior ? '62, 58' : '',
    audience: c.audience || 'cug',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ without: Run; with: Run } | null>(null);

  const run = async () => {
    setBusy(true); setErr(null);
    const others = rules.filter((r) => r.id !== draft.id);
    const withDraft = [...others, { ...draft, active: true }];
    const body = (rs: Rule[]) => JSON.stringify({
      tripType: 'RT', origin: q.origin, destination: q.destination, departDate: q.departDate, returnDate: q.returnDate,
      cabin: q.cabin, adults: q.adults, audience: q.audience,
      adultAges: q.ages.split(/[\s,]+/).map(Number).filter((n) => n >= 12 && n <= 120),
      rules: rs,
    });
    try {
      const [a, b] = await Promise.all([api('/search', { method: 'POST', body: body(others) }), api('/search', { method: 'POST', body: body(withDraft) })]);
      setRes({ without: a.data, with: b.data });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const set = (k: string, v: any) => setQ({ ...q, [k]: v });
  const diff = res && (() => {
    const before = new Map(res.without.offers.map((o: any, i: number) => [keyOf(o), { o, i }]));
    const after = new Map(res.with.offers.map((o: any, i: number) => [keyOf(o), { o, i }]));
    const added = res.with.offers.filter((o: any) => !before.has(keyOf(o)));
    const removed = res.without.offers.filter((o: any) => !after.has(keyOf(o)));
    const changed = res.with.offers.flatMap((o: any) => {
      const b = before.get(keyOf(o));
      if (!b) return [];
      const dp = Math.round(o.price.total.amount - b.o.price.total.amount);
      const di = after.get(keyOf(o))!.i - b.i;
      return dp || di ? [{ o, dp, from: b.i + 1, to: after.get(keyOf(o))!.i + 1 }] : [];
    });
    const cheapest = (r: Run) => (r.offers.length ? Math.min(...r.offers.map((o: any) => o.price.total.amount)) : undefined);
    const mine = res.with.trace.filter((t: any) => t.ruleId === draft.id).map((t: any) => t.effect);
    return { added, removed, changed, mine, cheapest: [cheapest(res.without), cheapest(res.with)], searches: [res.without.searches.length, res.with.searches.length] };
  })();

  return (
    <section className="c-tryit" aria-labelledby="tryit-title">
      <h3 id="tryit-title" style={{ fontSize: 13.5, margin: '0 0 4px', fontWeight: 650 }}>Test this rule on a sample search</h3>
      <div className="c-field-help" style={{ marginBottom: 10 }}>Runs the same search twice: once with your current rules, once with this rule added. Then lists the fares it adds, removes, reprices or moves. Nothing is saved.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 8, alignItems: 'end' }}>
        <div><label className="c-label" htmlFor="ti-o">From</label><input id="ti-o" className="c-input" value={q.origin} maxLength={3} onChange={(e) => set('origin', e.target.value.toUpperCase())} /></div>
        <div><label className="c-label" htmlFor="ti-d">To</label><input id="ti-d" className="c-input" value={q.destination} maxLength={3} onChange={(e) => set('destination', e.target.value.toUpperCase())} /></div>
        <div><label className="c-label" htmlFor="ti-dep">Depart</label><input id="ti-dep" className="c-input" type="date" value={q.departDate} onChange={(e) => set('departDate', e.target.value)} /></div>
        <div><label className="c-label" htmlFor="ti-ret">Return</label><input id="ti-ret" className="c-input" type="date" value={q.returnDate} onChange={(e) => set('returnDate', e.target.value)} /></div>
        <div><label className="c-label" htmlFor="ti-cab">Cabin</label>
          <select id="ti-cab" className="c-select" value={q.cabin} onChange={(e) => set('cabin', e.target.value)}>
            <option value="economy">Economy</option><option value="premium_economy">Premium economy</option><option value="business">Business</option><option value="first">First</option>
          </select></div>
        {senior && <div><label className="c-label" htmlFor="ti-ages">Adult ages</label><input id="ti-ages" className="c-input" value={q.ages} onChange={(e) => { const a = e.target.value; setQ({ ...q, ages: a, adults: Math.max(1, a.split(/[\s,]+/).filter(Boolean).length) }); }} /></div>}
        <button className="c-btn c-btn-primary" onClick={run} disabled={busy} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
          <Play size={13} /> {busy ? 'Comparing…' : 'Compare'}
        </button>
      </div>
      {err && <div className="c-error" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      {diff && (
        <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
            <span className="c-pill c-pill-muted">Current rules: {res!.without.offers.length} fares, from {money(diff.cheapest[0])}</span>
            <ArrowRight size={13} aria-hidden />
            <span className="c-pill c-pill-accent">With this rule: {res!.with.offers.length} fares, from {money(diff.cheapest[1])}</span>
            {diff.searches[1] !== diff.searches[0] && <span className="c-field-help">{diff.searches[1] - diff.searches[0] > 0 ? '+' : ''}{diff.searches[1] - diff.searches[0]} searches (look-to-book)</span>}
          </div>
          {diff.mine.length > 0 && <div className="c-field-help">This rule: {diff.mine.join('; ')}</div>}
          {diff.added.length + diff.removed.length + diff.changed.length === 0 ? (
            <div className="c-field-help">No change on this search. Try a route, cabin or date the rule is meant for.</div>
          ) : (
            <ul className="c-why" style={{ fontSize: 13, gap: 5 }}>
              {diff.added.slice(0, 6).map((o: any) => <li key={`a${keyOf(o)}`}><Plus size={13} style={{ color: 'var(--c-success, #157f3b)' }} aria-hidden /><span>{label(o)} · {money(o.price.total.amount)} <span className="c-field-help">new</span></span></li>)}
              {diff.removed.slice(0, 6).map((o: any) => <li key={`r${keyOf(o)}`}><Minus size={13} style={{ color: 'var(--c-danger, #b42318)' }} aria-hidden /><span>{label(o)} · {money(o.price.total.amount)} <span className="c-field-help">removed</span></span></li>)}
              {diff.changed.slice(0, 6).map(({ o, dp, from, to }: any) => (
                <li key={`c${keyOf(o)}`}><ArrowRight size={13} aria-hidden /><span>{label(o)} · {dp ? `${dp > 0 ? '+' : '−'}${money(Math.abs(dp))}` : ''}{dp && from !== to ? ', ' : ''}{from !== to ? `#${from} → #${to}` : ''}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
