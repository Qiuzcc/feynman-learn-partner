import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync, globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { collect } from '../../scripts/private-maps.mjs'
import { devConfig } from './src/app/telemetry/config'
import { resolveServiceOrigin } from './src/lib/workspace'

const desktop = process.env.DESKTOP_BUILD === '1'
const address = process.env.VITE_BACKEND_BASE_URL?.trim()
const origin =
  desktop || address ? resolveServiceOrigin(address, desktop, '') : ''

function buildVersion() {
  const hash = createHash('sha256')
  for (const file of [
    '../../pnpm-lock.yaml',
    'package.json',
    'vite.config.ts',
    'index.html',
    ...globSync(['src/**/*.{ts,tsx,js,mjs,css}', 'public/**/*.*']).sort(),
  ]) {
    if (!file.split('/').some(p => p.startsWith('.env')))
      hash.update(file).update(readFileSync(file))
  }
  return (desktop ? 'renderer-' : 'web-') + hash.digest('hex').slice(0, 16)
}
const release = buildVersion()
export default defineConfig({
  // 桌面用 app://mastra-shell/index.html 加载，只有相对路径能解析到 assets。
  base: desktop ? './' : '/',
  envDir: false,
  envPrefix: [],
  plugins: [
    {
      name: 'rum-renderer',
      resolveId(id) {
        if (id !== 'virtual:rum-renderer') return
        if (!desktop) return '\0' + id
        return createRequire(
          new URL('../desktop/package.json', import.meta.url),
        )
          .resolve('@arms/rum-electron/browser')
          .replace(/\.js$/, '.mjs')
      },
      load(id) {
        if (id === '\0virtual:rum-renderer') return 'export class ArmsRum {}'
      },
    },
    !desktop && {
      name: 'dev-rum-config',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.method !== 'GET' || req.url !== '/rum-config.json')
            return next()
          res.setHeader('Cache-Control', 'no-store')
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(devConfig(process.env, release)))
        })
      },
    },
    {
      name: 'release',
      apply: 'build',
      async closeBundle() {
        await collect(desktop ? 'renderer' : 'web', release, 'out')
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build-id', source: release })
      },
    },
    tanstackRouter({ target: 'react' }),
    react(),
    tailwindcss(),
  ],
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
    sourcemap: 'hidden',
    outDir: 'out',
    emptyOutDir: true,
  },
  define: {
    'import.meta.env.VITE_CLIENT_RELEASE': JSON.stringify(release),
    'import.meta.env.VITE_BACKEND_BASE_URL': JSON.stringify(origin),
    'import.meta.env.VITE_DESKTOP_BUILD': JSON.stringify(desktop ? '1' : ''),
  },
})
