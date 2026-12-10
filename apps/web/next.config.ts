import type { NextConfig } from 'next'

const desktop = process.env.DESKTOP_BUILD === '1'

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  ...(desktop
    ? {
        output: 'export' as const,
        trailingSlash: true,
        cacheComponents: false,
        partialPrefetching: false,
      }
    : {}),
}

export default nextConfig
