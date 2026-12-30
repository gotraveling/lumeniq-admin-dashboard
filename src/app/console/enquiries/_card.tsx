'use client';

import { memo, useState } from 'react';
import { Check, Clock, Copy, Mail, Phone, Sparkles, Star } from 'lucide-react';
import { ago, day, due, type Enquiry, type Setup } from './_types';

export function Tags({ ids, setup }: { ids: number[]; setup: Setup }) {
  const list = ids.map((id) => ({ id, ...setup.tags[id] })).filter((t) => t.name);
  return list.length ? <span className="enq-tags">{list.map((t) => <span key={t.id} className={`enq-tag t${t.color}`}>{t.name}</span>)}</span> : null;
}

export const Stars = ({ n }: { n: number }) => (
  <span className="enq-stars" role="img" aria-label={`${n} of 3 stars`}>{[1, 2, 3].map((i) => <Star key={i} size={13} className={i <= n ? 'on' : ''} />)}</span>
);

export function CopyLine({ icon, text }: { icon: 'phone' | 'email'; text: string }) {
  const [done, setDone] = useState(false);
  const Icon = icon === 'phone' ? Phone : Mail;
  return (
    <button type="button" className="enq-copy" title={`Copy ${icon}`} aria-label={`Copy ${icon} ${text}`}
      onClick={(e) => { e.stopPropagation(); void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }); }}>
      <Icon size={12} /><span>{text}</span>{done ? <Check size={12} className="enq-okicon" /> : <Copy size={12} className="enq-copyicon" />}
    </button>
  );
}

const initials = (s: string) => s.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export const Card = memo(function Card({ e, on, setup, stage, draggable, reply, onOpen, onHover }: {
  e: Enquiry; on: boolean; setup: Setup; stage?: string; draggable?: boolean; reply?: boolean; onOpen: (id: number) => void; onHover: (id: number | null) => void;
}) {
  const people = [...new Set([e.consultant, ...e.buddyIds.map((b) => setup.consultants.find((p) => p.id === b)?.name)])].filter(Boolean) as string[];
  return (
    <div className={`enq-card k${e.color}${on ? ' is-on' : ''}`} data-id={e.id} draggable={draggable}
      onDragStart={(ev) => { ev.dataTransfer.setData('text/enquiry', String(e.id)); ev.dataTransfer.effectAllowed = 'move'; }}
      onPointerEnter={() => onHover(e.id)} onPointerLeave={() => onHover(null)}>
      <button type="button" className="enq-open" aria-current={on || undefined} onClick={() => onOpen(e.id)}>
        <b>{e.client || 'No client name'}</b>
        {e.title && <span className="enq-t" title={e.title}>{e.title}</span>}
        {e.note && <span className="enq-note" title={e.note}>{e.note}</span>}
        {e.appointment && <span className="enq-appt">Appointment{e.appointment !== 'Appointment' && `: ${e.appointment}`}</span>}
        {reply && <span className="enq-juno"><Sparkles size={12} /> Juno has a reply ready</span>}
      </button>
      {e.phone && <CopyLine icon="phone" text={e.phone} />}
      {e.email && <CopyLine icon="email" text={e.email} />}
      {(e.revenue > 0 || e.departs) && <span className="enq-meta">{e.revenue > 0 && <span>${e.revenue.toLocaleString('en-AU')}</span>}{e.departs && <span>Departs {day(e.departs)}</span>}</span>}
      {!!e.member.length && <span className="enq-tags">{e.member.map((m) => <span key={m} className="enq-tag t9">{m}</span>)}</span>}
      <Tags ids={e.tagIds} setup={setup} />
      <span className="enq-foot">
        <Stars n={e.stars} />
        {e.todo && <span className={`enq-todo is-${e.todo.state}`} title={[e.todo.summary, due(e.todo.due)].filter(Boolean).join(', ')}><Clock size={13} /> {due(e.todo.due)}</span>}
        {stage && <span>{stage}</span>}
        {e.archived && <span>Archived</span>}
        <time dateTime={e.cameIn} title={`Came in ${new Date(e.cameIn).toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}`}>{ago(e.cameIn)}</time>
        {people.length ? people.slice(0, 3).map((p) => <span key={p} className="enq-who" role="img" aria-label={p} title={p}>{initials(p)}</span>) : <span className="enq-none">Not assigned</span>}
      </span>
    </div>
  );
});
