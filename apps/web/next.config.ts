import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@novagreen/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
