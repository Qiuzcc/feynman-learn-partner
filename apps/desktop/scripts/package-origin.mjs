import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'

export function resolvePackageOrigin(override, root) {
  if (override?.trim()) return resolveServiceOrigin(override, true, '')

  let domain
  try {
    const contents = readFileSync(join(root, '.env.production.local'), 'utf8')
    domain = parseEnv(contents).SELFHOST_DOMAIN?.trim()
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (!domain || /[/\\?#@\s]/.test(domain)) {
    throw new Error(
      '请在项目根目录 .env.production.local 中设置 SELFHOST_DOMAIN（仅填写域名），或在终端指定 VITE_BACKEND_BASE_URL',
    )
  }
  return resolveServiceOrigin(`https://${domain}`, true, '')
}
