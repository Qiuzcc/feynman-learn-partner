import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

import { collect } from '../../../scripts/private-maps.mjs'
import { createHash } from 'node:crypto'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
await build({
  sourcemap: 'external',
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: {
    'verify-restore': 'src/cli/verify-restore.ts',
    bootstrap: 'src/bootstrap.ts',
    apm: 'src/observability/arms.ts',
    backend: 'src/main.ts',
  },
  plugins: [
    {
      name: 'isolated-backend',
      setup(builder) {
        // Keep optional SDK imports inside bootService's try/catch, even in the bundled CLI.
        builder.onResolve({ filter: /^\.\/arms$/ }, args =>
          args.importer.endsWith('/src/observability/bootstrap.ts')
            ? { path: './apm.mjs', external: true }
            : undefined,
        )
        builder.onResolve({ filter: /^\.\/main$/ }, args =>
          args.importer.endsWith('/src/bootstrap.ts')
            ? { path: './backend.mjs', external: true }
            : undefined,
        )
      },
    },
  ],
  platform: 'node',
  target: 'node22',
  format: 'esm',
  bundle: true,
  packages: 'external',
  alias: {
    '@feynman-learn-partner/contracts': fileURLToPath(
      new URL('../../../packages/contracts/src/index.ts', import.meta.url),
    ),
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
})
const hash = createHash('sha256')
for (const file of [
  'dist/bootstrap.mjs',
  'dist/apm.mjs',
  'dist/backend.mjs',
  '../../pnpm-lock.yaml',
  ...globSync('drizzle/**/*.sql').sort(),
])
  hash.update(readFileSync(file))
const release = hash.digest('hex')
writeFileSync('dist/build-id', release)
await collect('agent', release, 'dist')
