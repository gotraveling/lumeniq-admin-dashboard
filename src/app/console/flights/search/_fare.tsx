'use client';

/**
 * Fares the way people read them on Google Flights: logo, times, duration and
 * stops per direction, then the price. Staff also see channel, fare type,
 * profile and net + markup on the same line.
 */
import { useState } from 'react';
import { CABIN_LABEL } from '../_shared';

const money = (n?: number) => (typeof n === 'number' ? `$${n.toLocaleString('en-AU', { maximumFractionDigits: 0 })}` : '—');
const hm = (iso?: string) => (iso ? iso.slice(11, 16) : '');
const dur = (m?: number) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '');
const dayDiff = (a?: string, b?: string) => (a && b ? Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5) : 0);

/** Airline logo from Google's public logo set; the code shows if it has none. */
export function AirlineLogo({ code, size = 28 }: { code?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!code) return null;
  if (failed) return <span className="c-logo-fallback" style={{ width: size, height: size }}>{code}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`https://www.gstatic.com/flights/airline_logos/70px/${code}.png`} alt="" width={size} height={size}
      style={{ objectFit: 'contain', borderRadius: 4, flexShrink: 0 }} onError={() => setFailed(true)} />
  );
}

/** One direction: 09:15 – 06:20+1 · SYD–LHR · 23h 05m · 1 stop (DXB). */
function Leg({ s, label }: { s: any; label: string }) {
  const segs = s.segments || [];
  const first = segs[0]; const last = segs[segs.length - 1];
  const plus = dayDiff(first?.departAt, last?.arriveAt);
  const stops = segs.length - 1;
  const via = segs.slice(0, -1).map((g: any) => g.destination?.code).join(', ');
  return (
    <div className="leg">
      <span className="dir">{label}</span>
      <span className="times">{hm(first?.departAt)} – {hm(last?.arriveAt)}{plus > 0 && <sup>+{plus}</sup>}</span>
      <span className="route">{first?.origin?.code}–{last?.destination?.code}</span>
      <span className="dur">{dur(s.durationMinutes)}</span>
      <span className={`stops${stops === 0 ? ' direct' : ''}`}>{stops === 0 ? 'Non-stop' : `${stops} stop${stops > 1 ? 's' : ''}`}{via && <span className="via"> {via}</span>}</span>
      <span className="flights">{segs.map((g: any) => `${g.marketingAirline?.code}${g.flightNumber}`).join(' · ')}</span>
    </div>
  );
}

export function FareRow({ o, i, staff, adults, onOpen }: { o: any; i: number; staff: boolean; adults: number; onOpen: () => void }) {
  const code = o.validatingCarrier?.code;
  return (
    <div className="c-fare" role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}
      aria-label={`Fare ${i + 1}: ${o.validatingCarrier?.name || code} ${money(o.price?.total?.amount)}`}>
      <AirlineLogo code={code} />
      <div className="main">
        <div className="who">
          <strong>{o.validatingCarrier?.name || code}</strong>
          <span className="c-pill c-pill-muted">{CABIN_LABEL[o.cabin] || o.cabin}</span>
          {o.mixedCabin && <span className="c-pill c-pill-warn">Mixed cabin</span>}
          {staff && <span className={`c-pill ${o.channel === 'NDC' || o.channel === 'WEB' ? 'c-pill-accent' : 'c-pill-muted'}`}>{o.channel === 'EDIFACT' ? 'GDS' : o.channel}</span>}
          {staff && o.fareType && <span className={`c-pill ${o.fareType === 'published' ? 'c-pill-muted' : o.fareType === 'two one-ways' ? 'c-pill-warn' : 'c-pill-success'}`} style={{ textTransform: 'capitalize' }}>{o.fareType}</span>}
          {staff && o.profile && <span className="c-code" title="Profile that found it">{o.profile}</span>}
          {staff && o.drillDownOnly && <span className="c-pill c-pill-accent" title="Only an extra search found this">Extra search</span>}
          {o.conditions?.bagsLabel && <span className="c-field-help">{o.conditions.bagsLabel}</span>}
        </div>
        {(o.slices || []).map((s: any, si: number) => <Leg key={si} s={s} label={si === 0 ? 'Out' : 'Back'} />)}
      </div>
      <div className="price">
        <strong>{money(o.price?.total?.amount)}</strong>
        {adults > 1 && <span className="c-field-help">{money(o.price?.perPassenger?.amount)} each</span>}
        {staff && o.pricing && <span className="c-field-help">net {money(o.pricing.net)} + {money(o.pricing.markup)}</span>}
      </div>
    </div>
  );
}

/**
 * Fares on the same outbound flight with the same airline are one choice for
 * the traveller: they differ only in the return flight or the source. Keep
 * them together, cheapest first, the way Google Flights picks the outbound
 * then the return. Nothing is dropped: every fare stays openable.
 */
const outKey = (o: any) => {
  const s = o.slices?.[0]?.segments || [];
  return `${o.validatingCarrier?.code}|${o.cabin}|${s.map((g: any) => `${g.marketingAirline?.code}${g.flightNumber}@${g.departAt}`).join(',')}`;
};
export function groupByOutbound(offers: any[]): any[][] {
  const groups = new Map<string, any[]>();
  for (const o of offers) {
    const k = outKey(o);
    (groups.get(k) || groups.set(k, []).get(k)!).push(o);
  }
  return [...groups.values()];
}

export function FareGroup({ fares, i, staff, adults, onOpen }: { fares: any[]; i: number; staff: boolean; adults: number; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [head, ...rest] = fares;
  if (!rest.length) return <FareRow o={head} i={i} staff={staff} adults={adults} onOpen={() => onOpen(head.id)} />;
  const oneWay = (head.slices || []).length < 2;
  return (
    <div className="c-fare-group">
      <FareRow o={head} i={i} staff={staff} adults={adults} onOpen={() => onOpen(head.id)} />
      <button type="button" className="c-fare-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide' : `${rest.length} more ${oneWay ? 'fare' : 'return option'}${rest.length > 1 ? 's' : ''} on this outbound`}
        {!open && <span className="c-field-help"> · from {money(rest[0].price?.total?.amount)}</span>}
      </button>
      {open && (
        <div className="c-fare-alts">
          {rest.map((o) => (
            <div key={o.id} className="alt" role="button" tabIndex={0} onClick={() => onOpen(o.id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(o.id); }}>
              <div className="tags">
                {staff && <span className={`c-pill ${o.channel === 'NDC' || o.channel === 'WEB' ? 'c-pill-accent' : 'c-pill-muted'}`}>{o.channel === 'EDIFACT' ? 'GDS' : o.channel}</span>}
                {staff && o.profile && <span className="c-code">{o.profile}</span>}
                {o.mixedCabin && <span className="c-pill c-pill-warn">Mixed cabin</span>}
              </div>
              <div>{oneWay ? <Leg s={o.slices[0]} label="Out" /> : <Leg s={o.slices[1]} label="Back" />}</div>
              <div className="price">
                <strong>{money(o.price?.total?.amount)}</strong>
                {staff && o.pricing && <span className="c-field-help">net {money(o.pricing.net)} + {money(o.pricing.markup)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
