import 'server-only';

/** The list of who may use the staff assistant, kept by hotel-api. */
const BASE = `${process.env.HOTEL_API_URL || 'https://hotel-api-91901273027.australia-southeast1.run.app'}/api/assistant-access`;

export function accessFetch(email: string | null, init: { method?: string; body?: unknown } = {}, path = '') {
  return fetch(email ? `${BASE}/${encodeURIComponent(email)}${path}` : BASE, {
    method: init.method || 'GET',
    headers: { 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '', 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  });
}
