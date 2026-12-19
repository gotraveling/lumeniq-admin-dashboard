import type { NextConfig } from "next";

// `eslint` is a valid Next option but missing from this version's NextConfig
// type. Satisfies the annotation without discarding type-checking on the rest.
const nextConfig: NextConfig & { eslint?: { ignoreDuringBuilds?: boolean } } = {
  // Required for the Dockerfile's `.next/standalone` copy step. Produces a
  // self-contained server output suitable for Cloud Run.
  output: 'standalone',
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
