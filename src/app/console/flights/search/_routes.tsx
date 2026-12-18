'use client';

/**
 * Popular routes: one click searches a route we have sample fares for,
 * grouped by the Australian city the trip starts in, Europe first.
 */
import { MapPin } from 'lucide-react';

const CITY: Record<string, string> = {
  SYD: 'Sydney', MEL: 'Melbourne', BNE: 'Brisbane', PER: 'Perth', ADL: 'Adelaide',
  LHR: 'London', CDG: 'Paris', FCO: 'Rome', ATH: 'Athens', BCN: 'Barcelona', AMS: 'Amsterdam', MUC: 'Munich',
  ZRH: 'Zurich', MXP: 'Milan', VCE: 'Venice', LIS: 'Lisbon', EDI: 'Edinburgh', IST: 'Istanbul',
  DXB: 'Dubai', DOH: 'Doha', SIN: 'Singapore', HKG: 'Hong Kong', HND: 'Tokyo', NRT: 'Tokyo Narita', DPS: 'Bali',
  AKL: 'Auckland', LAX: 'Los Angeles', JFK: 'New York', YVR: 'Vancouver', EZE: 'Buenos Aires', GRU: 'São Paulo', SCL: 'Santiago',
};
const REGIONS: [string, string[]][] = [
  ['Europe', ['LHR', 'CDG', 'FCO', 'ATH', 'BCN', 'AMS', 'MUC', 'ZRH', 'MXP', 'VCE', 'LIS', 'EDI', 'IST']],
  ['Asia & Middle East', ['HND', 'NRT', 'SIN', 'HKG', 'DXB', 'DOH', 'DPS']],
  ['Americas & NZ', ['LAX', 'JFK', 'YVR', 'EZE', 'GRU', 'SCL', 'AKL']],
];
const FROM = ['SYD', 'MEL', 'BNE', 'PER', 'ADL'];

type Cov = { origin: string; destination: string; cabin: string; dates: string[] };
type Pick = { origin: string; destination: string; cabin: string; departDate: string; returnDate: string };

const plusDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export function PopularRoutes({ coverage, busy, onPick }: { coverage: Cov[]; busy: boolean; onPick: (r: Pick) => void }) {
  if (!coverage.length) return null;
  const today = new Date().toISOString().slice(0, 10);
  // Business first: that is what FirstClass sells most.
  const best = (o: string, d: string): Pick | null => {
    const rows = coverage.filter((r) => r.origin === o && r.destination === d);
    const row = rows.find((r) => r.cabin === 'business') || rows[0];
    const date = row?.dates.find((x) => x > today);
    return row && date ? { origin: o, destination: d, cabin: row.cabin, departDate: date, returnDate: plusDays(date, 14) } : null;
  };
  const origins = FROM.filter((o) => coverage.some((r) => r.origin === o));
  return (
    <section className="c-card c-routes" aria-labelledby="routes-title">
      <div id="routes-title" className="c-label" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><MapPin size={13} aria-hidden /> Popular routes</div>
      <div className="grid">
        {origins.map((o) => (
          <div key={o} className="row">
            <div className="from">{CITY[o]}</div>
            <div className="dests">
              {REGIONS.map(([region, codes]) => {
                const picks = codes.map((d) => best(o, d)).filter(Boolean) as Pick[];
                if (!picks.length) return null;
                return (
                  <span key={region} className="region">
                    <span className="rname">{region}</span>
                    {picks.map((p) => (
                      <button key={p.destination} type="button" disabled={busy} onClick={() => onPick(p)}
                        title={`${CITY[o]} to ${CITY[p.destination] || p.destination}, ${p.departDate} for 14 days`}>
                        {CITY[p.destination] || p.destination}
                      </button>
                    ))}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
