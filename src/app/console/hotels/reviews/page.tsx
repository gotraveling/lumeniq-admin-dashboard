'use client';

/**
 * /console/hotels/reviews — every review for a hotel in one place (hotel-api
 * `reviews` table, any source):
 *   client    our own client feedback (added here, or by the MCP add_review tool)
 *   team      travel team notes (shown as "From our travel team" on the hotel page)
 *   ratehawk  guest reviews from the supplier's weekly feed
 *
 * Our own reviews can be added and edited here. Any review can be hidden or
 * shown; a hidden supplier review stays hidden through the weekly sync.
 * Moderation: reviews not written here (MCP add_review, scripts) and any text
 * that trips the spam/profanity check arrive as Pending and show on the site
 * only after Approve. The
 * supplier's overall score is its own number, shown at the top, never mixed
 * with our reviews. A hotel's reviews include those on its other supplier
 * record (same property), as on the website.
 *
 * AI summary: hotels with 5+ published written reviews get a short summary
 * from a weekly job (hotel-api review_summaries). It shows at the top here
 * and above the reviews on the website. Edit marks it Edited (the job then
 * leaves it alone), Hide takes it off the website, Regenerate rebuilds it.
 * When the reviews of an edited or hidden summary change, the job stores a
 * suggested update instead of touching it: the card shows current vs
 * suggested with Use suggestion / Keep mine / Edit, and "Summaries needing
 * review" (shown before a hotel is picked) lists every hotel waiting on one.
 */

import { useCallback, useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { X } from 'lucide-react';
import { auth } from '@/lib/firebase';

const HOTEL_API_URL = process.env.NEXT_PUBLIC_HOTEL_API_URL || 'https://hotel-api-91901273027.australia-southeast1.run.app';
const PAGE = 25;

const SOURCE_LABEL: Record<string, string> = { client: 'Client', team: 'Travel team', ratehawk: 'RateHawk', admin: 'Admin' };
const OWN = new Set(['client', 'team', 'admin']);
const TRIP_TYPES = ['', 'leisure', 'honeymoon', 'family', 'couple', 'solo', 'friends', 'business'];

type Hotel = { hotel_id: number; name: string; city?: string; country?: string };
type Review = {
  id: string | number; source: string; status: string; status_manual?: boolean;
  author_name: string | null; author_meta: Record<string, unknown> | null;
  rating: string | number | null; title: string | null; body: string | null;
  liked: string | null; disliked: string | null;
  stay_date: string | null; stay_nights: number | null; room_type: string | null;
  trip_type: string | null; traveller_type: string | null;
  reviewed_at: string | null; created_at: string; created_by: string | null;
  images?: string[] | null;
};
type SourceScore = { source: string; rating: string | null; review_count: number; feed_updated_at: string | null };
type Counts = Array<{ source: string; status: string; n: number }>;
type SummaryRow = {
  hotel_id: number; summary_text: string; likes: string[]; dislikes: string[];
  review_count: number; date_from: string | null; date_to: string | null;
  model: string | null; generated_at: string; status: 'auto' | 'edited' | 'hidden';
  edited_by: string | null; edited_at: string | null;
  suggested_text: string | null; suggested_likes: string[] | null; suggested_dislikes: string[] | null;
  suggested_review_count: number | null; suggested_new_reviews: number | null;
  suggested_date_from: string | null; suggested_date_to: string | null; suggested_at: string | null;
};
type SummaryListRow = {
  hotel_id: number; name: string | null; city: string | null; country: string | null; status: string;
  edited_by: string | null; suggested_at: string | null; suggested_new_reviews: number | null;
};
type SummaryInfo = { eligible: boolean; min_reviews: number; input_reviews: number; stale: boolean; summary: SummaryRow | null };
type SummaryDraft = { text: string; likes: string; dislikes: string; fromSuggestion?: boolean };

type Form = {
  id?: string | number; source: 'client' | 'team'; author_name: string; role: string;
  stay_date: string; stay_nights: string; room_type: string; trip_type: string;
  rating: string; title: string; body: string;
};
const emptyForm = (): Form => ({
  source: 'client', author_name: '', role: '', stay_date: '', stay_nights: '', room_type: '',
  trip_type: '', rating: '', title: '', body: '',
});

const day = (s: string | null | undefined) => (s ? String(s).slice(0, 10) : '');
const fmtDate = (s: string | null | undefined) => {
  const d = day(s);
  if (!d) return '';
  const t = new Date(`${d}T00:00:00Z`);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const score = (v: string | number | null | undefined) => (v == null || v === '' ? null : Number(v));

export default function ReviewsPage() {
  const [user] = useAuthState(auth);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Hotel[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('all');
  const [reviews, setReviews] = useState<Review[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Counts>([]);
  const [scores, setScores] = useState<SourceScore[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | number | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  // ?hotel=ID opens that hotel (links from Editorial Content).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('hotel');
    if (id && /^\d+$/.test(id)) void openHotel(Number(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openHotel(id: number, name?: string) {
    setHotel({ hotel_id: id, name: name || `Hotel #${id}` });
    setResults(null);
    const u = new URL(window.location.href); u.searchParams.set('hotel', String(id));
    window.history.replaceState(null, '', u.toString());
    if (!name) {
      try {
        const r = await fetch(`${HOTEL_API_URL}/api/hotels/${id}`);
        if (r.ok) {
          const d = await r.json(); const h = d.hotel || d;
          setHotel({ hotel_id: id, name: h.hotel_name || h.name || `Hotel #${id}`, city: h.city, country: h.country });
        }
      } catch { /* name is cosmetic */ }
    }
  }

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = query.trim();
    if (!term) return;
    if (/^\d+$/.test(term)) { void openHotel(Number(term)); return; }
    setSearching(true);
    try {
      const r = await fetch(`${HOTEL_API_URL}/api/hotels/search?query=${encodeURIComponent(term)}&limit=15`);
      const d = await r.json();
      setResults((d.hotels || []).map((h: Record<string, unknown>) => ({
        hotel_id: Number(h.hotel_id ?? h.id), name: String(h.name ?? h.hotel_name ?? ''),
        city: (h.city as string) || '', country: (h.country as string) || '',
      })));
    } catch { setResults([]); } finally { setSearching(false); }
  };

  const load = useCallback(async (offset = 0) => {
    if (!hotel) return;
    setLoading(true); setErr(null);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE), offset: String(offset), status });
      if (source) qs.set('source', source);
      const r = await fetch(`/api/admin/reviews/hotel/${hotel.hotel_id}?${qs}`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load reviews');
      setReviews((prev) => (offset ? [...prev, ...(d.reviews || [])] : d.reviews || []));
      setTotal(d.total || 0); setCounts(d.counts || []); setScores(d.sources || []);
    } catch (e) { setErr((e as Error).message); } finally { setLoading(false); }
  }, [hotel, source, status]);

  useEffect(() => { void load(0); }, [load]);

  const setReviewStatus = async (r: Review, next: 'published' | 'hidden' | 'rejected') => {
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/admin/reviews/${r.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: next }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Save failed');
      setReviews((prev) => prev.map((x) => (x.id === r.id ? { ...x, status: d.status, status_manual: d.status_manual } : x)));
    } catch (e) { setErr((e as Error).message); } finally { setBusyId(null); }
  };

  const editForm = (r: Review) => setForm({
    id: r.id, source: r.source === 'team' ? 'team' : 'client',
    author_name: r.author_name || '', role: String((r.author_meta || {}).title || ''),
    stay_date: day(r.stay_date), stay_nights: r.stay_nights ? String(r.stay_nights) : '',
    room_type: r.room_type || '', trip_type: r.trip_type || '',
    rating: r.rating == null ? '' : String(Number(r.rating)), title: r.title || '', body: r.body || '',
  });

  const save = async () => {
    if (!form || !hotel) return;
    const rating = form.rating.trim() === '' ? null : Number(form.rating);
    if (rating != null && (!Number.isFinite(rating) || rating < 0 || rating > 10)) { setFormErr('Rating is 0 to 10'); return; }
    if (!form.author_name.trim() || !form.body.trim()) { setFormErr('Name and review text are needed'); return; }
    const nights = form.stay_nights.trim() === '' ? null : parseInt(form.stay_nights, 10);
    const existing = form.id != null ? reviews.find((r) => r.id === form.id) : null;
    const meta = { ...((existing?.author_meta as Record<string, unknown>) || {}) };
    if (form.source === 'team' && form.role.trim()) meta.title = form.role.trim(); else delete meta.title;
    const body: Record<string, unknown> = {
      source: form.source, author_name: form.author_name.trim(),
      author_meta: Object.keys(meta).length ? meta : null,
      stay_date: form.stay_date || null, stay_nights: Number.isInteger(nights) ? nights : null,
      room_type: form.room_type.trim() || null, trip_type: form.trip_type || null,
      rating, title: form.title.trim() || null, body: form.body.trim(),
    };
    if (form.id == null) {
      body.links = [{ entity_type: 'hotel', entity_ref: String(hotel.hotel_id) }];
      body.reviewed_at = new Date().toISOString().slice(0, 10);
      body.created_by = user?.email || 'console';
    }
    setSaving(true); setFormErr(null);
    try {
      const res = await fetch(form.id == null ? '/api/admin/reviews' : `/api/admin/reviews/${form.id}`, {
        method: form.id == null ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Save failed');
      setForm(null);
      void load(0);
    } catch (e) { setFormErr((e as Error).message); } finally { setSaving(false); }
  };

  const countFor = (src: string) => counts.filter((c) => !src || c.source === src).reduce((s, c) => s + c.n, 0);
  const statusCount = (st: string) => counts.filter((c) => c.status === st).reduce((s, c) => s + c.n, 0);
  const presentSources = [...new Set(counts.map((c) => c.source))];

  return (
    <div style={{ padding: 24, maxWidth: 1000 }}>
      <h1 className="c-page-title">Reviews</h1>
      <p className="c-page-sub" style={{ maxWidth: 720 }}>
        Client feedback, travel team notes and supplier guest reviews for a hotel. Add and edit our own; hide any review from the website.
      </p>

      <form onSubmit={search} style={{ display: 'flex', gap: 8, margin: '18px 0', maxWidth: 560 }}>
        <input className="c-input" placeholder="Hotel name or ID" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="c-btn c-btn-primary" type="submit" disabled={searching}>{searching ? 'Searching…' : 'Find'}</button>
      </form>

      {results && (
        <div className="c-card" style={{ marginBottom: 18, maxWidth: 560 }}>
          {results.length === 0 ? <div className="c-loading">No hotels found</div> : results.map((h) => (
            <button key={h.hotel_id} onClick={() => void openHotel(h.hotel_id, h.name)}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0, borderBottom: '1px solid var(--c-line)', background: 'none', cursor: 'pointer', color: 'var(--c-fg)' }}>
              <span style={{ fontWeight: 600 }}>{h.name}</span>
              <span style={{ color: 'var(--c-fg-muted)', fontSize: 12 }}> · {[h.city, h.country].filter(Boolean).join(', ')} · #{h.hotel_id}</span>
            </button>
          ))}
        </div>
      )}

      {!hotel && <SummariesNeedingReview onOpen={(id, name) => void openHotel(id, name || undefined)} />}

      {hotel && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{hotel.name}</div>
              <div style={{ fontSize: 12.5, color: 'var(--c-fg-soft)', marginTop: 2 }}>
                #{hotel.hotel_id}{hotel.city ? ` · ${[hotel.city, hotel.country].filter(Boolean).join(', ')}` : ''}
              </div>
              {scores.filter((s) => s.rating != null).slice(0, 1).map((s) => (
                <div key={s.source} style={{ fontSize: 12.5, color: 'var(--c-fg-soft)', marginTop: 6 }}>
                  {SOURCE_LABEL[s.source] || s.source} score <b style={{ color: 'var(--c-fg)' }}>{Number(s.rating)}/10</b>
                  {' '}from {s.review_count} {s.review_count === 1 ? 'review' : 'reviews'} in their feed
                  {s.feed_updated_at ? ` (feed of ${fmtDate(s.feed_updated_at)})` : ''}. Shown on the website as the guest rating.
                </div>
              ))}
            </div>
            <button className="c-btn c-btn-primary" onClick={() => { setFormErr(null); setForm(emptyForm()); }}>Add review</button>
          </div>

          <SummaryCard hotelId={hotel.hotel_id} />

          <div className="c-filter-row">
            <div className="c-seg" role="group" aria-label="Source">
              {['', ...presentSources].map((s) => (
                <button key={s || 'all'} aria-pressed={source === s} onClick={() => setSource(s)}>
                  {s ? SOURCE_LABEL[s] || s : 'All'} <span>{countFor(s)}</span>
                </button>
              ))}
            </div>
            <div className="c-seg" role="group" aria-label="Status">
              {[['all', 'Any status'], ['published', 'Shown'], ['pending', 'Pending'], ['hidden', 'Hidden'], ['rejected', 'Rejected']].map(([v, l]) => (
                <button key={v} aria-pressed={status === v} onClick={() => setStatus(v)}>
                  {l}{v !== 'all' ? <span>{statusCount(v)}</span> : null}
                </button>
              ))}
            </div>
          </div>

          {err && <div className="c-error" style={{ marginBottom: 12 }}>{err}</div>}
          {!loading && reviews.length === 0 && !err && (
            <div className="c-empty"><div className="c-empty-title">No reviews</div>Nothing matches these filters yet.</div>
          )}

          <div style={{ display: 'grid', gap: 10 }}>
            {reviews.map((r) => {
              const own = OWN.has(r.source);
              const hidden = r.status !== 'published';
              const pending = r.status === 'pending';
              const rating = score(r.rating);
              const meta = [
                r.author_name, r.source === 'team' ? (r.author_meta?.title as string) : null,
                r.traveller_type && r.traveller_type !== 'unspecified' ? r.traveller_type.replace('_', ' ') : null,
                r.room_type, r.stay_nights ? `${r.stay_nights} night${r.stay_nights === 1 ? '' : 's'}` : null,
                fmtDate(r.reviewed_at || r.stay_date || r.created_at),
              ].filter(Boolean).join(' · ');
              return (
                <div key={r.id} className="c-card" style={{ padding: 14, opacity: hidden ? 0.6 : 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className={`c-pill ${own ? 'c-pill-success' : 'c-pill-muted'}`}>{SOURCE_LABEL[r.source] || r.source}</span>
                      {rating != null && <span style={{ fontWeight: 700, fontSize: 13 }}>{rating}/10</span>}
                      {hidden && <span className={`c-pill ${pending ? 'c-pill-warn' : 'c-pill-muted'}`}>{pending ? 'Pending' : r.status === 'rejected' ? 'Rejected' : 'Hidden'}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {own && <button className="c-btn c-btn-ghost" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => { setFormErr(null); editForm(r); }}>Edit</button>}
                      {pending ? (
                        <>
                          <button className="c-btn c-btn-primary" style={{ padding: '4px 10px', fontSize: 12 }} disabled={busyId === r.id}
                            onClick={() => void setReviewStatus(r, 'published')}>Approve</button>
                          <button className="c-btn" style={{ padding: '4px 10px', fontSize: 12 }} disabled={busyId === r.id}
                            onClick={() => void setReviewStatus(r, 'rejected')}>Reject</button>
                        </>
                      ) : (
                        <button className="c-btn" style={{ padding: '4px 10px', fontSize: 12 }} disabled={busyId === r.id}
                          onClick={() => void setReviewStatus(r, hidden ? 'published' : 'hidden')}>
                          {busyId === r.id ? '…' : hidden ? 'Show' : 'Hide'}
                        </button>
                      )}
                    </div>
                  </div>
                  {r.title && <div style={{ fontWeight: 600, fontSize: 13.5, marginTop: 8 }}>{r.title}</div>}
                  {r.body && <p style={{ fontSize: 13, margin: '6px 0 0', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{r.body}</p>}
                  {r.liked && <p style={{ fontSize: 13, margin: '6px 0 0', lineHeight: 1.5 }}><b>Liked:</b> {r.liked}</p>}
                  {r.disliked && <p style={{ fontSize: 13, margin: '4px 0 0', lineHeight: 1.5 }}><b>Disliked:</b> {r.disliked}</p>}
                  {meta && <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 8 }}>{meta}</div>}
                </div>
              );
            })}
          </div>

          {loading && <div className="c-loading">Loading…</div>}
          {!loading && reviews.length < total && (
            <div style={{ textAlign: 'center', marginTop: 14 }}>
              <button className="c-btn" onClick={() => void load(reviews.length)}>Show more ({total - reviews.length} left)</button>
            </div>
          )}
        </>
      )}

      {form && (
        <>
          <div onClick={saving ? undefined : () => setForm(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 99 }} />
          <div role="dialog" aria-modal="true" aria-label={form.id == null ? 'Add review' : 'Edit review'} style={{
            position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(520px, 100vw)', background: 'var(--c-bg)',
            borderLeft: '1px solid var(--c-line)', boxShadow: '-12px 0 32px rgba(0,0,0,0.18)', zIndex: 100, overflowY: 'auto',
          }}>
            <div style={{ position: 'sticky', top: 0, background: 'var(--c-bg)', borderBottom: '1px solid var(--c-line)', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 700 }}>{form.id == null ? 'Add review' : 'Edit review'}</div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{hotel?.name}</div>
              </div>
              <button onClick={() => setForm(null)} aria-label="Close" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 6, color: 'var(--c-fg-muted)' }}><X size={18} /></button>
            </div>
            <div style={{ padding: 18, display: 'grid', gap: 14 }}>
              <div>
                <label className="c-label">Type</label>
                <div className="c-seg" role="group" aria-label="Type">
                  <button aria-pressed={form.source === 'client'} onClick={() => setForm({ ...form, source: 'client' })}>Client feedback</button>
                  <button aria-pressed={form.source === 'team'} onClick={() => setForm({ ...form, source: 'team' })}>Travel team note</button>
                </div>
                <div className="c-field-help" style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 5 }}>
                  {form.source === 'client' ? 'Shown in Guest reviews as "FirstClass client", ahead of supplier reviews.' : 'Shown under "From our travel team".'}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div><label className="c-label">Name</label><input className="c-input" value={form.author_name} onChange={(e) => setForm({ ...form, author_name: e.target.value })} placeholder={form.source === 'client' ? 'First name' : 'Tina'} /></div>
                {form.source === 'team'
                  ? <div><label className="c-label">Role</label><input className="c-input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="Travel specialist" /></div>
                  : <div><label className="c-label">Rating (0–10)</label><input className="c-input" inputMode="decimal" value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })} placeholder="9" /></div>}
              </div>
              {form.source === 'team' && (
                <div style={{ maxWidth: 200 }}><label className="c-label">Rating (0–10)</label><input className="c-input" inputMode="decimal" value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })} placeholder="optional" /></div>
              )}
              {form.source === 'client' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div><label className="c-label">Stay date</label><input className="c-input" type="date" value={form.stay_date} onChange={(e) => setForm({ ...form, stay_date: e.target.value })} /></div>
                    <div><label className="c-label">Nights</label><input className="c-input" inputMode="numeric" value={form.stay_nights} onChange={(e) => setForm({ ...form, stay_nights: e.target.value })} /></div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div><label className="c-label">Room</label><input className="c-input" value={form.room_type} onChange={(e) => setForm({ ...form, room_type: e.target.value })} /></div>
                    <div><label className="c-label">Trip type</label>
                      <select className="c-select" value={form.trip_type} onChange={(e) => setForm({ ...form, trip_type: e.target.value })}>
                        {TRIP_TYPES.map((t) => <option key={t} value={t}>{t ? t[0].toUpperCase() + t.slice(1) : '—'}</option>)}
                      </select>
                    </div>
                  </div>
                </>
              )}
              <div><label className="c-label">Title</label><input className="c-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
              <div><label className="c-label">Review</label><textarea className="c-input" rows={7} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></div>
              {formErr && <div className="c-error">{formErr}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="c-btn c-btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
                <button className="c-btn" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const yearOf = (d: string | null) => (d ? String(d).slice(0, 4) : '');
const lines = (s: string, max: number) => s.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, max);

// The hotel's AI review summary: view, edit, hide/show, regenerate.
function SummaryCard({ hotelId }: { hotelId: number }) {
  const [info, setInfo] = useState<SummaryInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<SummaryDraft | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const r = await fetch(`/api/admin/reviews/summary/${hotelId}`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load the summary');
      setInfo(d);
    } catch (e) { setErr((e as Error).message); }
  }, [hotelId]);
  useEffect(() => { setInfo(null); setDraft(null); void load(); }, [load]);

  const call = async (what: string, method: 'PUT' | 'POST', body?: unknown) => {
    setBusy(what); setErr(null);
    try {
      const r = await fetch(`/api/admin/reviews/summary/${hotelId}`, {
        method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Save failed');
      setInfo(d); setDraft(null);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  if (!info) return err ? <div className="c-error" style={{ marginBottom: 12 }}>{err}</div> : null;
  const s = info.summary;
  if (!s && !info.eligible) {
    return (
      <div style={{ fontSize: 12.5, color: 'var(--c-fg-muted)', marginBottom: 14 }}>
        No AI summary: it needs at least {info.min_reviews} published written reviews (this hotel has {info.input_reviews}).
      </div>
    );
  }

  const hidden = s?.status === 'hidden';
  const years = s ? [yearOf(s.date_from), yearOf(s.date_to)].filter(Boolean) : [];
  const period = years.length ? ` (${years[0] === years[1] ? years[0] : years.join('–')})` : '';
  const small = { padding: '4px 10px', fontSize: 12 };

  return (
    <div className="c-card" style={{ padding: 14, marginBottom: 16, opacity: hidden && !draft ? 0.6 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--c-fg-muted)', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 700 }}>Review summary</span>
          {s && <span style={{ fontSize: 12, color: 'var(--c-fg-soft)' }}>Based on {s.review_count} guest reviews{period}</span>}
          {hidden && <span className="c-pill c-pill-muted">Hidden</span>}
          {s?.status === 'edited' && <span className="c-pill c-pill-success">Edited</span>}
        </div>
        {!draft && (
          <div style={{ display: 'flex', gap: 6 }}>
            {s && <button className="c-btn c-btn-ghost" style={small} disabled={!!busy}
              onClick={() => setDraft({ text: s.summary_text, likes: (s.likes || []).join('\n'), dislikes: (s.dislikes || []).join('\n') })}>Edit</button>}
            {s && <button className="c-btn" style={small} disabled={!!busy}
              onClick={() => void call('hide', 'PUT', { status: hidden ? 'shown' : 'hidden' })}>{busy === 'hide' ? '…' : hidden ? 'Show' : 'Hide'}</button>}
            {info.eligible && <button className="c-btn" style={small} disabled={!!busy}
              onClick={() => {
                if (s?.status === 'edited' && !window.confirm('Regenerate replaces the edited text. Continue?')) return;
                void call('regen', 'POST');
              }}>{busy === 'regen' ? 'Generating…' : s ? 'Regenerate' : 'Generate'}</button>}
          </div>
        )}
      </div>

      {!s && !draft && <div style={{ fontSize: 13, marginTop: 8, color: 'var(--c-fg-soft)' }}>Not generated yet. The weekly job will add it, or press Generate.</div>}

      {s && !draft && (
        <>
          <p style={{ fontSize: 13.5, margin: '8px 0 0', lineHeight: 1.55 }}>{s.summary_text}</p>
          {(s.likes?.length > 0 || s.dislikes?.length > 0) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 10, fontSize: 13 }}>
              {s.likes?.length > 0 && <div><b>Guests mention</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{s.likes.map((x) => <li key={x}>{x}</li>)}</ul></div>}
              {s.dislikes?.length > 0 && <div><b>Common complaints</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{s.dislikes.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            </div>
          )}
          <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 10 }}>
            {s.status === 'edited' && s.edited_by
              ? `Edited by ${s.edited_by} · ${fmtDate(s.edited_at)} (the weekly job leaves edited text alone)`
              : `AI summary · generated ${fmtDate(s.generated_at)}`}
            {info.stale ? ' · reviews have changed since' : ''}
          </div>
        </>
      )}

      {s?.suggested_text && !draft && (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 8, border: '1px solid var(--c-line)', background: 'var(--c-bg-soft, rgba(155,123,51,0.06))' }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            {s.suggested_new_reviews
              ? `${s.suggested_new_reviews} new ${s.suggested_new_reviews === 1 ? 'review' : 'reviews'} since your ${hidden ? 'change' : 'edit'}`
              : 'The reviews have changed since your ' + (hidden ? 'change' : 'edit')} — suggested update ready
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginTop: 10, fontSize: 13 }}>
            {[{ label: hidden ? 'Current (hidden)' : 'Current (on the website)', text: s.summary_text, likes: s.likes, dislikes: s.dislikes },
              { label: `Suggested · ${s.suggested_review_count} reviews${s.suggested_at ? ` · ${fmtDate(s.suggested_at)}` : ''}`, text: s.suggested_text, likes: s.suggested_likes || [], dislikes: s.suggested_dislikes || [] }]
              .map((v) => (
                <div key={v.label}>
                  <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 700 }}>{v.label}</div>
                  <p style={{ margin: '4px 0 0', lineHeight: 1.5 }}>{v.text}</p>
                  {v.likes.length > 0 && <div style={{ marginTop: 6 }}><b>Guests mention:</b> {v.likes.join(' · ')}</div>}
                  {v.dislikes.length > 0 && <div style={{ marginTop: 2 }}><b>Complaints:</b> {v.dislikes.join(' · ')}</div>}
                </div>
              ))}
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            <button className="c-btn c-btn-primary" style={small} disabled={!!busy} onClick={() => void call('use', 'PUT', { action: 'use_suggestion' })}>{busy === 'use' ? '…' : 'Use suggestion'}</button>
            <button className="c-btn" style={small} disabled={!!busy} onClick={() => void call('keep', 'PUT', { action: 'keep_mine' })}>{busy === 'keep' ? '…' : 'Keep mine'}</button>
            <button className="c-btn c-btn-ghost" style={small} disabled={!!busy}
              onClick={() => setDraft({ text: s.suggested_text || '', likes: (s.suggested_likes || []).join('\n'), dislikes: (s.suggested_dislikes || []).join('\n'), fromSuggestion: true })}>Edit</button>
          </div>
        </div>
      )}

      {draft && (
        <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
          <div><label className="c-label">Summary</label>
            <textarea className="c-input" rows={4} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div><label className="c-label">Guests mention (one per line, up to 4)</label>
              <textarea className="c-input" rows={4} value={draft.likes} onChange={(e) => setDraft({ ...draft, likes: e.target.value })} /></div>
            <div><label className="c-label">Common complaints (one per line, up to 2)</label>
              <textarea className="c-input" rows={4} value={draft.dislikes} onChange={(e) => setDraft({ ...draft, dislikes: e.target.value })} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="c-btn c-btn-primary" disabled={busy === 'save' || !draft.text.trim()}
              onClick={() => void call('save', 'PUT', { summary_text: draft.text.trim(), likes: lines(draft.likes, 4), dislikes: lines(draft.dislikes, 2), from_suggestion: !!draft.fromSuggestion })}>
              {busy === 'save' ? 'Saving…' : 'Save'}</button>
            <button className="c-btn" onClick={() => setDraft(null)} disabled={busy === 'save'}>Cancel</button>
          </div>
        </div>
      )}
      {err && <div className="c-error" style={{ marginTop: 10 }}>{err}</div>}
    </div>
  );
}

// Hotels whose edited or hidden summary has a suggested update waiting.
function SummariesNeedingReview({ onOpen }: { onOpen: (id: number, name: string | null) => void }) {
  const [rows, setRows] = useState<SummaryListRow[] | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch('/api/admin/reviews/summaries?needs_review=1', { cache: 'no-store' });
        const d = await r.json();
        setRows(r.ok ? d.summaries || [] : []);
      } catch { setRows([]); }
    })();
  }, []);
  if (!rows) return null;
  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 700, marginBottom: 6 }}>
        Summaries needing review <span style={{ fontWeight: 600 }}>{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--c-fg-soft)' }}>None. Edited or hidden summaries show here when their reviews change.</div>
      ) : (
        <div className="c-card">
          {rows.map((r) => (
            <button key={r.hotel_id} onClick={() => onOpen(r.hotel_id, r.name)}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0, borderBottom: '1px solid var(--c-line)', background: 'none', cursor: 'pointer', color: 'var(--c-fg)' }}>
              <span style={{ fontWeight: 600 }}>{r.name || `Hotel #${r.hotel_id}`}</span>
              <span style={{ color: 'var(--c-fg-muted)', fontSize: 12 }}>
                {' '}· {[r.city, r.country].filter(Boolean).join(', ')} · {r.status === 'hidden' ? 'hidden' : `edited${r.edited_by ? ` by ${r.edited_by}` : ''}`}
                {r.suggested_new_reviews ? ` · ${r.suggested_new_reviews} new reviews` : ''}{r.suggested_at ? ` · ${fmtDate(r.suggested_at)}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
