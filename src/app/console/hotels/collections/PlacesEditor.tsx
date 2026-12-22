'use client';

/**
 * Popular places for a Destination collection (Bali: Ubud, Seminyak, Uluwatu
 * Temple ...). The page lists them down the side; picking one shows the
 * collection's hotels within a radius, nearest first.
 *
 * Places start from Wikidata, ranked by English Wikipedia page views. Here the
 * team hides the ones that don't help, puts them in order, and adds missing
 * ones with their coordinates. Every change saves at once.
 */
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';

type Place = {
  id: number; name: string; kind: string; lat: number; lon: number;
  popularity: number | null; source: string; sourceId: string | null; hidden: boolean; sortOrder: number;
};

const KIND_LABEL: Record<string, string> = {
  area: 'Area', beach: 'Beach', temple: 'Temple', landmark: 'Landmark', nature: 'Nature',
  museum: 'Museum', airport: 'Airport', other: 'Other',
};

export function PlacesEditor({ collectionId }: { collectionId: number }) {
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ name: '', kind: 'area', lat: '', lon: '' });

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/collections/${collectionId}/places`, { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setError(d.error || 'Could not load the places.'); setPlaces([]); return; }
    setError(d.pending || null);
    setPlaces(d.places || []);
  }, [collectionId]);

  useEffect(() => { load(); }, [load]);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true); setError(null);
    try {
      const r = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error || 'Not saved.'); return false; }
      return true;
    } finally { setBusy(false); }
  }

  async function toggle(p: Place) {
    if (await call(`/api/admin/collections/${collectionId}/places/${p.id}`, 'PATCH', { hidden: !p.hidden })) load();
  }
  async function move(i: number, dir: -1 | 1) {
    if (!places) return;
    const next = [...places];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setPlaces(next);
    if (!(await call(`/api/admin/collections/${collectionId}/places/order`, 'PUT', { ids: next.map((p) => p.id) }))) load();
  }
  async function remove(p: Place) {
    if (await call(`/api/admin/collections/${collectionId}/places/${p.id}`, 'DELETE')) load();
  }
  async function add() {
    const ok = await call(`/api/admin/collections/${collectionId}/places`, 'POST', {
      name: draft.name, kind: draft.kind, lat: draft.lat.trim() === '' ? '' : Number(draft.lat), lon: draft.lon.trim() === '' ? '' : Number(draft.lon),
    });
    if (ok) { setDraft({ name: '', kind: 'area', lat: '', lon: '' }); load(); }
  }

  const shown = places?.filter((p) => !p.hidden).length ?? 0;

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {error && <p className="c-field-help" style={{ color: 'var(--c-danger, #b42318)' }}>{error}</p>}
      {places === null ? (
        <p className="c-field-help">Loading places…</p>
      ) : places.length === 0 ? (
        <p className="c-field-help">No places yet. Add one below.</p>
      ) : (
        <>
          <p className="c-field-help">{shown} of {places.length} shown on the page, in this order.</p>
          <div style={{ display: 'grid', gap: 4 }}>
            {places.map((p, i) => (
              <div key={p.id} style={{
                display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: 8,
                padding: '6px 10px', borderRadius: 8, background: 'var(--c-bg-soft, rgba(0,0,0,.03))', opacity: p.hidden ? 0.5 : 1,
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}{p.hidden ? ' (hidden)' : ''}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)' }}>
                    {KIND_LABEL[p.kind] || p.kind} · {p.lat.toFixed(4)}, {p.lon.toFixed(4)}
                    {p.source === 'wikidata'
                      ? <> · Wikidata {p.sourceId}{p.popularity != null ? ` · ${p.popularity.toLocaleString('en-AU')} Wikipedia views a year` : ''}</>
                      : ' · added by hand'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="c-btn c-btn-ghost" disabled={busy || i === 0} onClick={() => move(i, -1)} title="Move up"><ArrowUp size={14} /></button>
                  <button type="button" className="c-btn c-btn-ghost" disabled={busy || i === places.length - 1} onClick={() => move(i, 1)} title="Move down"><ArrowDown size={14} /></button>
                  <button type="button" className="c-btn c-btn-ghost" disabled={busy} onClick={() => toggle(p)} title={p.hidden ? 'Show on the page' : 'Hide from the page'}>
                    {p.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  {p.source === 'manual' && (
                    <button type="button" className="c-btn c-btn-ghost c-btn-danger" disabled={busy} onClick={() => remove(p)} title="Delete"><Trash2 size={14} /></button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr auto', gap: 6, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3 }}><span className="c-label">Name</span>
          <input className="c-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Jimbaran Bay" /></label>
        <label style={{ display: 'grid', gap: 3 }}><span className="c-label">Kind</span>
          <select className="c-select" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
            {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></label>
        <label style={{ display: 'grid', gap: 3 }}><span className="c-label">Latitude</span>
          <input className="c-input" inputMode="decimal" value={draft.lat} onChange={(e) => setDraft({ ...draft, lat: e.target.value })} placeholder="-8.7690" /></label>
        <label style={{ display: 'grid', gap: 3 }}><span className="c-label">Longitude</span>
          <input className="c-input" inputMode="decimal" value={draft.lon} onChange={(e) => setDraft({ ...draft, lon: e.target.value })} placeholder="115.1650" /></label>
        <button type="button" className="c-btn" disabled={busy || !draft.name.trim()} onClick={add}><Plus size={14} /> Add</button>
      </div>
      <p className="c-field-help">Copy the coordinates from Google Maps (right-click the spot). Places from Wikidata can be hidden; places added here can be deleted.</p>
    </div>
  );
}
