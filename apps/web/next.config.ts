import type { NextConfig } from 'next'

const desktop = process.env.DESKTOP_BUILD === '1'

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    // 构建期开关：桌面构建由 next.config 注入，供客户端分支红绿灯安全区。
    NEXT_PUBLIC_DESKTOP_BUILD: desktop ? '1' : '',
  },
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
