'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Pencil, AlertTriangle, ArrowRight, Layers, Users } from 'lucide-react';
import { HotelAutocomplete } from '@/components/ui/HotelAutocomplete';
import { ConsoleRule, RuleConditions, Tier, tierOf, matchesHotel, SUPPLIERS, supplierLabel, roomFilterSummary, autoPriority, isMemberOnly } from '@/lib/pricingRulesMap';
import Link from 'next/link';
import { MembersSection } from '../../_members';

// Same-origin proxy -> authoritative booking-engine pricing_rules (the table
// pricingService.js actually applies). Server route injects the API key.
const API = '/api/pricing/rules';

const TIERS: { key: Tier; label: string; blurb: string }[] = [
  { key: 'global', label: 'Global', blurb: 'Every hotel — the base rate' },
  { key: 'stars', label: 'Star rating', blurb: 'Hotels of N★ and up' },
  { key: 'supplier', label: 'Supplier', blurb: 'Every hotel from one supplier' },
  { key: 'destination', label: 'Destination', blurb: 'By country / city' },
  { key: 'hotel', label: 'Hotel', blurb: 'One specific property' },
];

// A fixed markup is added to the supplier net in the RATE's own currency
// (pricingService applyMarkup), so it has no currency of its own — "+$40"
// implied dollars on a rate that may be quoted in anything.
// Card fee, same bounds as the engine's clampCardPct: outside 0-10 the engine
// ignores it (no fee), so the page says so rather than showing a fee that is
// not being charged.
const CARD_KEY = 'card_surcharge_percent';
function effectiveCardPct(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 10 ? n : 0;
}

const markupLabel = (r: ConsoleRule) =>
  r.markup_type === 'percentage' ? `+${r.markup_value}%` : `+${r.markup_value} flat`;

function conditionSummary(c: RuleConditions): string {
  const parts: string[] = [];
  if (c.hotel_name || c.hotel_id) parts.push(`Hotel: ${c.hotel_name || c.hotel_id}`);
  if (c.country) parts.push(`Country ${c.country}`);
  if (c.city) parts.push(`City ${c.city}`);
  if (c.star_rating) parts.push(`${c.star_rating}★+`);
  if (c.supplier) parts.push(supplierLabel(c.supplier));
  return parts.join(' · ') || 'All hotels';
}

export default function ConsoleRulesPage() {
  const [rules, setRules] = useState<ConsoleRule[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ConsoleRule | 'new' | null>(null);

  const refresh = async () => {
    try {
      setBusy(true); setError(null);
      const r = await fetch(API, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      setRules(Array.isArray(data) ? data : data?.rules || []);
    } catch (e: any) {
      setError(e?.message || 'Failed to load rules');
    } finally { setBusy(false); }
  };
  useEffect(() => { refresh(); }, []);

  // Card fee from the platform settings store (the value the engine reads).
  // undefined = not loaded yet, null = could not load.
  const [cardRaw, setCardRaw] = useState<number | null | undefined>(undefined);
  const loadCard = async () => {
    try {
      const r = await fetch('/api/admin/settings', { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error();
      const row = (j?.settings || []).find((x: any) => x.key === CARD_KEY);
      setCardRaw(row ? Number(row.value ?? row.default) : null);
    } catch { setCardRaw(null); }
  };
  useEffect(() => { loadCard(); }, []);
  const saveCard = async (value: number) => {
    const r = await fetch('/api/admin/settings', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: CARD_KEY, value }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || j?.message || `HTTP ${r.status}`);
    await loadCard();
  };
  const cardPct = effectiveCardPct(cardRaw);

  const save = async (rule: Partial<ConsoleRule> & { id?: number }) => {
    const r = await fetch(rule.id ? `${API}/${rule.id}` : API, {
      method: rule.id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rule),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.message || `HTTP ${r.status}`);
    }
    setEditing(null);
    await refresh();
  };

  const remove = async (id: number) => {
    if (!confirm(`Delete rule #${id}?`)) return;
    try {
      const r = await fetch(`${API}/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setRules((prev) => prev.filter((x) => x.id !== id));
    } catch (e: any) { alert(`Delete failed: ${e?.message || 'unknown'}`); }
  };

  const grouped = useMemo(() => {
    const b: Record<Tier, ConsoleRule[]> = { hotel: [], destination: [], supplier: [], stars: [], global: [] };
    rules.forEach((r) => b[tierOf(r.conditions)].push(r));
    (Object.keys(b) as Tier[]).forEach((k) => b[k].sort((a, c) => c.priority - a.priority));
    return b;
  }, [rules]);

  /**
   * Hotel rules, one row per HOTEL rather than one per rule.
   *
   * Saving a markup INSERTs a new row instead of updating the old one, so a
   * hotel edited three times has three active rules at the same priority and
   * the list showed all of them with nothing to say which one bites. There are
   * currently ~30 active rules across 18 hotels, which is why a hotel is easy
   * to lose in here.
   *
   * The engine resolves ties by priority DESC, updated_at DESC, id DESC
   * (pricingService getActiveRules). The console has no updated_at, so highest
   * id at equal priority is the proxy — and it agrees with the engine's final
   * tiebreak, so the winner shown is the winner applied.
   */
  /**
   * A real price beside each hotel rule.
   *
   * A markup percentage on its own does not answer the question anyone
   * actually has — "did that do what I meant?". This shows the cheapest
   * 7-night stay we currently hold for the hotel, WITH the markup already
   * applied, so the number here is the number a client would be quoted.
   *
   * Read from cached rates (rates-by-month), so it is one request for every
   * hotel on the page and costs no supplier calls. Hotels the nightly prewarm
   * does not cover simply show nothing — absent is not the same as free.
   */
  const [samples, setSamples] = useState<Record<number, { perNight: number; total: number; currency: string; month: string }>>({});

  useEffect(() => {
    const ids = [...new Set(rules.map((r) => r.conditions?.hotel_id).filter((n): n is number => typeof n === 'number'))];
    if (!ids.length) return;
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({ hotelIds: ids.join(','), los: '7', months: '14' });
        const res = await fetch(`/api/admin/search/rates-by-month?${qs}`, { cache: 'no-store' });
        const json = await res.json();
        if (cancelled || !json.success) return;
        const out: Record<number, { perNight: number; total: number; currency: string; month: string }> = {};
        for (const [hid, v] of Object.entries<any>(json.results || {})) {
          const best = (v.months || []).find((m: any) => m.month === v.bestMonth);
          // No currency on the warmed row means we cannot label the figure,
          // and an unlabelled price is worse than none.
          if (!best?.fromTotal || !best?.currency) continue;
          out[Number(hid)] = {
            perNight: Math.round(best.fromNightly ?? best.fromTotal / (best.nights || 7)),
            total: Math.round(best.fromTotal),
            currency: best.currency,
            month: best.month,
          };
        }
        setSamples(out);
      } catch { /* a sample price is a convenience — never break the rules list */ }
    })();
    return () => { cancelled = true; };
  }, [rules]);

  const hotelGroups = useMemo(() => {
    const byHotel = new Map<string, ConsoleRule[]>();
    for (const r of grouped.hotel) {
      const c = r.conditions || {};
      // A rule for some of the hotel's rates (breakfast, a room, member rates)
      // sits beside the hotel-wide one, it does not replace it.
      const key = String(c.hotel_id ?? c.hotel_code ?? c.hotel_name ?? `rule-${r.id}`) + '|' + JSON.stringify(r.room_filter || {});
      if (!byHotel.has(key)) byHotel.set(key, []);
      byHotel.get(key)!.push(r);
    }
    return [...byHotel.entries()]
      .map(([key, rs]) => {
        const ordered = rs.slice().sort((a, b) => b.priority - a.priority || b.id - a.id);
        return { key, winner: ordered[0], superseded: ordered.slice(1) };
      })
      .sort((a, b) => (a.winner.conditions?.hotel_name || '').localeCompare(b.winner.conditions?.hotel_name || '')
        || roomFilterSummary(a.winner.room_filter).localeCompare(roomFilterSummary(b.winner.room_filter)));
  }, [grouped]);

  // For the cascade: hotels with a markup, and the part-of-hotel rules by kind.
  const hotelCounts = useMemo(() => {
    const hotels = new Set<string>();
    const kinds = { meal: 0, room: 0, member: 0 };
    for (const g of hotelGroups) {
      if (!g.winner.is_active) continue;
      hotels.add(g.key.split('|')[0]);
      const f = g.winner.room_filter;
      if (!f) continue;
      if (f.rateAccount) kinds.member++;
      else if (f.roomName || f.roomNameContains) kinds.room++;
      else kinds.meal++;
    }
    return { hotels: hotels.size, ...kinds };
  }, [hotelGroups]);

  // Members discount, for the cascade (the section below edits it).
  const [members, setMembers] = useState<{ levels: number; rules: number } | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const [l, r] = await Promise.all(['levels', 'rules'].map((p) => fetch(`/api/members/${p}`, { cache: 'no-store' }).then((x) => x.json())));
        setMembers({
          levels: (l?.data || []).filter((x: any) => x.is_active).length,
          rules: (r?.data || []).filter((x: any) => x.is_active && Number(x.discount_value) > 0).length,
        });
      } catch { setMembers(null); }
    })();
  }, []);

  return (
    <>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Pricing rules</h1>
          <p className="c-page-sub">
            Markup added on top of supplier net rates. For each hotel the engine applies the
            <strong> single most-specific matching rule</strong> — it does not stack.
          </p>
        </div>
        <button className="c-btn c-btn-primary" onClick={() => setEditing('new')}>
          <Plus size={14} /> New rule
        </button>
      </div>

      {error && (
        <div className="c-error" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {/* Cascade / waterfall overview */}
      <div className="c-card" style={{ marginBottom: 22, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
          <Layers size={14} /> 1. Markup on the supplier net
          <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--c-fg-muted)' }}>one rule per rate, the most specific →</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {TIERS.map((t) => {
            const n = t.key === 'hotel' ? hotelCounts.hotels : grouped[t.key].filter((r) => r.is_active).length;
            return (
              <div key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{
                  border: '1px solid var(--c-border)', borderRadius: 8, padding: '8px 12px', minWidth: 140,
                  background: n ? 'var(--c-bg-subtle, #f7f7f8)' : 'transparent',
                }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{t.label}</div>
                  <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{t.blurb}</div>
                  <div style={{ fontSize: 11, marginTop: 4 }}>
                    <span className={`c-pill ${n ? 'c-pill-success' : 'c-pill-muted'}`}>
                      {t.key === 'hotel' ? `${n} hotel${n === 1 ? '' : 's'}` : `${n} rule${n === 1 ? '' : 's'}`}
                    </span>
                  </div>
                </div>
                <ArrowRight size={16} style={{ color: 'var(--c-fg-muted)' }} />
              </div>
            );
          })}
          <div style={{
            border: '1px solid var(--c-border)', borderRadius: 8, padding: '8px 12px', minWidth: 170,
            background: hotelCounts.meal + hotelCounts.room + hotelCounts.member ? 'var(--c-bg-subtle, #f7f7f8)' : 'transparent',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Some rates of a hotel</div>
            <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>Set in B2B Search, Manage hotel</div>
            <div style={{ fontSize: 11, marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {([['meal', 'meal plan'], ['room', 'room'], ['member', 'member rates']] as const).map(([k, label]) => (
                <span key={k} className={`c-pill ${hotelCounts[k] ? 'c-pill-success' : 'c-pill-muted'}`}>{hotelCounts[k]} {label}</span>
              ))}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '16px 0 8px', fontSize: 13, fontWeight: 600 }}>
          2. Then, on every price
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <CardFeeStep raw={cardRaw} onSave={saveCard} />
          <ArrowRight size={16} style={{ color: 'var(--c-fg-muted)' }} />
          <a href="#members-discount" style={{
            border: '1px dashed var(--c-border)', borderRadius: 8, padding: '8px 12px', minWidth: 220, maxWidth: 320,
            color: 'inherit', textDecoration: 'none', alignSelf: 'stretch',
            background: members?.rules ? 'var(--c-bg-subtle, #f7f7f8)' : 'transparent',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}><Users size={12} /> Members discount</div>
            <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
              Comes off the public price for logged-in members, per level. Never below cost plus the margin you keep.
            </div>
            <div style={{ fontSize: 11, marginTop: 4 }}>
              <span className={`c-pill ${members?.rules ? 'c-pill-success' : 'c-pill-muted'}`}>
                {members == null ? '…' : members.rules ? `${members.rules} on · ${members.levels} level${members.levels === 1 ? '' : 's'}` : 'Off'}
              </span>
            </div>
          </a>
        </div>
      </div>

      {/* Live resolver — which rule wins for a given hotel */}
      <RuleResolver rules={rules} cardPct={cardPct} />

      {/* Compose / edit */}
      {editing && (
        <RuleForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSave={save}
          cardPct={cardPct}
        />
      )}

      {/* Rules by tier (most specific first) */}
      {[...TIERS].reverse().map((t) => (
        <section key={t.key} style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
            <h2 style={{ fontSize: 13, fontWeight: 600, margin: 0, textTransform: 'capitalize' }}>{t.label}</h2>
            <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{t.blurb}</span>
          </div>
          <div className="c-card">
            {busy && rules.length === 0 ? (
              <div className="c-loading">Loading…</div>
            ) : grouped[t.key].length === 0 ? (
              <div className="c-empty" style={{ padding: '20px 16px', fontSize: 13 }}>No {t.label.toLowerCase()} rules.</div>
            ) : (
              <table className="c-table">
                <thead>
                  <tr>
                    <th style={{ width: 50 }}>ID</th>
                    <th>Applies to</th>
                    <th style={{ width: 90 }}>Markup</th>
                    <th style={{ width: 80 }}>Priority</th>
                    <th style={{ width: 80 }}>Status</th>
                    <th style={{ width: 90 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {(t.key === 'hotel'
                    ? hotelGroups.map((g) => ({ ...g.winner, __superseded: g.superseded }))
                    : grouped[t.key].map((r) => ({ ...r, __superseded: [] as ConsoleRule[] }))
                  ).map((r) => (
                    <tr key={r.id}>
                      <td className="c-mono">{r.id}</td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{r.name || '—'}</div>
                        <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                          {conditionSummary(r.conditions)}
                          {r.room_filter ? <> · <strong style={{ fontWeight: 600 }}>only {roomFilterSummary(r.room_filter)}</strong></> : null}
                        </div>
                        {(() => {
                          const hid = r.conditions?.hotel_id;
                          const sp = typeof hid === 'number' ? samples[hid] : undefined;
                          if (!sp) return null;
                          const [y, m] = sp.month.split('-').map(Number);
                          const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
                          return (
                            <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)', marginTop: 2 }}
                                 title={`Cheapest 7-night stay we currently hold, with this markup and the card fee applied — what a client would be quoted. From rates warmed overnight, 2 adults.`}>
                              Sells from <strong>{sp.currency} {sp.perNight.toLocaleString()}</strong>/night
                              <span style={{ color: 'var(--c-fg-muted)' }}> · {sp.currency} {sp.total.toLocaleString()} for 7 nights, {label}{cardPct > 0 ? `, incl. ${cardPct}% card fee` : ''}</span>
                            </div>
                          );
                        })()}
                        {r.__superseded.length > 0 && (
                          <div
                            title={`Saving a markup adds a rule rather than replacing it. Superseded: ${r.__superseded
                              .map((s) => `#${s.id} ${markupLabel(s)}`).join(', ')}. The engine applies #${r.id} — delete the rest to tidy up.`}
                            style={{ marginTop: 3, display: 'inline-block', fontSize: 10.5, fontWeight: 700, padding: '1px 6px',
                                     borderRadius: 999, cursor: 'help', color: '#92600a',
                                     background: 'rgba(245,177,66,0.18)', border: '1px solid rgba(245,177,66,0.45)' }}
                          >
                            +{r.__superseded.length} older rule{r.__superseded.length === 1 ? '' : 's'} ignored
                          </div>
                        )}
                      </td>
                      <td className="c-mono">{markupLabel(r)}</td>
                      <td className="c-mono">{r.priority}</td>
                      <td>
                        <span className={`c-pill ${r.is_active ? 'c-pill-success' : 'c-pill-muted'}`}>
                          {r.is_active ? 'Active' : 'Off'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <button className="c-btn" style={{ padding: '4px 8px' }} title="Edit" onClick={() => setEditing(r)}>
                            <Pencil size={12} />
                          </button>
                          <button className="c-btn c-btn-danger" style={{ padding: '4px 8px' }} title="Delete" onClick={() => remove(r.id)}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      ))}

      {/* Members discount, beside markup (member pricing plan, 29 Nov 2026). */}
      <div id="members-discount" />
      <MembersSection />
    </>
  );
}

/* ------- Live resolver: pick a hotel, see which rule wins ------- */
function RuleResolver({ rules, cardPct }: { rules: ConsoleRule[]; cardPct: number }) {
  const [hotel, setHotel] = useState<{ hotel_id?: number; name?: string; country?: string; city?: string } | null>(null);
  const [star, setStar] = useState('');
  const [supplier, setSupplier] = useState('');
  const [rates, setRates] = useState<'all' | 'member'>('all');
  const [hotelInput, setHotelInput] = useState('');

  const probe = hotel
    ? { hotel_id: hotel.hotel_id, country: hotel.country, city: hotel.city, star_rating: star ? Number(star) : undefined,
        // Member rates only come from RateHawk.
        supplier: rates === 'member' ? 'ratehawk' : (supplier || undefined) }
    : null;

  const winner = useMemo(() => {
    if (!probe) return null;
    // Hotel-wide answer; rules for some of its rates are listed under it.
    // For a member rate, member-only rules count too (the engine picks the
    // highest priority rule that matches the rate).
    const fits = (r: ConsoleRule) => !r.room_filter || (rates === 'member'
      && Object.keys(r.room_filter).every((k) => k === 'rateAccount') && isMemberOnly(r.room_filter));
    const matches = rules.filter((r) => r.is_active && fits(r) && matchesHotel(r.conditions, probe));
    matches.sort((a, b) => b.priority - a.priority || b.id - a.id);
    return matches[0] || null;
  }, [probe, rules, rates]);
  const partRules = useMemo(() => {
    if (!probe || probe.hotel_id == null) return [];
    const best = new Map<string, ConsoleRule>();
    rules.filter((r) => r.is_active && r.room_filter && matchesHotel(r.conditions, probe)
        && !(rates === 'member' && isMemberOnly(r.room_filter) && Object.keys(r.room_filter).length === 1))
      .sort((a, b) => b.priority - a.priority || b.id - a.id)
      .forEach((r) => { const k = JSON.stringify(r.room_filter); if (!best.has(k)) best.set(k, r); });
    return [...best.values()];
  }, [probe, rules, rates]);

  return (
    <div className="c-card" style={{ marginBottom: 22, padding: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Which rule applies?</div>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', alignItems: 'end' }}>
        <div>
          <label className="c-label">Hotel</label>
          <HotelAutocomplete
            value={hotelInput}
            onChange={(v) => { setHotelInput(v); if (!v) setHotel(null); }}
            placeholder="Search a hotel…"
            onSelectHotel={(h) => { setHotel({ hotel_id: h.hotel_id, name: h.name, country: h.country, city: h.city }); setHotelInput(h.name); }}
          />
        </div>
        <div>
          <label className="c-label">Star rating (optional)</label>
          <select className="c-select" value={star} onChange={(e) => setStar(e.target.value)}>
            <option value="">unknown</option>
            <option value="5">5★</option><option value="4">4★</option><option value="3">3★</option>
          </select>
        </div>
        <div>
          <label className="c-label">Supplier (optional)</label>
          <select className="c-select" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">any</option>
            {SUPPLIERS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </div>
        <div>
          <label className="c-label">Rate</label>
          <select className="c-select" value={rates} onChange={(e) => setRates(e.target.value as 'all' | 'member')}>
            <option value="all">Public rate</option>
            <option value="member">Member rate (RateHawk)</option>
          </select>
        </div>
      </div>
      {probe && (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          {winner ? (
            <span>
              → <strong>{markupLabel(winner)}</strong> applies via rule <span className="c-mono">#{winner.id}</span>{' '}
              <span style={{ color: 'var(--c-fg-muted)' }}>({winner.name || conditionSummary(winner.conditions)}, priority {winner.priority})</span>
              {cardPct > 0 && <> → then <strong>card fee +{cardPct}%</strong> on top</>}
            </span>
          ) : (
            <span style={{ color: 'var(--c-fg-muted)' }}>
              → No rule matches — no markup on the net{cardPct > 0 ? <>, then <strong style={{ color: 'var(--c-fg)' }}>card fee +{cardPct}%</strong> on top</> : ', net rate passes through'}.
            </span>
          )}
          {partRules.map((r) => (
            <div key={r.id} style={{ marginTop: 4, fontSize: 12.5 }}>
              Only {roomFilterSummary(r.room_filter)}: <strong>{markupLabel(r)}</strong> <span className="c-mono" style={{ color: 'var(--c-fg-muted)' }}>#{r.id}</span>
            </div>
          ))}
          {cardPct > 0 && (
            <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--c-fg-muted)' }}>
              Sell = net × (1 + markup) × {(1 + cardPct / 100).toFixed(3)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------- Create / edit form (rich conditions) ------- */
function RuleForm({
  initial, onCancel, onSave, cardPct = 0,
}: {
  initial: ConsoleRule | null;
  cardPct?: number;
  onCancel: () => void;
  onSave: (r: Partial<ConsoleRule> & { id?: number }) => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name || '');
  const [markupType, setMarkupType] = useState<'percentage' | 'fixed_amount'>(initial?.markup_type || 'percentage');
  const [markupValue, setMarkupValue] = useState(String(initial?.markup_value ?? 12));
  const [c, setC] = useState<RuleConditions>(initial?.conditions || {});
  const [priority, setPriority] = useState<string>(initial ? String(initial.priority) : '');
  // All rates, or only RateHawk's member (closed user group) rates.
  const [memberOnly, setMemberOnly] = useState(isMemberOnly(initial?.room_filter));
  const [hotelInput, setHotelInput] = useState(initial?.conditions?.hotel_name || '');
  const [saving, setSaving] = useState(false);

  const tier = tierOf(c);
  const setCond = (patch: Partial<RuleConditions>) => setC((p) => ({ ...p, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        id: initial?.id,
        name: name.trim(),
        markup_type: markupType,
        markup_value: Number(markupValue) || 0,
        priority: priority === '' ? autoPriority(tier, memberOnly) : Number(priority),
        is_active: initial?.is_active ?? true,
        conditions: c,
        // Meal plan / room limits are kept as they are; this form only sets
        // all rates vs member rates.
        room_filter: (() => {
          const { rateAccount: _drop, ...rest } = initial?.room_filter || {};
          const f = { ...rest, ...(memberOnly ? { rateAccount: 'cug' } : {}) };
          return Object.keys(f).length ? f : null;
        })(),
      });
    } catch (err: any) {
      alert(`Save failed: ${err?.message || 'unknown'}`);
    } finally { setSaving(false); }
  };

  return (
    <div className="c-card" style={{ marginBottom: 22 }}>
      <div className="c-card-head">
        <h3 className="c-card-title">{initial ? `Edit rule #${initial.id}` : 'New pricing rule'}</h3>
        <span style={{ fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'capitalize' }}>tier: {tier}</span>
      </div>
      {initial?.room_filter && Object.keys(initial.room_filter).some((k) => k !== 'rateAccount') && (
        <div style={{ padding: '10px 16px 0', fontSize: 12.5 }}>
          Only for <strong>{roomFilterSummary({ ...initial.room_filter, rateAccount: undefined })}</strong>. That stays as it is when you save.
        </div>
      )}
      <form onSubmit={submit} style={{ padding: 16, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="c-label">Name (optional)</label>
          <input className="c-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dubai 5★ premium" />
        </div>

        <div>
          <label className="c-label">Markup type</label>
          <select className="c-select" value={markupType} onChange={(e) => setMarkupType(e.target.value as any)}>
            <option value="percentage">Percentage</option>
            <option value="fixed_amount">Fixed amount</option>
          </select>
        </div>
        <div>
          <label className="c-label">Markup value {markupType === 'percentage' ? '(%)' : "(flat, in the rate's own currency)"}</label>
          {/* Save sits beside the figure as well as at the foot of the form.
              The markup is the one field that gets changed on its own, and
              scrolling past the conditions to reach a button to confirm a
              two-character edit is the slowest part of the job. */}
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="c-input" type="number" step="0.01" value={markupValue} onChange={(e) => setMarkupValue(e.target.value)} />
            <button type="submit" className="c-btn c-btn-primary" disabled={saving} style={{ flexShrink: 0 }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
          {markupType === 'percentage' && <PercentFromPrices onUse={setMarkupValue} cardPct={cardPct} />}
        </div>
        <div>
          <label className="c-label">Priority <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>(higher wins)</span></label>
          <input className="c-input" type="number" value={priority} onChange={(e) => setPriority(e.target.value)} placeholder={`auto (${autoPriority(tier, memberOnly)})`} />
        </div>

        <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--c-border)', paddingTop: 12, marginTop: 4 }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
            Applies to <span style={{ fontWeight: 400, color: 'var(--c-fg-muted)' }}>— leave all blank for a global rule; combine to narrow</span>
          </div>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="c-label">Specific hotel</label>
              <HotelAutocomplete
                value={hotelInput}
                onChange={(v) => { setHotelInput(v); if (!v) setCond({ hotel_id: undefined, hotel_code: undefined, hotel_name: undefined }); }}
                placeholder="Search a hotel by name…"
                onSelectHotel={(h) => { setCond({ hotel_id: h.hotel_id, hotel_code: h.hotel_code, hotel_name: h.name }); setHotelInput(h.name); }}
              />
            </div>
            <div>
              <label className="c-label">Country (ISO-2)</label>
              <input className="c-input" value={c.country || ''} onChange={(e) => setCond({ country: e.target.value || undefined })} placeholder="e.g. US, AE, MV" />
            </div>
            <div>
              <label className="c-label">City</label>
              <input className="c-input" value={c.city || ''} onChange={(e) => setCond({ city: e.target.value || undefined })} placeholder="e.g. Los Angeles" />
            </div>
            <div>
              <label className="c-label">Min star rating</label>
              <select className="c-select" value={c.star_rating || ''} onChange={(e) => setCond({ star_rating: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">any</option><option value="5">5★+</option><option value="4">4★+</option><option value="3">3★+</option>
              </select>
            </div>
            <div>
              <label className="c-label">Supplier</label>
              <select className="c-select" value={c.supplier || ''} onChange={(e) => setCond({ supplier: e.target.value || undefined })}>
                <option value="">any</option>
                {SUPPLIERS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
            </div>
            <div>
              <label className="c-label">Rates</label>
              <select className="c-select" value={memberOnly ? 'member' : 'all'}
                onChange={(e) => { setMemberOnly(e.target.value === 'member'); setPriority(''); }}>
                <option value="all">All rates</option>
                <option value="member">Member rates only (RateHawk)</option>
              </select>
            </div>
          </div>
          {memberOnly && (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--c-fg-muted)' }}>
              Member rates get this markup at this level. A narrower rule still overrides it, e.g. a hotel&apos;s own markup.
            </div>
          )}
        </div>

        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="c-btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="c-btn c-btn-primary" disabled={saving}>
            {saving ? 'Saving…' : initial ? 'Save changes' : 'Create rule'}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ------- Work the markup out from a price ------- */
/**
 * Tina sets a markup by deciding what the room should sell at, then works the
 * percentage back out on a calculator every time. Same arithmetic, done here:
 * type what the rate costs us and what it should sell at, and the percentage
 * is the one to save.
 *
 * Both figures are typed rather than read from anywhere. The cheapest cached
 * stay shown beside a hotel rule is already marked up, and backing a net out of
 * it would mean assuming which rule priced it — a guess presented as a cost.
 */
function PercentFromPrices({ onUse, cardPct = 0 }: { onUse: (pct: string) => void; cardPct?: number }) {
  const [cost, setCost] = useState('');
  const [sell, setSell] = useState('');

  const c = Number(cost);
  const s = Number(sell);
  const ready = cost !== '' && sell !== '' && Number.isFinite(c) && Number.isFinite(s) && c > 0;
  // The engine adds the card fee on top of the markup, so back it out of the
  // typed sell price or the saved markup would overshoot by the fee.
  const pct = ready ? Math.round((s / (1 + cardPct / 100) / c - 1) * 1000) / 10 : null;
  const belowCost = pct != null && pct < 0;

  return (
    <div style={{ marginTop: 8, padding: '8px 10px', background: 'var(--c-bg-soft)', borderRadius: 6 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-fg-soft)', marginBottom: 6 }}>
        Work the % out from a price
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="c-input" type="number" step="0.01" placeholder="costs us"
               value={cost} onChange={(e) => setCost(e.target.value)} style={{ width: 100 }} />
        <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>sell at</span>
        <input className="c-input" type="number" step="0.01" placeholder="sell for"
               value={sell} onChange={(e) => setSell(e.target.value)} style={{ width: 100 }} />
        {pct != null && (
          <>
            <span className="c-mono" style={{ fontSize: 13, fontWeight: 600, color: belowCost ? '#b91c1c' : 'var(--c-fg)' }}>
              {belowCost ? '' : '+'}{pct}%
            </span>
            <button type="button" className="c-btn" style={{ padding: '4px 10px' }}
                    onClick={() => onUse(String(pct))}>
              Use
            </button>
          </>
        )}
      </div>
      {belowCost && (
        <div style={{ fontSize: 11.5, color: '#b91c1c', marginTop: 6 }}>
          That sells below what it costs us.
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 6 }}>
        Use the same basis for both — per night or whole stay, one currency.
        {cardPct > 0 && ` The ${cardPct}% card fee is added on top of this markup, so the % here is worked out net of it.`}
      </div>
    </div>
  );
}

/* ------- Card fee: the last step after every rule ------- */
/**
 * The engine adds the card fee on top of the marked-up price for every hotel,
 * including hotels no rule matches. It lives in the settings store, not in
 * pricing_rules, so it is shown here as the final step of the cascade and
 * edited through the same settings API as /console/settings.
 */
function CardFeeStep({ raw, onSave }: { raw: number | null | undefined; onSave: (v: number) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pct = effectiveCardPct(raw);
  const outOfRange = raw != null && Number.isFinite(raw) && raw > 10;

  const start = () => { setVal(raw != null && Number.isFinite(raw) ? String(raw) : ''); setErr(null); setEditing(true); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(val);
    if (val.trim() === '' || !Number.isFinite(n) || n < 0 || n > 10) {
      setErr('Enter 0 to 10 (0 = off).');
      return;
    }
    setSaving(true); setErr(null);
    try { await onSave(n); setEditing(false); }
    catch (e: any) { setErr(e?.message || 'Save failed'); }
    finally { setSaving(false); }
  };

  return (
    <div style={{
      border: '1px dashed var(--c-border)', borderRadius: 8, padding: '8px 12px', minWidth: 220, maxWidth: 320,
      background: pct > 0 ? 'var(--c-bg-subtle, #f7f7f8)' : 'transparent',
    }}>
      <div style={{ fontSize: 12, fontWeight: 600 }}>
        Card fee{raw === undefined ? '' : raw === null ? ' · ?' : ` · ${pct > 0 ? `${pct}%` : 'off'}`}
      </div>
      <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
        Added on top of every sell price, after the markup (all hotels, incl. no rule)
      </div>
      {raw === null && (
        <div style={{ fontSize: 11, color: '#b45309', marginTop: 4 }}>Could not read the setting.</div>
      )}
      {outOfRange && (
        <div style={{ fontSize: 11, color: '#b45309', marginTop: 4 }}>
          Set to {raw}%, which is outside 0–10, so the engine is charging no card fee.
        </div>
      )}
      {editing ? (
        <form onSubmit={submit} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
          <input className="c-input" type="number" step="0.1" min={0} max={10} value={val}
                 onChange={(e) => setVal(e.target.value)} style={{ width: 80 }} autoFocus />
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>%</span>
          <button type="submit" className="c-btn c-btn-primary" style={{ padding: '3px 10px' }} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="c-btn" style={{ padding: '3px 10px' }} onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 4, fontSize: 11 }}>
          <button type="button" className="c-btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={start} disabled={raw === undefined}>
            <Pencil size={11} /> Edit
          </button>
          <Link href="/console/settings" style={{ color: 'var(--c-accent)' }}>Settings</Link>
        </div>
      )}
      {err && <div style={{ fontSize: 11, color: '#b91c1c', marginTop: 4 }}>{err}</div>}
      {editing && (
        <div style={{ fontSize: 10.5, color: 'var(--c-fg-muted)', marginTop: 4 }}>
          0 = off. Prices update within about a minute.
        </div>
      )}
    </div>
  );
}
