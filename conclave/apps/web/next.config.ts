import type { NextConfig } from 'next';

const apiTarget = process.env.API_PROXY_TARGET
  || (process.env.NODE_ENV === 'production'
    ? 'https://conclave-api-preview-rf2i.onrender.com'
    : 'http://localhost:3001');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{
      source: '/api/v1/:path*',
      destination: `${apiTarget}/api/v1/:path*`,
    }];
  },
};

export default nextConfig;
