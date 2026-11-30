import type { NextConfig } from 'next';
import { resolveAppEnv } from './src/lib/appEnv';

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000',
    NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:5000',
    // production | staging | preview | development — see src/lib/appEnv.ts.
    NEXT_PUBLIC_APP_ENV: resolveAppEnv(process.env),
  },
};

export default nextConfig;
