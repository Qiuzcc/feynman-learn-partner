import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { cloudOrigin, selfhostOrigin } from './package-origin.mjs'
import { readRum } from './rum-config.mjs'

function config(env, mode, source, address) {
  const declared = env.DEPLOYMENT_MODE?.trim()
  if (declared && declared !== mode)
    throw Error('DEPLOYMENT_MODE 与打包渠道冲突')
  const rum = readRum(env)
  if (rum.enabled && address.addressField !== 'VITE_BACKEND_BASE_URL')
    throw Error('启用桌面监控时请显式配置 VITE_BACKEND_BASE_URL')
  return { mode, source, ...address, rum }
}
export function readCloudConfig(env) {
  return config(env, 'cloud', 'Actions Variables', {
    origin: cloudOrigin(env.VITE_BACKEND_BASE_URL),
    addressField: 'VITE_BACKEND_BASE_URL',
  })
}
export function readSelfhostConfig(root) {
  const file = join(root, '.env.selfhost')
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile())
    throw Error('请运行 pnpm selfhost:init 或检查 .env.selfhost 文件')
  const text = readFileSync(file, 'utf8')
  const env = parseEnv(text)
  const markers = text
    .split(/\r?\n/)
    .filter(line => /^\s*(?:export\s+)?SELFHOST_MODE\s*[:=]/.test(line))
  if (
    markers.length !== 1 ||
    markers[0].trim() !== 'SELFHOST_MODE=1' ||
    env.SELFHOST_MODE !== '1' ||
    /^\s*(?:export\s+)?COMPOSE_PROJECT_NAME\s*[:=]/m.test(text)
  )
    throw Error(
      '.env.selfhost 须保留唯一的 SELFHOST_MODE=1，且不得设置 COMPOSE_PROJECT_NAME',
    )
  const address = selfhostOrigin(env)
  if (
    env.SELFHOST_DOMAIN?.trim() &&
    !env.VITE_BACKEND_BASE_URL?.trim() &&
    address.addressField !== 'SELFHOST_DOMAIN'
  )
    console.warn('未启用 compose.https.yaml，忽略 SELFHOST_DOMAIN')
  return config(env, 'selfhost', '.env.selfhost', address)
}
