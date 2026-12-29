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
 * can read, assign, add a note and email the client. From 18.0.1.1.0 it also
 * gives phone and email, activities and history, and moves an enquiry's stage;
 * with the older version those parts of the page stay hidden.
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
  moved: ['Someone else moved this enquiry first. The board has been refreshed.', 409],
  bad_stage: ['Odoo does not have that stage.', 400],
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
type LeadRow = Record<string, unknown> & {
  id: number; name: string; partner_id: Pair; contact_name: string | false; user_id: Pair; stage_id: Pair; active: boolean;
  create_date: string; departure_date: string | false; tag_ids: number[]; sales_buddy_ids: number[];
};
export type Enquiry = {
  id: number; client: string | null; title: string; note: string | null;
  consultantId: number | null; consultant: string | null; buddyIds: number[]; stageId: number | null; archived: boolean;
  cameIn: string; departs: string | null; appointment: string | null; tagIds: number[]; stars: number; color: number; revenue: number;
  member: string[]; todo: { state: 'overdue' | 'today' | 'planned'; due: string | null; summary: string | null } | null;
  phone: string | null; email: string | null;
};
export type Stage = { id: number; name: string; won: boolean; folded: boolean };
export type Setup = { stages: Stage[]; consultants: Array<{ id: number; name: string }>; tags: Record<number, { name: string; color: number }>; canMove: boolean };
export type Message = { id: number; date: string; from: string; kind: 'internal note' | 'email' | 'message'; subject: string; text: string; attachments: string[] };
export type Thread = {
  enquiry: string; client: string | null; replyGoesTo: { partnerId: number; name: string; email: string } | null; messages: Message[]; shown: number;
};
export type Activity = { id: number; type: string; summary: string; due: string; state: string; user: string };
export type History = { id: number; date: string; by: string; text: string };

const FIELDS = ['name', 'partner_id', 'contact_name', 'user_id', 'stage_id', 'active', 'create_date', 'departure_date', 'card_title', 'card_subline', 'subtitle',
  'tag_ids', 'priority', 'color', 'expected_revenue', 'is_appointment', 'appointment_when', 'activity_state', 'activity_date_deadline', 'activity_summary',
  'sales_buddy_ids', 'partner_fc_member', 'partner_pa_member', 'partner_pc_member'];
/** Shown on the enquiry itself, in this order, when filled in. */
const FACTS: Array<[string, string]> = [
  ['partner_known_as', 'Known as'], ['partner_home_airport', 'Home airport'], ['referred', 'Referred by'], ['inquiry_type', 'Type'], ['source_id', 'Source'],
  ['departure_from', 'From'], ['destination_id', 'Destination'], ['departure_date', 'Departs'], ['arrival_date', 'Returns'], ['flight_class', 'Class'],
  ['airline_id', 'Airline'], ['cruiseline_id', 'Cruise line'], ['budget', 'Budget'], ['pnr', 'PNR'], ['vto_ids', 'VTO'], ['ticket_numbers', 'Tickets'],
  ['date_deadline', 'Expected closing'], ['expected_revenue', 'Expected revenue'], ['probability', 'Probability'], ['lost_reason_id', 'Lost reason'],
];
const iso = (v: string | false) => (v ? `${v.replace(' ', 'T')}Z` : null);
/** Form titles start with a reference such as "[#29Dec26-ac44ca]"; it only gets in the way when scanning. */
const title = (s: string) => s.replace(/\[#[^\]]*\]\s*/g, ' ').replace(/\s+/g, ' ').trim() || s;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

const toEnquiry = (r: LeadRow): Enquiry => {
  const client = str(r.card_title) || (r.partner_id && r.partner_id[1].trim()) || r.contact_name || null;
  const heading = title(str(r.card_subline) || r.name);
  return {
    id: r.id, client, title: heading.toLowerCase() === (client || '').toLowerCase() ? '' : heading, note: str(r.subtitle),
    consultantId: r.user_id ? r.user_id[0] : null, consultant: r.user_id ? r.user_id[1] : null, buddyIds: r.sales_buddy_ids || [],
    stageId: r.stage_id ? r.stage_id[0] : null, archived: !r.active, cameIn: iso(r.create_date)!, departs: r.departure_date || null,
    appointment: r.is_appointment ? str(r.appointment_when) || 'Appointment' : null, tagIds: r.tag_ids || [],
    stars: Number(r.priority) || 0, color: Number(r.color) || 0, revenue: Number(r.expected_revenue) || 0,
    member: [r.partner_fc_member && 'FC Member', r.partner_pa_member && 'PA Member', r.partner_pc_member && 'PC Member'].filter(Boolean) as string[],
    todo: r.activity_state ? { state: r.activity_state as 'overdue' | 'today' | 'planned', due: str(r.activity_date_deadline), summary: str(r.activity_summary) } : null,
    phone: null, email: null,
  };
};

const read = <T>(email: string, model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}) =>
  call<T>(email, 'read', { model, method, args, kwargs });

/** What the installed Odoo module can do. Version 18.0.1.0.0 has no 'features' and refuses it, which means none of the newer parts. */
let features: { at: number; list: string[] } | null = null;
async function can(email: string, what: 'contacts' | 'detail' | 'stage'): Promise<boolean> {
  if (!features || Date.now() - features.at > 300_000) {
    try { features = { at: Date.now(), list: (await call<string[]>(email, 'features')).result }; }
    catch { features = { at: Date.now(), list: [] }; }
  }
  return features.list.includes(what);
}

let stages: { at: number; rows: Stage[] } | null = null;
async function getStages(email: string): Promise<Stage[]> {
  if (!stages || Date.now() - stages.at > 600_000) {
    const { result } = await read<Array<{ id: number; name: string; is_won: boolean; fold: boolean }>>(email, 'crm.stage', 'search_read', [[]], { fields: ['name', 'is_won', 'fold'], order: 'sequence, id' });
    stages = { at: Date.now(), rows: result.map((s) => ({ id: s.id, name: s.name, won: s.is_won, folded: s.fold })) };
  }
  return stages.rows;
}

const ACTIVE = [['type', '=', 'opportunity'], ['active', '=', true]];
// Odoo's own pipeline order: most stars first, then newest.
const ORDER = 'priority desc, id desc';
const MOST = 500; // the module's own limit per call
const PER_STAGE = 40;
const find = (email: string, domain: unknown[], limit: number) => read<LeadRow[]>(email, 'crm.lead', 'search_read', [domain], { fields: FIELDS, order: ORDER, limit });

async function finish(email: string, rows: LeadRow[]): Promise<Enquiry[]> {
  const list = rows.map(toEnquiry);
  if (!list.length || !(await can(email, 'contacts'))) return list;
  const parts = [];
  for (let i = 0; i < list.length; i += MOST) parts.push(list.slice(i, i + MOST).map((e) => e.id));
  try {
    const got = await Promise.all(parts.map((ids) => call<Array<{ id: number; phone: string | false; email: string | false }>>(email, 'contacts', { ids })));
    const by = new Map(got.flatMap((g) => g.result).map((c) => [c.id, c]));
    for (const e of list) { e.phone = str(by.get(e.id)?.phone); e.email = str(by.get(e.id)?.email); }
  } catch { /* the board is still useful without phone numbers */ }
  return list;
}

export async function listEnquiries(email: string, q: string) {
  if (q) {
    const domain = [['type', '=', 'opportunity'], ['active', 'in', [true, false]], '|', '|', '|', '|', ...['name', 'partner_id', 'contact_name', 'vto_ids', 'pnr'].map((f) => [f, 'ilike', q])];
    const { result, uid } = await find(email, domain, 60);
    return { me: uid, enquiries: await finish(email, result), counts: {} as Record<number, { n: number; revenue: number }> };
  }
  const won = (await getStages(email)).filter((s) => s.won && !s.folded);
  const [open, groups, ...booked] = await Promise.all([
    find(email, [...ACTIVE, ['stage_id.is_won', '=', false]], MOST),
    read<Array<Record<string, unknown>>>(email, 'crm.lead', 'read_group', [ACTIVE, ['stage_id', 'expected_revenue:sum'], ['stage_id']], { lazy: false }),
    ...won.map((s) => find(email, [...ACTIVE, ['stage_id', '=', s.id]], PER_STAGE)),
  ]);
  const counts: Record<number, { n: number; revenue: number }> = {};
  for (const g of groups.result) {
    const s = g.stage_id as Pair;
    if (s) counts[s[0]] = { n: Number(g.__count) || 0, revenue: Number(g.expected_revenue) || 0 };
  }
  return { me: open.uid, enquiries: await finish(email, [...open.result, ...booked.flatMap((b) => b.result)]), counts };
}

/** One folded stage, read when someone opens it. */
export const listStage = async (email: string, stageId: number) => finish(email, (await find(email, [...ACTIVE, ['stage_id', '=', stageId]], PER_STAGE)).result);

/** Stages, consultants and tags change rarely, so they are read once per page load, not on every refresh. */
export async function listSetup(email: string): Promise<Setup> {
  const [st, users, tags, canMove] = await Promise.all([
    getStages(email),
    read<Array<{ id: number; name: string }>>(email, 'res.users', 'search_read', [[['share', '=', false], ['active', '=', true]]], { fields: ['name'], order: 'name' }),
    read<Array<{ id: number; name: string; color: number }>>(email, 'crm.tag', 'search_read', [[]], { fields: ['name', 'color'] }),
    can(email, 'stage'),
  ]);
  return {
    stages: st, consultants: users.result.map((u) => ({ id: u.id, name: u.name })),
    tags: Object.fromEntries(tags.result.map((t) => [t.id, { name: t.name, color: t.color || 0 }])), canMove,
  };
}

/** The enquiry's own fields, and (with the newer module) planned activities and history. */
export async function getFacts(email: string, id: number) {
  const names = [...new Set([...FIELDS, ...FACTS.map(([f]) => f), 'partner_repeat_customer'])];
  const [row, more] = await Promise.all([
    read<LeadRow[]>(email, 'crm.lead', 'search_read', [[['id', '=', id], ['active', 'in', [true, false]]]], { fields: names, limit: 1 }),
    can(email, 'detail').then((ok) => (ok ? call<{ activities: Activity[]; history: History[] }>(email, 'detail', { ids: [id] }).then((j) => j.result) : null)).catch(() => null),
  ]);
  const r = row.result[0];
  if (!r) throw new OdooError(...ERRORS.no_record);
  const show = (f: string, v: unknown): string | null => {
    if (v === false || v == null || v === '') return null;
    if (Array.isArray(v)) return typeof v[1] === 'string' ? v[1] : null;
    if (f === 'expected_revenue') return Number(v) ? `$${Number(v).toLocaleString('en-AU')}` : null;
    if (f === 'probability') return Number(v) ? `${Math.round(Number(v))}%` : null;
    if (/date/.test(f)) return new Date(`${v}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const s = String(v).trim();
    return f === 'flight_class' || f === 'inquiry_type' ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : s || null;
  };
  const facts = FACTS.map(([f, label]) => [label, show(f, r[f])] as const).filter((x): x is readonly [string, string] => !!x[1]);
  if (r.partner_repeat_customer) facts.unshift(['Client', 'Repeat customer']);
  const [card] = await finish(email, [r]);
  return { card, facts, activities: more?.activities || null, history: more?.history || [] };
}

export const getThread = async (email: string, id: number) => (await call<Thread>(email, 'thread', { ids: [id] })).result;
export const countDuplicates = async (email: string, id: number) =>
  (await call<{ count: number; rows: Array<{ id: number; name: string }> }>(email, 'duplicates', { ids: [id] })).result.rows.slice(0, 5).map((r) => ({ id: r.id, title: title(r.name) }));
export const assign = async (email: string, id: number, userId: number | false) => (await call(email, 'assign', { ids: [id], userId })).result;
export const post = async (email: string, id: number, kind: 'note' | 'email', text: string, partnerId?: number) =>
  (await call<{ id: number }>(email, 'post', { ids: [id], kind, text, partnerId })).result;
/** Moves one enquiry. Refused if it is no longer in the stage this person saw. */
export const moveStage = async (email: string, id: number, from: number, to: number) => (await call(email, 'stage', { ids: [id], fromStageId: from, stageId: to })).result;
