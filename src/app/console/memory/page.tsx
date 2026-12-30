import { redirect } from 'next/navigation';

/** Memory is edited on the Agents page now. Old links and bookmarks keep working. */
export default async function MemoryPage({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams;
  redirect(topic ? `/console/agents?topic=${encodeURIComponent(topic)}` : '/console/agents');
}
