import '../../console/_console.css';

export const metadata = { title: 'Connect FirstClass Tools', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
export const dynamic = 'force-dynamic';

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
