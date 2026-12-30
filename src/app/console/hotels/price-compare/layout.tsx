import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Hotel Price Comparison' };

export default function PriceCompareLayout({ children }: { children: React.ReactNode }) {
  return children;
}
