'use client';

/**
 * Price compare: which hotels on a collection page are dearer with us than on a
 * competitor's site, so Tina can decide which to hide. With nothing entered it
 * is still the list of what our cards sell and for how much.
 *
 * Our side is the price and stay the website card shows, read from saved prices
 * by the booking engine (services/priceCompareBoard.js). Their side is what staff
 * entered here, or what the daily Luxury Escapes job saved (luxuryEscapesFeed.js).
 * This page itself never opens a competitor's site.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ClipboardPaste, Download, ExternalLink, EyeOff, History as HistoryIcon, Pencil } from 'lucide-react';
import {
  BASES, COMPETITOR, MEALS, SOURCES, aud, dates, day, guests, hotelHref, includes, markupNote, nightsText, oursNote, pct, quoted, toCsv, when, who, yesNo,
  type AllBoard, type AllRow, type Band, type Board, type Entry, type HiddenHotel, type Stay, type Row, type Status,
} from '@/lib/priceCompare';
import EntryForm from './_entry';
import History from './_history';
import Paste from './_paste';
import './price-compare.css';

const DEFAULT = 'maldives-finest-luxury-resorts';
const OTHERS = 'maldives-other-hotels'; // not a collection: every other Maldives hotel we hold a price for
type Filter = keyof Board['counts'];
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'dearer', label: 'Dearer' }, { key: 'cheaper', label: 'Cheaper' }, { key: 'same', label: 'Same' },
  { key: 'not_comparable', label: 'Not comparable' }, { key: 'to_check', label: 'To check' },
];
const isToCheck = (s: Status) => s === 'check_again' || s === 'no_entry';
/** The standing we filter on: a competitor's result in single mode, the overall standing in all mode. */
const rowStatus = (r: Row | AllRow): Status => ('overall' in r ? r.overall.status : r.result.status);
const matches = (r: Row | AllRow, f: Filter) => f === 'all' || (f === 'to_check' ? isToCheck(rowStatus(r)) : rowStatus(r) === f);
const PILL: Record<Status, string> = {
  dearer: 'c-pill-danger', cheaper: 'c-pill-success', same: 'c-pill-muted', not_comparable: 'c-pill-warn', check_again: 'c-pill-warn', no_entry: 'c-pill-muted',
};
/** Tina's saving thresholds stay intact; unmatched stays and rechecks need amber attention. */
const BAND: Record<Band, string> = {
  good: 'c-pill-success', thin: 'c-pill-warn', dearer: 'c-pill-danger', not_comparable: 'c-pill-warn', check: 'c-pill-warn', none: 'c-pill-muted',
};
const bandClass = (b: Band) => BAND[b];
/** The same colours as subtle text, for the competitor price cells (the strong pill is kept for Result). */
const BAND_TEXT: Record<Band, string> = {
  good: 'pc-band-good', thin: 'pc-band-thin', dearer: 'pc-band-dearer', not_comparable: 'pc-band-muted', check: 'pc-band-muted', none: 'pc-band-muted',
};
const OTHER = '+';
const ALL = 'all';
const isAll = (b: Board | AllBoard): b is AllBoard => !('competitor' in b);

export default function PriceComparePage() {
  const [slug, setSlug] = useState(DEFAULT);
  const [competitor, setCompetitor] = useState(ALL);
  const [naming, setNaming] = useState(false);
  const [collections, setCollections] = useState<{ slug: string; title: string; status: string }[]>([]);
  const [board, setBoard] = useState<Board | AllBoard | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [pasting, setPasting] = useState(false);
  const [undo, setUndo] = useState<HiddenHotel | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/admin/collections', { cache: 'no-store' });
        const j = await r.json();
        setCollections([...(j.collections || [])].sort((a, b) => Number(b.status === 'published') - Number(a.status === 'published') || a.title.localeCompare(b.title)));
      } catch { /* the picker keeps the collection on screen */ }
    })();
  }, []);

  const load = useCallback(async () => {
    setErr('');
    try {
      const r = await fetch(`/api/admin/price-compare?${new URLSearchParams({ collection: slug, competitor })}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error);
      setBoard(j.data);
    } catch (e) { setErr((e instanceof Error && e.message) || 'Could not load the prices. Try again.'); }
  }, [slug, competitor]);
  useEffect(() => { void load(); }, [load]);

  const reset = () => { setFilter('all'); setUndo(null); setNotice(''); setPasting(false); setBoard(null); };

  /** The collection editor's own hide: one change to this hotel's rows here. */
  async function setHidden(h: HiddenHotel, hidden: boolean) {
    if (!board) return;
    setNotice('');
    const where = isAll(board) ? 'all competitors' : board.competitor;
    const r = await fetch(`/api/admin/collections/${board.collection.id}/changes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actions: h.rowIds.map((rowId) => ({
          do: 'hotel.update', rowId, name: h.name, was: { hidden: !hidden },
          set: hidden ? { hidden: true, hiddenReason: `Hidden from Price compare (${where})` } : { hidden: false },
        })),
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('Could not save. Try again.');
    if (j.conflicts?.length) throw new Error('Somebody else changed this hotel. Reload the page and try again.');
    await load();
    setUndo(hidden ? { hotelId: h.hotelId, name: h.name, rowIds: h.rowIds } : null);
    if (!hidden) setNotice(`${h.name} is showing again.`);
  }
  const show = (h: HiddenHotel) => setHidden(h, false).catch((e) => setNotice(e.message));

  const all = board && isAll(board) ? board : null;
  const single = board && !isAll(board) ? board : null;
  const rows = useMemo(() => (board ? board.rows.filter((r) => matches(r, filter)) : []), [board, filter]);
  const none = !!board && (isAll(board)
    ? board.rows.every((r) => !r.competitors.length)
    : board.rows.every((r) => !r.theirs));

  function download() {
    if (!board || isAll(board)) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff', toCsv(board)], { type: 'text/csv;charset=utf-8' }));
    a.download = `price-compare-${board.collection.slug}-${board.day}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="pc">
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Hotel Price Comparison</h1>
          <p className="c-page-sub">What our website cards charge, next to competitor prices. Luxury Escapes, Islandii and Stayforlong prices for the Maldives are read every morning. Quote times are shown per source.</p>
        </div>
        <div className="pc-actions">
          <button className="c-btn c-btn-primary" onClick={() => { setPasting(true); setNotice(''); }} disabled={!board || pasting || competitor === ALL}><ClipboardPaste size={14} /> Paste a page</button>
          <button className="c-btn" onClick={download} disabled={!board || competitor === ALL}><Download size={14} /> Download CSV</button>
        </div>
      </div>

      {!!board?.sourceCoverage?.length && <details className="pc-source-coverage">
        <summary>Source coverage · daily feeds and spreadsheet references</summary>
        <p>Spreadsheet prices retain their original dates. They do not replace fresh quotes or determine the lowest live quote.</p>
        <ul>{board.sourceCoverage.map((s) => <li key={s.name}><strong>{s.name}</strong> — {s.daily ? 'Daily feed' : s.mode === 'note_only' ? 'Note only' : `${s.referenceQuotes} spreadsheet reference${s.referenceQuotes === 1 ? '' : 's'}`}. {s.detail}</li>)}</ul>
      </details>}

      <div className="pc-bar">
        <label className="pc-field">
          <span className="c-label">Collection</span>
          <select className="c-select" value={slug} onChange={(e) => { setSlug(e.target.value); reset(); }}>
            {slug !== OTHERS && !collections.some((c) => c.slug === slug) && <option value={slug}>{board?.collection.title || 'Loading…'}</option>}
            <option value={OTHERS}>Other Maldives hotels</option>
            {collections.map((c) => <option key={c.slug} value={c.slug}>{c.title}{c.status === 'published' ? '' : ' (draft)'}</option>)}
          </select>
        </label>
        {naming ? (
          <form className="pc-field" onSubmit={(e) => {
            e.preventDefault();
            const n = String(new FormData(e.currentTarget).get('name') || '').trim();
            setNaming(false);
            if (n && n !== competitor) { setCompetitor(n); reset(); }
          }}>
            <label className="c-label" htmlFor="pc-competitor">Competitor name</label>
            <div className="pc-name-row"><input id="pc-competitor" name="name" className="c-input" maxLength={80} autoFocus /><button className="c-btn">Use</button></div>
          </form>
        ) : (
          <label className="pc-field">
            <span className="c-label">Compared with</span>
            <select
              className="c-select"
              value={competitor === ALL ? ALL : (single ? single.competitor : competitor)}
              onChange={(e) => { if (e.target.value === OTHER) setNaming(true); else { setCompetitor(e.target.value); reset(); } }}
            >
              <option value={ALL}>All competitors</option>
              {[...new Set([...(board?.competitors || [COMPETITOR]), ...(competitor === ALL ? [] : [competitor])])].map((c) => <option key={c}>{c}</option>)}
              <option value={OTHER}>Another site…</option>
            </select>
          </label>
        )}
      </div>

      {undo && (
        <div className="pc-notice" role="status">
          <span><strong>{undo.name}</strong> is hidden from {board?.collection.title || 'this collection'}.</span>
          <button className="c-btn" onClick={() => show(undo)}>Undo</button>
        </div>
      )}
      {notice && <div className="pc-notice" role="status">{notice}</div>}
      {err && <div className="c-error" role="alert">{err} <button className="c-btn" onClick={load}>Try again</button></div>}
      {!board && !err && <div className="c-loading">Loading prices…</div>}

      {single && pasting && (
        <Paste hotels={single.hotels} competitor={single.competitor} onClose={() => setPasting(false)}
          onSaved={async (n) => { await load(); setPasting(false); setNotice(`${n} ${single.competitor} price${n === 1 ? '' : 's'} saved.`); window.scrollTo(0, 0); }} />
      )}

      {board && !pasting && <>
        {none ? (
          <div className="pc-notice">
            <span><strong>{single ? `No ${single.competitor} prices yet.` : 'No competitor prices yet.'}</strong> Below is what our cards charge today. {single ? 'Paste a page, or enter a price on a hotel, to see who is dearer.' : 'Enter prices under a single competitor to see who is dearer.'}</span>
          </div>
        ) : (
          <div className="pc-filters" role="group" aria-label="Show">
            {FILTERS.map(({ key, label }) => (
              <button key={key} className="c-btn" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <strong>{board.counts[key]}</strong></button>
            ))}
          </div>
        )}
        {!none && <ul className="pc-legend" aria-label="Comparison colour key">
          <li><span className="pc-legend-dot pc-dot-good" />Our price A$200+ cheaper</li>
          <li><span className="pc-legend-dot pc-dot-thin" />Smaller saving / same</li>
          <li><span className="pc-legend-dot pc-dot-dearer" />Our price dearer</li>
          <li><span className="pc-legend-dot pc-dot-review" />Not the same stay / recheck</li>
          <li><span className="pc-legend-dot pc-dot-none" />No quote</li>
        </ul>}
        {!rows.length && <div className="c-card c-empty"><div className="c-empty-title">No hotels here</div>{filter === 'all' ? 'This collection has no hotels.' : 'Choose All to see the rest.'}</div>}
        {all
          ? <AllTable rows={rows as AllRow[]} board={all} onHide={(r) => setHidden(r, true)} />
          : <div className="pc-list">
              {(rows as Row[]).map((r) => <HotelCard key={r.hotelId} r={r} board={single!} quiet={none} onSaved={load} onHide={() => setHidden(r, true)} />)}
            </div>}
        <p className="c-field-help pc-foot">
          {board.total > board.rows.length ? `The first ${board.rows.length} of ${board.total} hotels. ` : ''}
          {none ? 'In the website’s order. ' : 'Dearest first. '}
          Our prices are for 2 adults without flights, and include the transfer and any tax paid at the hotel. A record is kept each day, so you can see if a gap grows.
          {' '}The suggested markup puts us A$200 under the lowest seller with the same room, dates, meals and transfer, and never goes below 3% (5% for Anantara). It is only shown here: no markup is changed.
          {slug === OTHERS && ' These hotels are read in turn, so each price is up to about three days old.'}
          {!board.collection.pinned && slug !== OTHERS && ' The hotels here are chosen by a rule, so there is no Hide button. Change the rule under Collections.'}
        </p>
        {board.hidden.length > 0 && (
          <section className="c-card">
            <div className="c-card-head"><h2 className="c-card-title">Hidden from this collection ({board.hidden.length})</h2></div>
            <ul className="pc-hidden">
              {board.hidden.map((h) => <li key={h.hotelId}><span>{h.name}</span><button className="c-btn c-btn-ghost" onClick={() => show(h)}>Show again</button></li>)}
            </ul>
          </section>
        )}
      </>}
    </div>
  );
}

function HotelCard({ r, board, quiet, onSaved, onHide }: { r: Row; board: Board; quiet: boolean; onSaved: () => Promise<void>; onHide: () => Promise<void> }) {
  const [open, setOpen] = useState<'' | 'details' | 'enter' | 'history' | 'hide'>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toggle = (k: typeof open) => setOpen((o) => (o === k ? '' : k));
  const { ours, theirs, result } = r;
  const shown = theirs && (theirs.priceTotal ?? theirs.memberPrice);

  async function hide() {
    setBusy(true); setErr('');
    try { await onHide(); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.'); setBusy(false); }
  }

  return (
    <article className="c-card pc-card">
      <div className="pc-head">
        <div>
          <h2 className="pc-name">{r.name}</h2>
          <span className="c-field-help">Number {r.place} on the website</span>
        </div>
        {!quiet && <div className="pc-result">
          <span className={`c-pill ${PILL[result.status]}`}>{result.status === 'not_comparable' ? 'Not comparable' : result.headline}</span>
          {r.trend && <span className="c-field-help">{r.trend.text} since {new Date(`${r.trend.day}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>}
          {result.last && <span className="c-field-help">Over 7 days old. It said: {result.last.headline}</span>}
        </div>}
      </div>
      {result.status === 'not_comparable' && <p className="pc-why">{result.headline}.</p>}

      <div className={`pc-two${theirs ? '' : ' is-one'}`}>
        <div>
          <span className="c-label">First Class</span>
          {ours ? <>
            <div className="pc-price">{aud(ours.totalAud)} <span>{aud(result.oursPerNight)} a night</span></div>
            <div>{[nightsText(ours.nights), dates(ours)].filter(Boolean).join(', ')}</div>
            <div>{[ours.room, includes(ours)].filter(Boolean).join('. ')}</div>
            {r.markup && <div>Markup {pct(r.markup.currentPct)}{r.markup.suggestedPct != null ? `. Suggested ${pct(r.markup.suggestedPct)}: ${markupNote(r.markup)}` : ''}</div>}
            <div className="c-field-help">{oursNote(r)}{ours.basis !== 'card' && r.card ? `. The card shows ${aud(r.card.totalAud)} for ${nightsText(r.card.nights)}` : ''}</div>
          </> : <div className="c-field-help">{oursNote(r)}</div>}
        </div>
        {theirs && <div>
          <span className="c-label">{board.competitor}</span>
          <div className="pc-price">{quoted(shown, theirs.currency)} <span>{theirs.priceTotal == null ? 'members only' : theirs.basis === 'per_room' && result.theirsPerNight != null ? `${aud(result.theirsPerNight)} a night` : theirs.basis ? BASES[theirs.basis] : 'per room or per person not stated'}</span></div>
          {theirs.priceTotal != null && theirs.memberPrice != null && <div>Members {quoted(theirs.memberPrice, theirs.currency)}</div>}
          {theirs.currency !== 'AUD' && theirs.priceAud != null && <div>{aud(result.theirsTotalAud)} in Australian dollars</div>}
          <div>{nightsText(theirs.nights) || 'Nights not stated'}, {dates(theirs) || 'dates not stated'}</div>
          <div>{[theirs.room, includes(theirs)].filter(Boolean).join('. ')}</div>
          <div className="c-field-help">{who(theirs.enteredBy)}, {when(theirs.enteredAt)}{theirs.feesAtHotel == null ? '. Fees paid at the hotel not stated; ours are included' : theirs.feesAtHotel ? `. Plus ${quoted(theirs.feesAtHotel, theirs.currency)} paid at the hotel` : ''}</div>
        </div>}
      </div>

      <div className="pc-actions">
        <button className="c-btn" aria-expanded={open === 'enter'} onClick={() => toggle('enter')}><Pencil size={13} /> {theirs ? 'New price' : 'Enter price'}</button>
        <button className="c-btn" aria-expanded={open === 'details'} onClick={() => toggle('details')}><ChevronDown size={13} /> Details</button>
        <button className="c-btn" aria-expanded={open === 'history'} onClick={() => toggle('history')}><HistoryIcon size={13} /> History</button>
        {theirs?.link && <a className="c-btn" href={theirs.link} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink size={13} /> Open deal</a>}
        {r.rowIds.length > 0 && <button className="c-btn c-btn-danger pc-hide" aria-expanded={open === 'hide'} onClick={() => toggle('hide')}><EyeOff size={13} /> Hide</button>}
      </div>

      {open === 'details' && <Details r={r} competitor={board.competitor} />}
      {open === 'enter' && <EntryForm row={r} competitor={board.competitor} onClose={() => setOpen('')} onSaved={async () => { await onSaved(); setOpen(''); }} />}
      {open === 'history' && <History row={r} slug={board.collection.slug} competitor={board.competitor} />}
      {open === 'hide' && (
        <div className="pc-confirm" role="alertdialog" aria-label={`Hide ${r.name}`}>
          <strong>Hide {r.name} from {board.collection.title}?</strong>
          <p>It leaves this collection everywhere on the website: the collection page, its row on the luxury hotels homepage, and offers taken from it. Its own hotel page, search and other collections do not change. You can undo this.</p>
          {err && <div className="c-error" role="alert">{err}</div>}
          <div className="pc-actions">
            <button className="c-btn c-btn-danger" disabled={busy} onClick={hide}>{busy ? 'Hiding…' : 'Yes, hide it'}</button>
            <button className="c-btn" disabled={busy} onClick={() => setOpen('')}>Cancel</button>
          </div>
        </div>
      )}
    </article>
  );
}

/** Meals with the transfer beside them, the same on our side and theirs. */
function MealsTransfer({ s, added }: { s: Pick<Entry | Stay, 'meals' | 'transfer' | 'transferType' | 'refundable'>; added?: number | null }) {
  const fee = s.transfer == null && /^A\$/.test(s.transferType || '') ? s.transferType : null;
  const [cls, words] = s.transfer ? ['yes', 'Transfer included'] : added ? ['added', `No transfer, ${aud(added)} added by us`]
    : s.transfer === false ? ['no', 'Transfer not included'] : ['no', fee || 'Transfer not stated'];
  return (
    <span className="pc-t-facts">
      <span className="pc-tag">{s.meals ? MEALS[s.meals] : 'Meals not stated'}</span>
      <span className={`pc-tag pc-tag-${cls}`} title={(s.transfer && s.transferType) || undefined}>{words}</span>
      {s.refundable != null && <span className="pc-tag">{s.refundable ? 'Refundable' : 'Not refundable'}</span>}
    </span>
  );
}

/** All-competitors view: one dense row per hotel, a column per competitor — like Tina's spreadsheet. */
function AllTable({ rows, board, onHide }: { rows: AllRow[]; board: AllBoard; onHide: (r: AllRow) => Promise<void> }) {
  const canHide = rows.some((r) => r.rowIds.length > 0);
  return (
    <div className="pc-table-wrap" role="region" aria-label="Hotel price comparison, scroll to see all sources" tabIndex={0}>
      <table className="pc-table">
        <thead>
          <tr>
            <th className="pc-t-hotel">Hotel</th>
            <th className="pc-t-left pc-t-room">Room &amp; meals</th>
            <th className="pc-t-left pc-t-stay">Stay</th>
            <th>Our price</th>
            <th>Markup now</th>
            <th className="pc-t-left pc-t-markup">Suggested markup</th>
            {board.competitors.map((c) => <th key={c}>{c}</th>)}
            <th>Lowest quote</th>
            <th>Credit</th>
            <th>Result</th>
            <th className="pc-t-left">Notes</th>
            {canHide && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => <AllTableRow key={r.hotelId} r={r} board={board} canHide={canHide} onHide={() => onHide(r)} />)}
        </tbody>
      </table>
    </div>
  );
}

function AllTableRow({ r, board, canHide, onHide }: { r: AllRow; board: AllBoard; canHide: boolean; onHide: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { ours, overall, lowest } = r;
  const byName = new Map(r.competitors.map((c) => [c.competitor, c]));
  const oursPerNight = ours && ours.nights ? Math.round(ours.totalAud / ours.nights) : null;

  async function hide() {
    setBusy(true); setErr('');
    try { await onHide(); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.'); setBusy(false); setConfirming(false); }
  }

  return (
    <tr>
      <th scope="row" className="pc-t-hotel">
        <a className="pc-t-name" href={hotelHref(r.hotelId, ours)} target="_blank" rel="noopener noreferrer" title="Open on our website">{r.name}</a>
        <span className="c-field-help">Number {r.place} on the website</span>
        {!!r.sourceChecks?.some((s) => s.url) && <details className="pc-t-quote">
          <summary>Check other sources</summary>
          {r.sourceChecks.filter((s) => s.url && ['browser_check_ready', 'access_blocked', 'session_required'].includes(s.status)).map((s) => <p key={s.source}>
            {s.status === 'browser_check_ready' ? <a href={s.url!} target="_blank" rel="noreferrer">{s.source} · current card dates</a> : <span>{s.source} · {s.status === 'access_blocked' ? 'paused: access denied' : 'agency session required'}</span>}
          </p>)}
        </details>}
      </th>
      <td className="pc-t-left pc-t-room">{ours ? <><span>{ours.room || 'Room not stated'}</span><MealsTransfer s={ours} /></> : <span className="pc-t-muted">—</span>}</td>
      <td className="pc-t-left pc-t-stay">{ours ? <><span>{nightsText(ours.nights)}</span><span className="c-field-help">{dates(ours)}</span></> : <span className="pc-t-muted">—</span>}</td>
      <td className="pc-t-num">
        {ours ? <><span className="pc-t-price">{aud(ours.totalAud)}</span><span className="c-field-help">{aud(oursPerNight)} a night</span><span className="c-field-help">Non-member</span>{ours.memberTotalAud ? <span className="pc-t-member">Members {aud(ours.memberTotalAud)}</span> : <span className="c-field-help">{ours.memberChecked ? 'Members pay the same' : 'Member rate not checked yet'}</span>}</> : <span className="pc-t-muted">—</span>}
      </td>
      <td className="pc-t-num">{r.markup ? <span className="pc-t-price">{pct(r.markup.currentPct)}</span> : <span className="pc-t-muted">—</span>}</td>
      <td className="pc-t-left pc-t-markup">
        {r.markup?.suggestedPct != null
          ? <><span className="pc-t-price">{pct(r.markup.suggestedPct)}</span><span className="c-field-help">{markupNote(r.markup)}</span></>
          : <span className="pc-t-muted">{r.markup ? 'No matching price' : '—'}</span>}
      </td>
      {board.competitors.map((name) => {
        const c = byName.get(name);
        if (!c) return <td key={name} className="pc-t-num pc-cell-none"><span className="pc-t-muted">No quote</span></td>;
        const shown = c.theirs.priceTotal ?? c.theirs.memberPrice;
        const price = c.theirs.currency === 'AUD' && c.result.theirsTotalAud != null ? aud(c.result.theirsTotalAud) : quoted(shown, c.theirs.currency) || '—';
        const st = c.result.status;
        const gapWords = (gap: number | null) => (gap == null ? '' : Math.abs(gap) < 1 ? 'Same price' : `Ours ${aud(Math.abs(gap))} ${gap > 0 ? 'dearer' : 'cheaper'}`);
        const otherStay = c.ours && ours && (c.ours.checkIn !== ours.checkIn || c.ours.meals !== ours.meals || c.ours.room !== ours.room);
        return (
          <td key={name} className={`pc-t-num pc-cell-${c.result.band} ${BAND_TEXT[c.result.band]}`}>
            <span className="pc-t-price">{c.theirs.link
              ? <a href={c.theirs.link} target="_blank" rel="noopener noreferrer nofollow" title={`Open ${r.name} on ${name}`}>{price}</a> : price}</span>
            {c.theirs.currency !== 'AUD' && c.result.theirsTotalAud != null && <span className="c-field-help">{aud(c.result.theirsTotalAud)}</span>}
            <span className={`pc-t-state ${['not_comparable', 'check_again'].includes(st) ? 'pc-band-thin' : ''}`}>
              {c.theirs.referenceOnly ? 'Spreadsheet reference' : st === 'not_comparable' ? 'Not the same stay' : st === 'check_again' ? 'Recheck needed' : ['same', 'dearer', 'cheaper'].includes(st) ? gapWords(c.result.gapAud) : ''}
            </span>
            {!c.theirs.referenceOnly && !!c.result.reasons?.length && <ul className="pc-t-reasons">{c.result.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
            {c.result.member && <span className="pc-t-member">Members: {aud(c.result.member.theirsAud)}, {gapWords(c.result.member.gapAud).replace(/^[A-Z]/, (x) => x.toLowerCase())}</span>}
            <span className="pc-t-theirs">{c.theirs.room || 'Room not stated'}</span>
            <MealsTransfer s={c.theirs} added={c.result.transferAddedAud} />
            {c.theirs.currency === 'AUD' && (c.theirs.feesAud ?? 0) > 0 && <span className="c-field-help">Includes {aud(c.theirs.feesAud)} fees</span>}
            {otherStay && c.ours && <span className="c-field-help">Set against our {[dates(c.ours), c.ours.room, c.ours.meals && MEALS[c.ours.meals]].filter(Boolean).join(', ')}: {aud(c.ours.totalAud)}</span>}
            <span className="c-field-help">{c.theirs.referenceOnly ? `Sheet checked: ${day(c.theirs.observedDay) || 'date not recorded'}` : `Read ${when(c.theirs.enteredAt)}`}</span>
            <details className="pc-t-quote">
              <summary>Quote details</summary>
              <div>
                <p>{[nightsText(c.theirs.nights), dates(c.theirs)].filter(Boolean).join(' · ') || 'Dates not stated'}</p>
                <p>{c.theirs.room || 'Room not stated'}</p>
                <p>{includes(c.theirs)}</p>
                {c.theirs.note && <p>{c.theirs.note}</p>}
                {(r.referenceQuotes || []).filter((q) => q.competitor === name).map((q, i) => <p key={`${q.provenance?.sheet}-${q.provenance?.cell}-${i}`}>
                  <strong>{aud(q.priceAud)}</strong> · {q.room || 'Room not recorded'} · {dates(q) || 'Dates not recorded'} · {q.provenance?.sheet}!{q.provenance?.cell}
                </p>)}
              </div>
            </details>
          </td>
        );
      })}
      <td className="pc-t-num">{lowest ? <><span className={BAND_TEXT[lowest.band]}>{lowest.competitor} {aud(lowest.theirsTotalAud)}</span>{['not_comparable', 'check'].includes(lowest.band) && <span className="pc-t-state pc-band-thin">Unmatched quote</span>}</> : <span className="pc-t-muted">—</span>}</td>
      <td className="pc-t-num">{r.credit == null ? <span className="pc-t-muted">—</span> : aud(r.credit)}</td>
      <td className="pc-t-result">
        <span className={`c-pill ${bandClass(overall.band)}`}>{overall.status === 'not_comparable' ? 'Not comparable' : overall.headline}</span>
        {overall.competitor && <span className="c-field-help">vs {overall.competitor}</span>}
      </td>
      <td className="pc-t-left"><span className="pc-t-muted">—</span></td>
      {canHide && (
        <td className="pc-t-actions">
          {r.rowIds.length === 0 ? null : confirming ? (
            <div className="pc-t-confirm">
              <button className="c-btn c-btn-danger" disabled={busy} onClick={hide}>{busy ? 'Hiding…' : 'Hide'}</button>
              <button className="c-btn c-btn-ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              {err && <span className="pc-problem">{err}</span>}
            </div>
          ) : (
            <button className="c-btn c-btn-ghost pc-t-hide" onClick={() => { setErr(''); setConfirming(true); }}><EyeOff size={13} /> Hide</button>
          )}
        </td>
      )}
    </tr>
  );
}

function Details({ r, competitor }: { r: Row; competitor: string }) {
  const o = r.ours; const t = r.theirs;
  const inc = (v: boolean | null | undefined, kind?: string | null) => (v == null ? '' : v ? `Included${kind ? ` (${kind.replace(/^return /, '')})` : ''}` : 'Not included');
  const lines: [string, string | null | undefined, string | null | undefined][] = [
    ['Price is', o && BASES.per_room, t?.basis && BASES[t.basis]],
    ['Nights', o && nightsText(o.nights), t && nightsText(t.nights)],
    ['Dates', o && dates(o), t && dates(t)],
    ['Guests', o && guests(o), t && guests(t)],
    ['Room', o?.room, t?.room],
    ['Meals', o?.meals && MEALS[o.meals], t?.meals && MEALS[t.meals]],
    ['Transfer', o && inc(o.transfer, o.transferType), t && inc(t.transfer, t.transferType)],
    ['Flights', inc(o?.flights), inc(t?.flights)],
    ['Paid at the hotel', o && (o.feesAtHotelAud ? `${aud(o.feesAtHotelAud)}, in the price above` : 'Nothing'), t && (t.feesAtHotel == null ? '' : t.feesAtHotel ? quoted(t.feesAtHotel, t.currency) : 'Nothing')],
    ['Refundable', yesNo(o?.refundable), yesNo(t?.refundable)],
    ['Also includes', o?.offer && `Offer: ${o.offer}`, t?.inclusions],
    ['Note', '', t?.note],
    ['Read', when(o?.readAt), t && [`${when(t.enteredAt)}, ${SOURCES[t.source]}`, t.fxNote].filter(Boolean).join('. ')],
  ];
  const differs = new Set(r.result.differs.map((d) => (d.field === 'basis' ? 'price is' : d.label)));
  return (
    <div className="pc-details-wrap">
      <table className="pc-details">
        <thead><tr><th /><th>First Class</th>{t && <th>{competitor}</th>}</tr></thead>
        <tbody>
          {lines.filter(([k, a, b]) => a || b || !['Also includes', 'Note'].includes(k)).map(([k, a, b]) => (
            <tr key={k} className={differs.has(k.toLowerCase()) ? 'differs' : undefined}>
              <th>{k}</th><td>{a || (['Also includes', 'Note'].includes(k) ? '' : 'Not stated')}</td>{t && <td>{b || (['Also includes', 'Note'].includes(k) ? '' : 'Not stated')}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {r.stays.length > 1 && <p className="pc-why">Our other stays: {r.stays.map((s) => `${nightsText(s.nights)} ${aud(s.totalAud)}`).join(', ')}.</p>}
    </div>
  );
}
