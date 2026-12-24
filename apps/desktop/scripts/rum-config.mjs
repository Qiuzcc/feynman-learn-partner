import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'
const off = { enabled: false }
export function readRum(env, strict = true) {
  const value = key => (strict ? env[key]?.trim() || undefined : env[key])
  const switches = ['TELEMETRY_ENABLED', 'RUM_ELECTRON_ENABLED']
  for (const key of switches) {
    const flag = value(key)
    if (flag !== undefined && !['true', 'false'].includes(flag))
      throw Error(key + ' 只能为 true 或 false')
  }
  const disabled = switches.find(key => value(key) !== 'true')
  if (disabled) return { enabled: false, reason: disabled + ' 未开启' }
  const endpoint = value('RUM_ELECTRON_ENDPOINT')
  if (
    !endpoint ||
    endpoint.length > 2048 ||
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+log\.aliyuncs\.com\/rum\/web\/v2\?workspace=[\w.-]+&service_id=[\w.@-]+$/.test(
      endpoint,
    )
  )
    throw Error('请检查 RUM_ELECTRON_ENDPOINT')
  function percent(key, fallback, allowZero) {
    const raw = value(key)
    if (raw === undefined) return fallback
    const n = Number(raw)
    if (!/^\d+(?:\.\d+)?$/.test(raw) || n > 100 || (!allowZero && n === 0))
      throw Error('请检查 ' + key)
    return n
  }
  return {
    enabled: true,
    endpoint,
    sessionPercent: percent('RUM_SESSION_PERCENT', 100, false),
    tracePercent: percent('RUM_TRACE_PERCENT', 10, true),
  }
}
export function readDesktopConfig(env, origin, release) {
  const deploymentMode = env.DEPLOYMENT_MODE
  try {
    const rum = readRum(env, false)
    if (
      !rum.enabled ||
      !['dev', 'selfhost', 'cloud'].includes(deploymentMode) ||
      resolveServiceOrigin(env.VITE_BACKEND_BASE_URL, true, '') !== origin ||
      !/^desktop-[a-f0-9]{16}$/.test(release)
    )
      return off
    return { ...rum, deploymentMode, release, origin }
  } catch {
    return off
  }
}
