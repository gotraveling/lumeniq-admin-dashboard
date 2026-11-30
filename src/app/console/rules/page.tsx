'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Pencil, AlertTriangle, ArrowRight, Layers } from 'lucide-react';
import { HotelAutocomplete } from '@/components/ui/HotelAutocomplete';
import { ConsoleRule, RuleConditions, Tier, tierOf, matchesHotel, TIER_PRIORITY } from '@/lib/pricingRulesMap';
import { MembersSection } from '../_members';

// Same-origin proxy -> authoritative booking-engine pricing_rules (the table
// pricingService.js actually applies). Server route injects the API key.
const API = '/api/pricing/rules';

const TIERS: { key: Tier; label: string; blurb: string }[] = [
  { key: 'global', label: 'Global', blurb: 'Every hotel — the base rate' },
  { key: 'segment', label: 'Segment', blurb: 'By star rating / supplier' },
  { key: 'destination', label: 'Destination', blurb: 'By country / city' },
  { key: 'hotel', label: 'Hotel', blurb: 'One specific property' },
];

// A fixed markup is added to the supplier net in the RATE's own currency
// (pricingService applyMarkup), so it has no currency of its own — "+$40"
// implied dollars on a rate that may be quoted in anything.
const markupLabel = (r: ConsoleRule) =>
  r.markup_type === 'percentage' ? `+${r.markup_value}%` : `+${r.markup_value} flat`;

function conditionSummary(c: RuleConditions): string {
  const parts: string[] = [];
  if (c.hotel_name || c.hotel_id) parts.push(`Hotel: ${c.hotel_name || c.hotel_id}`);
  if (c.country) parts.push(`Country ${c.country}`);
  if (c.city) parts.push(`City ${c.city}`);
  if (c.star_rating) parts.push(`${c.star_rating}★+`);
  if (c.supplier) parts.push(c.supplier);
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
    const b: Record<Tier, ConsoleRule[]> = { hotel: [], destination: [], segment: [], global: [] };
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
      const key = String(c.hotel_id ?? c.hotel_code ?? c.hotel_name ?? `rule-${r.id}`);
      if (!byHotel.has(key)) byHotel.set(key, []);
      byHotel.get(key)!.push(r);
    }
    return [...byHotel.entries()]
      .map(([key, rs]) => {
        const ordered = rs.slice().sort((a, b) => b.priority - a.priority || b.id - a.id);
        return { key, winner: ordered[0], superseded: ordered.slice(1) };
      })
      .sort((a, b) => (a.winner.conditions?.hotel_name || '').localeCompare(b.winner.conditions?.hotel_name || ''));
  }, [grouped]);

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
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 13, fontWeight: 600 }}>
          <Layers size={14} /> How rules cascade
          <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--c-fg-muted)' }}>most specific wins →</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 8, flexWrap: 'wrap' }}>
          {TIERS.map((t, i) => (
            <div key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{
                border: '1px solid var(--c-border)', borderRadius: 8, padding: '8px 12px', minWidth: 150,
                background: grouped[t.key].length ? 'var(--c-bg-subtle, #f7f7f8)' : 'transparent',
              }}>
                <div style={{ fontSize: 12, fontWeight: 600, textTransform: 'capitalize' }}>{t.label}</div>
                <div style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{t.blurb}</div>
                <div style={{ fontSize: 11, marginTop: 4 }}>
                  <span className={`c-pill ${grouped[t.key].length ? 'c-pill-success' : 'c-pill-muted'}`}>
                    {t.key === 'hotel'
                      // Hotels, not rules — the rule count is inflated by the
                      // duplicates and is not the number anyone is looking for.
                      ? `${hotelGroups.length} hotel${hotelGroups.length === 1 ? '' : 's'}`
                      : `${grouped[t.key].length} rule${grouped[t.key].length === 1 ? '' : 's'}`}
                  </span>
                </div>
              </div>
              {i < TIERS.length - 1 && <ArrowRight size={16} style={{ color: 'var(--c-fg-muted)' }} />}
            </div>
          ))}
        </div>
      </div>

      {/* Live resolver — which rule wins for a given hotel */}
      <RuleResolver rules={rules} />

      {/* Compose / edit */}
      {editing && (
        <RuleForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSave={save}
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
                        <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>{conditionSummary(r.conditions)}</div>
                        {(() => {
                          const hid = r.conditions?.hotel_id;
                          const sp = typeof hid === 'number' ? samples[hid] : undefined;
                          if (!sp) return null;
                          const [y, m] = sp.month.split('-').map(Number);
                          const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
                          return (
                            <div style={{ fontSize: 11.5, color: 'var(--c-fg-soft)', marginTop: 2 }}
                                 title={`Cheapest 7-night stay we currently hold, with this markup applied — what a client would be quoted. From rates warmed overnight, 2 adults.`}>
                              Sells from <strong>{sp.currency} {sp.perNight.toLocaleString()}</strong>/night
                              <span style={{ color: 'var(--c-fg-muted)' }}> · {sp.currency} {sp.total.toLocaleString()} for 7 nights, {label}</span>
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
      <MembersSection />
    </>
  );
}

/* ------- Live resolver: pick a hotel, see which rule wins ------- */
function RuleResolver({ rules }: { rules: ConsoleRule[] }) {
  const [hotel, setHotel] = useState<{ hotel_id?: number; name?: string; country?: string; city?: string } | null>(null);
  const [star, setStar] = useState('');
  const [hotelInput, setHotelInput] = useState('');

  const probe = hotel
    ? { hotel_id: hotel.hotel_id, country: hotel.country, city: hotel.city, star_rating: star ? Number(star) : undefined }
    : null;

  const winner = useMemo(() => {
    if (!probe) return null;
    const matches = rules.filter((r) => r.is_active && matchesHotel(r.conditions, probe));
    matches.sort((a, b) => b.priority - a.priority);
    return matches[0] || null;
  }, [probe, rules]);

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
      </div>
      {probe && (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          {winner ? (
            <span>
              → <strong>{markupLabel(winner)}</strong> applies via rule <span className="c-mono">#{winner.id}</span>{' '}
              <span style={{ color: 'var(--c-fg-muted)' }}>({winner.name || conditionSummary(winner.conditions)}, priority {winner.priority})</span>
            </span>
          ) : (
            <span style={{ color: 'var(--c-fg-muted)' }}>→ No rule matches — net rate passes through with no markup.</span>
          )}
        </div>
      )}
    </div>
  );
}

/* ------- Create / edit form (rich conditions) ------- */
function RuleForm({
  initial, onCancel, onSave,
}: {
  initial: ConsoleRule | null;
  onCancel: () => void;
  onSave: (r: Partial<ConsoleRule> & { id?: number }) => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name || '');
  const [markupType, setMarkupType] = useState<'percentage' | 'fixed_amount'>(initial?.markup_type || 'percentage');
  const [markupValue, setMarkupValue] = useState(String(initial?.markup_value ?? 12));
  const [c, setC] = useState<RuleConditions>(initial?.conditions || {});
  const [priority, setPriority] = useState<string>(initial ? String(initial.priority) : '');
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
        priority: priority === '' ? TIER_PRIORITY[tier] : Number(priority),
        is_active: initial?.is_active ?? true,
        conditions: c,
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
          {markupType === 'percentage' && <PercentFromPrices onUse={setMarkupValue} />}
        </div>
        <div>
          <label className="c-label">Priority <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>(higher wins)</span></label>
          <input className="c-input" type="number" value={priority} onChange={(e) => setPriority(e.target.value)} placeholder={`auto (${TIER_PRIORITY[tier]})`} />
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
                <option value="">any</option><option value="ratehawk">ratehawk</option><option value="hummingbird">hummingbird</option><option value="demo">demo</option>
              </select>
            </div>
          </div>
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
function PercentFromPrices({ onUse }: { onUse: (pct: string) => void }) {
  const [cost, setCost] = useState('');
  const [sell, setSell] = useState('');

  const c = Number(cost);
  const s = Number(sell);
  const ready = cost !== '' && sell !== '' && Number.isFinite(c) && Number.isFinite(s) && c > 0;
  const pct = ready ? Math.round((s / c - 1) * 1000) / 10 : null;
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
      </div>
    </div>
  );
}
