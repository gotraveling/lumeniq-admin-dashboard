import 'server-only';
import { OdooError } from './odoo';
import type { Suggestion } from './draft';

/**
 * Juno, the enquiry agent (fc-hotel-search/enquiry-agent). It reads the enquiry
 * from Odoo, drafts from Tina's pages in Memory, and keeps every draft. Callers
 * must first check that the person may see the enquiry in Odoo. Until
 * ENQUIRY_AGENT_URL is set, the drafter built into the console is used.
 */
const URL_ = process.env.ENQUIRY_AGENT_URL;
export const agentOn = !!URL_;
export type AgentDraft = { answeredBy: string | null; suggestion: Suggestion | null; draftId?: number };

async function call<T>(path: string, body: unknown, ms: number): Promise<T> {
  const r = await fetch(`${URL_}/v1/${path}`, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(ms), body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.COLLECTIONS_ADMIN_KEY || '' },
  }).catch(() => { throw new OdooError('Juno did not answer. Try again.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new OdooError(j.error || 'Juno did not answer. Try again.');
  return j;
}
export const agentDraft = (id: number, by: string, force: boolean) => call<AgentDraft>('draft', { id, by, force }, 85_000);
/** Tells Juno whether its draft was used as written. Never holds up the save it follows. */
export const agentDecided = (id: number, draftId: number, by: string, changedTo: string | null) =>
  call('decided', { id, draftId, by, ...(changedTo === null ? {} : { changedTo }) }, 5_000)
    .catch((e) => console.error('[enquiries] outcome not recorded:', e.message));
