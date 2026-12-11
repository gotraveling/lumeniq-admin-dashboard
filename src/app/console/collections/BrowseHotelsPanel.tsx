'use client';

/**
 * Browse and add hotels — the side panel in the collection editor.
 *
 * Search a place ("Maldives", "Venice") or a hotel name, narrow by stars and
 * supplier, see each hotel's photo, stars, place and a "from" price, tick
 * several and add them in one go. The added rows are exactly what the single
 * search adds (hotelId + name + city), so saving is unchanged.
 *
 * Feeds:
 *  - /api/admin/search/hotels — the booking-engine admin search (Meili on
 *    name/city/country, canonical-collapsed so a hotel carried by two
 *    suppliers shows once). Star + supplier filters go through as Meili
 *    filters.
 *  - /api/admin/rates-by-month — the prewarmed rate cache. One read for the
 *    whole page of results, zero supplier calls. Hotels nobody has warmed have
 *    no price, and we show none rather than guess.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { viaResizer } from '@/lib/imageUrl';

export interface BrowsePick { hotelId: number; name: string; city?: string }

interface Hit {
  id: number;
  name: string;
  city?: string;
  country?: string;
  starRating?: number | null;
  image?: unknown;
  sources?: string[];
  linkedHotelIds?: number[];
}

interface FromPrice { nightly: number; currency: string; nights: number }

const PAGE = 24;

const STAR_OPTIONS = [
  { value: '', label: 'Any stars' },
  { value: '4', label: '4★ and up' },
  { value: '5', label: '5★ only' },
];
const SUPPLIER_OPTIONS = [
  { value: '', label: 'Any supplier' },
  { value: 'ratehawk', label: 'RateHawk' },
  { value: 'hummingbird', label: 'Hummingbird' },
];
const SUPPLIER_LABEL: Record<string, string> = { ratehawk: 'RateHawk', hummingbird: 'Hummingbird', hotelbeds: 'Hotelbeds' };

/** main_image is a string (RateHawk, with a literal {size} token) or an {url} object. */
function photoOf(img: unknown): string | undefined {
  let s: unknown = img;
  if (s && typeof s === 'object') s = (s as { url?: string; src?: string }).url ?? (s as { src?: string }).src;
  if (typeof s !== 'string' || !s) return undefined;
  return s.replace('{size}', '1024x768');
}

/** Real rating only. Hummingbird's 6★ reads as 5★+; unknown shows nothing. */
function starsOf(n?: number | null): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  return v > 5 ? '5★+' : `${Math.round(v)}★`;
}

function priceLabel(p: FromPrice): string {
  const sym = p.currency === 'USD' ? 'US$' : p.currency === 'AUD' ? 'AU$' : `${p.currency} `;
  return `from ${sym}${Math.round(p.nightly).toLocaleString('en-AU')}/night`;
}

export function BrowseHotelsPanel({ inCollection, alsoIn, onAdd, onClose, hidden, focusKey, placement }: {
  /** hotelIds already in the list being added to (main list or one section). */
  inCollection: Set<number>;
  /** hotelId -> other lists on this page that hold it; still addable here. */
  alsoIn?: Map<number, string>;
  /** Bumped by the editor's Add hotels buttons: focus the search box. */
  focusKey?: number;
  /** Where the added hotels go (card size, section), shown above Add selected. */
  placement?: React.ReactNode;
  onAdd: (picks: BrowsePick[]) => void;
  /** Shows a close button; the editor keeps the panel mounted so a search survives. */
  onClose?: () => void;
  hidden?: boolean;
}) {
  const [q, setQ] = useState('');
  const [stars, setStars] = useState('');
  const [supplier, setSupplier] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [total, setTotal] = useState(0);
  const [searched, setSearched] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prices, setPrices] = useState<Record<number, FromPrice>>({});
  const [picked, setPicked] = useState<Map<number, BrowsePick>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focusKey) inputRef.current?.focus(); }, [focusKey]);

  const idsOf = (h: Hit) => (h.linkedHotelIds?.length ? h.linkedHotelIds : [h.id]).map(Number);
  const isIn = (h: Hit) => idsOf(h).some((id) => inCollection.has(id));
  const elsewhere = (h: Hit) => { for (const id of idsOf(h)) { const n = alsoIn?.get(id); if (n) return n; } return null; };

  async function loadPrices(ids: number[]) {
    if (!ids.length) return;
    try {
      const r = await fetch(`/api/admin/rates-by-month?hotelIds=${ids.join(',')}&months=12`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      const next: Record<number, FromPrice> = {};
      for (const [id, v] of Object.entries((d.results || {}) as Record<string, { months?: Array<{ fromNightly?: number | null; fromTotal?: number; nights?: number; currency?: string }> }>)) {
        // Cheapest per night across the warmed months. Totals cover different
        // stay lengths, so comparing those would favour short stays.
        let best: FromPrice | null = null;
        for (const m of v.months || []) {
          const nights = Number(m.nights) || 0;
          const nightly = m.fromNightly != null ? Number(m.fromNightly) : (nights && m.fromTotal ? Number(m.fromTotal) / nights : NaN);
          if (!(nightly > 0) || !m.currency) continue;
          if (!best || nightly < best.nightly) best = { nightly, currency: m.currency, nights };
        }
        if (best) next[Number(id)] = best;
      }
      setPrices((prev) => ({ ...prev, ...next }));
    } catch { /* no price is fine */ }
  }

  async function run(offset = 0, override?: { stars?: string; supplier?: string }) {
    const text = q.trim();
    if (text.length < 2) return;
    const s = override?.stars ?? stars;
    const sup = override?.supplier ?? supplier;
    setLoading(true); setError(null); setNotice(null);
    try {
      const body: Record<string, unknown> = { q: text, limit: PAGE, offset };
      if (s) body.starMin = Number(s);
      if (sup) body.filter = `source = "${sup}"`;
      const r = await fetch('/api/admin/search/hotels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.details || d?.error || `HTTP ${r.status}`);
      const rows = ((d.data?.hits || []) as Hit[]).filter((h) => Number.isFinite(Number(h.id)));
      setHits((prev) => (offset ? [...prev, ...rows] : rows));
      setTotal(Number(d.data?.total) || rows.length);
      setSearched(text);
      loadPrices(rows.map((h) => Number(h.id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed');
      if (!offset) setHits([]);
    } finally { setLoading(false); }
  }

  const toggle = (h: Hit) => setPicked((prev) => {
    const next = new Map(prev);
    if (next.has(h.id)) next.delete(h.id);
    else next.set(h.id, { hotelId: Number(h.id), name: h.name, city: h.city });
    return next;
  });

  const addSelected = () => {
    const picks = [...picked.values()].filter((p) => !inCollection.has(p.hotelId));
    if (!picks.length) return;
    onAdd(picks);
    setPicked(new Map());
    setNotice(`Added ${picks.length} hotel${picks.length === 1 ? '' : 's'}. Save to keep them.`);
  };

  const selectable = useMemo(() => hits.filter((h) => !isIn(h)), [hits, inCollection]); // eslint-disable-line react-hooks/exhaustive-deps
  const allTicked = selectable.length > 0 && selectable.every((h) => picked.has(h.id));
  const tickAll = () => setPicked((prev) => {
    const next = new Map(prev);
    if (allTicked) selectable.forEach((h) => next.delete(h.id));
    else selectable.forEach((h) => next.set(h.id, { hotelId: Number(h.id), name: h.name, city: h.city }));
    return next;
  });

  return (
    <aside className="c-card c-browse" aria-label="Browse hotels" hidden={hidden}>
      <div className="c-browse-head">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div className="c-card-title">Browse hotels</div>
          {onClose && (
            <button type="button" className="c-btn" onClick={onClose} aria-label="Close Browse hotels" title="Close" style={{ padding: '4px 6px' }}>
              <X size={14} />
            </button>
          )}
        </div>
        <div className="c-browse-hint">Search a place or a hotel name, tick the ones you want, then add them.</div>
        <form className="c-browse-search" onSubmit={(e) => { e.preventDefault(); run(0); }}>
          <input ref={inputRef} className="c-input" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Maldives, Venice, Four Seasons…" aria-label="Place or hotel name" />
          <button className="c-btn c-btn-primary" type="submit" disabled={loading || q.trim().length < 2} aria-label="Search">
            <Search size={14} />
          </button>
        </form>
        <div className="c-browse-filters">
          <select className="c-select" value={stars} aria-label="Star rating"
            onChange={(e) => { setStars(e.target.value); if (searched) run(0, { stars: e.target.value }); }}>
            {STAR_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className="c-select" value={supplier} aria-label="Supplier"
            onChange={(e) => { setSupplier(e.target.value); if (searched) run(0, { supplier: e.target.value }); }}>
            {SUPPLIER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      <div className="c-browse-list" aria-busy={loading}>
        {error && <div className="c-browse-msg" style={{ color: 'var(--c-danger)' }}>Search didn’t work: {error}</div>}
        {!error && searched && !loading && hits.length === 0 && (
          <div className="c-browse-msg">No hotels match “{searched}”. Try a wider place, or set stars to Any.</div>
        )}
        {!searched && !loading && (
          <div className="c-browse-msg">Results show here with photo, stars and a from price where we have one.</div>
        )}
        {searched && hits.length > 0 && (
          <div className="c-browse-count">
            <span>{hits.length} of {total.toLocaleString('en-AU')}</span>
            {selectable.length > 0 && (
              <button type="button" className="c-browse-link" onClick={tickAll}>{allTicked ? 'Untick all' : 'Tick all shown'}</button>
            )}
          </div>
        )}
        {hits.map((h) => {
          const already = isIn(h);
          const ticked = picked.has(h.id);
          const src = photoOf(h.image);
          const thumb = viaResizer(src, 400);
          const price = prices[h.id];
          const st = starsOf(h.starRating);
          const place = [h.city, h.country].filter(Boolean).join(', ');
          return (
            <label key={h.id} className={`c-browse-row${ticked ? ' is-ticked' : ''}${already ? ' is-in' : ''}`}>
              <input type="checkbox" checked={already || ticked} disabled={already} onChange={() => toggle(h)}
                aria-label={already ? `${h.name} is already in this list` : `Select ${h.name}`} />
              <span className="c-browse-thumb">
                {thumb ? (
                  <img src={thumb} alt="" loading="lazy"
                    onError={(e) => {
                      const el = e.currentTarget;
                      const raw = typeof h.image === 'string' ? h.image.replace('{size}', '240x240') : src;
                      if (raw && el.src !== raw) el.src = raw; else el.style.visibility = 'hidden';
                    }} />
                ) : null}
              </span>
              <span className="c-browse-body">
                <span className="c-browse-name" title={h.name}>{h.name}</span>
                <span className="c-browse-meta">
                  {st && <span className="c-browse-stars">{st}</span>}
                  {place && <span>{place}</span>}
                </span>
                <span className="c-browse-meta">
                  {price ? <span className="c-browse-price" title="Cheapest saved price for 2 adults over the next 12 months. Check live rates before quoting.">{priceLabel(price)}</span> : null}
                  {h.sources?.length ? <span>{h.sources.map((s) => SUPPLIER_LABEL[s] || s).join(' · ')}</span> : null}
                  {already && <span className="c-pill c-pill-muted c-browse-in"><Check size={11} /> In this list</span>}
                  {!already && elsewhere(h) && <span className="c-pill c-pill-muted c-browse-in">Also in {elsewhere(h)}</span>}
                </span>
              </span>
            </label>
          );
        })}
        {searched && hits.length > 0 && hits.length < total && (
          <button type="button" className="c-btn c-browse-more" onClick={() => run(hits.length)} disabled={loading}>
            {loading ? 'Loading…' : 'Show more'}
          </button>
        )}
        {loading && hits.length === 0 && <div className="c-browse-msg">Searching…</div>}
      </div>

      {placement && <div style={{ padding: '8px 12px 0', borderTop: '1px solid var(--c-line)' }}>{placement}</div>}
      <div className="c-browse-foot">
        <span className="c-browse-foot-text">
          {notice ? <span style={{ color: 'var(--c-success)' }}>{notice}</span>
            : picked.size ? `${picked.size} selected` : 'Nothing selected'}
        </span>
        {picked.size > 0 && (
          <button type="button" className="c-btn" onClick={() => setPicked(new Map())}>Clear</button>
        )}
        <button type="button" className="c-btn c-btn-primary" onClick={addSelected} disabled={picked.size === 0}>
          Add selected{picked.size ? ` (${picked.size})` : ''}
        </button>
      </div>
    </aside>
  );
}
