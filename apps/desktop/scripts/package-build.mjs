import { buildMain } from './build-main.mjs'
import { buildResources } from './package-resources.mjs'
import { isLoopback } from './package-origin.mjs'

export async function buildPackage(config) {
  const { mode, source, addressField, origin, rum } = config
  console.log('[package]', mode, source, addressField, origin)
  if (isLoopback(new URL(origin).hostname))
    console.warn('[package] 回环地址仅适合客户端与服务同机使用')
  console.log(
    '[package] Desktop RUM',
    rum.enabled
      ? `开启，会话采样 ${rum.sessionPercent}%，追踪采样 ${rum.tracePercent}%`
      : '关闭，' + rum.reason,
  )
  buildResources(origin)
  await buildMain(config)
}
