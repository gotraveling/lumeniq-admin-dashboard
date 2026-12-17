// Shared by Flight rules and Flight search.
import {
  Route, Network, Clock, Filter, GitCompareArrows, BadgePercent, ListOrdered, Eye,
} from 'lucide-react';

export const API = '/api/flights/rules';

export type Rule = {
  id: number; type: string; name: string; active: boolean; order: number;
  conditions: Record<string, any>; action: Record<string, any>; note?: string | null;
  updatedBy?: string | null; updatedAt?: string | null;
};

export type Stage = { type: string; label: string; blurb: string; icon: any };
export const STAGES: Stage[] = [
  { type: 'expand', label: 'Extra searches', icon: Route, blurb: 'Also search other airports, cities or cabins. Each extra search counts toward look-to-book.' },
  { type: 'source', label: 'Channels', icon: Network, blurb: 'Which channel an airline may be sold through: NDC or classic GDS (EDIFACT).' },
  { type: 'window', label: 'Booking window', icon: Clock, blurb: 'Minimum time before departure.' },
  { type: 'filter', label: 'Filters', icon: Filter, blurb: 'Remove fares: airlines, stops, connection and journey times, overnight layovers.' },
  { type: 'ndc', label: 'NDC vs GDS', icon: GitCompareArrows, blurb: 'Same flights on both channels: which one to keep.' },
  { type: 'markup', label: 'Markup', icon: BadgePercent, blurb: 'The first matching rule, top to bottom, sets the markup.' },
  { type: 'rank', label: 'Ranking', icon: ListOrdered, blurb: 'Preferred airlines up, others down, full cabin above mixed cabin.' },
  { type: 'display', label: 'Display', icon: Eye, blurb: 'Rounding and presentation.' },
];
export const stageOf = (type: string) => STAGES.find((s) => s.type === type);

export const CABIN_LABEL: Record<string, string> = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };
export async function api(path: string, init?: RequestInit) {
  const r = await fetch(`${API}${path}`, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message || j?.error || `Request failed (HTTP ${r.status})`);
  return j;
}

