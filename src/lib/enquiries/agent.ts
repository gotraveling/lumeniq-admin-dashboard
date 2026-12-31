import 'server-only';
import { OdooError } from './odoo';
import type { Suggestion } from './draft';

/**
 * Enquiry replies. The juno service (fc-hotel-search/juno) reads the enquiry
 * from Odoo and keeps every draft; Noa writes it and Juno checks it. Callers
 * must first check that the person may see the enquiry in Odoo. Until
 * JUNO_URL is set, the drafter built into the console is used.
 */
const URL_ = process.env.JUNO_URL;
export const agentOn = !!URL_;
export type AgentDraft = { answeredBy: string | null; suggestion: Suggestion | null; draftId?: number };

async function call<T>(path: string, body: unknown, ms: number): Promise<T> {
  if (!URL_) throw new OdooError('Noa is not connected to the console yet.', 503);
  const r = await fetch(`${URL_}/v1/${path}`, {
    method: body === null ? 'GET' : 'POST', cache: 'no-store', signal: AbortSignal.timeout(ms), body: body === null ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
  }).catch(() => { throw new OdooError('Noa did not answer. Try again.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new OdooError(j.error || 'Noa did not answer. Try again.');
  return j;
}
export const agentDraft = (id: number, by: string, force: boolean) => call<AgentDraft>('draft', { id, by, force }, 85_000);
/** Records whether the draft was used as written. Never holds up the save it follows. */
export const agentDecided = (id: number, draftId: number, by: string, changedTo: string | null) =>
  call('decided', { id, draftId, by, ...(changedTo === null ? {} : { changedTo }) }, 5_000)
    .catch((e) => console.error('[enquiries] outcome not recorded:', e.message));

export type Typed = { guide?: string; knowledge?: string; shared?: string; prompt?: string; sources?: string };
/** A draft from pages as typed, saved or not. Nothing is kept. */
export const agentTry = (what: { id?: number; text?: string }, typed: Typed) => call<{ suggestion: Suggestion }>('try', { ...what, ...typed }, 85_000);
export type AgentScore = { enquiries: number; withReply: number; accepted: number; changed: number; failed: number };
export const agentScore = () => call<AgentScore>('score', null, 15_000);
/** Enquiries with a reply drafted that nobody has used or answered. */
export const agentReady = () => call<{ ready: number[] }>('ready', null, 30_000);
