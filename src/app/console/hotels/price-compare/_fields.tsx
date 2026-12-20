'use client';

import { BASES, MEALS, type Form } from '@/lib/priceCompare';

const CURRENCIES = ['AUD', 'USD', 'NZD', 'EUR', 'GBP', 'SGD'];

/** The fields of one competitor price. `quotes`: the pasted words each was read from. */
export default function Fields({ f, onChange, quotes = {} }: { f: Form; onChange: (f: Form) => void; quotes?: Partial<Record<string, string>> }) {
  const set = (k: keyof Form) => (e: { target: { value: string } }) => onChange({ ...f, [k]: e.target.value });
  const field = (k: keyof Form, label: string, input: React.ReactNode, help?: string) => (
    <label className="pc-field">
      <span className="c-label">{label}</span>
      {input}
      {quotes[k] ? <span className="c-field-help">From the text: “{quotes[k]}”</span> : help ? <span className="c-field-help">{help}</span> : null}
    </label>
  );
  const input = (k: keyof Form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input className="c-input" value={f[k]} onChange={set(k)} placeholder="Not stated" {...props} />;
  const select = (k: keyof Form, options: Record<string, string>, empty = 'Not stated') => (
    <select className="c-select" value={f[k]} onChange={set(k)}><option value="">{empty}</option>{Object.entries(options).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );
  const included = { yes: 'Included', no: 'Not included' };
  const currencies = Object.fromEntries([...new Set([...CURRENCIES, f.currency].filter(Boolean))].map((c) => [c, c]));
  return <>
    <div className="c-settings-group">
      <div className="pc-fields">
        {field('priceTotal', 'Price without membership', input('priceTotal', { inputMode: 'decimal' }), 'This is the one compared.')}
        {field('memberPrice', 'Member price', input('memberPrice', { inputMode: 'decimal' }), 'Kept beside it.')}
        {field('basis', 'The price is', select('basis', BASES))}
        {field('currency', 'Currency', select('currency', currencies, 'Choose'))}
        {field('nights', 'Nights', input('nights', { inputMode: 'numeric' }))}
        {field('checkIn', 'Check-in', input('checkIn', { type: 'date' }))}
        {field('checkOut', 'Check-out', input('checkOut', { type: 'date' }))}
        {field('adults', 'Adults', input('adults', { inputMode: 'numeric' }))}
        {field('children', 'Children', input('children', { inputMode: 'numeric', placeholder: 'None' }))}
      </div>
    </div>
    <div className="c-settings-group">
      <div className="pc-fields">
        {field('flights', 'Flights', select('flights', included))}
        {field('meals', 'Meals', select('meals', MEALS))}
        {field('transfer', 'Return transfer', select('transfer', included))}
        {field('transferType', 'Kind of transfer', input('transferType', { maxLength: 200 }))}
        {field('refundable', 'Refundable', select('refundable', { yes: 'Yes', no: 'No' }))}
        {field('feesAtHotel', 'Taxes or fees paid at the hotel', input('feesAtHotel', { inputMode: 'decimal' }), 'Total, same currency. 0 if none.')}
        {field('room', 'Room', input('room', { maxLength: 300 }))}
        {field('link', 'Link to the deal', input('link', { type: 'url', placeholder: 'https://', maxLength: 2000 }), 'For you to open. The console never opens it.')}
        {field('note', 'Note', input('note', { maxLength: 2000, placeholder: '' }))}
      </div>
      {field('inclusions', 'What is included, in their words', <textarea className="c-input" rows={2} maxLength={2000} value={f.inclusions} onChange={set('inclusions')} />)}
    </div>
  </>;
}
