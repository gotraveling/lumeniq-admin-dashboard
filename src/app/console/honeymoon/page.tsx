'use client';

/** /console/honeymoon — settings for the Honeymoon Travel iPhone app.
 *
 *  Uses the same platform settings the Settings page edits
 *  (/api/admin/settings → booking-engine settingsService). No new API:
 *  this page just shows the app's own keys together with a preview. */

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react';
import { FeaturedResorts, STORIES } from './FeaturedResorts';

type PlatformSetting = {
  key: string;
  type: 'boolean' | 'number' | 'string';
  label: string;
  description?: string;
  value: unknown;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

const PROMO = 'honeymoon_app_promo';
const PROMO_UNTIL = 'honeymoon_app_promo_until';
const PRICE_ALERTS = 'honeymoon_app_price_alerts';
const PROMO_MAX = 120;
const SITE = 'https://honeymoontravel.com.au';

/** Today's date in Sydney as YYYY-MM-DD. */
function sydneyToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date());
}

function prettyDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd
    : d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function HoneymoonAppPage() {
  const [settings, setSettings] = useState<PlatformSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [promo, setPromo] = useState('');
  const [until, setUntil] = useState('');

  const find = (key: string) => settings.find((s) => s.key === key);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadErr(null);
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Could not load settings (${res.status})`);
      const list: PlatformSetting[] = Array.isArray(data?.settings) ? data.settings : [];
      setSettings(list);
      const get = (k: string) => list.find((s) => s.key === k)?.value;
      setPromo(get(PROMO) == null ? '' : String(get(PROMO)));
      setUntil(get(PROMO_UNTIL) == null ? '' : String(get(PROMO_UNTIL)));
    } catch (e: any) {
      setLoadErr(e?.message || 'Could not load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Same PUT the Settings page sends, one key at a time.
  const save = useCallback(async (key: string, value: unknown) => {
    setMsg(null);
    setSaving(key);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || data?.error || `Save failed (${res.status})`);
      setSettings((prev) => prev.map((s) => (s.key === key
        ? { ...s, value: data?.value ?? value, updatedBy: data?.updatedBy ?? s.updatedBy, updatedAt: new Date().toISOString() }
        : s)));
      return true;
    } catch (e: any) {
      setMsg({ kind: 'err', text: e?.message || 'Save failed' });
      return false;
    } finally {
      setSaving(null);
    }
  }, []);

  const promoTrim = promo.trim();
  const promoTooLong = promoTrim.length > PROMO_MAX;
  const untilBad = until !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(until);
  const promoChanged = promoTrim !== String(find(PROMO)?.value ?? '')
    || until !== String(find(PROMO_UNTIL)?.value ?? '');

  async function savePromo(e: React.FormEvent) {
    e.preventDefault();
    if (promoTooLong || untilBad) return;
    const ok1 = await save(PROMO, promoTrim);
    const ok2 = ok1 && await save(PROMO_UNTIL, until);
    if (ok1 && ok2) setMsg({ kind: 'ok', text: 'Saved.' });
  }

  async function clearPromo() {
    setPromo('');
    setUntil('');
    const ok1 = await save(PROMO, '');
    const ok2 = ok1 && await save(PROMO_UNTIL, '');
    if (ok1 && ok2) setMsg({ kind: 'ok', text: 'Promo line removed.' });
  }

  const today = sydneyToday();
  const expired = until !== '' && !untilBad && until < today;
  const showsNow = promoTrim !== '' && !expired;
  const alertsOn = !!find(PRICE_ALERTS)?.value;
  const missing = !loading && !loadErr ? [PROMO, PROMO_UNTIL, PRICE_ALERTS, STORIES].filter((k) => !find(k)) : [];

  return (
    <div style={{ minWidth: 0 }}>
      <div className="c-page-head">
        <div>
          <h1 className="c-page-title">Honeymoon app</h1>
          <p className="c-page-sub">What the Honeymoon Travel iPhone app shows.</p>
        </div>
        <button type="button" className="c-btn" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          Refresh
        </button>
      </div>

      {loadErr && (
        <div className="c-error" style={{ marginBottom: 16, maxWidth: 900 }}>
          <AlertTriangle size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          {loadErr}
        </div>
      )}
      {missing.length > 0 && (
        <div className="c-error" style={{ marginBottom: 16, maxWidth: 900 }}>
          <AlertTriangle size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          The server does not have these settings yet: {missing.join(', ')}. Saving them will fail until it does.
        </div>
      )}

      <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 460px', maxWidth: 560, display: 'grid', gap: 20 }}>
          {/* Promo line */}
          <div className="c-card">
            <div className="c-card-head">
              <h2 className="c-card-title">Promo line</h2>
              <span className={`c-pill ${showsNow ? 'c-pill-success' : 'c-pill-muted'}`}>
                {showsNow ? 'Showing' : expired ? 'Ended' : 'Not showing'}
              </span>
            </div>
            <form onSubmit={savePromo} style={{ padding: 16, display: 'grid', gap: 14 }}>
              <div>
                <label className="c-label" htmlFor="hm-promo">Text</label>
                <textarea
                  id="hm-promo"
                  className="c-input"
                  rows={2}
                  value={promo}
                  onChange={(e) => setPromo(e.target.value)}
                  placeholder="e.g. Book a Maldives honeymoon by 31 Jan and get a free sunset cruise"
                  disabled={loading}
                  style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
                />
                <div className="c-field-help" style={{ color: promoTooLong ? 'var(--c-danger)' : undefined }}>
                  {promoTrim.length} / {PROMO_MAX} characters. One short line. Leave empty to show nothing.
                </div>
              </div>
              <div>
                <label className="c-label" htmlFor="hm-until">Show until (Sydney time)</label>
                <input
                  id="hm-until"
                  className="c-input"
                  type="date"
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                  disabled={loading}
                  style={{ maxWidth: 200 }}
                />
                <div className="c-field-help" style={{ color: untilBad ? 'var(--c-danger)' : undefined }}>
                  {until === '' ? 'No end date. It shows until you remove it.'
                    : expired ? `Ended after ${prettyDate(until)}.`
                    : `Shows to the end of ${prettyDate(until)}.`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="submit" className="c-btn c-btn-primary"
                  disabled={loading || !!saving || promoTooLong || untilBad || !promoChanged}>
                  {saving === PROMO || saving === PROMO_UNTIL ? <Loader2 size={13} className="animate-spin" /> : null}
                  Save promo
                </button>
                <button type="button" className="c-btn" onClick={() => void clearPromo()}
                  disabled={loading || !!saving || (promoTrim === '' && until === '')}>
                  Remove promo
                </button>
              </div>
            </form>
          </div>

          <FeaturedResorts
            saved={find(STORIES)?.value == null ? '' : String(find(STORIES)?.value)}
            collections={String(find('honeymoon_app_collections')?.value ?? '')}
            ready={!loading && !!find(STORIES)}
            saving={saving === STORIES}
            onSave={async (v) => { if (await save(STORIES, v)) setMsg({ kind: 'ok', text: 'Featured resorts saved.' }); }}
          />

          {/* Price alerts */}
          <div className="c-card">
            <div className="c-card-head">
              <h2 className="c-card-title">Price alerts</h2>
            </div>
            <div style={{ padding: 16, display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ fontSize: 13, color: 'var(--c-fg-soft)', lineHeight: 1.5 }}>
                Turns price alerts in the app on or off.
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={alertsOn}
                aria-label="Price alerts"
                onClick={async () => {
                  if (await save(PRICE_ALERTS, !alertsOn)) {
                    setMsg({ kind: 'ok', text: !alertsOn ? 'Price alerts on.' : 'Price alerts off.' });
                  }
                }}
                disabled={loading || saving === PRICE_ALERTS || !find(PRICE_ALERTS)}
                title={alertsOn ? 'On. Click to turn off.' : 'Off. Click to turn on.'}
                style={{
                  flexShrink: 0, width: 46, height: 26, borderRadius: 13, position: 'relative',
                  border: '1px solid var(--c-border)', cursor: saving === PRICE_ALERTS ? 'default' : 'pointer',
                  background: alertsOn ? 'var(--c-success, #16a34a)' : 'var(--c-bg-muted, #d1d5db)',
                  transition: 'background 120ms ease', opacity: saving === PRICE_ALERTS ? 0.6 : 1,
                }}
              >
                <span style={{
                  position: 'absolute', top: 2, left: alertsOn ? 22 : 2, width: 20, height: 20,
                  borderRadius: '50%', background: '#fff', transition: 'left 120ms ease',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.25)',
                }} />
              </button>
            </div>
          </div>

          {msg && (
            <div style={{
              fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6,
              color: msg.kind === 'ok' ? 'var(--c-success)' : 'var(--c-danger)',
            }}>
              {msg.kind === 'ok' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              {msg.text}
            </div>
          )}

          {/* Links */}
          <div className="c-card">
            <div className="c-card-head">
              <h2 className="c-card-title">Website pages for the App Store</h2>
            </div>
            <div style={{ padding: 16, display: 'grid', gap: 8, fontSize: 13.5 }}>
              {[
                { href: SITE, label: 'Website', note: 'honeymoontravel.com.au' },
                { href: `${SITE}/privacy`, label: 'Privacy policy', note: '/privacy' },
                { href: `${SITE}/support`, label: 'Support', note: '/support' },
              ].map((l) => (
                <a key={l.href} href={l.href} target="_blank" rel="noreferrer"
                  style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--c-accent)', fontWeight: 600 }}>
                  <ExternalLink size={13} /> {l.label}
                  <span className="c-mono" style={{ color: 'var(--c-fg-soft)', fontWeight: 400 }}>{l.note}</span>
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Phone preview */}
        <div style={{ flex: '0 0 auto' }}>
          <span className="c-label">Preview</span>
          <div aria-label="Preview of the promo line in the app" style={{
            width: 260, height: 520, borderRadius: 40, padding: 10, background: '#111',
            boxShadow: '0 10px 30px rgba(0,0,0,0.18)',
          }}>
            <div style={{
              width: '100%', height: '100%', borderRadius: 31, background: '#fff', overflow: 'hidden',
              display: 'flex', flexDirection: 'column', position: 'relative',
            }}>
              <div style={{ width: 90, height: 24, borderRadius: 12, background: '#111', margin: '8px auto 0' }} />
              <div style={{ padding: '18px 16px 0' }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: '#111', letterSpacing: '-0.01em' }}>Honeymoon Travel</div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>Where to next, you two?</div>
              </div>
              {showsNow ? (
                <div style={{
                  margin: '14px 12px 0', padding: '10px 12px', borderRadius: 12,
                  background: '#f5f5f4', color: '#111', fontSize: 12.5, lineHeight: 1.4, fontWeight: 600,
                  wordBreak: 'break-word',
                }}>
                  {promoTrim.slice(0, PROMO_MAX)}
                </div>
              ) : (
                <div style={{
                  margin: '14px 12px 0', padding: '10px 12px', borderRadius: 12,
                  border: '1px dashed #d1d5db', color: '#9ca3af', fontSize: 11.5, textAlign: 'center',
                }}>
                  No promo line showing
                </div>
              )}
              <div style={{ padding: '14px 12px', display: 'grid', gap: 10 }}>
                {[0, 1].map((i) => (
                  <div key={i} style={{ borderRadius: 14, background: '#e7e5e4', height: 120 }} />
                ))}
              </div>
            </div>
          </div>
          <div className="c-field-help" style={{ marginTop: 8, maxWidth: 260 }}>
            A rough guide to where the line sits, not an exact copy of the app.
          </div>
        </div>
      </div>
    </div>
  );
}
