import { createHash } from 'node:crypto'
import { readFileSync, globSync } from 'node:fs'
import { readDesktopConfig } from './rum-config.mjs'
import { collect } from '../../../scripts/private-maps.mjs'
import { writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
export async function buildMain(target) {
  const backendOrigin =
    target?.origin ??
    resolveServiceOrigin(process.env.VITE_BACKEND_BASE_URL, true, '')

  const hash = createHash('sha256')
  for (const path of [
    '../../pnpm-lock.yaml',
    'package.json',
    'scripts/build-main.mjs',
    'scripts/rum-config.mjs',
    '../web/src/lib/rum-policy.ts',
    ...globSync('electron/**/*.ts', { cwd: root }).sort(),
  ])
    hash.update(readFileSync(root + path))
  const release = 'desktop-' + hash.digest('hex').slice(0, 16)
  const config = !target
    ? readDesktopConfig(process.env, backendOrigin, release)
    : target.rum.enabled
      ? {
          ...target.rum,
          origin: backendOrigin,
          deploymentMode: target.mode,
          release,
        }
      : { enabled: false }
  const shared = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron', '@arms/rum-electron'],
    define: {
      __DIAGNOSTICS__: JSON.stringify(config),
      'process.env.VITE_BACKEND_BASE_URL': JSON.stringify(backendOrigin),
    },
    sourcemap: 'external',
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
  writeFileSync(root + 'dist/build-id', release)
  await collect('desktop', release, root + 'dist')
}
if (import.meta.main) await buildMain()
