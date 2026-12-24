import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'

const desktopRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = join(desktopRoot, '..', '..')
const resourcesDir = join(desktopRoot, 'resources')
const webOut = join(repoRoot, 'apps', 'web', 'out')

export function buildResources(origin) {
  const env = { VITE_BACKEND_BASE_URL: resolveServiceOrigin(origin, true, '') }
  for (const key of [
    'PATH',
    'HOME',
    'TMPDIR',
    'TMP',
    'TEMP',
    'SystemRoot',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'ComSpec',
    'PATHEXT',
  ]) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }

  rmSync(resourcesDir, { recursive: true, force: true })
  mkdirSync(resourcesDir, { recursive: true })

  console.log('[package] building web static export')
  execFileSync(process.execPath, ['scripts/build-desktop.mjs'], {
    cwd: join(repoRoot, 'apps', 'web'),
    env,
    stdio: 'inherit',
  })
  cpSync(webOut, join(resourcesDir, 'web'), {
    recursive: true,
    filter: path => !path.endsWith('.map'),
  })

  console.log('[package] resources ready')
}

if (import.meta.main) buildResources(process.env.VITE_BACKEND_BASE_URL)
