import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'

const desktopRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = join(desktopRoot, '..', '..')
const resourcesDir = join(desktopRoot, 'resources')
const webOut = join(repoRoot, 'apps', 'web', 'out')

resolveServiceOrigin(process.env.VITE_BACKEND_BASE_URL, true, '')

rmSync(resourcesDir, { recursive: true, force: true })
mkdirSync(resourcesDir, { recursive: true })

console.log('[package] building web static export')
execFileSync(process.execPath, ['scripts/build-desktop.mjs'], {
  cwd: join(repoRoot, 'apps', 'web'),
  stdio: 'inherit',
})
cpSync(webOut, join(resourcesDir, 'web'), {
  recursive: true,
  filter: path => !path.endsWith('.map'),
})

console.log('[package] resources ready')
