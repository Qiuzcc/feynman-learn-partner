import { resolveServiceOrigin } from '../../web/src/lib/service-origin.mjs'
const off = { enabled: false }
export function readDesktopConfig(env, origin, release) {
  const amount = (s, fallback) =>
    s === undefined ? fallback : /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : NaN
  const deploymentMode = env.DEPLOYMENT_MODE,
    endpoint = env.RUM_ELECTRON_ENDPOINT
  const sessionPercent = amount(env.RUM_SESSION_PERCENT, 100),
    tracePercent = amount(env.RUM_TRACE_PERCENT, 10)
  try {
    if (
      env.TELEMETRY_ENABLED !== 'true' ||
      env.RUM_ELECTRON_ENABLED !== 'true' ||
      !['dev', 'selfhost', 'cloud'].includes(deploymentMode) ||
      resolveServiceOrigin(env.VITE_BACKEND_BASE_URL, true, '') !== origin ||
      !/^desktop-[a-f0-9]{16}$/.test(release) ||
      !(
        sessionPercent > 0 &&
        sessionPercent <= 100 &&
        tracePercent >= 0 &&
        tracePercent <= 100
      ) ||
      !endpoint ||
      endpoint.length > 2048 ||
      !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+log\.aliyuncs\.com\/rum\/web\/v2\?workspace=[\w.-]+&service_id=[\w.@-]+$/.test(
        endpoint,
      )
    )
      return off
    return {
      enabled: true,
      deploymentMode,
      endpoint,
      release,
      origin,
      sessionPercent,
      tracePercent,
    }
  } catch {
    return off
  }
}
