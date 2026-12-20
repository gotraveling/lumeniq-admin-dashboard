'use client';

import Link from 'next/link';
import { ClipboardList, Search, Sparkles, ArrowRight } from 'lucide-react';
import { useConsoleRole } from '@/lib/useConsoleRole';
import { NeedsAttention } from './_needsAttention';
import { NAV, mayOpen } from './_shell';

const TILES = [
  {
    href: '/console/bookings',
    icon: ClipboardList,
    title: 'Bookings',
    body: 'View, filter, and inspect every booking across both suppliers.',
  },
  {
    href: '/console/hotels/search',
    icon: Search,
    title: 'B2B Search',
    body: 'Search hotels, compare RateHawk + Hummingbird side-by-side, and book on behalf of a customer.',
  },
  {
    href: '/console/hotels/rules',
    icon: Sparkles,
    title: 'Pricing rules',
    body: 'Markup rules per supplier, destination, and rate type.',
  },
];

export default function ConsoleHome() {
  const { isAdmin, isRoomMapper } = useConsoleRole();
  return (
    <>
      <NeedsAttention show={isAdmin || isRoomMapper} />
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Console</h1>
          <p className="c-page-sub">
            Everything in one place. Jump to any section below.
          </p>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: 14,
        }}
      >
        {TILES.map((t) => {
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              className="c-card"
              style={{
                padding: 18,
                textDecoration: 'none',
                color: 'inherit',
                display: 'block',
                transition: 'border-color 120ms',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <Icon size={18} style={{ color: 'var(--c-accent)' }} />
                <ArrowRight size={14} style={{ color: 'var(--c-fg-muted)' }} />
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{t.title}</div>
              <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', lineHeight: 1.5 }}>{t.body}</div>
            </Link>
          );
        })}
      </div>

      {/* Shortcuts to every section, built from the menu so the two always match. */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
          gap: 14,
          marginTop: 28,
        }}
      >
        {NAV.map((section) => {
          const items = section.items.filter((it) => mayOpen(it, isAdmin, isRoomMapper));
          if (items.length === 0) return null;
          return (
            <div key={section.section} className="c-card" style={{ padding: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-fg-muted)', marginBottom: 10 }}>
                {section.section}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {items.map((it) => {
                  const Icon = it.icon;
                  return (
                    <Link
                      key={it.href}
                      href={it.href}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', fontSize: 14, color: 'inherit', textDecoration: 'none', borderRadius: 6 }}
                    >
                      <Icon size={15} style={{ color: 'var(--c-accent)', flexShrink: 0 }} />
                      {it.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
