/**
 * Turns the plain text Odoo gives us for an email into something readable:
 * web forms become label/value rows, forwarded headers one line, wrapped lines
 * whole paragraphs. Display only; nothing here changes what is stored.
 * Pure, so it can be tested.
 */
export type Block =
  | { type: 'p' | 'head' | 'pre' | 'from'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'fields'; rows: Array<[string, string]> };

const FOOTNOTE = /^\s*\[(\d+)\]\s+(?:https?:|mailto:|tel:|cid:|data:|www\.|\/)\S*.*$/gm;
const OUR_SIGNATURE = /(?:^|\n)[ \t]*(?:(?:best|kind|warm)\s+regards,?\s*\n+\s*)?\**\s*(?:first ?class travel team\**|signature-fc-logo)[\s\S]*$/i;
const FORWARD = /-{5,}\s*Forwarded message\s*-{5,}|-{3,}\s*Original Message\s*-{3,}/i;
const HEADER = /^\s*From:\s*([\s\S]*?)\s*(?:Date|Sent):\s*([\s\S]*?)\s*Subject:\s*([\s\S]*?)\s*To:\s*(?:[^\n<]{0,80})?<?\s*[^\s<>]+@[^\s<>]+\s*>?[ \t]*(?:\s*Cc:[^\n]*)?/i;
/** Airline booking lines: line breaks and spacing carry meaning. */
const PNR = /^\s*\d{1,2}\s+[A-Z0-9]{2}\s*\d{1,4}\s+[A-Z]\s+\d{1,2}[A-Z]{3}\b/m;
const BULLET = /^\s*(?:[-•–*]\s+|\d{1,2}[.)]\s+)(?=\S)/;

const unstar = (s: string) => s.replace(/^\*+\s*|\s*\*+$/g, '').trim();
const isStarred = (c: string) => /^\*{1,2}[^*\n]+\*{1,2}:?$/.test(c);
const EMPTY = /^(?:-|none|n\/a|null)?$/i;

export function tidy(raw: string): string {
  let t = raw.replace(/\r/g, '').replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');
  t = t.replace(/^\s*\{"[\s\S]*?\}\s*$/gm, '');
  const notes = new Set([...t.matchAll(FOOTNOTE)].map((m) => m[1]));
  t = t.replace(FOOTNOTE, '');
  if (notes.size) t = t.replace(/ ?\[(\d{1,3})\]/g, (m, n) => (notes.has(n) ? '' : m)).replace(/^\s*(?:Image)\s*$/gm, '');
  return t.replace(/[ \t]+$/gm, '').trim();
}

/** Joins lines an email program wrapped, and leaves lines the writer broke. */
function paragraphs(chunk: string): Block[] {
  if (PNR.test(chunk)) return [{ type: 'pre', text: chunk }];
  const out: Block[] = [];
  let para: string[] = [];
  let last = '';
  const flush = () => { if (para.length) out.push({ type: 'p', text: para.join('') }); para = []; };
  for (const line of chunk.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const wrapped = last.length >= 50 && !/[.!?:]$/.test(last);
    const prev = out[out.length - 1];
    if (BULLET.test(line)) {
      flush();
      const item = line.replace(/^\s*[-•–*]\s+/, '');
      const list = out[out.length - 1];
      if (list?.type === 'list') list.items.push(item); else out.push({ type: 'list', items: [item] });
    } else if (!para.length && prev?.type === 'list' && wrapped) {
      prev.items[prev.items.length - 1] += ` ${line}`;
    } else {
      if (/^\*\*[^*]+\*\*:?$/.test(line)) { flush(); out.push({ type: 'head', text: unstar(line) }); last = ''; continue; }
      para.push(para.length ? (wrapped ? ' ' : '\n') + line : line);
    }
    last = line;
  }
  flush();
  return out;
}

function form(chunks: string[]): Block[] | null {
  const pair = (c: string) => { const l = c.split('\n'); return l.length >= 2 && l[0].length <= 40 && !/[.!?,]$/.test(l[0]) && !BULLET.test(l[0]); };
  const starred = chunks.filter(isStarred).length;
  if (starred < 3 && chunks.filter(pair).length < 4) return null;
  const out: Block[] = [];
  const add = (label: string, value: string) => {
    const v = value.trim();
    if (EMPTY.test(v)) return;
    const end = out[out.length - 1];
    const row: [string, string] = [label.replace(/:$/, ''), v];
    if (v.length > 160 || /\n\s*\n/.test(v)) out.push({ type: 'head', text: row[0] }, ...v.split(/\n\s*\n/).flatMap(paragraphs));
    else if (end?.type === 'fields') end.rows.push(row);
    else out.push({ type: 'fields', rows: [row] });
  };
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (starred >= 3 && isStarred(c)) {
      const value: string[] = [];
      while (i + 1 < chunks.length && !isStarred(chunks[i + 1])) value.push(chunks[++i]);
      add(unstar(c), value.join('\n\n'));
    } else if (starred < 3 && pair(c)) {
      const [label, ...rest] = c.split('\n');
      add(unstar(label), rest.join('\n'));
    } else if (/^Received:/i.test(c)) continue;
    else if (!c.includes('\n') && c.length <= 60) {
      // A section title; two in a row means the first had nothing under it.
      if (out[out.length - 1]?.type === 'head') out.pop();
      out.push({ type: 'head', text: unstar(c) });
    } else out.push(...paragraphs(c));
  }
  if (out[out.length - 1]?.type === 'head') out.pop();
  return out;
}

const chunksOf = (t: string) => t.split(/\n[ \t]*\n+/).map((c) => c.replace(/^\n+|\s+$/g, '')).filter((c) => c.trim());

function body(t: string): Block[] {
  const chunks = chunksOf(t);
  return form(chunks) || chunks.flatMap(paragraphs);
}

export function format(raw: string): Block[] {
  const t = tidy(raw);
  const [first, ...rest] = t.split(FORWARD);
  const out: Block[] = rest.length || OUR_SIGNATURE.test(first) ? body(first.replace(OUR_SIGNATURE, '')) : body(first);
  for (const part of rest) {
    const h = HEADER.exec(part);
    const who = h?.[1].replace(/[<>*]/g, ' ').replace(/\s+/g, ' ').trim();
    out.push({ type: 'from', text: h ? `Forwarded from ${who}, ${h[2].replace(/\s+/g, ' ').trim()}` : 'Forwarded message' });
    out.push(...body(h ? part.slice(h[0].length) : part));
  }
  return out;
}

/** "**bold**" pieces of a line, for rendering. */
export const pieces = (s: string): Array<{ b: boolean; t: string }> =>
  s.split(/(\*\*[^*\n]+\*\*)/).filter(Boolean).map((p) => (/^\*\*[^*]+\*\*$/.test(p) ? { b: true, t: p.slice(2, -2) } : { b: false, t: p }));
