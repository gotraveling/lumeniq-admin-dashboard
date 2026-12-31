/** Reads and writes the parts of a Memory page ("## Title", then its text), so staff edit plain items. */
export type Page = { body: string; version: number; savedBy?: string | null; savedAt?: string };
export type Where = 'both' | 'chat' | 'email';
export type Rule = { text: string; where: Where };
export type Fact = { title: string; text: string };
export type Site = { name: string; useFor: string; link: string };

const WAITING = 'Waiting for approval';
export const PART: Record<Where, string> = { both: 'Rules', chat: 'In the chat', email: 'In enquiry emails' };
const WHERES: Where[] = ['both', 'chat', 'email'];
const BULLET = /^\s*[-*]\s+/;
const head = (title: string) => new RegExp(`^## ${title}[ \\t]*$`, 'im');
/** A line starting with ## would begin a new part. */
const plain = (v: string) => v.replace(/^#+[ \t]*/gm, '').trim();
const oneLine = (v: string) => plain(v).replace(/\s+/g, ' ');

function part(body: string, title: string) {
  const at = head(title).exec(body);
  if (!at) return null;
  const from = at.index + at[0].length;
  const next = body.slice(from).search(/^## /m);
  return { from, to: next < 0 ? body.length : from + next, text: body.slice(from, next < 0 ? undefined : from + next).trim() };
}
function withPart(body: string, title: string, text: string) {
  const p = part(body, title);
  if (p) {
    const rest = body.slice(p.to);
    return `${body.slice(0, p.from)}\n${text ? `${text}\n` : ''}${rest ? `\n${rest}` : ''}`;
  }
  if (!text) return body;
  const end = body.search(head(WAITING));
  const made = `## ${title}\n${text}\n`;
  return end < 0 ? `${body.trimEnd()}\n\n${made}` : `${body.slice(0, end).trimEnd()}\n\n${made}\n${body.slice(end)}`;
}
const lines = (body: string, title: string) => (part(body, title)?.text || '').split('\n');
const bullets = (body: string, title: string) => lines(body, title).filter((l) => BULLET.test(l)).map((l) => l.replace(BULLET, '').trim()).filter(Boolean);
const prose = (body: string, title: string) => lines(body, title).filter((l) => !BULLET.test(l)).join('\n').trim();
const both = (words: string, list: string[]) => [words, ...list.map((l) => `- ${l}`)].filter(Boolean).join('\n');

/** How it writes: the tone for everything, or the words for one job. */
export const toneIn = (body: string, where: Where) => (where === 'both' ? part(body, 'How to reply')?.text || '' : prose(body, PART[where]));
export const withTone = (body: string, where: Where, text: string) => (where === 'both' ? withPart(body, 'How to reply', plain(text)) : withPart(body, PART[where], both(plain(text), bullets(body, PART[where]))));

export const rulesIn = (body: string): Rule[] => WHERES.flatMap((where) => bullets(body, PART[where]).map((text) => ({ text, where })));
export const withRules = (body: string, rules: Rule[]) => WHERES.reduce((b, where) => withPart(b, PART[where], both(prose(b, PART[where]), rules.filter((r) => r.where === where && oneLine(r.text)).map((r) => oneLine(r.text)))), body);
/** Rules staff suggested. Not used until someone who may approve moves them up. */
export const waitingIn = (body: string) => bullets(body, WAITING);
export const withoutWaiting = (body: string, text: string) => withPart(body, WAITING, both(prose(body, WAITING), bullets(body, WAITING).filter((l) => l !== text)));

const split = (body: string) => {
  const end = body.search(head(WAITING));
  const [top, ...parts] = (end < 0 ? body : body.slice(0, end)).split(/^## /m);
  return { top: top.trimEnd(), parts, rest: end < 0 ? `## ${WAITING}` : body.slice(end).trimEnd() };
};
const joined = (body: string, title: string, parts: string[]) => { const { top, rest } = split(body); return `${[top || title, ...parts, rest].join('\n\n')}\n`; };
export const factsIn = (body: string): Fact[] => split(body).parts.map((p) => { const [title, ...text] = p.split('\n'); return { title: title.trim(), text: text.join('\n').trim() }; });
export const withFacts = (body: string, list: Fact[]) => joined(body, '# Noa knowledge', list.map((f) => `## ${oneLine(f.title)}\n${plain(f.text)}`));
export const sitesIn = (body: string): Site[] => split(body).parts.map((p) => {
  const [name, ...rest] = p.split('\n');
  const of = (k: string) => (rest.find((l) => l.toLowerCase().startsWith(`${k}:`)) || '').slice(k.length + 1).trim();
  return { name: name.trim(), useFor: of('use for'), link: of('link') };
});
export const withSites = (body: string, list: Site[]) => joined(body, '# Websites Noa may read', list.map((s) => `## ${oneLine(s.name)}\nUse for: ${oneLine(s.useFor)}\nLink: ${s.link.trim()}`));
