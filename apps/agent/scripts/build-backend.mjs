import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: ['src/backend/main.ts'],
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
  outfile: 'dist/backend.mjs',
})
