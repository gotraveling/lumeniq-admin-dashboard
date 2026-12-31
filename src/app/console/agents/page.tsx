'use client';

/**
 * /console/agents: Noa, the one agent staff teach. System prompts and the rules
 * other tools read are behind Advanced. Everything is kept in FirstClass Memory,
 * so every save is a version and only Tina or Murali can change what is in use.
 * ?topic=<page> opens one page (the room matching screen links here).
 */
import { useEffect, useState } from 'react';
import { Noa } from './Noa';
import { Advanced } from './Advanced';
import './agents.css';

const NOA = ['noa-customers', 'noa-customers-knowledge', 'noa-sources', 'enquiries', 'enquiries-knowledge'];
type View = { advanced: boolean; topic?: string };

export default function AgentsPage() {
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    const read = () => {
      const q = new URLSearchParams(window.location.search);
      const topic = q.get('topic') || ({ juno: 'juno-prompt', sky: 'sky', shared: 'shared-knowledge', 'price-checks': 'noa' } as Record<string, string>)[q.get('agent') || ''];
      setView({ advanced: q.has('advanced') || (!!topic && !NOA.includes(topic)), topic });
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const go = (advanced: boolean) => { window.history.pushState(null, '', `${window.location.pathname}${advanced ? '?advanced' : ''}`); setView({ advanced }); };
  if (!view) return null;
  return view.advanced ? <Advanced first={view.topic} onBack={() => go(false)} /> : <Noa onAdvanced={() => go(true)} />;
}
