'use client';

/**
 * A hotel's interests (diving, wellness, family ...) as tick chips. One
 * component, used in Manage hotel (/console/search) and on each hotel in the
 * collection editor (/console/collections), so both edit the same saved list
 * (hotel-api hotel_interests, stored per property). Saves on every tick.
 */

import { useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';

export const INTERESTS: Array<{ key: string; short: string; label: string }> = [
  { key: 'diving', short: 'Diving', label: 'Diving & snorkelling' },
  { key: 'wellness', short: 'Wellness', label: 'Wellness & spa' },
  { key: 'food', short: 'Food', label: 'Food & dining' },
  { key: 'underwater', short: 'Underwater', label: 'Underwater experiences' },
  { key: 'family', short: 'Family', label: 'Family friendly' },
  { key: 'honeymoon', short: 'Honeymoon', label: 'Honeymoon & romance' },
  { key: 'surfing', short: 'Surfing', label: 'Surfing' },
];

export default function HotelInterests({ hotelId }: { hotelId: number }) {
  const [user] = useAuthState(auth);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let off = false;
    setSaved(null); setErr(null); setSavedAt(null);
    fetch(`/api/admin/interests?hotelId=${hotelId}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not load interests');
        if (!off) setSaved(Array.isArray(d.saved) ? d.saved : []);
      })
      .catch((e) => { if (!off) { setSaved([]); setErr((e as Error).message); } });
    return () => { off = true; };
  }, [hotelId]);

  const toggle = async (key: string) => {
    if (!saved || saving) return;
    const before = saved;
    const next = saved.includes(key) ? saved.filter((k) => k !== key) : [...saved, key];
    setSaved(next); setSaving(true); setErr(null);
    try {
      const res = await fetch(`/api/admin/interests?hotelId=${hotelId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interests: next, updatedBy: user?.email || 'console' }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Save failed');
      setSaved(Array.isArray(d.interests) ? d.interests : next);
      setSavedAt(Date.now());
    } catch (e) {
      setSaved(before);
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {INTERESTS.map((i) => {
          const on = !!saved?.includes(i.key);
          return (
            <label key={i.key} title={i.label} style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5,
              padding: '4px 10px', borderRadius: 999, cursor: saved ? 'pointer' : 'default',
              border: `1px solid ${on ? 'var(--c-accent, #111)' : 'var(--c-border, #d4d4d8)'}`,
              background: on ? 'var(--c-accent-soft, #f4f4f5)' : 'transparent',
              fontWeight: on ? 600 : 400, opacity: saved ? 1 : 0.5,
            }}>
              <input type="checkbox" checked={on} disabled={!saved || saving} onChange={() => void toggle(i.key)} />
              {i.short}
            </label>
          );
        })}
        <span style={{ fontSize: 11.5, minWidth: 60 }}>
          {!saved && <span style={{ color: 'var(--c-fg-muted)' }}>Loading…</span>}
          {saving && <span style={{ color: 'var(--c-fg-muted)' }}>Saving…</span>}
          {!saving && savedAt && <span style={{ color: 'var(--c-success, #047857)' }}>Saved</span>}
        </span>
      </div>
      {err && <div style={{ fontSize: 12, color: 'var(--c-danger, #b91c1c)', marginTop: 4 }}>{err}</div>}
      <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 4 }}>
        Saves on tick. Same list in Manage hotel, the collection editor and Hotel interests.
      </div>
    </div>
  );
}
