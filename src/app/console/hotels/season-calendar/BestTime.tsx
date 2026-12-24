'use client';

/**
 * Best time to travel for the picked destination: month by month weather,
 * what each month is good for, and the price season from the grid below.
 * Saved in hotel-api destination_months (migration 085); the destination page
 * widget shows it once Published is ticked (Murali, 23 Dec 2026).
 *
 * Every figure keeps its sources. Two numbers mean the sources differ. An
 * empty box shows nothing on the website: no guesses.
 */

import { useEffect, useMemo, useState } from 'react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GOALS = ['honeymoon', 'diving', 'snorkelling', 'surfing', 'family', 'value', 'wildlife', 'festivals'] as const;
const NUM_PAIRS = [
  ['rainMmMin', 'rainMmMax', 'Rain mm'],
  ['rainDaysMin', 'rainDaysMax', 'Rain days'],
  ['sunHoursMin', 'sunHoursMax', 'Sun h/day'],
  ['seaCMin', 'seaCMax', 'Sea °C'],
] as const;

type Month = Record<string, any> & { month: number; goals: string[]; highlights: string[]; sourceIds: string[] };
type Source = { id: string; title: string; url: string; publisher?: string };
type Data = {
  key: string; label: string; place: string | null; regionalNote: string | null; sources: Source[];
  published: boolean; checkedAt: string | null; checkedNote: string | null; updatedAt: string; updatedBy: string | null;
  months: Month[];
};
type Band = { season: string; from: string; to: string };

const SEASON_COLOUR: Record<string, string> = { low: '#2e7d4f', shoulder: '#b08a2e', high: '#c0662b', peak: '#b03a2e' };
const WEATHER_COLOUR: Record<string, string> = { dry: '#2e7d4f', shoulder: '#b08a2e', wet: '#3a6ea5' };

/** Each month's most common price season, from the grid's bands (counted by day). */
export function monthSeasons(bands: Band[]): (string | null)[] {
  const days: Record<string, number>[] = MONTHS.map(() => ({}));
  for (const b of bands) {
    for (let t = Date.parse(`${b.from}T00:00:00Z`); t <= Date.parse(`${b.to}T00:00:00Z`); t += 86400000) {
      const m = new Date(t).getUTCMonth();
      days[m][b.season] = (days[m][b.season] || 0) + 1;
    }
  }
  return days.map((d) => { const e = Object.entries(d).sort((a, b) => b[1] - a[1]); return e.length ? e[0][0] : null; });
}

const blankMonth = (month: number): Month => ({ month, weatherSeason: null, goals: [], highlights: [], note: null, sourceIds: [] });
const range = (a: any, b: any, unit = '') => (a == null && b == null ? '' : a == null || b == null || a === b ? `${a ?? b}${unit}` : `${a}–${b}${unit}`);

export default function BestTime({ dest, label }: { dest: string; label?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [bands, setBands] = useState<Band[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null); setMissing(false); setErr(null); setNote(null); setEditing(false); setDirty(false);
    fetch(`/api/admin/destination-months/${encodeURIComponent(dest)}`, { cache: 'no-store' })
      .then((r) => r.json().then((j) => ({ ok: r.ok, status: r.status, j })))
      .then(({ ok, status, j }) => {
        if (!live) return;
        if (status === 404) { setMissing(true); return; }
        if (!ok || !j.success) throw new Error(j.error || 'Could not load the months');
        setData(j.data);
      })
      .catch((e) => live && setErr(e.message));
    fetch(`/api/admin/card-checks/season-calendar?d=${encodeURIComponent(dest)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (live && j?.success) setBands(j.data?.seasons?.bands || []); })
      .catch(() => {});
    return () => { live = false; };
  }, [dest]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const priceSeason = useMemo(() => monthSeasons(bands), [bands]);
  const months: Month[] = useMemo(() => MONTHS.map((_, i) => data?.months.find((m) => m.month === i + 1) || blankMonth(i + 1)), [data]);

  const setMonth = (month: number, patch: Partial<Month>) => {
    setData((d) => {
      const base = d || { key: dest, label: label || dest, place: null, regionalNote: null, sources: [], published: false, checkedAt: null, checkedNote: null, updatedAt: '', updatedBy: null, months: [] };
      const list = MONTHS.map((_, i) => base.months.find((m) => m.month === i + 1) || blankMonth(i + 1));
      return { ...base, months: list.map((m) => (m.month === month ? { ...m, ...patch } : m)) };
    });
    setDirty(true);
  };
  const setTop = (patch: Partial<Data>) => { setData((d) => (d ? { ...d, ...patch } : d)); setDirty(true); };

  const save = async (extra: Partial<Data> = {}) => {
    if (!data) return;
    setBusy(true); setErr(null); setNote(null);
    try {
      const r = await fetch(`/api/admin/destination-months/${encodeURIComponent(dest)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: data.label, place: data.place, regionalNote: data.regionalNote, sources: data.sources, published: data.published, months, ...extra }),
      });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || 'Not saved');
      setData(j.data); setDirty(false); setNote('Saved.');
    } catch (e: any) { setErr(`Not saved: ${e.message}. Your changes are still here.`); } finally { setBusy(false); }
  };

  const srcById = new Map((data?.sources || []).map((s) => [s.id, s]));
  const head = { fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)', textAlign: 'left' as const, padding: '6px 8px', borderBottom: '1px solid var(--c-border)' };
  const cell = { fontSize: 13, padding: '6px 8px', borderBottom: '1px solid var(--c-border)', verticalAlign: 'top' as const };
  const small = { width: 54, padding: '3px 5px', fontSize: 12.5 };

  return (
    <div className="c-card" style={{ marginTop: 20 }}>
      <div className="c-card-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 className="c-card-title">Best time to travel{label ? `: ${label}` : ''}</h2>
          <div style={{ fontSize: 12.5, color: 'var(--c-fg-muted)', marginTop: 2 }}>
            Weather and what each month is good for, with the price season from the grid below. The destination page shows this when Published is ticked.
          </div>
        </div>
        {data && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={data.published} disabled={busy} onChange={(e) => { setTop({ published: e.target.checked }); void save({ published: e.target.checked }); }} />
              Published on the website
            </label>
            {editing
              ? <button className="c-btn c-btn-primary" disabled={busy || !dirty} onClick={() => void save()}>Save</button>
              : <button className="c-btn" onClick={() => setEditing(true)}>Edit</button>}
          </div>
        )}
      </div>
      <div style={{ padding: 16 }}>
        {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
        {note && <div role="status" style={{ marginBottom: 12, fontSize: 13, color: 'var(--c-success)' }}>{note}</div>}
        {missing && <p style={{ margin: 0, fontSize: 13.5, color: 'var(--c-fg-soft)' }}>No month by month information for this destination yet.</p>}
        {!data && !missing && !err && <p style={{ margin: 0, fontSize: 13 }}>Loading…</p>}
        {data && (
          <>
            <div style={{ fontSize: 13, marginBottom: 10, display: 'grid', gap: 4 }}>
              {editing ? (
                <>
                  <label>Weather figures are for <input className="c-input" style={{ width: 200, display: 'inline-block' }} value={data.place || ''} onChange={(e) => setTop({ place: e.target.value })} /></label>
                  <label>Note for the whole destination <input className="c-input" style={{ width: '100%' }} value={data.regionalNote || ''} onChange={(e) => setTop({ regionalNote: e.target.value })} /></label>
                </>
              ) : (
                <>
                  {data.place && <div>Weather figures are for <b>{data.place}</b>.{data.regionalNote ? ` ${data.regionalNote}` : ''}</div>}
                  {data.checkedAt && <div style={{ color: 'var(--c-fg-muted)' }}>Checked against the sources {new Date(data.checkedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}{data.checkedNote ? `: ${data.checkedNote}` : ''}</div>}
                </>
              )}
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 1100 }}>
                <thead>
                  <tr>
                    <th style={head}>Month</th>
                    <th style={head}>Prices</th>
                    <th style={head}>Weather</th>
                    {NUM_PAIRS.map(([, , l]) => <th key={l} style={head}>{l}</th>)}
                    <th style={head}>Good for</th>
                    <th style={head}>Highlights and note</th>
                    <th style={head}>Sources</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => {
                    const ps = priceSeason[m.month - 1];
                    return (
                      <tr key={m.month}>
                        <td style={{ ...cell, fontWeight: 600 }}>{MONTHS[m.month - 1]}</td>
                        <td style={cell}>{ps ? <span style={{ color: SEASON_COLOUR[ps], fontWeight: 600, textTransform: 'capitalize' }}>{ps}</span> : <span style={{ color: 'var(--c-fg-soft)' }}>not priced yet</span>}</td>
                        <td style={cell}>
                          {editing ? (
                            <select className="c-select" style={{ fontSize: 12.5 }} value={m.weatherSeason || ''} onChange={(e) => setMonth(m.month, { weatherSeason: e.target.value || null })}>
                              <option value="">-</option><option value="dry">Dry</option><option value="shoulder">Shoulder</option><option value="wet">Wet</option>
                            </select>
                          ) : m.weatherSeason ? <span style={{ color: WEATHER_COLOUR[m.weatherSeason], fontWeight: 600, textTransform: 'capitalize' }}>{m.weatherSeason}</span> : ''}
                        </td>
                        {NUM_PAIRS.map(([a, b]) => (
                          <td key={a} style={{ ...cell, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {editing ? (
                              <>
                                <input className="c-input" style={small} inputMode="decimal" value={m[a] ?? ''} onChange={(e) => setMonth(m.month, { [a]: e.target.value === '' ? null : e.target.value })} />
                                {' – '}
                                <input className="c-input" style={small} inputMode="decimal" value={m[b] ?? ''} onChange={(e) => setMonth(m.month, { [b]: e.target.value === '' ? null : e.target.value })} />
                              </>
                            ) : range(m[a], m[b])}
                          </td>
                        ))}
                        <td style={cell}>
                          {editing ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxWidth: 220 }}>
                              {GOALS.map((g) => (
                                <label key={g} style={{ fontSize: 12, display: 'inline-flex', gap: 3, alignItems: 'center' }}>
                                  <input type="checkbox" checked={m.goals.includes(g)} onChange={(e) => setMonth(m.month, { goals: e.target.checked ? [...m.goals, g] : m.goals.filter((x) => x !== g) })} />{g}
                                </label>
                              ))}
                            </div>
                          ) : <span style={{ textTransform: 'capitalize' }}>{m.goals.join(', ')}</span>}
                        </td>
                        <td style={{ ...cell, minWidth: 280 }}>
                          {editing ? (
                            <>
                              <textarea className="c-input" rows={3} style={{ width: '100%', fontSize: 12.5 }} placeholder="One highlight per line" value={m.highlights.join('\n')} onChange={(e) => setMonth(m.month, { highlights: e.target.value.split('\n') })} />
                              <input className="c-input" style={{ width: '100%', fontSize: 12.5, marginTop: 4 }} placeholder="Note for the month" value={m.note || ''} onChange={(e) => setMonth(m.month, { note: e.target.value })} />
                            </>
                          ) : (
                            <>
                              {m.highlights.length > 0 && <ul style={{ margin: 0, paddingLeft: 16 }}>{m.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>}
                              {m.note && <div style={{ color: 'var(--c-fg-muted)', marginTop: 2 }}>{m.note}</div>}
                            </>
                          )}
                        </td>
                        <td style={{ ...cell, fontSize: 12 }}>
                          {editing ? (
                            <input className="c-input" style={{ width: 90, fontSize: 12 }} placeholder="s1, s3" value={m.sourceIds.join(', ')} onChange={(e) => setMonth(m.month, { sourceIds: e.target.value.split(',').map((x) => x.trim()) })} />
                          ) : m.sourceIds.map((id) => { const s = srcById.get(id); return s ? <a key={id} href={s.url} target="_blank" rel="noreferrer" title={s.title} style={{ marginRight: 6, color: 'var(--c-accent)' }}>{id}</a> : <span key={id} style={{ marginRight: 6 }}>{id}</span>; })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {data.sources.length > 0 && (
              <details style={{ marginTop: 12, fontSize: 12.5 }}>
                <summary style={{ cursor: 'pointer' }}>Sources ({data.sources.length})</summary>
                <ol style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {data.sources.map((s) => <li key={s.id}><b>{s.id}</b> <a href={s.url} target="_blank" rel="noreferrer" style={{ color: 'var(--c-accent)' }}>{s.title || s.url}</a>{s.publisher ? `, ${s.publisher}` : ''}</li>)}
                </ol>
              </details>
            )}
            {editing && dirty && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--c-fg-soft)' }}>Unsaved changes. Click Save.</div>}
          </>
        )}
      </div>
    </div>
  );
}
