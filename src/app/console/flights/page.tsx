'use client';

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { type Rule, STAGES, stageOf, CABIN_LABEL, api, Drawer } from './_shared';
import { CodePicker, RefLabel, useNamer, type RefKind } from './_codes';
import { INTENTS, STAGE_MODE, type Intent } from './_intents';
import { describeRule } from './_describe';
import { TryIt } from './_tryit';
import { GroupsDrawer } from './_groups';
import { ProfilesDrawer } from './_profiles';
import { SearchesEditor, SearchesSummary } from './_searches';
import { CompactRow } from './_rulerow';
import { AiRuleDrawer } from './_ai';
type AiDraft = Pick<Rule, 'type' | 'name' | 'conditions' | 'action'> & { tags?: string[]; note?: string };
import { useProfiles } from './_profiles';
import { Plus, Pencil, Copy, Trash2, ArrowUp, ArrowDown, Play, AlertTriangle, History, ListChecks, Layers, Merge, Server, Sparkles } from 'lucide-react';

// Fare rules for the flight engine. Same idea as HitchHiker's rule engine:
// an ordered list per stage, every effect traced. Runs against the simulation
// (real Google Flights results) until a live Amadeus / HH / NDC source is wired;
// the rules don't change when the source does.
type Field = { key: string; label: string; kind: 'codes' | 'number' | 'bool' | 'text' | 'select' | 'multi' | 'date'; options?: string[]; hint?: string; hours?: boolean; unit?: string; ref?: RefKind };

const AUDIENCE_LABEL: Record<string, string> = { b2c: 'Website', cug: 'Consultants' };

const CONDITION_FIELDS: Field[] = [
  { key: 'origins', label: 'From', kind: 'codes', ref: 'place', hint: 'Region, country, city or airport' },
  { key: 'destinations', label: 'To', kind: 'codes', ref: 'place', hint: 'Region, country, city or airport' },
  { key: 'carriers', label: 'Airlines', kind: 'codes', ref: 'airline', hint: 'Airline, alliance or group' },
  { key: 'cabins', label: 'Cabins', kind: 'multi', options: ['economy', 'premium_economy', 'business', 'first'] },
  { key: 'channels', label: 'Channels', kind: 'multi', options: ['NDC', 'EDIFACT'] },
  { key: 'audience', label: 'Applies to', kind: 'select', options: ['', 'b2c', 'cug'], hint: 'Blank means website and consultants' },
  { key: 'passengerTypes', label: 'Passengers', kind: 'multi', options: ['senior'] },
  { key: 'validFrom', label: 'Valid from', kind: 'date' },
  { key: 'validUntil', label: 'Valid until', kind: 'date', hint: 'Blank: no end date' },
];

const ACTION_FIELDS: Record<string, Field[]> = {
  query: [
    { key: 'onlyCarriers', label: 'Only these airlines', kind: 'codes', ref: 'airline', hint: 'Airline, alliance or group' },
    { key: 'preferCarriers', label: 'Prefer these airlines', kind: 'codes', ref: 'airline', hint: 'Asked for first, so they fill the results' },
    { key: 'excludeCarriers', label: 'Exclude airlines', kind: 'codes', ref: 'airline' },
    { key: 'via', label: 'Connect via', kind: 'codes', ref: 'airport', hint: 'Any of these, e.g. Dubai, Doha' },
    { key: 'avoidVia', label: 'Never connect via', kind: 'codes', ref: 'airport' },
    { key: 'maxStops', label: 'Max stops per direction', kind: 'number', hint: '0 = non-stop' },
    { key: 'fareTypes', label: 'Fare types', kind: 'multi', options: ['published', 'private', 'negotiated'] },
    { key: 'corporateCode', label: 'Corporate code', kind: 'text' },
    { key: 'maxRecommendations', label: 'Results to ask for', kind: 'number', hint: 'Up to 250' },
    { key: 'appliesTo', label: 'Airlines, stops and connections apply to', kind: 'select', options: ['', 'outbound', 'return'], hint: 'Blank: every leg' },
    { key: 'cabinMode', label: 'Cabin', kind: 'select', options: ['', 'mandatory', 'recommended', 'major'], hint: 'Every flight in the cabin, at least one, or the longest flight. Blank: at least one' },
    { key: 'dateFlexDays', label: 'Flexible dates, ± days', kind: 'number', hint: 'Up to 3. A customer\'s own flexibility is kept' },
    { key: 'timeWindowHours', label: 'Time window, ± hours', kind: 'number', hint: 'Used when the search gives a time' },
    { key: 'maxJourneyPercent', label: 'Longest journey, % of the fastest', kind: 'number', hint: 'e.g. 150' },
    { key: 'maxLayoverHours', label: 'Longest connection, hours', kind: 'number' },
    { key: 'noAirportChange', label: 'No airport change on connections', kind: 'bool' },
  ],
  expand: [
    { key: 'altOrigins', label: 'Also search from', kind: 'codes', ref: 'airport' },
    { key: 'altDestinations', label: 'Also search to', kind: 'codes', ref: 'airport', hint: 'e.g. London, Paris' },
    { key: 'altCabins', label: 'Also search cabins', kind: 'multi', options: ['premium_economy', 'business', 'first'] },
    { key: 'viaPoints', label: 'One search per connection point', kind: 'codes', ref: 'airport', hint: 'e.g. Dubai, Doha, Singapore' },
    { key: 'carrierQueries', label: 'One search per airline', kind: 'codes', ref: 'airline-single', hint: 'e.g. Emirates, Qatar Airways' },
    { key: 'splitDirections', label: 'Also search each direction one-way and pair them', kind: 'bool' },
    { key: 'maxPairs', label: 'Paired fares to keep', kind: 'number' },
    { key: 'seniorCarriers', label: 'Senior fares on these airlines', kind: 'codes', ref: 'airline', hint: 'Priced on GDS when a traveller is old enough' },
    { key: 'seniorMinAge', label: 'Senior from age', kind: 'number', hint: 'Default 55' },
  ],
  source: [
    { key: 'allowChannels', label: 'Allowed channels', kind: 'multi', options: ['NDC', 'EDIFACT'] },
    { key: 'timeoutSeconds', label: 'Wait for each source up to', kind: 'number', unit: 's' },
  ],
  window: [
    { key: 'minHoursBeforeDeparture', label: 'Minimum before departure', kind: 'number', unit: 'h' },
    { key: 'message', label: 'Message to customer', kind: 'text' },
  ],
  filter: [
    { key: 'excludeCarriers', label: 'Exclude airlines (any leg)', kind: 'codes', ref: 'airline' },
    { key: 'includeOnlyCarriers', label: 'Only these airlines', kind: 'codes', ref: 'airline' },
    { key: 'maxStops', label: 'Max stops per direction', kind: 'number' },
    { key: 'minConnectionMinutes', label: 'Min connection', kind: 'number', unit: 'min' },
    { key: 'maxConnectionMinutes', label: 'Max connection', kind: 'number', unit: 'min' },
    { key: 'maxJourneyMinutes', label: 'Max journey', kind: 'number', hours: true, unit: 'h' },
    { key: 'noOvernightLayover', label: 'No overnight layovers', kind: 'bool' },
    { key: 'noAirportChange', label: 'No airport changes', kind: 'bool' },
    { key: 'premiumCabinOnly', label: 'Remove mixed-cabin fares', kind: 'bool' },
    { key: 'mixedOnlyIfNoFullCabin', label: 'Remove part-economy fares when the same airline has the whole trip in the cabin', kind: 'bool' },
    { key: 'avoidVia', label: 'Avoid connecting via', kind: 'codes', ref: 'place', hint: 'Any airport, country or region. Better here than in the search: the fares are still found, then judged' },
    { key: 'keepIfCheaperBy', label: '…unless it saves at least', kind: 'number', unit: 'AUD', hint: 'Keeps a fare via those places when it beats the best other fare by this much' },
    { key: 'directMeansNonStop', label: '"Direct" means truly non-stop', kind: 'bool' },
    { key: 'refundableOnly', label: 'Refundable fares only', kind: 'bool' },
    { key: 'minCheckedBags', label: 'At least this many checked bags', kind: 'number', hint: 'A weight allowance counts one bag per 23 kg' },
  ],
  ndc: [
    { key: 'prefer', label: 'Prefer', kind: 'select', options: ['NDC', 'EDIFACT', 'cheapest'] },
    { key: 'thresholdPct', label: 'Unless dearer by more than', kind: 'number', unit: '%' },
    { key: 'compareOn', label: 'Compare on', kind: 'select', options: ['', 'price'], hint: 'Blank: cost to us (price less commission). Price: the headline price.' },
  ],
  markup: [
    { key: 'percent', label: 'Percent of base fare', kind: 'number', unit: '%' },
    { key: 'perPerson', label: 'Per person', kind: 'number', unit: 'AUD' },
    { key: 'perBooking', label: 'Per booking', kind: 'number', unit: 'AUD' },
    { key: 'onTaxes', label: 'Percent on fare + taxes', kind: 'bool' },
  ],
  rank: [
    { key: 'preferCarriers', label: 'Preferred airlines', kind: 'codes', ref: 'airline' },
    { key: 'demoteCarriers', label: 'Move to bottom', kind: 'codes', ref: 'airline' },
    { key: 'boost', label: 'Strength', kind: 'number', hint: 'Default 100' },
    { key: 'fullCabinAboveMixed', label: 'Full cabin above mixed cabin', kind: 'bool' },
  ],
  display: [
    { key: 'onePerFlight', label: 'One card per flight, other fares as options', kind: 'bool', hint: 'Saver, Classic and Flex on the same flights show as one result' },
    { key: 'roundTo', label: 'Round sell price up to', kind: 'number', unit: 'AUD', hint: '1 = whole dollars' },
  ],
};

const isEmpty = (v: any) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
const OTHER_LABEL: Record<string, string> = { price: 'Headline price', cheapest: 'Cheaper one', EDIFACT: 'GDS', outbound: 'Outbound only', return: 'Return only', mandatory: 'Every flight', recommended: 'At least one flight', major: 'Longest flight', senior: 'Senior (an adult 60+)' };
const optLabel = (o: string) => CABIN_LABEL[o] || AUDIENCE_LABEL[o] || OTHER_LABEL[o] || o;

/** A rule's conditions or action, as labelled chips. */
function Seg<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="c-seg" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k || 'none'} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

const niceDate = (d?: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

function Summary({ obj, fields, empty }: { obj: Record<string, any>; fields: Field[]; empty?: string }) {
  const parts: ReactNode[] = [];
  for (const f of fields) {
    const v = obj?.[f.key];
    if (isEmpty(v)) continue;
    if (f.kind === 'bool') {
      parts.push(<span key={f.key} className="c-pill c-pill-muted">{f.label}</span>);
    } else if (f.kind === 'codes') {
      parts.push(
        <span key={f.key} className="c-chip-group">
          <span className="c-chip-label">{f.label}</span>
          {(v as string[]).map((c) => <RefLabel key={c} code={c} kind={f.ref || 'place'} />)}
        </span>
      );
    } else if (Array.isArray(v)) {
      parts.push(
        <span key={f.key} className="c-chip-group">
          <span className="c-chip-label">{f.label}</span>
          {v.map((c: string) => <span key={c} className={`c-pill ${c === 'NDC' ? 'c-pill-accent' : 'c-pill-muted'}`}>{optLabel(c)}</span>)}
        </span>
      );
    } else {
      const shown = f.hours ? Math.round(Number(v) / 60) : v;
      const unit = f.unit === 'AUD' ? `$${shown}` : f.unit ? `${shown}${f.unit === '%' ? '%' : ` ${f.unit}`}` : String(optLabel(String(shown)));
      parts.push(
        <span key={f.key} className="c-chip-group">
          <span className="c-chip-label">{f.label}</span>
          <strong style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{unit}</strong>
        </span>
      );
    }
  }
  if (!parts.length) return <span className="c-chip-label">{empty || '—'}</span>;
  return <div className="c-chips">{parts}</div>;
}

/**
 * The nine steps in four tabs, in the order a search runs. Each tab has its own
 * URL (#search, #filter, #price, #show) so a link can open it directly.
 */
const GROUPS = [
  { id: 'search', n: 1, label: 'Search', text: 'What we ask Amadeus and NDC for: which airlines, hubs and airports, and how long to wait for each.', types: ['query', 'expand', 'source'] },
  { id: 'filter', n: 2, label: 'Filter', text: 'The results are merged first (below), then these steps drop the fares we will not sell.', types: ['window', 'filter', 'ndc'] },
  { id: 'price', n: 3, label: 'Price', text: 'Our markup on each fare. The first matching rule sets it.', types: ['markup'] },
  { id: 'show', n: 4, label: 'Show', text: 'The order fares appear in, and how they are presented.', types: ['rank', 'display'] },
] as const;
type View = (typeof GROUPS)[number]['id'] | 'changes';
const VIEWS: string[] = [...GROUPS.map((g) => g.id), 'changes'];
const groupOf = (type: string) => GROUPS.find((g) => (g.types as readonly string[]).includes(type))?.id || 'search';

/** What the engine does between sending the searches and applying the rules. Fixed for now. */
function MergeCard() {
  const items = [
    ['Prices in AUD', 'Some sources price in the airline\'s currency (Singapore Airlines in SGD, Lufthansa in EUR). Every fare is converted to AUD; the original stays on the fare.'],
    ['Codeshares counted once', 'SQ212 sold as NZ3212 is the same seat on the same plane. Flights are matched on the airline that operates them, and airline rules see both airlines.'],
    ['Same fare from two suppliers', 'HitchHiker and TPConnects can return the same NDC fare, and two searches can find the same fare. One is kept: the one that costs us least. The others are listed on the fare.'],
    ['Saver and Flex kept apart', 'Fares on the same flights with different bags, refunds or change fees are different things to sell, so they are never merged. Weight allowances (50 kg) count one bag per 23 kg.'],
    ['Cost to us', 'Published GDS fares pay commission; net and NDC fares usually do not. Each fare carries its cost to us (price less commission), and "cheapest" means cheapest to us.'],
    ['One-way fares paired', 'When a rule searches each direction one-way, the best outbound and return fares are paired and set against the return fares.'],
    ['Slow sources', 'A source that has not answered within its time limit is skipped. The search shows what came back and says what was missed.'],
    ['Same flights on NDC and GDS', 'Both are kept here, with matching fare conditions. The NDC vs GDS step below decides which one stays.'],
  ];
  return (
    <section className="c-card" style={{ marginBottom: 16 }} aria-label="Merging results">
      <div className="c-card-head" style={{ gap: 12, justifyContent: 'flex-start' }}>
        <span className="c-stage-icon" aria-hidden><Merge size={16} /></span>
        <div>
          <div style={{ fontSize: 14.5, fontWeight: 650 }}>What the engine does with the results</div>
          <div className="c-field-help" style={{ marginTop: 2 }}>Fares from every supplier, and several fares from one supplier, are made comparable before any rule below sees them. Live suppliers each need their own converter into this shape; today the simulation supplies it.</div>
        </div>
      </div>
      <dl className="c-merge-list">
        {items.map(([t, d]) => (<div key={t}><dt>{t}</dt><dd>{d}</dd></div>))}
      </dl>
    </section>
  );
}

export default function FlightRulesPage() {
  const [view, setView] = useState<View>('search');
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (VIEWS.includes(h)) setView(h as View); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const go = (v: View) => { setView(v); if (window.location.hash !== `#${v}`) window.location.hash = v; };
  const [rules, setRules] = useState<Rule[]>([]);
  const [durable, setDurable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [editing, setEditing] = useState<Rule | { type: string; copyOf?: Rule; intent?: Intent; ai?: AiDraft } | null>(null);
  // "What do you want to do?" chooser: 'all', or one step's type.
  const [choosing, setChoosing] = useState<string | null>(null);
  const [showAi, setShowAi] = useState(false);
  // Fare insights links here with a search it wants: /console/flights?ai=For Sydney to...
  const [aiText, setAiText] = useState('');
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('ai');
    if (!t) return;
    setAiText(t.slice(0, 400)); setShowAi(true);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  const startAdd = (type?: string) => {
    const options = INTENTS.filter((i) => !type || i.type === type);
    if (type && options.length === 1) setEditing({ type, intent: options[0] });
    else setChoosing(type || 'all');
  };
  const [pending, setPending] = useState<number | null>(null);
  const [showGroups, setShowGroups] = useState(false);
  const [showProfiles, setShowProfiles] = useState(false);
  // List filters: everything by default; narrow by on/off and by any word
  // (rule name, airline code, place, profile).
  const [show, setShow] = useState<'all' | 'on' | 'off'>('all');
  const [find, setFind] = useState('');
  const [who, setWho] = useState<'' | 'b2c' | 'cug'>('');
  const [prof, setProf] = useState('');
  const [tag, setTag] = useState('');
  const [compact, setCompact] = useState(true);
  useEffect(() => { if (localStorage.getItem('fc-rules-view') === 'cards') setCompact(false); }, []);
  const setView2 = (v: boolean) => { setCompact(v); localStorage.setItem('fc-rules-view', v ? 'list' : 'cards'); };
  const [openRule, setOpenRule] = useState<number | null>(null);
  const profileList = useProfiles();
  const allTags = [...new Set(rules.flatMap((r: any) => r.tags || []))].sort();
  const filtering = show !== 'all' || find || who || prof || tag;
  const clearFilters = () => { setShow('all'); setFind(''); setWho(''); setProf(''); setTag(''); };
  const wanted = (r: any) => {
    if (show === 'on' && !r.active) return false;
    if (show === 'off' && r.active) return false;
    if (who && r.conditions?.audience && r.conditions.audience !== who) return false;
    if (prof && !(r.action?.searches || []).some((x: any) => x.profile === prof)) return false;
    if (tag && !(r.tags || []).includes(tag)) return false;
    const f = find.trim().toLowerCase();
    if (!f) return true;
    const hay = `${r.name} ${r.note || ''} ${JSON.stringify(r.conditions || {})} ${JSON.stringify(r.action || {})}`.toLowerCase();
    return f.split(/\s+/).every((w) => hay.includes(w));
  };

  const load = async () => {
    try {
      setError(null);
      const j = await api('');
      setRules(j.data.rules); setDurable(j.data.durable);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  useEffect(() => { load(); }, []);

  const byType = useMemo(() => {
    const m: Record<string, Rule[]> = {};
    for (const r of rules) (m[r.type] ||= []).push(r);
    for (const k of Object.keys(m)) m[k].sort((a, b) => a.order - b.order);
    return m;
  }, [rules]);

  const act = async (id: number, fn: () => Promise<unknown>) => {
    setPending(id);
    try { await fn(); await load(); } catch (e: any) { setError(e.message); } finally { setPending(null); }
  };
  const toggle = (r: Rule) => act(r.id, () => api(`/${r.id}`, { method: 'PUT', body: JSON.stringify({ active: !r.active }) }));
  // After a delete, offer Undo for a while; the change log can restore it later too.
  const [undo, setUndo] = useState<{ name: string; auditId: number } | null>(null);
  // Just added with AI: saved switched off, one click to turn it on.
  const [added, setAdded] = useState<{ id: number; name: string } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 20000); return () => clearTimeout(t); }, [undo]);
  const remove = (r: Rule) => {
    if (!window.confirm(`Delete "${r.name}"? You can undo it, or restore it later from the Change log.`)) return;
    act(r.id, async () => { const j = await api(`/${r.id}`, { method: 'DELETE' }); if (j.auditId) setUndo({ name: r.name, auditId: j.auditId }); });
  };
  const undoDelete = async () => {
    if (!undo) return;
    try { await api(`/restore/${undo.auditId}`, { method: 'POST' }); setUndo(null); await load(); } catch (e: any) { setError(e.message); }
  };
  const move = (type: string, idx: number, dir: -1 | 1) => {
    const list = [...(byType[type] || [])];
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    [list[idx], list[j]] = [list[j], list[idx]];
    act(list[j].id, () => api('/reorder', { method: 'POST', body: JSON.stringify({ type, ids: list.map((r) => r.id) }) }));
  };


  return (
    <div>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Flight rules</h1>
          <p className="c-page-sub" style={{ maxWidth: '78ch' }}>
            How the flight engine searches, filters, prices and shows fares. The four tabs run in order, left to right; within a step, rules run top to bottom.
            The same rules will apply to Amadeus, HitchHiker or NDC once connected.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="c-btn c-btn-primary" onClick={() => startAdd()} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Plus size={14} /> Add rule</button>
        <button className="c-btn" onClick={() => setShowAi(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Sparkles size={14} /> Add with AI</button>
        <button className="c-btn" onClick={() => setShowProfiles(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Server size={14} /> Profiles</button>
        <button className="c-btn" onClick={() => setShowGroups(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Layers size={14} /> Regions and groups</button>
        <Link href="/console/flights/search" className="c-btn" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <Play size={14} /> Try in Flight search
        </Link>
        </div>
      </div>

      <nav className="c-tabs" role="tablist" aria-label="Flight rule steps">
        {GROUPS.map((g) => {
          const inGroup = rules.filter((r) => (g.types as readonly string[]).includes(r.type));
          return (
            <a key={g.id} href={`#${g.id}`} role="tab" aria-selected={view === g.id} className={`c-tab${view === g.id ? ' is-active' : ''}`}
              onClick={(e) => { e.preventDefault(); go(g.id); }}>
              <span className="c-tab-n" aria-hidden>{g.n}</span>
              <span>
                <span className="c-tab-label">{g.label}</span>
                <span className="c-tab-sub">{g.types.map((t) => stageOf(t)?.label).join(' · ')}{!busy && ` · ${inGroup.filter((r) => r.active).length} on`}</span>
              </span>
            </a>
          );
        })}
        <a href="#changes" role="tab" aria-selected={view === 'changes'} className={`c-tab c-tab-end${view === 'changes' ? ' is-active' : ''}`}
          onClick={(e) => { e.preventDefault(); go('changes'); }}>
          <History size={14} aria-hidden /> <span className="c-tab-label">Change log</span>
        </a>
      </nav>

      {error && <div className="c-error" role="alert" style={{ marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}><AlertTriangle size={16} /> {error}</div>}
      {undo && (
        <div role="status" style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 120, display: 'flex', gap: 14, alignItems: 'center',
          background: 'var(--c-fg)', color: 'var(--c-bg)', padding: '10px 14px', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,.2)', fontSize: 13.5 }}>
          <span>Deleted &ldquo;{undo.name}&rdquo;</span>
          <button type="button" onClick={undoDelete} style={{ all: 'unset', cursor: 'pointer', fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>Undo</button>
          <button type="button" aria-label="Dismiss" onClick={() => setUndo(null)} style={{ all: 'unset', cursor: 'pointer', opacity: 0.7 }}>✕</button>
        </div>
      )}
      {added && (
        <div role="status" style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 120, display: 'flex', gap: 14, alignItems: 'center',
          background: 'var(--c-fg)', color: 'var(--c-bg)', padding: '10px 14px', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,.2)', fontSize: 13.5 }}>
          <span>Added &ldquo;{added.name}&rdquo;. It is switched off.</span>
          {rules.find((x) => x.id === added.id && !x.active) && (
            <button type="button" onClick={async () => { const r = rules.find((x) => x.id === added.id); if (r) { await toggle(r); } setAdded(null); }}
              style={{ all: 'unset', cursor: 'pointer', fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>Turn it on</button>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => setAdded(null)} style={{ all: 'unset', cursor: 'pointer', opacity: 0.7 }}>✕</button>
        </div>
      )}
      {!durable && <div className="c-error" style={{ marginBottom: 16 }}>The engine is storing rules in memory, so changes will be lost on restart.</div>}

      {view !== 'changes' && (() => {
        const g = GROUPS.find((x) => x.id === view)!;
        return (
          <div style={{ margin: '4px 0 14px' }}>
            <div className="c-field-help" style={{ fontSize: 13 }}>{g.text}</div>
            {g.id === 'filter' && <div style={{ marginTop: 14 }}><MergeCard /></div>}
            <div role="search" className="c-rulebar">
              <input className="c-input" type="search" aria-label="Find rules" placeholder="Find a rule: name, airline (QF), place (Europe)…"
                value={find} onChange={(e) => setFind(e.target.value)} style={{ maxWidth: 340 }} />
              <Seg label="Show rules" value={show} onChange={setShow} options={[['all', 'All'], ['on', 'On'], ['off', 'Off']]} />
              <Seg label="Applies to" value={who} onChange={setWho} options={[['', 'Everyone'], ['b2c', 'Website'], ['cug', 'Consultants']]} />
              {view === 'search' && (
                <select className="c-select" aria-label="Uses profile" value={prof} onChange={(e) => setProf(e.target.value)} style={{ width: 'auto' }}>
                  <option value="">Any profile</option>
                  {profileList.map((p) => <option key={p.key} value={p.key}>Uses {p.key}</option>)}
                </select>
              )}
              <span style={{ flex: 1 }} />
              <Seg label="Layout" value={compact ? 'list' : 'cards'} onChange={(v) => setView2(v === 'list')} options={[['list', 'List'], ['cards', 'Cards']]} />
            </div>
            {(allTags.length > 0 || filtering) && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                {allTags.length > 0 && <span className="c-chip-label">Labels:</span>}
                {allTags.map((t) => (
                  <button key={t} type="button" className={`c-label-tag${tag === t ? ' on' : ''}`} aria-pressed={tag === t} onClick={() => setTag(tag === t ? '' : t)}>{t}</button>
                ))}
                {filtering && <button type="button" className="c-btn c-btn-ghost" style={{ padding: '2px 8px', fontSize: 12.5 }} onClick={clearFilters}>Clear filters</button>}
              </div>
            )}
          </div>
        );
      })()}

      {view !== 'changes' && (busy ? <div className="c-loading">Loading rules…</div> : STAGES.filter((s) => (GROUPS.find((g) => g.id === view)!.types as readonly string[]).includes(s.type)).map((s) => {
        const si = STAGES.indexOf(s);
        const list = byType[s.type] || [];
        const shown = list.filter(wanted);
        const Icon = s.icon;
        const active = list.filter((r) => r.active).length;
        return (
          <Fragment key={s.type}>
          <section className="c-card" style={{ marginBottom: 16 }} aria-labelledby={`stage-${s.type}`}>
            <div className="c-card-head" style={{ gap: 12 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                <span className="c-stage-icon" aria-hidden><Icon size={16} /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 id={`stage-${s.type}`} style={{ margin: 0, fontSize: 14.5, fontWeight: 650, display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ color: 'var(--c-fg-soft)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>Step {si + 1}</span>
                    {s.label}
                    {list.length > 0 && (
                      <span className={`c-pill ${active ? 'c-pill-success' : 'c-pill-muted'}`}>
                        {active} of {list.length} on
                      </span>
                    )}
                  </h2>
                  <div className="c-field-help" style={{ marginTop: 2 }}>{s.blurb}</div>
                  {STAGE_MODE[s.type] && (
                    <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className={`c-pill ${STAGE_MODE[s.type].first ? 'c-pill-accent' : 'c-pill-muted'}`}>{STAGE_MODE[s.type].first ? 'First match wins' : 'All matching rules apply'}</span>
                      <span className="c-field-help">{STAGE_MODE[s.type].text}</span>
                    </div>
                  )}
                </div>
              </div>
              <button className="c-btn" onClick={() => startAdd(s.type)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                <Plus size={14} /> Add rule
              </button>
            </div>
            {list.length === 0 ? (
              <div style={{ padding: '14px 16px', fontSize: 13, color: 'var(--c-fg-soft)' }}>No rules in this step yet. Fares pass through unchanged.</div>
            ) : (
              <div className={compact ? "c-rulelist" : "c-rulecards"}>
                {compact && shown.length > 0 && (
                  <div className="c-rulerow head" aria-hidden><div className="line"><span className="order">#</span><span className="name">Rule</span><span className="route">Route</span><span className="does">Does</span><span className="dates">Ends</span><span>On</span><span /></div></div>
                )}
                {shown.length === 0 && <div className="c-field-help" style={{ padding: '12px 16px' }}>No rules here match the filter ({list.length} in this step).</div>}
                {shown.map((r) => {
                  const i = list.indexOf(r);
                  if (compact) return (
                    <CompactRow key={r.id} r={r} i={i} total={list.length} pending={pending !== null} open={openRule === r.id}
                      onOpen={() => setOpenRule(openRule === r.id ? null : r.id)} onMove={(d) => move(s.type, i, d)} onToggle={() => toggle(r)}
                      onEdit={() => setEditing(r)} onCopy={() => setEditing({ type: r.type, copyOf: r })} onRemove={() => remove(r)}>
                      <div className="c-rulecard-body">
                        <div className="when"><span className="lab">When</span><Summary obj={r.conditions || {}} fields={CONDITION_FIELDS} empty="All fares" /></div>
                        <div className="does"><span className="lab">Does</span><div>
                          {r.action?.searches?.length > 0 && <SearchesSummary searches={r.action.searches} />}
                          <Summary obj={r.action} fields={ACTION_FIELDS[r.type] || []} empty={r.action?.searches?.length ? ' ' : undefined} />
                        </div></div>
                      </div>
                      {r.note && <div className="c-field-help" style={{ padding: '0 14px 10px' }}>{r.note}</div>}
                    </CompactRow>
                  );
                  const today = new Date().toISOString().slice(0, 10);
                  const c = r.conditions || {};
                  const ended = c.validUntil && c.validUntil < today;
                  const endsSoon = c.validUntil && !ended && c.validUntil <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
                  const hasSearches = r.action?.searches?.length > 0;
                  return (
                    <article key={r.id} data-rule={r.id} className={`c-rulecard${r.active ? '' : ' off'}`} style={{ opacity: pending === r.id ? 0.6 : 1 }} aria-label={r.name}>
                      <header>
                        <div className="order">
                          <button className="c-icon-btn" aria-label={`Move ${r.name} up`} disabled={i === 0 || pending !== null} onClick={() => move(s.type, i, -1)}><ArrowUp size={13} /></button>
                          <span className="n">{i + 1}</span>
                          <button className="c-icon-btn" aria-label={`Move ${r.name} down`} disabled={i === list.length - 1 || pending !== null} onClick={() => move(s.type, i, 1)}><ArrowDown size={13} /></button>
                        </div>
                        <div className="title">
                          <button type="button" className="name" title="Edit this rule" onClick={() => setEditing(r)}>{r.name}</button>
                          {r.example && <span className="c-pill" title="A starting example. It stops being marked once someone edits and saves it." style={{ fontSize: 10.5, fontWeight: 600 }}>Example</span>}
                          {ended && <span className="c-pill c-pill-muted" style={{ fontSize: 10.5 }}>Ended</span>}
                          {endsSoon && <span className="c-pill c-pill-warn" style={{ fontSize: 10.5 }}>Ends soon</span>}
                        </div>
                        <div className="dates" title="Valid from – until">
                          {c.validFrom || c.validUntil ? <>{niceDate(c.validFrom) || 'Any time'} – {niceDate(c.validUntil) || 'no end'}</> : <span className="c-field-help">No dates</span>}
                        </div>
                        <button className="c-switch" role="switch" aria-checked={r.active} aria-label={`${r.name}: ${r.active ? 'on' : 'off'}`} disabled={pending !== null} onClick={() => toggle(r)} />
                        <div className="acts">
                          <button className="c-icon-btn" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setEditing(r)}><Pencil size={13} /></button>
                          <button className="c-icon-btn" aria-label={`Duplicate ${r.name}`} title="Duplicate" onClick={() => setEditing({ type: r.type, copyOf: r })}><Copy size={13} /></button>
                          <button className="c-icon-btn c-btn-danger" aria-label={`Delete ${r.name}`} title="Delete" disabled={pending !== null} onClick={() => remove(r)}><Trash2 size={13} /></button>
                        </div>
                      </header>
                      <div className="body">
                        <div className="when">
                          <span className="lab">When</span>
                          <Summary obj={c} fields={CONDITION_FIELDS.filter((f) => f.key !== 'validFrom' && f.key !== 'validUntil')} empty="All fares" />
                        </div>
                        <div className="does">
                          <span className="lab">Does</span>
                          <div>
                            {hasSearches && <SearchesSummary searches={r.action.searches} />}
                            <Summary obj={r.action} fields={ACTION_FIELDS[r.type] || []} empty={hasSearches ? ' ' : undefined} />
                          </div>
                        </div>
                      </div>
                      {(r.note || r.shadowedBy) && (
                        <footer>
                          {r.shadowedBy && (
                            <span className="c-pill c-pill-warn" style={{ fontSize: 11, fontWeight: 600 }}>
                              Never used: &ldquo;{r.shadowedBy.name}&rdquo; above it catches every fare it would. Move this rule above it.
                            </span>
                          )}
                          {r.note && <div className="c-field-help c-clamp2" title={r.note}>{r.note}</div>}
                        </footer>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          </Fragment>
        );
      }))}

      {view === 'changes' && <AuditLog />}

      {showAi && <AiRuleDrawer start={aiText} onClose={() => { setShowAi(false); setAiText(''); }} onUse={(d) => { setShowAi(false); setEditing({ type: d.type, ai: d }); }}
        onAdded={async (r) => {
          setShowAi(false); go(groupOf(r.type)); await load(); setOpenRule(r.id); setAdded({ id: r.id, name: r.name });
          setTimeout(() => document.querySelector(`[data-rule="${r.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
        }} />}
      {choosing && <IntentChooser only={choosing === 'all' ? null : choosing} onClose={() => setChoosing(null)} onPick={(i) => { setChoosing(null); setEditing({ type: i.type, intent: i }); }} />}
      {showGroups && <GroupsDrawer rules={rules} onClose={() => setShowGroups(false)} />}
      {showProfiles && <ProfilesDrawer rules={rules} onClose={() => setShowProfiles(false)} />}
      {editing && <RuleEditor initial={editing} rules={rules} onClose={() => setEditing(null)} onSaved={() => { go(groupOf(editing.type)); setEditing(null); load(); }} />}
    </div>
  );
}

function FieldInput({ f, value, onChange }: { f: Field; value: any; onChange: (v: any) => void }) {
  const id = `f-${f.key}`;
  if (f.kind === 'bool') return (
    <label htmlFor={id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
      <input id={id} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked || undefined)} /> {f.label}
    </label>
  );
  if (f.kind === 'multi') return (
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="c-label">{f.label}</legend>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        {f.options!.map((o) => (
          <label key={o} style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 13.5 }}>
            <input type="checkbox" checked={(value || []).includes(o)} onChange={(e) => {
              const next = new Set<string>(value || []);
              if (e.target.checked) next.add(o); else next.delete(o);
              onChange(next.size ? [...next] : undefined);
            }} /> {optLabel(o)}
          </label>
        ))}
      </div>
    </fieldset>
  );
  if (f.kind === 'select') return (
    <div>
      <label className="c-label" htmlFor={id}>{f.label}</label>
      <select id={id} className="c-select" value={value || ''} onChange={(e) => onChange(e.target.value || undefined)}>
        {f.options!.map((o) => <option key={o} value={o}>{o ? optLabel(o) : 'Website and consultants'}</option>)}
      </select>
      {f.hint && <div className="c-field-help">{f.hint}</div>}
    </div>
  );
  if (f.kind === 'date') return (
    <div>
      <label className="c-label" htmlFor={id}>{f.label}</label>
      <input id={id} type="date" className="c-input" value={value || ''} onChange={(e) => onChange(e.target.value || undefined)} />
      {f.hint && <div className="c-field-help">{f.hint}</div>}
    </div>
  );
  if (f.kind === 'codes') return (
    <div>
      <label className="c-label" htmlFor={id}>{f.label}</label>
      <CodePicker id={id} kind={f.ref || 'place'} value={value} onChange={onChange} placeholder="Type a name or code" />
      {f.hint && <div className="c-field-help">{f.hint}</div>}
    </div>
  );
  const shown = f.hours && value ? Math.round(value / 60) : value ?? '';
  return (
    <div>
      <label className="c-label" htmlFor={id}>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
      <input id={id} className="c-input" value={shown} placeholder={f.hint || ''}
        inputMode={f.kind === 'number' ? 'decimal' : undefined}
        onChange={(e) => {
          const raw = e.target.value;
          if (f.kind === 'number') onChange(raw === '' ? undefined : (f.hours ? Number(raw) * 60 : Number(raw)));
          else onChange(raw || undefined);
        }} />
    </div>
  );
}

function IntentChooser({ only, onPick, onClose }: { only: string | null; onPick: (i: Intent) => void; onClose: () => void }) {
  const stages = STAGES.filter((s) => !only || s.type === only);
  return (
    <Drawer icon={<Plus size={16} />} title="What should the rule do?" subtitle="Pick one. The rule goes in the right step, with only the fields it needs." onClose={onClose}
      actions={<button className="c-btn" onClick={onClose}>Cancel</button>}>
      <div style={{ display: 'grid', gap: 18 }}>
        {stages.map((s) => {
          const items = INTENTS.filter((i) => i.type === s.type);
          if (!items.length) return null;
          const I = s.icon;
          return (
            <div key={s.type}>
              <div className="c-chip-label" style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}><I size={13} aria-hidden /> {s.label}</div>
              <div style={{ display: 'grid', gap: 6 }}>
                {items.map((i) => (
                  <button key={i.id} className="c-intent" onClick={() => onPick(i)}>{i.label}</button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Drawer>
  );
}

function RuleEditor({ initial, rules, onClose, onSaved }: { initial: Rule | { type: string; copyOf?: Rule; intent?: Intent; ai?: AiDraft }; rules: Rule[]; onClose: () => void; onSaved: () => void }) {
  const existing = 'id' in initial ? initial : null;
  const intent = !existing && 'intent' in initial ? initial.intent || null : null;
  const [showAll, setShowAll] = useState(!intent);
  const namer = useNamer();
  // Duplicate: same fields as the original, saved as a new rule.
  const copyOf = !existing && 'copyOf' in initial ? initial.copyOf || null : null;
  // Add with AI: a checked draft, saved as a new rule switched off.
  const ai = !existing && 'ai' in initial ? initial.ai || null : null;
  const from = existing || copyOf || (ai as Rule | null);
  const [name, setName] = useState(copyOf ? `${copyOf.name} (copy)` : existing?.name || ai?.name || '');
  const [note, setNote] = useState(from?.note || '');
  const [tagsText, setTagsText] = useState(((from as any)?.tags || []).join(', '));
  const [conditions, setConditions] = useState<Record<string, any>>(structuredClone(from?.conditions || {}));
  const [action, setAction] = useState<Record<string, any>>(structuredClone(from?.action || {}));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const type = initial.type;
  const stage = stageOf(type);
  const Icon = stage?.icon || ListChecks;

  const sentence = describeRule(type, conditions, action, namer);
  // A blank name takes the sentence, so a rule is never saved unnamed.
  const finalName = (name.trim() || sentence.replace(/\.$/, '')).slice(0, 120);
  const draft = { id: existing?.id ?? -1, type, name: finalName || 'Draft rule', active: true, order: existing?.order ?? copyOf?.order ?? 1000, conditions, action } as Rule;
  const save = async () => {
    setSaving(true);
    try {
      // A copy sits right under its original and starts switched off, so it
      // never doubles up the original's searches or markups until it is edited.
      const tags = tagsText.split(',').map((t: string) => t.trim()).filter(Boolean);
      const body = JSON.stringify({ type, name: finalName, note, tags, conditions, action, example: false, ...(existing ? {} : copyOf ? { order: copyOf.order, active: false } : ai ? { order: 1000, active: false } : { order: 1000 }) });
      if (existing) await api(`/${existing.id}`, { method: 'PUT', body });
      else await api('', { method: 'POST', body });
      onSaved();
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };

  return (
    <Drawer
      icon={<Icon size={16} />}
      title={<>{existing ? 'Edit rule' : copyOf ? 'Duplicate rule' : ai ? 'Rule drafted with AI' : intent ? intent.label : 'New rule'} <span style={{ color: 'var(--c-fg-soft)', fontWeight: 500 }}>· {stage?.label}</span></>}
      subtitle={existing ? 'Changes apply when you click Save.' : copyOf ? 'Change what differs, then save. The copy starts switched off; turn it on in the list.' : ai ? 'Check every field and try it below. It saves switched off; turn it on in the list when you are happy.' : stage?.blurb}
      onClose={onClose}
      actions={<>
        <button className="c-btn" onClick={onClose}>Cancel</button>
        <button className="c-btn c-btn-primary" disabled={!finalName || saving} onClick={save}>{saving ? 'Saving…' : existing ? 'Save' : 'Add rule'}</button>
      </>}
    >
      {err && <div className="c-error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="c-sentence" aria-live="polite">
        <span className="c-chip-label">This rule</span>
        <div>{sentence || 'Fill in what it does below, and this reads back the rule in plain words.'}</div>
      </div>
      <label className="c-label" htmlFor="rule-name">Name</label>
      <input id="rule-name" className="c-input" value={name} placeholder={sentence ? 'Optional: the sentence above is used if blank' : intent?.name || 'e.g. QF/EK: NDC unless dearer'} onChange={(e) => setName(e.target.value)} style={{ marginBottom: 12, width: '100%' }} />
      <label className="c-label" htmlFor="rule-tags">Labels</label>
      <input id="rule-tags" className="c-input" value={tagsText} placeholder="Optional, comma separated: Europe, seniors, to review" onChange={(e) => setTagsText(e.target.value)} style={{ marginBottom: 20, width: '100%' }} />

      <h3 style={{ fontSize: 13.5, margin: '0 0 4px', fontWeight: 650 }}>When</h3>
      <div className="c-field-help" style={{ marginBottom: 10 }}>Leave everything blank to apply to all fares.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12, marginBottom: 22 }}>
        {CONDITION_FIELDS.filter((f) => !(type === 'expand' && (f.key === 'carriers' || f.key === 'channels'))).map((f) => (
          <div key={f.key} style={f.kind === 'multi' ? { gridColumn: '1 / -1' } : undefined}>
            <FieldInput f={f} value={conditions[f.key]} onChange={(v) => setConditions({ ...conditions, [f.key]: v })} />
          </div>
        ))}
      </div>

      <h3 style={{ fontSize: 13.5, margin: '0 0 10px', fontWeight: 650 }}>Does</h3>
      {type === 'query' && (
        <div style={{ marginBottom: 18 }}>
          <SearchesEditor value={action.searches || []} onChange={(v) => setAction({ ...action, searches: v.length ? v : undefined })} />
          {action.searches?.length > 0 && <div className="c-field-help" style={{ marginTop: 14 }}>Options below apply to every search above; a search&apos;s own setting overrides them.</div>}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12, marginBottom: 22 }}>
        {(ACTION_FIELDS[type] || []).filter((f) => showAll || intent!.fields.includes(f.key)).map((f) => (
          <div key={f.key} style={f.kind === 'multi' || f.kind === 'text' ? { gridColumn: '1 / -1' } : undefined}>
            <FieldInput f={f} value={action[f.key]} onChange={(v) => setAction({ ...action, [f.key]: v })} />
          </div>
        ))}
      </div>

      {!showAll && (
        <button className="c-link-btn" onClick={() => setShowAll(true)} style={{ marginTop: -12, marginBottom: 18 }}>Show all options for {stage?.label}</button>
      )}

      <TryIt draft={draft} rules={rules} />

      <label className="c-label" htmlFor="rule-note" style={{ marginTop: 22 }}>Why this rule exists</label>
      <textarea id="rule-note" className="c-input" rows={3} value={note || ''} placeholder="Who asked, and when" onChange={(e) => setNote(e.target.value)} style={{ width: '100%' }} />
      {existing?.updatedBy && (
        <div className="c-field-help" style={{ marginTop: 14 }}>
          Last changed by {existing.updatedBy}{existing.updatedAt ? ` on ${new Date(existing.updatedAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.
        </div>
      )}
    </Drawer>
  );
}

const AUDIT_ACTION: Record<string, { label: string; cls: string }> = {
  create: { label: 'Added', cls: 'c-pill-success' },
  update: { label: 'Changed', cls: 'c-pill-accent' },
  delete: { label: 'Deleted', cls: 'c-pill-danger' },
  restore: { label: 'Restored', cls: 'c-pill-success' },
  reorder: { label: 'Reordered', cls: 'c-pill-muted' },
};

function AuditLog() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api('/audit').then((j) => setRows(j.data)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const restored = new Set((rows || []).filter((r) => r.action === 'restore').map((r) => Number(r.before?.fromAudit)));
  const restore = async (id: number) => { try { await api(`/restore/${id}`, { method: 'POST' }); await load(); } catch (e: any) { setErr(e.message); } };
  if (err) return <div className="c-error" role="alert">{err}</div>;
  if (!rows) return <div className="c-loading">Loading changes…</div>;
  return (
    <div className="c-card">
      <table className="c-table">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Rule</th><th><span className="sr-only">Restore</span></th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--c-fg-soft)' }}>No changes yet. Every add, edit, switch and reorder is recorded here with who made it.</td></tr>}
          {rows.map((r) => {
            const a = AUDIT_ACTION[r.action] || { label: r.action, cls: 'c-pill-muted' };
            const rule = r.after || r.before;
            const st = rule ? stageOf(rule.type) : null;
            return (
              <tr key={r.id}>
                <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{new Date(r.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td>{r.actor}</td>
                <td><span className={`c-pill ${a.cls}`}>{a.label}</span></td>
                <td>{rule?.name || `Rule ${r.ruleId}`}{st && <span className="c-field-help"> · {st.label}</span>}</td>
                <td style={{ textAlign: 'right' }}>
                  {r.action === 'delete' && (restored.has(r.id)
                    ? <span className="c-field-help">Restored</span>
                    : <button type="button" className="c-btn" style={{ padding: '3px 10px', fontSize: 12.5 }} onClick={() => restore(r.id)}>Restore</button>)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
