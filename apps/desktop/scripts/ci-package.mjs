import { appendFileSync, readFileSync } from 'node:fs'
import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'

export function installerName(env, version, platform, arch) {
  resolveServiceOrigin(env.VITE_BACKEND_BASE_URL, true, '')
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw Error('Desktop version must use X.Y.Z')
  if (
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' &&
    (env.GITHUB_EVENT_NAME !== 'push' ||
      env.GITHUB_REF !== 'refs/tags/desktop-v' + version)
  )
    throw Error('Expected tag desktop-v' + version)
  const suffix = {
    'darwin-arm64': 'mac-arm64.dmg',
    'darwin-x64': 'mac-x64.dmg',
    'win32-x64': 'win-x64.exe',
  }[platform + '-' + arch]
  if (!suffix) throw Error('Unsupported Desktop runner')
  return 'Feynman-' + version + '-' + suffix
}

if (import.meta.main) {
  const { version } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  )
  const name = installerName(
    process.env,
    version,
    process.platform,
    process.arch,
  )
  appendFileSync(process.env.GITHUB_OUTPUT, 'name=' + name + '\n')
}
