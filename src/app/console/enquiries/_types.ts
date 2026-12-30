import type { Activity, Enquiry, History, Message, Setup, Stage, Thread } from '@/lib/enquiries/odoo';
import type { Suggestion } from '@/lib/enquiries/draft';

export type { Enquiry, Message, Setup, Stage, Suggestion };
export type Person = { id: number; name: string };
export type Detail = Thread & {
  card: Enquiry; facts: Array<[string, string]>; activities: Activity[] | null; history: History[];
  duplicates: Array<{ id: number; title: string }>; odooUrl: string };
export type Drafted = { answeredBy: string | null; suggestion: Suggestion | null; draftId?: number };

export async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || j.message || 'Could not load. Try again.');
  return j as T;
}

export function ago(iso: string | null): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m}m`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h`;
  const d = Math.round(m / 1440);
  return d < 60 ? `${d}d` : d < 730 ? `${Math.round(d / 30.4)}mo` : `${Math.floor(d / 365)}y`;
}
/** Odoo gives thread times in UTC without saying so. */
export const when = (d: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(d) ? d : `${d.replace(' ', 'T')}Z`)
  .toLocaleString('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '');
/** "today", "in 3 days", "2 days late" from a Sydney calendar day. */
export function due(d: string | null): string {
  if (!d) return '';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  const n = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
  if (!n) return 'today';
  return n > 0 ? `in ${n} day${n > 1 ? 's' : ''}` : `${-n} day${n < -1 ? 's' : ''} late`;
}
