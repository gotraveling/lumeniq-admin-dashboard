'use client';

/**
 * /console/suppliers — who we buy rooms from.
 *
 * Our own suppliers (Go Travel first) are edited here: their properties,
 * rooms, rate plans and daily rates live in hotel-api (/api/direct) and are
 * synced into the hotel catalogue, so search and booking find them like any
 * other hotel. The connected suppliers are listed for reference; they are set
 * up in code, not here. (The old /admin/suppliers page showed sample data.)
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';

type DirectSupplier = {
  id: number; code: string; name: string; currency: string; active: boolean; public: boolean;
  contact_name: string | null; contact_email: string | null; properties: number; live: number;
};

const CONNECTED = [
  { name: 'RateHawk', how: 'Connected by API', note: 'Public and closed user group rates' },
  { name: 'Hummingbird', how: 'Connected by API', note: 'Maldives and Indian Ocean resorts, priced in USD' },
  { name: 'Hotelbeds', how: 'Connected by API', note: 'Test environment only, console bookings' },
];

export default function SuppliersPage() {
  const [rows, setRows] = useState<DirectSupplier[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/direct/suppliers', { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw new Error(j.error || j.message || 'Could not load suppliers');
        setRows(j.data);
      })
      .catch((e) => setErr(e.message));
  }, []);

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Suppliers</h1>
          <p className="c-page-sub">Our own suppliers are edited here. Their live properties show in search and take bookings like any other hotel.</p>
        </div>
      </div>

      {err && <div className="c-error" style={{ marginBottom: 16 }}>{err}</div>}

      <div className="c-card" style={{ marginBottom: 24 }}>
        <div className="c-card-head"><h2 className="c-card-title">Our own suppliers</h2></div>
        {!rows && !err ? <div className="c-loading">Loading…</div> : (
          <table className="c-table">
            <thead>
              <tr><th>Supplier</th><th>Properties</th><th>Currency</th><th>Public website</th><th /></tr>
            </thead>
            <tbody>
              {(rows || []).map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/console/suppliers/${s.id}`} style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{s.name}</Link>
                    {!s.active && <span className="c-pill c-pill-muted" style={{ marginLeft: 8 }}>Switched off</span>}
                    {s.contact_name && <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)' }}>{s.contact_name}</div>}
                  </td>
                  <td>{s.properties} <span style={{ color: 'var(--c-fg-soft)' }}>({s.live} live)</span></td>
                  <td>{s.currency}</td>
                  <td>
                    {s.public
                      ? <span className="c-pill c-pill-success"><span className="dot" />On</span>
                      : <span className="c-pill c-pill-muted">Staff only</span>}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <Link className="c-btn" href={`/console/suppliers/${s.id}`}>Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="c-card">
        <div className="c-card-head"><h2 className="c-card-title">Connected suppliers</h2></div>
        <table className="c-table">
          <tbody>
            {CONNECTED.map((c) => (
              <tr key={c.name}>
                <td style={{ fontWeight: 600, width: 200 }}>{c.name}</td>
                <td style={{ color: 'var(--c-fg-soft)', width: 200 }}>{c.how}</td>
                <td style={{ color: 'var(--c-fg-soft)' }}>{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
