import { fileURLToPath } from 'node:url'

import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { resolveServiceOrigin } from './src/lib/workspace'

const desktop = process.env.DESKTOP_BUILD === '1'
const address = process.env.VITE_BACKEND_BASE_URL?.trim()
const origin =
  desktop || address ? resolveServiceOrigin(address, desktop, '') : ''

export default defineConfig({
  // 桌面用 app://mastra-shell/index.html 加载，只有相对路径能解析到 assets。
  base: desktop ? './' : '/',
  envDir: false,
  envPrefix: [],
  plugins: [tanstackRouter({ target: 'react' }), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // 端口与地址是跨端契约：pnpm dev:desktop 用 wait-on tcp:127.0.0.1:3000。
  // Vite 默认 host 'localhost' 在本机只绑 ::1，会让该 wait-on 永远等不到。
  server: { host: '127.0.0.1', port: 3000, strictPort: true },
  preview: { host: '127.0.0.1', port: 3000, strictPort: true },
  build: {
    // desktop/scripts/package-resources.mjs 只读 apps/web/out。
    outDir: 'out',
    emptyOutDir: true,
  },
  define: {
    'import.meta.env.VITE_BACKEND_BASE_URL': JSON.stringify(origin),
    'import.meta.env.VITE_DESKTOP_BUILD': JSON.stringify(desktop ? '1' : ''),
  },
})
