'use client';

/** The resorts that play one by one on the app's home page. Saved as a JSON
 *  list in one platform setting; the website cleans it before the app sees it
 *  (firstclass-next lib/honeymoon-app/home.ts). An empty list lets the app
 *  pick four resorts with offers. */

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, X } from 'lucide-react';
import { viaResizer } from '@/lib/imageUrl';

export const STORIES = 'honeymoon_app_stories';
const MAX = 6;
const TAG_MAX = 28;
const DEFAULT_COLLECTION = 'maldives-finest-luxury-resorts';

type Story = { hotelId: number; tag: string; photo: string | null };
type Hotel = { hotelId: number; name: string; images: string[] };

function parse(raw: string): Story[] {
  try {
    const list = JSON.parse(raw || '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((s) => Number(s?.hotelId) > 0)
      .map((s) => ({ hotelId: Number(s.hotelId), tag: String(s.tag ?? ''), photo: s.photo || null }));
  } catch { return []; }
}

function toText(list: Story[]): string {
  return list.length ? JSON.stringify(list.map((s) => ({ hotelId: s.hotelId, tag: s.tag.trim() || null, photo: s.photo }))) : '';
}

export function FeaturedResorts({ saved, collections, ready, saving, onSave }: {
  saved: string; collections: string; ready: boolean; saving: boolean; onSave: (value: string) => void | Promise<void>;
}) {
  const [list, setList] = useState<Story[]>([]);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [err, setErr] = useState(false);
  // The home page shows the first collection's resorts.
  const slug = collections.split(',')[0].trim() || DEFAULT_COLLECTION;

  useEffect(() => { setList(parse(saved)); }, [saved]);
  useEffect(() => {
    if (!ready) return;
    setErr(false);
    fetch(`/api/admin/collections/${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((c) => setHotels((c.hotels || []).filter((h: any) => h.hotelId && !h.hidden).map((h: any) => ({
        hotelId: Number(h.hotelId), name: h.name,
        images: (h.images?.length ? h.images : [h.image]).filter((u: unknown) => typeof u === 'string' && u),
      }))))
      .catch(() => setErr(true));
  }, [slug, ready]);

  const change = (i: number, part: Partial<Story>) => setList((l) => l.map((s, j) => (j === i ? { ...s, ...part } : s)));
  const move = (i: number, by: number) => setList((l) => {
    const to = i + by;
    if (to < 0 || to >= l.length) return l;
    const next = [...l];
    [next[i], next[to]] = [next[to], next[i]];
    return next;
  });
  const free = hotels.filter((h) => !list.some((s) => s.hotelId === h.hotelId));
  const changed = toText(list) !== toText(parse(saved));

  return (
    <div className="c-card">
      <div className="c-card-head">
        <h2 className="c-card-title">Featured resorts on the home page</h2>
        <span className="c-pill c-pill-muted">{list.length ? `${list.length} of ${MAX}` : 'Automatic'}</span>
      </div>
      <div style={{ padding: 16, display: 'grid', gap: 14 }}>
        <div className="c-field-help" style={{ margin: 0 }}>
          They play one after another over the home photo. The name, price and offer come from the resort itself.
          {list.length === 0 && ' None chosen, so the app shows four resorts with offers.'}
        </div>
        {err && <div className="c-error">Could not load the resorts. Refresh to try again.</div>}

        {list.map((s, i) => {
          const h = hotels.find((x) => x.hotelId === s.hotelId);
          const name = h?.name ?? `Hotel ${s.hotelId}`;
          return (
            <div key={s.hotelId} style={{ borderTop: '1px solid var(--c-border)', paddingTop: 14, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong style={{ flex: 1, minWidth: 0, fontSize: 14 }}>{i + 1}. {name}</strong>
                <button type="button" className="c-btn" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                <button type="button" className="c-btn" aria-label={`Move ${name} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                <button type="button" className="c-btn" aria-label={`Remove ${name}`} onClick={() => setList((l) => l.filter((_, j) => j !== i))}><X size={13} /></button>
              </div>
              {!h && hotels.length > 0 && <div className="c-error">This resort is hidden or no longer in the collection, so the app skips it.</div>}
              <div>
                <label className="c-label" htmlFor={`hm-tag-${s.hotelId}`}>Label (optional)</label>
                <input id={`hm-tag-${s.hotelId}`} className="c-input" value={s.tag} maxLength={TAG_MAX} style={{ width: '100%' }}
                  placeholder="e.g. Free sunset cruise" onChange={(e) => change(i, { tag: e.target.value })} />
              </div>
              {h && h.images.length > 1 && (
                <div role="group" aria-label={`Photo of ${name}`} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {h.images.map((src, n) => {
                    const on = s.photo ? s.photo === src : n === 0;
                    return (
                      <button key={src} type="button" aria-pressed={on} aria-label={`Photo ${n + 1}`} onClick={() => change(i, { photo: n === 0 ? null : src })}
                        style={{ padding: 0, width: 54, height: 84, borderRadius: 8, overflow: 'hidden', cursor: 'pointer', background: 'none',
                          border: `2px solid ${on ? 'var(--c-accent)' : 'transparent'}`, opacity: on ? 1 : 0.65 }}>
                        {/* Cropped upright, as the phone does. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={viaResizer(src, 160) ?? src} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {list.length < MAX && (
          <select className="c-input" aria-label="Add a resort" value="" disabled={!ready || free.length === 0}
            onChange={(e) => { const id = Number(e.target.value); if (id) setList((l) => [...l, { hotelId: id, tag: '', photo: null }]); }}>
            <option value="">Add a resort…</option>
            {free.map((h) => <option key={h.hotelId} value={h.hotelId}>{h.name}</option>)}
          </select>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="c-btn c-btn-primary" disabled={!ready || saving || !changed} onClick={() => void onSave(toText(list))}>
            {saving && <Loader2 size={13} className="animate-spin" />} Save featured resorts
          </button>
          {list.length > 0 && <button type="button" className="c-btn" disabled={saving} onClick={() => setList([])}>Clear all</button>}
        </div>
      </div>
    </div>
  );
}
