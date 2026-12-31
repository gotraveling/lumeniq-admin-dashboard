/**
 * Markup % for a target price, and back. Prices and costs are the totals the
 * rate page shows: what the guest pays at the resort (transfer, city tax) is in
 * both and carries no markup or card fee. Applying the % to the whole figure
 * gave too low a markup: Huvafen Fushi, cost 8,416 with 1,143 of it at the
 * resort, target 9,936 said 16.1%, which sells at 9,731 (Dec 2026).
 */
export function markupForPrice(price: number, cost: number, atResort = 0, cardPct = 0): number | null {
  const net = cost - atResort;
  if (!Number.isFinite(price) || !(net > 0)) return null;
  return Math.round(((price - atResort) / (1 + cardPct / 100) / net - 1) * 1000) / 10;
}

export function priceAtMarkup(pct: number, cost: number, atResort = 0, cardPct = 0): number {
  return (cost - atResort) * (1 + pct / 100) * (1 + cardPct / 100) + atResort;
}
