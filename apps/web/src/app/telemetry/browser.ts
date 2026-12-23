import {
  allowRequest,
  exception,
  projector,
  routeTemplate,
} from '@/lib/rum-policy'
import { MASTRA_URL } from '@/lib/config'
import type { PublicConfig } from './config'
import type { ClientAdapter } from './runtime'
export function browserOptions(config: PublicConfig, signal: AbortSignal) {
  const match = (url: string) =>
    !signal.aborted && allowRequest(url, MASTRA_URL)
  return {
    endpoint: config.endpoint,
    version: config.release,
    env:
      config.deploymentMode === 'dev' ? ('local' as const) : ('prod' as const),
    spaMode: 'hash' as const,
    trackViewsManually: true,
    remoteConfig: false,
    selfMonitor: false,
    replay: false,
    reportConfig: { maxRetryCount: 0, flushTime: 800 },
    sessionConfig: {
      storage: 'memory' as const,
      sampling: config.sessionPercent,
    },
    collectors: {
      perf: true,
      webVitals: true,
      api: { enable: true, filters: [(url: string) => !match(url)] },
      click: false,
      staticResource: false,
      jsError: false,
      consoleError: false,
      profiling: false,
    },
    tracing: config.tracePercent
      ? {
          sample: config.tracePercent,
          enable: true,
          allowedUrls: [match],
          propagatorTypes: ['tracecontext' as const],
          tracestate: false,
          baggage: false,
        }
      : (false as const),
    beforeReport: projector(config, MASTRA_URL, signal),
  }
}
// The SDK appends same-origin matches. Keep everything except non-redirecting business requests outside its hook.
export function guardFetch(
  original: typeof fetch,
  sdk: typeof fetch,
  signal: AbortSignal,
  origin: string,
): typeof fetch {
  return (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof Request
          ? input.url
          : input.href
    if (
      !signal.aborted &&
      init?.redirect === 'error' &&
      allowRequest(url, origin) &&
      (url.startsWith(origin + '/') || location.origin === origin)
    )
      return sdk.call(window, input, init)
    return original.call(window, input, init)
  }
}
export async function loadBrowser(
  config: PublicConfig,
  signal: AbortSignal,
): Promise<ClientAdapter> {
  const { ArmsRum, createCollectors } = await import('@arms/rum-browser')
  signal.throwIfAborted()
  const sdk = new ArmsRum()
  const local = new AbortController()
  const view = () => sdk.startView(routeTemplate(location.hash))
  let restore = () => {}
  function stop() {
    if (local.signal.aborted) return
    local.abort()
    signal.removeEventListener('abort', stop)
    restore()
    sdk.setTrackingConsent('not-granted')
    for (const c of sdk.getCollectors()) c.destroy?.()
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    await sdk.init(browserOptions(config, local.signal))
    signal.throwIfAborted()
    view()
    window.addEventListener('hashchange', view, { signal: local.signal })
    const original = window.fetch
    sdk.useCollectors(
      ...createCollectors().filter(c =>
        ['perf-collector', 'web-vitals-collector', 'fetch-collector'].includes(
          c.name,
        ),
      ),
    )
    const wrapped = window.fetch
    if (original !== wrapped) {
      const gated = guardFetch(original, wrapped, local.signal, MASTRA_URL)
      window.fetch = gated
      restore = () => {
        if (window.fetch === gated) window.fetch = wrapped
      }
    }
    return {
      reportError(summary) {
        if (!local.signal.aborted) sdk.sendException(exception(summary))
      },
      stop,
    }
  } catch (error) {
    stop()
    throw error
  }
}
