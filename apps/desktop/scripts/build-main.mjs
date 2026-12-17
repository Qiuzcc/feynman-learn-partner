import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const backendOrigin = resolveServiceOrigin(
  process.env.VITE_BACKEND_BASE_URL,
  true,
  '',
)

const shared = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  define: {
    'process.env.VITE_BACKEND_BASE_URL': JSON.stringify(backendOrigin),
  },
  sourcemap: true,
  logLevel: 'info',
}

await build({
  ...shared,
  entryPoints: [`${root}electron/main.ts`],
  outfile: `${root}dist/main.cjs`,
})

await build({
  ...shared,
  entryPoints: [`${root}electron/preload.ts`],
  outfile: `${root}dist/preload.cjs`,
})
