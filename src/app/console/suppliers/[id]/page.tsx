'use client';

/** One of our own suppliers: its contact details and its properties. */

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

type Supplier = {
  id: number; code: string; name: string; currency: string; active: boolean; public: boolean;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; notes: string | null;
};
type PropertyRow = {
  id: number; name: string; property_type: 'hotel' | 'apartment'; city: string | null; country: string | null;
  star_rating: string | null; status: 'draft' | 'live'; hotel_id: number | null; rooms: number;
  loaded_until: string | null; photo: string | null; sync_error: string | null;
};

const fmtDay = (d: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'No rates yet';

async function api(path: string, init?: RequestInit) {
  const r = await fetch(`/api/admin/direct/${path}`, { cache: 'no-store', ...init });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error(j.error || j.message || `HTTP ${r.status}`);
  return j.data;
}

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [form, setForm] = useState<Partial<Supplier>>({});
  const [props, setProps] = useState<PropertyRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'hotel' | 'apartment'>('apartment');

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([api(`suppliers/${id}`), api(`suppliers/${id}/properties`)]);
      setSupplier(s); setForm(s); setProps(p);
    } catch (e: any) { setErr(e.message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const saveDetails = async () => {
    setBusy(true); setErr(null); setSaved(null);
    try {
      const { name, contact_name, contact_email, contact_phone, notes } = form;
      const s = await api(`suppliers/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, contact_name, contact_email, contact_phone, notes }) });
      setSupplier(s); setForm(s); setSaved('Saved.');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const addProperty = async () => {
    if (!newName.trim()) return;
    setBusy(true); setErr(null);
    try {
      const p = await api(`suppliers/${id}/properties`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName.trim(), property_type: newType }) });
      router.push(`/console/suppliers/${id}/properties/${p.id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  const field = (k: keyof Supplier, label: string, type = 'text') => (
    <div>
      <label className="c-label" htmlFor={`s-${k}`}>{label}</label>
      <input id={`s-${k}`} className="c-input" type={type} value={(form[k] as string) ?? ''}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })} style={{ width: '100%' }} />
    </div>
  );

  return (
    <>
      <div className="c-page-head">
        <div>
          <div className="c-crumbs" style={{ marginBottom: 6 }}><Link href="/console/suppliers">Suppliers</Link><span className="sep">/</span><span className="current">{supplier?.name || '…'}</span></div>
          <h1 className="c-page-title">{supplier?.name || 'Supplier'}</h1>
          <p className="c-page-sub">
            Prices are net {supplier?.currency || 'AUD'}. Our usual markup is added on top, as for every supplier.
            {supplier && !supplier.public && ' Staff only for now: the console can search and book these properties, the public website cannot.'}
          </p>
        </div>
      </div>

      {err && <div className="c-error" style={{ marginBottom: 16 }}>{err}</div>}

      <div className="c-card" style={{ marginBottom: 24 }}>
        <div className="c-card-head">
          <h2 className="c-card-title">Properties</h2>
        </div>
        {!props ? <div className="c-loading">Loading…</div> : (
          <table className="c-table c-coll-table">
            <thead><tr><th style={{ width: 72 }} /><th>Property</th><th>Rooms</th><th>Rates loaded until</th><th>Status</th><th /></tr></thead>
            <tbody>
              {props.length === 0 && (
                <tr><td colSpan={6} style={{ color: 'var(--c-fg-soft)', padding: '22px 16px' }}>No properties yet. Add the first one below.</td></tr>
              )}
              {props.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.photo
                      ? <img src={p.photo} alt="" width={56} height={40} style={{ objectFit: 'cover', borderRadius: 4, display: 'block' }} />
                      : <div style={{ width: 56, height: 40, borderRadius: 4, background: 'var(--c-bg-soft)' }} />}
                  </td>
                  <td>
                    <Link href={`/console/suppliers/${id}/properties/${p.id}`} style={{ fontWeight: 600, color: 'var(--c-fg)' }}>{p.name}</Link>
                    <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)' }}>
                      {p.property_type === 'apartment' ? 'Apartment' : 'Hotel'}{[p.city, p.country].filter(Boolean).length ? ` · ${[p.city, p.country].filter(Boolean).join(', ')}` : ''}
                    </div>
                  </td>
                  <td>{p.rooms}</td>
                  <td>{fmtDay(p.loaded_until)}</td>
                  <td>
                    {p.status === 'live'
                      ? <span className="c-pill c-pill-success"><span className="dot" />Live</span>
                      : <span className="c-pill c-pill-muted">Draft</span>}
                    {p.sync_error && <div style={{ fontSize: 12, color: 'var(--c-danger)', marginTop: 4 }}>Not in search: {p.sync_error}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}><Link className="c-btn" href={`/console/suppliers/${id}/properties/${p.id}`}>Edit</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', padding: 16, borderTop: '1px solid var(--c-line-soft)', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 280px' }}>
            <label className="c-label" htmlFor="new-name">New property</label>
            <input id="new-name" className="c-input" placeholder="Property name" value={newName}
              onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addProperty(); }} style={{ width: '100%' }} />
          </div>
          <div>
            <label className="c-label" htmlFor="new-type">Type</label>
            <select id="new-type" className="c-select" value={newType} onChange={(e) => setNewType(e.target.value as 'hotel' | 'apartment')}>
              <option value="apartment">Apartment</option>
              <option value="hotel">Hotel</option>
            </select>
          </div>
          <button className="c-btn c-btn-primary" disabled={busy || !newName.trim()} onClick={() => void addProperty()}>Add property</button>
        </div>
      </div>

      <div className="c-card">
        <div className="c-card-head"><h2 className="c-card-title">Supplier details</h2></div>
        <div className="c-settings" style={{ padding: 16 }}>
          <div className="c-settings-pair">
            {field('name', 'Name')}
            {field('contact_name', 'Contact name')}
          </div>
          <div className="c-settings-pair">
            {field('contact_email', 'Contact email', 'email')}
            {field('contact_phone', 'Contact phone', 'tel')}
          </div>
          <div>
            <label className="c-label" htmlFor="s-notes">Notes</label>
            <textarea id="s-notes" className="c-input" rows={3} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} style={{ width: '100%' }} />
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <button className="c-btn c-btn-primary" disabled={busy} onClick={() => void saveDetails()}>Save details</button>
            {saved && <span style={{ fontSize: 13, color: 'var(--c-success)' }}>{saved}</span>}
          </div>
        </div>
      </div>
    </>
  );
}
