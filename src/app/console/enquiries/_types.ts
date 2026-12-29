import type { Enquiry, Message, Thread } from '@/lib/enquiries/odoo';
import type { Suggestion } from '@/lib/enquiries/draft';

export type { Enquiry, Message, Suggestion };
export type Stage = { id: number; name: string; won: boolean };
export type Person = { id: number; name: string };
export type Detail = Thread & { duplicates: Array<{ id: number; title: string }>; odooUrl: string };
export type Drafted = { answeredBy: string | null; suggestion: Suggestion | null };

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
  return `${Math.round(m / 1440)}d`;
}
/** Odoo gives thread times in UTC without saying so. */
export const when = (d: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(d) ? d : `${d.replace(' ', 'T')}Z`)
  .toLocaleString('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '');
