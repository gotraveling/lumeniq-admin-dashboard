import 'server-only';
import { createHmac } from 'node:crypto';

/**
 * Odoo, as the signed-in staff member.
 *
 * Calls our Odoo module fc_muli_bridge (repo fc/odoo), the same one staff-mcp
 * uses. Each call is signed and runs as the Odoo user whose login is the
 * person's console email, so Odoo's own permissions decide what they see and
 * its history shows their name. ODOO_LOGINS maps the exceptions.
 *
 * The module hides card and passport numbers before any text leaves Odoo. It
 * can read, assign, add a note and email the client. It cannot move stages yet.
 */
export const ODOO_URL = process.env.ODOO_URL || 'https://crm.firstclass.com.au';

export class OdooError extends Error {
  constructor(message: string, readonly status = 502) { super(message); }
}

const ERRORS: Record<string, [string, number]> = {
  no_user: ['Your console email has no Odoo user. Ask an admin to link it.', 403],
  access: ['Your Odoo login is not allowed to do that.', 403],
  no_record: ['Odoo has no enquiry with that number.', 404],
  bad_user: ['That consultant is not an active Odoo user.', 400],
  recipient_changed: ['The client on this enquiry changed or has no email. Nothing was sent. Open it again.', 409],
  bad_reply: ['The reply needs text, up to 5000 characters.', 400],
};

function loginFor(email: string): string {
  let map: Record<string, string> = {};
  try { map = JSON.parse(process.env.ODOO_LOGINS || '{}'); } catch { console.error('[enquiries] ODOO_LOGINS is not JSON'); }
  return String(map[email.toLowerCase()] || email).toLowerCase();
}

async function call<T>(email: string, op: string, body: Record<string, unknown> = {}): Promise<{ result: T; uid: number }> {
  const secret = process.env.ODOO_BRIDGE_SECRET;
  if (!secret) throw new OdooError('The Odoo connection is not set up on this server.', 503);
  const raw = JSON.stringify({ login: loginFor(email), op, ...body });
  const time = String(Math.floor(Date.now() / 1000));
  const sign = createHmac('sha256', secret).update(`${time}.${raw}`).digest('hex');
  let res: Response;
  try {
    res = await fetch(`${ODOO_URL}/fc_muli/call`, {
      method: 'POST', body: raw, cache: 'no-store', signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json', 'X-Muli-Time': time, 'X-Muli-Sign': sign },
    });
  } catch (e) {
    const slow = e instanceof Error && e.name === 'TimeoutError';
    // A slow write may still have gone through, so never invite a blind retry.
    throw new OdooError(slow ? 'Odoo took too long to answer. If you were saving, check Odoo before trying again.' : 'Odoo could not be reached.');
  }
  const j = await res.json().catch(() => ({}));
  if (res.ok && 'result' in j) return j;
  console.error(`[enquiries] odoo ${op}: HTTP ${res.status} ${j.error || ''}`);
  if (ERRORS[j.error]) throw new OdooError(...ERRORS[j.error]);
  if (j.error === 'odoo' && j.message) throw new OdooError(`Odoo said: ${j.message}`, 400);
  throw new OdooError('Odoo could not answer that.');
}

type Pair = [number, string] | false;
type LeadRow = {
  id: number; name: string; partner_id: Pair; contact_name: string | false; user_id: Pair; stage_id: Pair; active: boolean;
  create_date: string; departure_date: string | false; source_id: Pair; date_last_stage_update: string | false; tag_ids: number[];
};
export type Enquiry = {
  id: number; title: string; client: string | null; consultantId: number | null; consultant: string | null;
  stageId: number | null; archived: boolean; cameIn: string; departs: string | null; source: string | null; stageSince: string | null;
};
export type Message = { id: number; date: string; from: string; kind: 'internal note' | 'email' | 'message'; subject: string; text: string; attachments: string[] };
export type Thread = {
  enquiry: string; client: string | null; replyGoesTo: { partnerId: number; name: string; email: string } | null; messages: Message[]; shown: number;
};

const FIELDS = ['name', 'partner_id', 'contact_name', 'user_id', 'stage_id', 'active', 'create_date', 'departure_date', 'source_id', 'date_last_stage_update'];
const iso = (v: string | false) => (v ? `${v.replace(' ', 'T')}Z` : null);
/** Form titles start with a reference such as "[#29Dec26-ac44ca]"; it only gets in the way when scanning. */
const title = (s: string) => s.replace(/\[#[^\]]*\]\s*/g, ' ').replace(/\s+/g, ' ').trim() || s;

const toEnquiry = (r: LeadRow): Enquiry => ({
  id: r.id, title: title(r.name), client: (r.partner_id && r.partner_id[1].trim()) || r.contact_name || null,
  consultantId: r.user_id ? r.user_id[0] : null, consultant: r.user_id ? r.user_id[1] : null,
  stageId: r.stage_id ? r.stage_id[0] : null, archived: !r.active, cameIn: iso(r.create_date)!,
  departs: r.departure_date || null, source: r.source_id ? r.source_id[1] : null, stageSince: iso(r.date_last_stage_update),
});

const read = <T>(email: string, model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}) =>
  call<T>(email, 'read', { model, method, args, kwargs });

const OPEN = [['type', '=', 'opportunity'], ['active', '=', true], ['stage_id.is_won', '=', false]];
export const MOST = 400;

export async function listEnquiries(email: string, q: string) {
  const domain: unknown[] = q
    ? [['type', '=', 'opportunity'], ['active', 'in', [true, false]], '|', '|', '|', '|', ...['name', 'partner_id', 'contact_name', 'vto_ids', 'pnr'].map((f) => [f, 'ilike', q])]
    : OPEN;
  const [rows, groups] = await Promise.all([
    read<LeadRow[]>(email, 'crm.lead', 'search_read', [domain], { fields: FIELDS, order: 'create_date desc, id desc', limit: q ? 60 : MOST }),
    q ? null : read<Array<Record<string, unknown>>>(email, 'crm.lead', 'read_group', [domain, ['stage_id'], ['stage_id']], { lazy: false }),
  ]);
  const counts: Record<number, number> = {};
  for (const g of groups?.result || []) {
    const s = g.stage_id as Pair;
    if (s) counts[s[0]] = Number(g.__count) || 0;
  }
  return { me: rows.uid, enquiries: rows.result.map(toEnquiry), counts };
}

/** Stages and consultants change rarely, so they are read once per page load, not on every refresh. */
export async function listSetup(email: string) {
  const [stages, users] = await Promise.all([
    read<Array<{ id: number; name: string; is_won: boolean }>>(email, 'crm.stage', 'search_read', [[]], { fields: ['name', 'is_won'], order: 'sequence, id' }),
    read<Array<{ id: number; name: string }>>(email, 'res.users', 'search_read', [[['share', '=', false], ['active', '=', true]]], { fields: ['name'], order: 'name' }),
  ]);
  return { stages: stages.result.map((s) => ({ id: s.id, name: s.name, won: s.is_won })), consultants: users.result.map((u) => ({ id: u.id, name: u.name })) };
}

export const getThread = async (email: string, id: number) => (await call<Thread>(email, 'thread', { ids: [id] })).result;
export const countDuplicates = async (email: string, id: number) =>
  (await call<{ count: number; rows: Array<{ id: number; name: string }> }>(email, 'duplicates', { ids: [id] })).result.rows.slice(0, 5).map((r) => ({ id: r.id, title: title(r.name) }));
export const assign = async (email: string, id: number, userId: number | false) => (await call(email, 'assign', { ids: [id], userId })).result;
export const post = async (email: string, id: number, kind: 'note' | 'email', text: string, partnerId?: number) =>
  (await call<{ id: number }>(email, 'post', { ids: [id], kind, text, partnerId })).result;
