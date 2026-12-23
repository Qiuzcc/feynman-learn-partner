import { channel } from 'node:diagnostics_channel'
import type { ClientRequest } from 'node:http'

export type ApmDebug = (message: string) => void
export const logApm: ApmDebug = message => {
  try {
    console.info('[APM]', message)
  } catch {
    // Diagnostics must never interrupt the SDK or application.
  }
}

// CMS 1.0.13 embeds credentials in the URL. Never log the path, host or error.
function uploadKind(request: ClientRequest) {
  if (request.method !== 'POST' || !request.host.endsWith('.log.aliyuncs.com'))
    return
  const path = request.path
  if (path.startsWith('/apm/trace/api/v1/arms/otel/')) return 'traces'
  if (
    path.startsWith('/apm/metric/collector/arms/ot/') ||
    path.startsWith('/apm/metric/arms/v1/metric_log/')
  )
    return 'metrics'
  if (path.startsWith('/apm/meta/api/v2/arms/metadata/')) return 'metadata'
  if (path.startsWith('/apm/meta/arms/v1/logs/')) return 'logs'
}

export function watchApmUploads(log: ApmDebug) {
  const start = channel('http.client.request.start')
  let active = true
  function observe(message: unknown) {
    try {
      const { request } = message as { request: ClientRequest }
      const kind = uploadKind(request)
      if (!kind) return
      log(`export ${kind} sending`)
      let responded = false
      request.once('response', response => {
        responded = true
        const status = response.statusCode
        if (active && Number.isInteger(status))
          log(`export ${kind} HTTP ${status}`)
      })
      request.once('close', () => {
        if (active && !responded) log(`export ${kind} network_error`)
      })
    } catch {
      // A diagnostics_channel subscriber must not throw into unrelated requests.
    }
  }
  start.subscribe(observe)
  return () => {
    active = false
    start.unsubscribe(observe)
  }
}
