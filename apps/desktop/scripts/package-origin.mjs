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

export function cloudOrigin(value) {
  const origin = resolveServiceOrigin(value, true, '')
  const { hostname, protocol } = new URL(origin)
  if (
    protocol !== 'https:' ||
    /^(?:localhost\.?|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname)
  )
    throw Error('VITE_BACKEND_BASE_URL 必须为非回环 HTTPS 地址')
  return origin
}

export function selfhostOrigin(env) {
  const address = env.VITE_BACKEND_BASE_URL?.trim()
  if (address)
    return {
      origin: resolveServiceOrigin(address, true, ''),
      addressField: 'VITE_BACKEND_BASE_URL',
    }
  const https = env.COMPOSE_FILE?.split(/[:;]/).some(
    path => path.trim().split(/[\\/]/).pop() === 'compose.https.yaml',
  )
  if (!https)
    return { origin: 'http://127.0.0.1:8080', addressField: '默认回环地址' }
  const domain = env.SELFHOST_DOMAIN?.trim()
  if (
    !domain ||
    domain.length > 253 ||
    !domain
      .split('.')
      .every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  )
    throw Error('请在 SELFHOST_DOMAIN 填写有效域名')
  return {
    origin: resolveServiceOrigin('https://' + domain, true, ''),
    addressField: 'SELFHOST_DOMAIN',
  }
}
