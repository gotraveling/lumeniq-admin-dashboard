import type { NextConfig } from "next";

// Hotel screens moved under /console/hotels/ (like /console/flights/). Staff
// have bookmarks and emails with the old links, so each old path forwards.
const MOVED_TO_HOTELS = [
  'search', 'season-calendar', 'offers', 'rules', 'price-compare', 'collections',
  'pages', 'interests', 'profiles', 'editorial', 'reviews', 'photos-to-improve',
  'room-mappings', 'card-checks', 'rate-checks', 'rate-sheet',
];

// `eslint` is a valid Next option but missing from this version's NextConfig
// type. Satisfies the annotation without discarding type-checking on the rest.
const nextConfig: NextConfig & { eslint?: { ignoreDuringBuilds?: boolean } } = {
  // Required for the Dockerfile's `.next/standalone` copy step. Produces a
  // self-contained server output suitable for Cloud Run.
  output: 'standalone',
  async redirects() {
    return [
      // The console's address is console.firstclass.com.au. Pages opened on the
      // old Cloud Run address forward there. /api is left alone on purpose:
      // other services call it on the old address.
      ...['/', '/console/:path*', '/admin/:path*', '/auth/:path*', '/assistant/:path*'].map((source) => ({
        source,
        has: [{ type: 'host' as const, value: 'hotel-admin-dashboard-.*\\.run\\.app' }],
        destination: `https://console.firstclass.com.au${source === '/' ? '/console' : source}`,
        permanent: false,
      })),
      ...MOVED_TO_HOTELS.flatMap((p) => [
        { source: `/console/${p}`, destination: `/console/hotels/${p}`, permanent: true },
        { source: `/console/${p}/:path*`, destination: `/console/hotels/${p}/:path*`, permanent: true },
      ]),
      // No Hotels landing page yet; the breadcrumb links here.
      { source: '/console/hotels', destination: '/console/hotels/search', permanent: false },
    ];
  },
  // Nobody may show the "Allow" page inside another site and trick a click.
  async headers() {
    return [{
      source: '/assistant/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ],
    }];
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
