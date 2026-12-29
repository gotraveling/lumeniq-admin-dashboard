'use client';

import { Fragment, memo } from 'react';
import { format, pieces } from '@/lib/enquiries/format';
import { when, type Message } from './_types';

const Text = ({ s }: { s: string }) => <>{pieces(s).map((p, i) => (p.b ? <strong key={i}>{p.t}</strong> : <Fragment key={i}>{p.t}</Fragment>))}</>;

export const MessageView = memo(function MessageView({ m }: { m: Message }) {
  const note = m.kind === 'internal note';
  const blocks = format(m.text);
  return (
    <div className={`enq-msg${note ? ' is-note' : ''}`}>
      <div className="enq-msghead"><b>{m.from.replace(/^"|"(?= <)|\s*<[^>]*>$/g, '') || 'Unknown'}</b><span>{note ? 'Note' : 'Email'} · {when(m.date)}</span></div>
      <div className="enq-msgtext">
        {blocks.map((b, i) => {
          if (b.type === 'head') return <h4 key={i}>{b.text}</h4>;
          if (b.type === 'from') return <p key={i} className="enq-fwd">{b.text}</p>;
          if (b.type === 'pre') return <pre key={i}>{b.text}</pre>;
          if (b.type === 'list') return <ul key={i}>{b.items.map((t, k) => <li key={k}><Text s={t} /></li>)}</ul>;
          if (b.type === 'fields') return <dl key={i}>{b.rows.map(([k, v], n) => <div key={n}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
          return <p key={i}><Text s={b.text} /></p>;
        })}
        {!blocks.length && !m.attachments.length && <p className="enq-quiet">Empty message</p>}
      </div>
      {!!m.attachments.length && <div className="enq-quiet">Attached in Odoo: {m.attachments.join(', ')}</div>}
    </div>
  );
});
