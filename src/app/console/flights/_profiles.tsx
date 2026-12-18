'use client';

/**
 * Profiles: the outside sources a search can go to (Amadeus, an airline's NDC,
 * web fares, Sabre later). Same idea and names as HitchHiker's CRS profiles.
 * A query rule's searches each pick one; switching Amadeus to Sabre is an
 * edit here, not a rewrite of the rules.
 */
import { useEffect, useState } from 'react';
import { Pencil, Plus, Server, Trash2 } from 'lucide-react';
import { type Rule, api, Drawer } from './_shared';
import { CodePicker } from './_codes';

export type Profile = { key: string; name: string; system: string; via: string; pcc: string; carriers: string[]; timeoutSeconds: number; standard: boolean; active: boolean; note?: string | null };
type Draft = Profile & { isNew: boolean };

export const SYSTEM_LABEL: Record<string, string> = {
  amadeus: 'Amadeus Master Pricer',
  ndc: 'NDC',
  webfare: 'Web fares',
  sabre: 'Sabre Bargain Finder Max',
  google: 'Google Flights (price guide only)',
};

let cache: Profile[] | null = null;
const listeners = new Set<(p: Profile[]) => void>();
export async function refreshProfiles() {
  const j = await api('/profiles');
  cache = j.data.profiles as Profile[];
  listeners.forEach((f) => f(cache!));
  return cache;
}
export function useProfiles() {
  const [list, setList] = useState<Profile[]>(cache || []);
  useEffect(() => {
    listeners.add(setList);
    if (!cache) refreshProfiles().catch(() => {});
    return () => { listeners.delete(setList); };
  }, []);
  return list;
}

const blank = (): Draft => ({ key: '', name: '', system: 'ndc', via: 'hitchhiker', pcc: '', carriers: [], timeoutSeconds: 8, standard: false, active: true, isNew: true });

export function ProfilesDrawer({ rules, onClose }: { rules: Rule[]; onClose: () => void }) {
  const profiles = useProfiles();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const usedBy = (key: string) => rules.filter((r) => (r.action?.searches || []).some((s: any) => s.profile === key));

  const save = async () => {
    if (!draft) return;
    setSaving(true); setError(null);
    try {
      const { key, isNew, ...body } = draft;
      await api(`/profiles/${encodeURIComponent(key.toUpperCase().trim())}`, { method: 'PUT', body: JSON.stringify({ ...body, note: body.note || '' }) });
      await refreshProfiles();
      setDraft(null);
    } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async (p: Profile) => {
    if (!window.confirm(`Delete the profile "${p.key}"?`)) return;
    setError(null);
    try { await api(`/profiles/${encodeURIComponent(p.key)}`, { method: 'DELETE' }); await refreshProfiles(); setDraft(null); } catch (e: any) { setError(e.message); }
  };
  const keyClash = draft?.isNew && profiles.some((p) => p.key === draft.key.toUpperCase().trim());
  const set = (patch: Partial<Draft>) => setDraft({ ...draft!, ...patch });

  return (
    <Drawer
      icon={<Server size={16} />}
      title={draft ? (draft.isNew ? 'New profile' : draft.key) : 'Profiles'}
      subtitle={draft ? 'Where a search goes, and with which office.' : 'The outside sources a search can go to. Each search in a query rule picks one.'}
      onClose={draft ? () => setDraft(null) : onClose}
      actions={draft ? <>
        <button className="c-btn" onClick={() => setDraft(null)}>Back</button>
        <button className="c-btn c-btn-primary" disabled={!draft.key.trim() || !draft.name.trim() || keyClash || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
      </> : <button className="c-btn" onClick={() => setDraft(blank())} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Plus size={14} /> New profile</button>}
    >
      {error && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      {!draft && (
        <table className="c-table">
          <thead><tr><th>Profile</th><th>System</th><th>Airlines</th><th>Used by</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {profiles.map((p) => {
              const used = usedBy(p.key);
              return (
                <tr key={p.key} style={{ opacity: p.active ? 1 : 0.55 }}>
                  <td>
                    <div style={{ fontWeight: 600, fontFamily: 'var(--c-mono)' }}>{p.key}</div>
                    <div className="c-field-help">{p.name}{p.pcc ? ` · PCC ${p.pcc}` : ''}</div>
                    {p.standard && <span className="c-pill c-pill-accent" style={{ fontSize: 10.5 }} title="Searches without their own profile go here">Standard</span>}
                    {!p.active && <span className="c-pill c-pill-muted" style={{ fontSize: 10.5 }}>Off</span>}
                  </td>
                  <td>{SYSTEM_LABEL[p.system] || p.system}{p.via ? <div className="c-field-help">via {p.via}</div> : null}</td>
                  <td style={{ fontFamily: 'var(--c-mono)', fontSize: 12.5 }}>{p.carriers.length ? p.carriers.join(' ') : 'Any'}</td>
                  <td className="c-field-help">{used.length ? `${used.length} rule${used.length > 1 ? 's' : ''}` : '–'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button className="c-icon-btn" aria-label={`Edit ${p.key}`} onClick={() => setDraft({ ...p, isNew: false })}><Pencil size={13} /></button>
                      <button className="c-icon-btn c-btn-danger" aria-label={`Delete ${p.key}`} disabled={used.length > 0} title={used.length ? 'Used by rules' : 'Delete'} onClick={() => remove(p)}><Trash2 size={13} /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {draft && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12 }}>
          <div>
            <label className="c-label" htmlFor="p-key">Short name</label>
            <input id="p-key" className="c-input" value={draft.key} disabled={!draft.isNew} placeholder="e.g. FLX SQ" style={{ fontFamily: 'var(--c-mono)', textTransform: 'uppercase' }} onChange={(e) => set({ key: e.target.value })} />
            {keyClash && <div className="c-field-help" style={{ color: 'var(--c-danger)' }}>That name is taken.</div>}
          </div>
          <div>
            <label className="c-label" htmlFor="p-name">Description</label>
            <input id="p-name" className="c-input" value={draft.name} placeholder="e.g. Singapore Airlines NDC" onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div>
            <label className="c-label" htmlFor="p-system">System</label>
            <select id="p-system" className="c-select" value={draft.system} onChange={(e) => set({ system: e.target.value })}>
              {Object.entries(SYSTEM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="c-label" htmlFor="p-via">Connected through</label>
            <select id="p-via" className="c-select" value={draft.via} onChange={(e) => set({ via: e.target.value })}>
              {['hitchhiker', 'tpconnects', 'direct', 'sample'].map((v) => <option key={v} value={v}>{v === 'sample' ? 'Sample data' : v[0].toUpperCase() + v.slice(1)}</option>)}
            </select>
          </div>
          <div>
            <label className="c-label" htmlFor="p-pcc">Office (PCC)</label>
            <input id="p-pcc" className="c-input" value={draft.pcc} onChange={(e) => set({ pcc: e.target.value })} style={{ fontFamily: 'var(--c-mono)' }} />
          </div>
          <div>
            <label className="c-label" htmlFor="p-timeout">Wait up to (seconds)</label>
            <input id="p-timeout" className="c-input" inputMode="numeric" value={draft.timeoutSeconds} onChange={(e) => set({ timeoutSeconds: Number(e.target.value) || 8 })} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="c-label" htmlFor="p-carriers">Only these airlines</label>
            <CodePicker id="p-carriers" kind="airline" value={draft.carriers} onChange={(v: string[] | undefined) => set({ carriers: v || [] })} placeholder="Blank: any airline" />
            <div className="c-field-help">An airline&apos;s NDC profile only ever returns that airline.</div>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
            <input type="checkbox" checked={draft.standard} onChange={(e) => set({ standard: e.target.checked })} /> Standard: searches without their own profile go here
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
            <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} /> On
          </label>
          {draft.system === 'google' && <div className="c-field-help" style={{ gridColumn: '1 / -1' }}>Google fares are shown as a price guide beside ours. They are never sold or booked.</div>}
          {!draft.isNew && usedBy(draft.key).length > 0 && (
            <div className="c-field-help" style={{ gridColumn: '1 / -1' }}>Used by: {usedBy(draft.key).map((r) => r.name).join(', ')}</div>
          )}
        </div>
      )}
    </Drawer>
  );
}
