'use client';

/**
 * The enquiry form Noa fills in while a customer chats. Staff test it here, so
 * it cannot be sent. Name, email and phone stay in the form: Noa never gets them.
 */
import { Send } from 'lucide-react';

/** Field names match Noa's `trip` (fc-hotel-search/noa, form_so_far). */
export type Trip = { destination?: string; dates?: string; month?: string; nights?: number; adults?: number; children?: number; childAges?: number[]; budget?: string; wishes?: string };
export type Contact = { name: string; email: string; phone: string };
export type Enquiry = { trip: Trip; contact: Contact; missing: string[] };
type Key = Exclude<keyof Trip, 'month' | 'childAges'>;

export const NEW_ENQUIRY: Enquiry = { trip: {}, contact: { name: '', email: '', phone: '' }, missing: [] };
const TRIP: Array<{ key: Key; label: string; number?: boolean }> = [
  { key: 'destination', label: 'Destination' }, { key: 'dates', label: 'Dates' }, { key: 'nights', label: 'Nights', number: true },
  { key: 'adults', label: 'Adults', number: true }, { key: 'children', label: 'Children', number: true },
];
const LABEL: Record<string, string> = { destination: 'destination', dates: 'dates', nights: 'nights', adults: 'number of adults', childAges: 'children\u2019s ages', budget: 'budget' };
export const missingWords = (e: Enquiry) => e.missing.map((m) => LABEL[m] || m).join(', ');

export function EnquiryForm({ value, onChange }: { value: Enquiry; onChange: (e: Enquiry) => void }) {
  const { trip, contact, missing } = value;
  const set = (key: keyof Trip, v: Trip[keyof Trip]) => {
    const next: Trip = { ...trip, [key]: v === '' ? undefined : v };
    if (key === 'dates') delete next.month; // Noa's reading of the old dates
    onChange({ ...value, trip: next, missing: v === '' || v === undefined ? missing : missing.filter((m) => m !== key) });
  };
  const tag = (key: string) => missing.includes(key) && <span className="ag-need">Still needed</span>;
  return (
    <div className="ag-form">
      <p className="ag-help" style={{ margin: 0 }}>Fills in as you chat with Noa. You can type here too, and Noa won&rsquo;t ask for what is already filled in.</p>
      <div className="ag-fields">
        {TRIP.map((f) => (
          <label key={f.key}><span>{f.label}{tag(f.key)}</span>
            <input className="c-input" type={f.number ? 'number' : 'text'} min={0} maxLength={200} value={trip[f.key] ?? ''} onChange={(e) => set(f.key, f.number ? (e.target.value === '' ? undefined : Math.max(0, Math.floor(Number(e.target.value)))) : e.target.value)} />
          </label>
        ))}
        {(!!trip.children || !!trip.childAges?.length) && (
          <label><span>Children&rsquo;s ages{tag('childAges')}</span>
            <input key={trip.childAges?.join()} className="c-input" placeholder="6, 9" defaultValue={trip.childAges?.join(', ') ?? ''} onBlur={(e) => { const ages = (e.target.value.match(/\d+/g) || []).map(Number).filter((n) => n < 18); if (ages.join() !== (trip.childAges || []).join()) set('childAges', ages.length ? ages : undefined); }} />
          </label>
        )}
        <label><span>Budget{tag('budget')}</span><input className="c-input" maxLength={200} value={trip.budget ?? ''} onChange={(e) => set('budget', e.target.value)} /></label>
        <label className="is-wide"><span>Anything else</span><textarea className="c-input ag-text" rows={2} style={{ minHeight: 60 }} maxLength={300} value={trip.wishes ?? ''} onChange={(e) => set('wishes', e.target.value)} /></label>
        {([['name', 'Name', 'text'], ['email', 'Email', 'email'], ['phone', 'Phone', 'tel']] as const).map(([k, label, type]) => (
          <label key={k}><span>{label}</span><input className="c-input" type={type} autoComplete="off" value={contact[k]} onChange={(e) => onChange({ ...value, contact: { ...contact, [k]: e.target.value } })} /></label>
        ))}
      </div>
      <p className="ag-quiet" style={{ margin: 0 }}>Name, email and phone stay in this form. Noa never sees them.</p>
      <div className="ag-row" style={{ margin: 0 }}>
        <button type="button" className="c-btn c-btn-primary" disabled><Send size={13} /> Send enquiry</button>
        <span className="ag-quiet">Sending is off while we test.</span>
      </div>
    </div>
  );
}
