import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

const shared = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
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
