'use client';

import { useEffect, useRef, useState } from 'react';
import type { Deal, Page } from '@/lib/dealText';
import { matchHotel } from '@/lib/matchHotel';
import { BASES, formFrom, formProblem, includes, nightsText, quoted, saveEntries, toEntry, type Basis, type Form, type Meals, type OurHotel } from '@/lib/priceCompare';
import Fields from './_fields';

type Item = { deal: Deal; f: Form; maybe: OurHotel[]; /** Our hotel's id, 'skip', or '' until somebody chooses. */ to: string; open: boolean };
const asNum = (v: string) => (v ? Number(v.replace(/[,\s$]/g, '')) : null);

/**
 * Paste a whole page from a competitor's site, check what was found, save.
 * Every hotel found is listed until a person keeps it or skips it, and nothing
 * is saved before they press Save.
 */
export default function Paste({ hotels, competitor, onSaved, onClose }: { hotels: OurHotel[]; competitor: string; onSaved: (n: number) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState<Item[] | null>(null);
  const [leftover, setLeftover] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'reading' | 'saving'>('');
  const [err, setErr] = useState('');
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (items) top.current?.scrollIntoView({ block: 'start' }); }, [!!items]); // eslint-disable-line react-hooks/exhaustive-deps

  async function read() {
    if (!text.trim()) { setErr('Paste the page text first.'); return; }
    setBusy('reading'); setErr('');
    try {
      const r = await fetch('/api/admin/price-compare/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || 'Could not read that text. Try again.');
      const page: Page = j.data;
      setLeftover(page.leftover);
      if (!page.deals.length) {
        setErr(page.leftover.length ? 'No hotels were found, only prices. Copy the part of the page that shows the hotel names.' : 'No hotels were found in that text. It looks like only the menu or footer was copied.');
        return;
      }
      setItems(page.deals.map((deal) => {
        const { match, maybe } = matchHotel(deal.name, hotels);
        return { deal, f: formFrom(deal.values), maybe, to: match ? String(match.hotelId) : '', open: false };
      }));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not read that text. Try again.'); } finally { setBusy(''); }
  }

  const change = (i: number, c: Partial<Item>) => setItems((l) => l && l.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const fill = (k: 'currency' | 'adults' | 'basis', v: string) => v && setItems((l) => l && l.map((x) => (x.f[k] ? x : { ...x, f: { ...x.f, [k]: v } })));

  if (!items) {
    return (
      <section className="c-card pc-card" aria-label="Paste a page">
        <h2 className="pc-name">Paste a page from {competitor}</h2>
        <p className="pc-why">Open their page yourself, select everything, copy it, and paste it here. One offer or a whole list of hotels both work.</p>
        <textarea className="c-input" rows={9} value={text} onChange={(e) => setText(e.target.value)} aria-label="Page text" placeholder="Paste here" />
        {err && <div className="c-error" role="alert">{err}</div>}
        {err && leftover.length > 0 && <Leftover lines={leftover} />}
        <div className="pc-actions">
          <button className="c-btn c-btn-primary" disabled={!!busy} onClick={read}>{busy ? 'Reading, up to a minute…' : 'Find the hotels'}</button>
          <button className="c-btn" disabled={!!busy} onClick={onClose}>Cancel</button>
          <span className="c-field-help">You check the list before anything is saved.</span>
        </div>
      </section>
    );
  }

  const name = new Map(hotels.map((h) => [String(h.hotelId), h.name]));
  const keep = items.filter((x) => x.to && x.to !== 'skip');
  const undecided = items.filter((x) => !x.to).length;
  const twice = (x: Item) => !!x.to && x.to !== 'skip' && items.filter((y) => y.to === x.to).length > 1;
  const problemOf = (x: Item) => (x.to === 'skip' || !x.to ? '' : twice(x) ? `${name.get(x.to)} is in the list twice. Keep one and skip the other.` : formProblem(x.f));
  const blocked = undecided > 0 || items.some((x) => problemOf(x));

  async function save() {
    setBusy('saving'); setErr('');
    try {
      await saveEntries(keep.map((x) => toEntry(x.f, { hotelId: Number(x.to), name: name.get(x.to) || x.deal.name }, competitor, 'paste')));
      await onSaved(keep.length);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.'); setBusy(''); }
  }

  return (
    <section className="c-card pc-card" aria-label="Check before saving" ref={top}>
      <div>
        <h2 className="pc-name">{items.length} hotel{items.length === 1 ? '' : 's'} found. Check, then save.</h2>
        <p className="pc-why">{items.filter((x) => x.to).length} of them {items.filter((x) => x.to).length === 1 ? 'is' : 'are'} set.{undecided ? ` ${undecided} still need${undecided === 1 ? 's' : ''} you to pick our hotel or skip.` : ''} Empty fields were not stated.</p>
      </div>
      <div className="c-settings-group">
        <span className="c-settings-title">Fill the empty ones on every hotel, only if the page says so</span>
        <div className="pc-fields">
          <label className="pc-field"><span className="c-label">Currency</span><select className="c-select" value="" onChange={(e) => fill('currency', e.target.value)}><option value="">Leave empty</option>{['AUD', 'USD', 'NZD', 'EUR', 'GBP', 'SGD'].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="pc-field"><span className="c-label">The price is</span><select className="c-select" value="" onChange={(e) => fill('basis', e.target.value)}><option value="">Leave empty</option>{Object.entries(BASES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="pc-field"><span className="c-label">Adults</span><select className="c-select" value="" onChange={(e) => fill('adults', e.target.value)}><option value="">Leave empty</option>{['1', '2', '3', '4'].map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
      </div>

      <ul className="pc-review">
        {items.map((x, i) => {
          const skip = x.to === 'skip';
          const problem = problemOf(x);
          const f = x.f;
          const facts = [nightsText(asNum(f.nights)), f.adults && `${f.adults} adults`, includes({ meals: (f.meals || null) as Meals | null, transfer: f.transfer ? f.transfer === 'yes' : null, transferType: f.transferType || null, flights: f.flights ? f.flights === 'yes' : null, refundable: f.refundable ? f.refundable === 'yes' : null })].filter(Boolean).join(', ');
          return (
            <li key={i} className={skip ? 'is-skipped' : undefined}>
              <div className="pc-review-head">
                <div>
                  <strong>{x.deal.name}</strong>
                  <div className="pc-review-price">
                    {f.priceTotal || f.memberPrice ? <>
                      {f.priceTotal && <span>{f.currency ? quoted(asNum(f.priceTotal), f.currency) : f.priceTotal}</span>}
                      {f.memberPrice && <span>members {f.currency ? quoted(asNum(f.memberPrice), f.currency) : f.memberPrice}</span>}
                      <span className="c-field-help">{f.basis ? BASES[f.basis as Basis] : 'per room or per person not stated'}</span>
                    </> : <span>No price read</span>}
                  </div>
                  {facts && <div className="c-field-help">{facts}</div>}
                </div>
                <label className="pc-field">
                  <span className="c-label">Our hotel</span>
                  <select className="c-select" value={x.to} aria-invalid={!x.to} onChange={(e) => change(i, { to: e.target.value })}>
                    <option value="">Not matched. Choose…</option>
                    <option value="skip">Skip, do not save</option>
                    {x.maybe.length > 0 && <optgroup label="Maybe">{x.maybe.map((h) => <option key={h.hotelId} value={h.hotelId}>{h.name}</option>)}</optgroup>}
                    <optgroup label="This collection">{[...hotels].filter((h) => !x.maybe.some((m) => m.hotelId === h.hotelId)).sort((a, b) => a.name.localeCompare(b.name)).map((h) => <option key={h.hotelId} value={h.hotelId}>{h.name}</option>)}</optgroup>
                  </select>
                </label>
              </div>
              {!skip && x.deal.hints.map((h) => <div key={h} className="c-field-help">{h}</div>)}
              {problem && <div className="pc-problem">{problem}</div>}
              {!skip && <div className="pc-actions">
                <button className="c-btn" aria-expanded={x.open} onClick={() => change(i, { open: !x.open })}>{x.open ? 'Close' : 'Check or change'}</button>
                {!x.to && x.maybe.map((h) => <button key={h.hotelId} className="c-btn" onClick={() => change(i, { to: String(h.hotelId) })}>It is {h.name}</button>)}
                {!x.to && <button className="c-btn c-btn-ghost" onClick={() => change(i, { to: 'skip' })}>Skip</button>}
              </div>}
              {x.open && !skip && <div className="c-settings">
                <details><summary>The text this was read from</summary><pre className="pc-text">{x.deal.text}</pre></details>
                <Fields f={f} quotes={x.deal.quotes} onChange={(n) => change(i, { f: n })} />
              </div>}
            </li>
          );
        })}
      </ul>
      {leftover.length > 0 && <Leftover lines={leftover} />}
      {err && <div className="c-error" role="alert">{err}</div>}
      <div className="pc-actions">
        <button className="c-btn c-btn-primary" disabled={!!busy || blocked || !keep.length} onClick={save}>{busy ? 'Saving…' : `Save ${keep.length} price${keep.length === 1 ? '' : 's'}`}</button>
        <button className="c-btn" disabled={!!busy} onClick={() => setItems(null)}>Back to the text</button>
        <button className="c-btn" disabled={!!busy} onClick={onClose}>Cancel</button>
        {undecided > 0 ? <span className="c-field-help">{undecided} to match or skip first.</span> : blocked ? <span className="c-field-help">Fix the lines in red first.</span> : null}
      </div>
    </section>
  );
}

function Leftover({ lines }: { lines: string[] }) {
  return (
    <details className="pc-leftover">
      <summary>{lines.length} line{lines.length === 1 ? '' : 's'} with a price {lines.length === 1 ? 'was' : 'were'} not tied to a hotel. Look for anything missed.</summary>
      <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
    </details>
  );
}
