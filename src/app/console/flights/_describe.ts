/**
 * One plain-English sentence per rule, built from its fields, so staff can
 * read back what a rule will do before saving it.
 */
type Namer = (code: string, kind?: 'airline' | 'place') => string;

const CABIN: Record<string, string> = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };
const CHANNEL: Record<string, string> = { NDC: 'NDC', EDIFACT: 'GDS' };
const list = (xs: string[], joiner = 'or') => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${joiner} ${xs[xs.length - 1]}`);
const has = (v: any) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '' && v !== false);
const money = (n: number) => `$${Number(n).toLocaleString('en-AU')}`;
const hrs = (m: number) => (m % 60 ? `${Math.round(m / 6) / 10}h` : `${m / 60}h`);

export function describeWhen(c: Record<string, any> = {}, n: Namer) {
  const parts: string[] = [];
  if (has(c.origins) || has(c.destinations)) {
    const from = has(c.origins) ? list(c.origins.map((x: string) => n(x))) : 'anywhere';
    const to = has(c.destinations) ? list(c.destinations.map((x: string) => n(x))) : 'anywhere';
    parts.push(`${from} to ${to}`);
  }
  if (has(c.carriers)) parts.push(`on ${list(c.carriers.map((x: string) => n(x, 'airline')))}`);
  if (has(c.cabins)) parts.push(`in ${list(c.cabins.map((x: string) => CABIN[x] || x))}`);
  if (has(c.channels)) parts.push(`sold on ${list(c.channels.map((x: string) => CHANNEL[x] || x))}`);
  if (c.audience) parts.push(c.audience === 'b2c' ? 'on the website' : 'for consultants');
  if (c.passengerTypes?.includes('senior')) parts.push('with a senior traveller');
  if (c.validFrom || c.validUntil) parts.push(c.validFrom && c.validUntil ? `from ${c.validFrom} to ${c.validUntil}` : c.validUntil ? `until ${c.validUntil}` : `from ${c.validFrom}`);
  return parts.length ? `For ${parts.join(', ')}` : 'For every search';
}

export function describeDoes(type: string, a: Record<string, any> = {}, n: Namer) {
  const air = (xs: string[]) => list(xs.map((x) => n(x, 'airline')), 'and');
  const pl = (xs: string[]) => list(xs.map((x) => n(x)), 'and');
  const out: string[] = [];
  switch (type) {
    case 'query':
      if (has(a.onlyCarriers)) out.push(`only ${air(a.onlyCarriers)}`);
      if (has(a.preferCarriers)) out.push(`${air(a.preferCarriers)} first`);
      if (has(a.excludeCarriers)) out.push(`no ${air(a.excludeCarriers)}`);
      if (has(a.via)) out.push(`via ${list(a.via.map((x: string) => n(x)))}`);
      if (has(a.avoidVia)) out.push(`never via ${pl(a.avoidVia)}`);
      if (has(a.maxStops)) out.push(Number(a.maxStops) === 0 ? 'non-stop only' : `at most ${a.maxStops} stop${Number(a.maxStops) > 1 ? 's' : ''} each way`);
      if (has(a.fareTypes)) out.push(`${list(a.fareTypes, 'and')} fares`);
      if (a.corporateCode) out.push(`corporate code ${a.corporateCode}`);
      if (has(a.maxRecommendations)) out.push(`ask for ${a.maxRecommendations} results`);
      if (a.appliesTo && out.length) out.push(`airlines and connections on the ${a.appliesTo} only`);
      if (a.cabinMode === 'mandatory') out.push('every flight in the cabin');
      if (a.cabinMode === 'major') out.push('the longest flight in the cabin');
      if (a.cabinMode === 'recommended') out.push('at least one flight in the cabin');
      if (has(a.dateFlexDays) && Number(a.dateFlexDays) > 0) out.push(`dates ±${a.dateFlexDays} day${Number(a.dateFlexDays) > 1 ? 's' : ''}`);
      if (has(a.timeWindowHours)) out.push(`times ±${a.timeWindowHours}h`);
      if (has(a.maxJourneyPercent)) out.push(`journeys up to ${a.maxJourneyPercent}% of the fastest`);
      if (has(a.maxLayoverHours)) out.push(`connections up to ${a.maxLayoverHours}h`);
      if (a.noAirportChange) out.push('no airport change');
      if (has(a.searches)) {
        const n = a.searches.filter((x: any) => x.active !== false).length;
        const profs = [...new Set(a.searches.map((x: any) => x.profile))].join(', ');
        return `send ${n} search${n === 1 ? '' : 'es'} (${profs})${out.length ? `, all with ${out.join('; ')}` : ''}`;
      }
      return out.length ? `search with ${out.join('; ')}` : '';
    case 'expand':
      if (has(a.viaPoints)) out.push(a.viaPoints.length === 1 ? `via ${pl(a.viaPoints)}` : `once via each of ${pl(a.viaPoints)}`);
      if (has(a.carrierQueries)) out.push(a.carrierQueries.length === 1 ? `on ${air(a.carrierQueries)} alone` : `once on each of ${air(a.carrierQueries)} alone`);
      if (has(a.altOrigins)) out.push(`from ${pl(a.altOrigins)}`);
      if (has(a.altDestinations)) out.push(`to ${pl(a.altDestinations)}`);
      if (has(a.altCabins)) out.push(`in ${list(a.altCabins.map((x: string) => CABIN[x] || x), 'and')}`);
      if (a.splitDirections) out.push(`each direction one-way, keeping the best ${a.maxPairs || 4} pairs`);
      if (has(a.seniorCarriers) || a.seniorFare) out.push(`senior fares${has(a.seniorCarriers) ? ` on ${air(a.seniorCarriers)}` : ''} for travellers ${a.seniorMinAge || 55}+`);
      return out.length ? `also search ${out.join('; ')}` : '';
    case 'source':
      if (has(a.allowChannels)) out.push(`sell only on ${list(a.allowChannels.map((x: string) => CHANNEL[x] || x))}`);
      if (has(a.timeoutSeconds)) out.push(`wait up to ${a.timeoutSeconds}s for each source, then show what came back`);
      return out.join('; ');
    case 'window':
      return has(a.minHoursBeforeDeparture) ? `hide fares departing within ${a.minHoursBeforeDeparture} hours${a.message ? ` and show "${a.message}"` : ''}` : '';
    case 'filter':
      if (a.mixedOnlyIfNoFullCabin) out.push('that are part economy when the same airline has the whole trip in the cabin');
      if (has(a.avoidVia)) out.push(`connecting via ${pl(a.avoidVia)}${a.keepIfCheaperBy ? ` unless they save $${a.keepIfCheaperBy} or more` : ''}`);
      if (has(a.excludeCarriers)) out.push(`on ${air(a.excludeCarriers)}`);
      if (has(a.includeOnlyCarriers)) out.push(`not on ${air(a.includeOnlyCarriers)}`);
      if (has(a.maxStops)) out.push(`with more than ${a.maxStops} stop${Number(a.maxStops) === 1 ? '' : 's'}`);
      if (has(a.minConnectionMinutes)) out.push(`with connections under ${a.minConnectionMinutes} min`);
      if (has(a.maxConnectionMinutes)) out.push(`with connections over ${hrs(a.maxConnectionMinutes)}`);
      if (has(a.maxJourneyMinutes)) out.push(`taking over ${hrs(a.maxJourneyMinutes)}`);
      if (a.noOvernightLayover) out.push('with an overnight layover');
      if (a.noAirportChange) out.push('with an airport change');
      if (a.premiumCabinOnly) out.push('with a mixed cabin');
      if (a.directMeansNonStop) out.push('called direct that stop en route');
      if (a.refundableOnly) out.push('that are not refundable');
      if (has(a.minCheckedBags)) out.push(`with fewer than ${a.minCheckedBags} checked bag${Number(a.minCheckedBags) === 1 ? '' : 's'}`);
      return out.length ? `remove fares ${list(out)}` : '';
    case 'ndc': {
      const t = Number(a.thresholdPct) || 0;
      const on = a.compareOn === 'price' ? ' (on headline price)' : ' (on cost to us)';
      if (a.prefer === 'NDC') return `when the same fare is on NDC and GDS, keep NDC${t ? ` unless it is more than ${t}% dearer${on}` : ''}`;
      if (a.prefer === 'EDIFACT') return `when the same fare is on NDC and GDS, keep GDS${t ? ` unless NDC is more than ${t}% cheaper${on}` : ''}`;
      return a.prefer ? `when the same fare is on NDC and GDS, keep the cheaper${on}` : '';
    }
    case 'markup':
      if (has(a.percent)) out.push(`${a.percent}% of the ${a.onTaxes ? 'fare and taxes' : 'fare'}`);
      if (has(a.perPerson)) out.push(`${money(a.perPerson)} per person`);
      if (has(a.perBooking)) out.push(`${money(a.perBooking)} per booking`);
      return out.length ? `add ${out.join(' + ')}` : '';
    case 'rank':
      if (has(a.preferCarriers)) out.push(`move ${air(a.preferCarriers)} up`);
      if (has(a.demoteCarriers)) out.push(`move ${air(a.demoteCarriers)} to the bottom`);
      return out.join('; ');
    case 'display':
      if (a.onePerFlight) out.push('show one card per flight, with the other fares on it as options');
      if (has(a.roundTo)) out.push(Number(a.roundTo) === 1 ? 'round prices up to whole dollars' : `round prices up to the next ${money(a.roundTo)}`);
      return out.join('; ');
    default:
      return '';
  }
}

export function describeRule(type: string, c: Record<string, any>, a: Record<string, any>, n: Namer) {
  const does = describeDoes(type, a, n);
  return does ? `${describeWhen(c, n)}: ${does}.` : '';
}
