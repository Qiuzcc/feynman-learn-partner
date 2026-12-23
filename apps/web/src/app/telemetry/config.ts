export interface PublicConfig {
  enabled: true
  deploymentMode: 'dev' | 'selfhost' | 'cloud'
  release: string
  endpoint: string
  sessionPercent: number
  tracePercent: number
}
const percent = (v: unknown): v is number =>
  typeof v === 'number' && v >= 0 && v <= 100
export function parseConfig(raw: unknown): PublicConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const {
    enabled,
    deploymentMode,
    release,
    endpoint,
    sessionPercent = 100,
    tracePercent = 10,
  } = raw as Partial<PublicConfig>
  if (
    enabled !== true ||
    !(
      deploymentMode === 'cloud' ||
      deploymentMode === 'dev' ||
      deploymentMode === 'selfhost'
    ) ||
    typeof release !== 'string' ||
    !/^(web|renderer|desktop)-[a-f0-9]{16}$/.test(release) ||
    !percent(sessionPercent) ||
    !sessionPercent ||
    !percent(tracePercent) ||
    typeof endpoint !== 'string' ||
    endpoint.length > 2048 ||
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+log\.aliyuncs\.com\/rum\/web\/v2\?workspace=[\w.-]+&service_id=[\w.@-]+$/.test(
      endpoint,
    )
  )
    return null
  return {
    enabled,
    deploymentMode,
    release,
    endpoint,
    sessionPercent,
    tracePercent,
  }
}
export function devConfig(
  env: Record<string, string | undefined>,
  release: string,
) {
  const number = (s?: string) =>
    s === undefined ? undefined : /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : NaN
  return (
    parseConfig({
      enabled:
        env.DEPLOYMENT_MODE === 'dev' &&
        env.TELEMETRY_ENABLED === 'true' &&
        env.RUM_WEB_ENABLED === 'true',
      deploymentMode: 'dev',
      endpoint: env.RUM_WEB_ENDPOINT,
      sessionPercent: number(env.RUM_SESSION_PERCENT),
      tracePercent: number(env.RUM_TRACE_PERCENT),
      release,
    }) ?? { enabled: false }
  )
}
