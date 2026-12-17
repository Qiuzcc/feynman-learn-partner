import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: {
    'verify-restore': 'src/cli/verify-restore.ts',
    backend: 'src/main.ts',
    'first-user': 'src/cli/first-user.ts',
  },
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
