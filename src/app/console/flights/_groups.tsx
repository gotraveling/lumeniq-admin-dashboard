'use client';

/**
 * Regions and airline groups (Europe, Star Alliance, Low-cost carriers).
 * Rules store the group name, so editing a group here changes every rule
 * that uses it, at the next search.
 */
import { useEffect, useMemo, useState } from 'react';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { type Rule, api, Drawer } from './_shared';
import { CodePicker, refreshRef } from './_codes';

type Group = { key: string; kind: 'region' | 'airline'; name: string; codes: string[] };
type Draft = Group & { isNew: boolean };

const KIND_LABEL = { region: 'Regions', airline: 'Airline groups' } as const;
const toKey = (name: string) => name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

export function GroupsDrawer({ rules, onClose }: { rules: Rule[]; onClose: () => void }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () => api('/groups').then((j) => setGroups(j.data)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const usedBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of groups || []) {
      const needle = `"${g.key}"`;
      m.set(g.key, rules.filter((r) => JSON.stringify([r.conditions, r.action]).includes(needle)).map((r) => r.name));
    }
    return m;
  }, [groups, rules]);

  const save = async () => {
    if (!draft) return;
    const key = draft.isNew ? toKey(draft.name) : draft.key;
    setSaving(true); setError(null);
    try {
      await api(`/groups/${key}`, { method: 'PUT', body: JSON.stringify({ kind: draft.kind, name: draft.name.trim(), codes: draft.codes }) });
      await Promise.all([load(), refreshRef()]);
      setDraft(null);
    } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };

  const remove = async (g: Group) => {
    if (!window.confirm(`Delete the group "${g.name}"?`)) return;
    setError(null);
    try { await api(`/groups/${g.key}`, { method: 'DELETE' }); await Promise.all([load(), refreshRef()]); setDraft(null); } catch (e: any) { setError(e.message); }
  };

  const keyClash = draft?.isNew && groups?.some((g) => g.key === toKey(draft.name));
  const canSave = draft && draft.name.trim() && draft.codes.length > 0 && toKey(draft.name).length >= 4 && !keyClash && !saving;

  return (
    <Drawer
      icon={<Layers size={16} />}
      title={draft ? (draft.isNew ? 'New group' : draft.name) : 'Regions and airline groups'}
      subtitle={draft ? 'Every rule that uses this group picks up the change at the next search.' : 'Rules can use a group in place of a long list. Edit a group here and every rule that uses it follows.'}
      onClose={draft ? () => setDraft(null) : onClose}
      actions={draft ? (
        <>
          <button className="c-btn" onClick={() => setDraft(null)}>Back</button>
          <button className="c-btn c-btn-primary" disabled={!canSave} onClick={save}>{saving ? 'Saving…' : 'Save group'}</button>
        </>
      ) : (
        <button className="c-btn" onClick={onClose}>Close</button>
      )}
    >
      {error && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

      {draft ? (
        <div style={{ display: 'grid', gap: 16 }}>
          {draft.isNew && (
            <label style={{ display: 'block' }}>
              <span className="c-label">Type</span>
              <select className="c-select" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Group['kind'], codes: [] })}>
                <option value="region">Region (a list of countries)</option>
                <option value="airline">Airline group (a list of airlines)</option>
              </select>
            </label>
          )}
          <label style={{ display: 'block' }}>
            <span className="c-label">Name</span>
            <input className="c-input" value={draft.name} placeholder={draft.kind === 'region' ? 'e.g. Scandinavia' : 'e.g. Gulf carriers'} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            {keyClash && <span className="c-field-help" style={{ color: 'var(--c-danger)' }}>A group with this name already exists.</span>}
          </label>
          <div style={{ display: 'block' }}>
            <label className="c-label" htmlFor="group-codes">{draft.kind === 'region' ? 'Countries' : 'Airlines'}</label>
            <CodePicker id="group-codes" kind={draft.kind === 'region' ? 'country' : 'airline-single'} value={draft.codes}
              onChange={(v) => setDraft({ ...draft, codes: v || [] })} placeholder={draft.kind === 'region' ? 'Type a country' : 'Type an airline'} />
            <span className="c-field-help">{draft.codes.length} {draft.kind === 'region' ? 'countries' : 'airlines'}</span>
          </div>
          {!draft.isNew && (
            <div style={{ display: 'block' }}>
              <span className="c-label">Used by</span>
              <span className="c-field-help">{usedBy.get(draft.key)?.length ? usedBy.get(draft.key)!.join(' · ') : 'No rules yet.'}</span>
            </div>
          )}
          {!draft.isNew && !usedBy.get(draft.key)?.length && (
            <div><button className="c-btn" onClick={() => remove(draft)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--c-danger)' }}><Trash2 size={13} /> Delete group</button></div>
          )}
        </div>
      ) : !groups ? <div className="c-loading">Loading groups…</div> : (
        <div style={{ display: 'grid', gap: 20 }}>
          {(['region', 'airline'] as const).map((kind) => (
            <section key={kind}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: 0 }}>{KIND_LABEL[kind]}</h3>
                <button className="c-link-btn" onClick={() => setDraft({ key: '', kind, name: '', codes: [], isNew: true })} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Plus size={13} /> New</button>
              </div>
              <table className="c-table">
                <tbody>
                  {groups.filter((g) => g.kind === kind).sort((a, b) => a.name.localeCompare(b.name)).map((g) => {
                    const used = usedBy.get(g.key) || [];
                    return (
                      <tr key={g.key}>
                        <td style={{ fontWeight: 600 }}>{g.name}</td>
                        <td className="c-field-help">{g.codes.length} {kind === 'region' ? 'countries' : 'airlines'}</td>
                        <td className="c-field-help">{used.length ? `Used by ${used.length} rule${used.length > 1 ? 's' : ''}` : 'Not used'}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="c-icon-btn" aria-label={`Edit ${g.name}`} title="Edit" onClick={() => setDraft({ ...g, isNew: false })}><Pencil size={13} /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}
    </Drawer>
  );
}
