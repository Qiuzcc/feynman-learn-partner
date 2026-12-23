import { resolve } from 'node:path'

import { resolvePackageOrigin } from './package-origin.mjs'

// A fallback domain is a business default, not an approved telemetry destination.
if (
  !process.env.VITE_BACKEND_BASE_URL?.trim() ||
  !['cloud', 'selfhost'].includes(process.env.DEPLOYMENT_MODE)
)
  process.env.TELEMETRY_ENABLED = 'false'
process.env.VITE_BACKEND_BASE_URL = resolvePackageOrigin(
  process.env.VITE_BACKEND_BASE_URL,
  resolve(import.meta.dirname, '../../..'),
)

await import('./package-resources.mjs')
await import('./build-main.mjs')
