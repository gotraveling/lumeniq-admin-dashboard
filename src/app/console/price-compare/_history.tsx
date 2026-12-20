'use client';

import { useEffect, useState } from 'react';
import { BASES, SOURCES, aud, dates, day, guests, includes, nightsText, quoted, when, who, type Entry, type Row, type Status } from '@/lib/priceCompare';

type Day = { day: string; status: Status; gapAud: number | null; oursAud: number | null; nights: number | null; theirsAud: number | null };
const RESULT: Record<Status, string> = { dearer: 'dearer', cheaper: 'cheaper', same: 'Same', not_comparable: 'Not comparable', check_again: 'Check again', no_entry: 'No price entered' };

/** Every price entered for a hotel, and what each day's record said. */
export default function History({ row, slug, competitor }: { row: Row; slug: string; competitor: string }) {
  const [data, setData] = useState<{ entries: Entry[]; days: Day[] } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const r = await fetch(`/api/admin/price-compare/history?${new URLSearchParams({ hotelId: String(row.hotelId), collection: slug, competitor })}`, { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok || !j.success) throw new Error(j.error);
        if (on) setData(j.data);
      } catch { if (on) setErr('Could not load the history. Try again.'); }
    })();
    return () => { on = false; };
  }, [row.hotelId, row.theirs?.id, slug, competitor]);

  if (err) return <div className="c-error">{err}</div>;
  if (!data) return <div className="c-loading">Loading…</div>;
  return (
    <div className="pc-history">
      <section>
        <h3 className="c-settings-title">{competitor} prices entered</h3>
        {!data.entries.length && <p className="c-field-help">None yet.</p>}
        <ul>
          {data.entries.map((e) => (
            <li key={e.id}>
              <strong>{[quoted(e.priceTotal, e.currency), e.memberPrice != null && `members ${quoted(e.memberPrice, e.currency)}`].filter(Boolean).join(', ')}</strong>
              <div>{[e.basis && BASES[e.basis], nightsText(e.nights), dates(e), guests(e), includes(e)].filter(Boolean).join(', ')}</div>
              <div className="c-field-help">{[`${who(e.enteredBy)}, ${when(e.enteredAt)}, ${SOURCES[e.source]}`, e.fxNote, e.note].filter(Boolean).join('. ')}</div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="c-settings-title">Day by day</h3>
        <ul>
          {data.days.map((d) => (
            <li key={d.day} className="pc-day">
              <span>{day(d.day)}</span>
              <span>{d.gapAud != null && d.status !== 'same' ? `${aud(Math.abs(d.gapAud))} ${RESULT[d.status]}` : RESULT[d.status]}</span>
              <span className="c-field-help">{d.oursAud != null ? `ours ${aud(d.oursAud)}${d.nights ? ` for ${nightsText(d.nights)}` : ''}` : 'no price of ours'}{d.theirsAud != null ? `, theirs ${aud(d.theirsAud)}` : ''}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
