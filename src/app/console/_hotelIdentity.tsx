'use client';

/**
 * Which hotel is this, exactly? (Tina, Nov 2026: many properties share a
 * name, e.g. The Okura Tokyo vs Hotel Okura Tokyo South Wing.) Full address
 * line and "Not to be confused with" list, both from hotel-api via
 * /api/admin/hotel-lookalikes — the same rule as the public checkout.
 * Shows nothing when the supplier gave no address or there is no lookalike.
 */

import { useEffect, useState } from 'react';

export type Lookalike = {
  hotel_id: number;
  name: string;
  city?: string;
  country?: string;
  address_display?: string | null;
  distance_km?: number | null;
};
export type HotelIdentity = { hotel_id: number; address_display: string | null; lookalikes: Lookalike[] };

const cache = new Map<number, Promise<HotelIdentity | null>>();

export function fetchHotelIdentity(id: number): Promise<HotelIdentity | null> {
  if (!cache.has(id)) {
    cache.set(id, fetch(`/api/admin/hotel-lookalikes/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d ? { ...d, lookalikes: Array.isArray(d.lookalikes) ? d.lookalikes : [] } : null))
      .catch(() => { cache.delete(id); return null; }));
  }
  return cache.get(id)!;
}

export function useHotelIdentity(id?: number | null): HotelIdentity | null {
  const [data, setData] = useState<HotelIdentity | null>(null);
  useEffect(() => {
    setData(null);
    if (!id || !Number.isFinite(id)) return;
    let live = true;
    void fetchHotelIdentity(id).then((d) => { if (live) setData(d); });
    return () => { live = false; };
  }, [id]);
  return data;
}

/** Addresses for a list of hotels (offers tables). Fetched a few at a time. */
export function useHotelAddresses(ids: Array<number | string>): Map<number, string> {
  const key = [...new Set(ids.map(Number).filter((n) => Number.isFinite(n) && n > 0))].slice(0, 80).join(',');
  const [map, setMap] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    let live = true;
    const list = key ? key.split(',').map(Number) : [];
    (async () => {
      for (let i = 0; i < list.length && live; i += 6) {
        const got = await Promise.all(list.slice(i, i + 6).map((id) => fetchHotelIdentity(id)));
        if (!live) return;
        setMap((prev) => {
          const next = new Map(prev);
          got.forEach((g) => { if (g?.address_display) next.set(Number(g.hotel_id), g.address_display); });
          return next;
        });
      }
    })();
    return () => { live = false; };
  }, [key]);
  return map;
}

export function LookalikeNotice({ lookalikes, onOpen, style }: {
  lookalikes: Lookalike[] | null | undefined;
  /** Open that hotel in the drawer instead of navigating away. */
  onOpen?: (l: Lookalike) => void;
  style?: React.CSSProperties;
}) {
  if (!lookalikes || !lookalikes.length) return null;
  return (
    <div
      role="note"
      style={{
        padding: '8px 12px', borderRadius: 8, fontSize: 12.5, lineHeight: 1.45,
        background: 'var(--c-accent-soft)', border: '1px solid var(--c-line)', borderLeft: '3px solid var(--c-warn)', color: 'var(--c-fg)',
        ...style,
      }}
    >
      <strong>Double-check your hotel. Not to be confused with:</strong>{' '}
      {lookalikes.map((l, i) => (
        <span key={l.hotel_id}>
          {i > 0 && ' · '}
          <button
            type="button"
            onClick={() => onOpen?.(l)}
            style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--c-accent)', fontWeight: 600, fontSize: 'inherit' }}
            title={`Open ${l.name} (#${l.hotel_id})`}
          >
            {l.name}
          </button>
          {(l.address_display || l.city) && (
            <span style={{ color: 'var(--c-fg-soft)' }}> ({l.address_display || [l.city, l.country].filter(Boolean).join(', ')})</span>
          )}
        </span>
      ))}
    </div>
  );
}
