'use client';

/**
 * Rates calendar for one room: a month at a time, each night showing the net
 * price, rooms free and any minimum stay. Click a night, then another, to
 * pick a range; the form fills that range (or only the weekdays ticked).
 * Leave a field empty to keep what is there.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, jsonInit, type Property } from './directApi';

type Day = {
  day: string; set: boolean; units: number | null; closed: boolean; minStay: number | null;
  booked: number; free: number; prices: Record<string, number | null>;
};
type Cal = { plans: { id: number; name: string }[]; days: Day[] };

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// API weekday numbers are Sunday = 0; the grid starts on Monday.
const DOW_API = [1, 2, 3, 4, 5, 6, 0];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1));
const addDays = (s: string, n: number) => iso(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000));
const longDay = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function RatesCalendar({ prop, onError }: { prop: Property; onError: (m: string | null) => void }) {
  const rooms = prop.rooms.filter((r) => r.active);
  const [roomId, setRoomId] = useState<number | null>(rooms[0]?.id ?? null);
  const today = new Date();
  const [ym, setYm] = useState({ y: today.getUTCFullYear(), m: today.getUTCMonth() });
  const [cal, setCal] = useState<Cal | null>(null);
  const [planId, setPlanId] = useState<number | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [units, setUnits] = useState('');
  const [minStay, setMinStay] = useState('');
  const [open, setOpen] = useState<'' | 'open' | 'closed'>('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (roomId == null || !rooms.some((r) => r.id === roomId)) setRoomId(rooms[0]?.id ?? null);
  }, [rooms, roomId]);

  const range = useMemo(() => {
    const first = monthStart(ym.y, ym.m);
    const last = new Date(Date.UTC(ym.y, ym.m + 1, 0));
    return { from: iso(first), to: iso(last), lead: (first.getUTCDay() + 6) % 7 };
  }, [ym]);

  const load = useCallback(async () => {
    if (roomId == null) return;
    try {
      const c: Cal = await api(`rooms/${roomId}/calendar?from=${range.from}&to=${range.to}`);
      setCal(c);
      setPlanId((cur) => (cur && c.plans.some((p) => p.id === cur) ? cur : c.plans[0]?.id ?? null));
    } catch (e: any) { onError(e.message); }
  }, [roomId, range, onError]);
  useEffect(() => { void load(); }, [load]);

  // First click picks a night; a second click makes it a range.
  const [anchorOnly, setAnchorOnly] = useState(true);
  const click = (d: string) => {
    if (anchorOnly) { setFrom(d); setTo(d); setAnchorOnly(false); }
    else { if (d < from) { setTo(from); setFrom(d); } else setTo(d); setAnchorOnly(true); }
  };

  const apply = async () => {
    if (roomId == null || !from || !to) return;
    setSaving(true); setDone(null); onError(null);
    const body: Record<string, unknown> = { from, to, weekdays: days };
    if (units !== '') body.units = Number(units);
    if (minStay !== '') body.min_stay = Number(minStay);
    if (open) body.closed = open === 'closed';
    const p = Object.fromEntries(Object.entries(prices).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
    if (Object.keys(p).length) body.prices = p;
    if (Object.keys(body).length === 3) { setSaving(false); onError('Enter a price, a number of rooms, a minimum stay, or open/close.'); return; }
    try {
      await api(`rooms/${roomId}/calendar`, jsonInit('POST', body));
      setDone(from === to ? `Saved ${longDay(from)}.` : `Saved ${longDay(from)} to ${longDay(to)}.`);
      setPrices({}); setUnits(''); setMinStay(''); setOpen('');
      await load();
    } catch (e: any) { onError(e.message); } finally { setSaving(false); }
  };

  const shift = (n: number) => setYm(({ y, m }) => { const d = new Date(Date.UTC(y, m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const monthLabel = monthStart(ym.y, ym.m).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const todayIso = iso(today);
  const plans = cal?.plans || [];

  if (!rooms.length) {
    return (
      <div className="c-card" style={{ marginBottom: 24 }}>
        <div className="c-card-head"><h2 className="c-card-title">Rates calendar</h2></div>
        <p style={{ margin: 0, padding: 16, fontSize: 13.5, color: 'var(--c-fg-soft)' }}>Add a room first.</p>
      </div>
    );
  }

  return (
    <div className="c-card" style={{ marginBottom: 24 }}>
      <div className="c-card-head" style={{ gap: 12, flexWrap: 'wrap' }}>
        <h2 className="c-card-title">Rates calendar</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label className="c-label" htmlFor="cal-room" style={{ margin: 0 }}>Room</label>
          <select id="cal-room" className="c-select" value={roomId ?? ''} onChange={(e) => setRoomId(Number(e.target.value))}>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {plans.length > 1 && (
            <>
              <label className="c-label" htmlFor="cal-plan" style={{ margin: 0 }}>Show</label>
              <select id="cal-plan" className="c-select" value={planId ?? ''} onChange={(e) => setPlanId(Number(e.target.value))}>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 0 }}>
        <div style={{ padding: 16, borderRight: '1px solid var(--c-line-soft)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <button className="c-btn" onClick={() => shift(-1)} aria-label="Previous month">Previous</button>
            <strong style={{ fontSize: 15 }}>{monthLabel}</strong>
            <button className="c-btn" onClick={() => shift(1)} aria-label="Next month">Next</button>
          </div>
          {plans.length === 0 && <p style={{ fontSize: 13, color: 'var(--c-warn)', margin: '0 0 10px' }}>This room has no rate plan yet. Add one above to set prices.</p>}
          <div role="grid" aria-label={`Rates for ${monthLabel}`} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
            {DOW.map((d) => <div key={d} style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-fg-soft)', textAlign: 'center', padding: '2px 0' }}>{d}</div>)}
            {Array.from({ length: range.lead }).map((_, i) => <div key={`lead${i}`} />)}
            {(cal?.days || []).map((d) => {
              const price = planId != null ? d.prices[planId] : null;
              const selected = from && to && d.day >= from && d.day <= to;
              const past = d.day < todayIso;
              const sellable = d.set && !d.closed && d.free > 0 && price != null;
              return (
                <button key={d.day} type="button" onClick={() => click(d.day)} aria-pressed={!!selected}
                  aria-label={`${longDay(d.day)}: ${price != null ? `${prop.currency} ${price}` : 'no price'}, ${d.closed ? 'closed' : `${d.free} free`}`}
                  style={{
                    textAlign: 'left', padding: '6px 7px', minHeight: 66, borderRadius: 6, cursor: 'pointer', font: 'inherit',
                    border: `1px solid ${selected ? 'var(--c-accent)' : 'var(--c-line-soft)'}`,
                    background: selected ? 'var(--c-accent-soft)' : d.closed ? 'repeating-linear-gradient(135deg, var(--c-bg-soft) 0 6px, transparent 6px 12px)' : 'var(--c-bg)',
                    opacity: past ? 0.45 : 1,
                  }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--c-fg-soft)' }}>
                    <span>{Number(d.day.slice(8))}</span>
                    {d.minStay && d.minStay > 1 ? <span title="Minimum stay">{d.minStay}+</span> : null}
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: sellable ? 'var(--c-fg)' : 'var(--c-fg-muted)', marginTop: 2 }}>
                    {price != null ? price.toLocaleString('en-AU', { maximumFractionDigits: 2 }) : '—'}
                  </div>
                  <div style={{ fontSize: 11.5, color: d.closed ? 'var(--c-danger)' : d.set && d.free === 0 ? 'var(--c-warn)' : 'var(--c-fg-soft)' }}>
                    {!d.set ? 'Not for sale' : d.closed ? 'Closed' : d.free === 0 ? 'Full' : `${d.free} of ${d.units} free`}
                  </div>
                </button>
              );
            })}
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--c-fg-soft)', margin: '10px 0 0' }}>
            Net {prop.currency} per night for one room. Click a night, then another, to pick dates. A small number in the corner is the minimum stay.
          </p>
        </div>

        <div style={{ padding: 16 }} className="c-settings">
          <h3 className="c-settings-title">{from ? (from === to ? longDay(from) : `${longDay(from)} to ${longDay(to)}`) : 'Pick dates'}</h3>
          <div className="c-settings-pair">
            <div>
              <label className="c-label" htmlFor="f-from">From</label>
              <input id="f-from" className="c-input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} style={{ width: '100%' }} />
            </div>
            <div>
              <label className="c-label" htmlFor="f-to">To</label>
              <input id="f-to" className="c-input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} style={{ width: '100%' }} />
            </div>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="c-label">Days</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 3 }}>
              {DOW.map((d, i) => {
                const n = DOW_API[i];
                const on = days.includes(n);
                return (
                  <button key={d} type="button" className="c-btn" aria-pressed={on}
                    onClick={() => setDays(on ? days.filter((x) => x !== n) : [...days, n])}
                    style={{ padding: '4px 0', fontSize: 12, justifyContent: 'center', background: on ? 'var(--c-accent-soft)' : undefined, borderColor: on ? 'var(--c-accent)' : undefined }}>{d}</button>
                );
              })}
            </div>
          </fieldset>
          {plans.map((p) => (
            <div key={p.id}>
              <label className="c-label" htmlFor={`f-price-${p.id}`}>{plans.length > 1 ? `${p.name}: net` : 'Net'} {prop.currency} per night</label>
              <input id={`f-price-${p.id}`} className="c-input" type="number" min={0} step="0.01" placeholder="Keep as is"
                value={prices[p.id] ?? ''} onChange={(e) => setPrices({ ...prices, [p.id]: e.target.value })} style={{ width: '100%' }} />
            </div>
          ))}
          <div className="c-settings-pair">
            <div>
              <label className="c-label" htmlFor="f-units">Rooms for sale</label>
              <input id="f-units" className="c-input" type="number" min={0} placeholder="Keep as is" value={units} onChange={(e) => setUnits(e.target.value)} style={{ width: '100%' }} />
            </div>
            <div>
              <label className="c-label" htmlFor="f-min">Minimum nights</label>
              <input id="f-min" className="c-input" type="number" min={1} placeholder="Keep as is" value={minStay} onChange={(e) => setMinStay(e.target.value)} style={{ width: '100%' }} />
            </div>
          </div>
          <div>
            <label className="c-label" htmlFor="f-open">Open or closed</label>
            <select id="f-open" className="c-select" value={open} onChange={(e) => setOpen(e.target.value as '' | 'open' | 'closed')} style={{ width: '100%' }}>
              <option value="">Keep as is</option>
              <option value="open">Open</option>
              <option value="closed">Closed (stop selling)</option>
            </select>
          </div>
          <button className="c-btn c-btn-primary" disabled={saving || !from || !to || !days.length} onClick={() => void apply()}>
            {saving ? 'Saving…' : 'Save these dates'}
          </button>
          {done && <div role="status" style={{ fontSize: 13, color: 'var(--c-success)' }}>{done}</div>}
        </div>
      </div>
    </div>
  );
}
