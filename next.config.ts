import type { NextConfig } from 'next';

/** For everything that is not a page; pages get their full policy, with a nonce, from src/proxy.ts. */
const COMMON_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Self-contained server bundle for Docker and VPS deployments.
  output: process.env.BUILD_STANDALONE === 'true' ? 'standalone' : undefined,
  serverExternalPackages: ['@anthropic-ai/sdk', '@google/genai'],
  // Phones on the local network open the dev server by IP; list them in DEV_ORIGINS.
  allowedDevOrigins: process.env.DEV_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean),
  async headers() {
    return [
      { source: '/:path*', headers: COMMON_HEADERS },
      {
        // Browsers ignore this one on http, so it does no harm on a local network.
        source: '/:path*',
        headers: [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }],
        has: [{ type: 'header', key: 'x-forwarded-proto', value: 'https' }],
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" }],
      },
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
    ];
  },
};

export default nextConfig;
