/**
 * "What do you want to do?" — the starting points for a new rule. Each one
 * picks the step and the few fields that matter, so nobody has to know the
 * nine steps before adding a rule.
 */
export type Intent = { id: string; label: string; type: string; fields: string[]; name: string };

export const INTENTS: Intent[] = [
  { id: 'searches', label: 'Searches for a route (profiles, airlines, results), like MCRE', type: 'query', fields: [], name: 'Route searches' },
  { id: 'only', label: 'Only search certain airlines on a route', type: 'query', fields: ['onlyCarriers', 'preferCarriers', 'excludeCarriers'], name: 'Route: these airlines only' },
  { id: 'avoid', label: 'Avoid connecting via a hub', type: 'query', fields: ['avoidVia', 'preferCarriers'], name: 'Avoid connecting via' },
  { id: 'fares', label: 'Fare types, corporate code or result count', type: 'query', fields: ['fareTypes', 'corporateCode', 'maxRecommendations', 'maxStops'], name: 'Fare types' },
  { id: 'leg', label: 'Different airlines or stops on the outbound or return', type: 'query', fields: ['appliesTo', 'onlyCarriers', 'excludeCarriers', 'maxStops', 'avoidVia'], name: 'Return: these airlines' },
  { id: 'flex', label: 'Flexible dates, cabin or journey limits', type: 'query', fields: ['dateFlexDays', 'timeWindowHours', 'cabinMode', 'maxJourneyPercent', 'maxLayoverHours', 'noAirportChange'], name: 'Search shape' },
  { id: 'via', label: 'Also search via a hub', type: 'expand', fields: ['viaPoints'], name: 'Also search via' },
  { id: 'airline', label: 'Also search an airline on its own', type: 'expand', fields: ['carrierQueries'], name: 'Also search on' },
  { id: 'nearby', label: 'Also check other airports or cabins', type: 'expand', fields: ['altOrigins', 'altDestinations', 'altCabins'], name: 'Also search other airports' },
  { id: 'oneways', label: 'Pair one-way fares into returns', type: 'expand', fields: ['splitDirections', 'maxPairs'], name: 'Pair one-ways' },
  { id: 'senior', label: 'Price senior fares', type: 'expand', fields: ['seniorCarriers', 'seniorMinAge'], name: 'Senior fares' },
  { id: 'channel', label: 'Sell an airline only on NDC or GDS', type: 'source', fields: ['allowChannels'], name: 'Channel only' },
  { id: 'timeout', label: 'How long to wait for a source', type: 'source', fields: ['timeoutSeconds'], name: 'Wait for each source' },
  { id: 'window', label: 'Block late bookings', type: 'window', fields: ['minHoursBeforeDeparture', 'message'], name: 'No departures within' },
  { id: 'avoidhub', label: 'Avoid connecting via a place or region, unless much cheaper', type: 'filter', fields: ['avoidVia', 'keepIfCheaperBy'], name: 'Avoid connecting via' },
  { id: 'fullcabin', label: 'Drop part-economy fares when full business exists', type: 'filter', fields: ['mixedOnlyIfNoFullCabin'], name: 'Full cabin first' },
  { id: 'hide', label: 'Never show an airline', type: 'filter', fields: ['excludeCarriers'], name: 'Never show' },
  { id: 'comfort', label: 'Limit stops, connections or journey time', type: 'filter', fields: ['maxStops', 'minConnectionMinutes', 'maxConnectionMinutes', 'maxJourneyMinutes', 'noOvernightLayover', 'noAirportChange', 'premiumCabinOnly'], name: 'Comfort limits' },
  { id: 'ndc', label: 'Choose NDC or GDS when both have the fare', type: 'ndc', fields: ['prefer', 'thresholdPct', 'compareOn'], name: 'NDC or GDS' },
  { id: 'conditions', label: 'Only fares with bags or refunds', type: 'filter', fields: ['minCheckedBags', 'refundableOnly'], name: 'Fare conditions' },
  { id: 'markup', label: 'Add a markup', type: 'markup', fields: ['percent', 'perPerson', 'perBooking', 'onTaxes'], name: 'Markup' },
  { id: 'prefer', label: 'Move airlines up or down the results', type: 'rank', fields: ['preferCarriers', 'demoteCarriers'], name: 'Prefer' },
  { id: 'round', label: 'Round prices', type: 'display', fields: ['roundTo'], name: 'Round prices' },
  { id: 'options', label: 'Show Saver and Flex as options under one result', type: 'display', fields: ['onePerFlight'], name: 'One card per flight' },
];

/** How rules in a step combine, shown on each step. */
export const STAGE_MODE: Record<string, { first: boolean; text: string }> = {
  query: { first: true, text: 'First matching rule wins. Put specific routes above general ones.' },
  ndc: { first: true, text: 'First matching rule decides each fare. Put specific airlines above general ones.' },
  markup: { first: true, text: 'First matching rule sets the markup. Put specific rules above the default.' },
  expand: { first: false, text: 'Every matching rule adds its searches.' },
  source: { first: false, text: 'Every matching rule applies; the shortest wait wins.' },
  window: { first: false, text: 'Every matching rule applies.' },
  filter: { first: false, text: 'Every matching rule removes fares.' },
  rank: { first: false, text: 'Every matching rule applies, top to bottom.' },
  display: { first: false, text: 'Every matching rule applies, top to bottom.' },
};
