import { redirect } from 'next/navigation';

/** No list page of its own: the supplier page lists its properties. */
export default async function Properties({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/console/suppliers/${encodeURIComponent(id)}`);
}
