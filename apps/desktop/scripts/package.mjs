import { resolve } from 'node:path'

import { resolvePackageOrigin } from './package-origin.mjs'

process.env.VITE_BACKEND_BASE_URL = resolvePackageOrigin(
  process.env.VITE_BACKEND_BASE_URL,
  resolve(import.meta.dirname, '../../..'),
)

await import('./package-resources.mjs')
await import('./build-main.mjs')
