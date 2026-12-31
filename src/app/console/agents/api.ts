export class ApiError extends Error { constructor(m: string, readonly status: number) { super(m); } }
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`/api/admin/${path}`, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error || j.message || 'Something went wrong. Try again.', r.status);
  return j;
}
export const when = (v: string) => new Date(v).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' });
export const who = (v: string | null | undefined) => (v?.includes('@') ? v.split('@')[0] : 'first setup');
