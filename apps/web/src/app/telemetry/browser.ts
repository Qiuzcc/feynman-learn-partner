import { guardFetch } from './fetch-guard'
export { guardFetch } from './fetch-guard'
import {
  allowRequest,
  exception,
  projector,
  type ViewVisit,
} from '@/lib/rum-policy'
import { MASTRA_URL } from '@/lib/config'
import type { PublicConfig } from './config'
import { trackViews, type ViewSource } from './views'
import type { ClientAdapter } from './runtime'
export function browserOptions(
  config: PublicConfig,
  signal: AbortSignal,
  visits: ViewVisit[] = [],
) {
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
    beforeReport: projector(config, MASTRA_URL, signal, 'browser', visits),
  }
}
export async function loadBrowser(
  config: PublicConfig,
  signal: AbortSignal,
  source: ViewSource,
): Promise<ClientAdapter> {
  const { ArmsRum, createCollectors } = await import('@arms/rum-browser')
  signal.throwIfAborted()
  const sdk = new ArmsRum()
  const local = new AbortController()
  const visits: ViewVisit[] = []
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
    await sdk.init(browserOptions(config, local.signal, visits))
    signal.throwIfAborted()
    trackViews(source, sdk, visits, local.signal)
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
      reportRecording(payload) {
        if (!local.signal.aborted) sdk.sendCustom(payload)
      },
      reportError(summary) {
        // Default aggregation merges failures by stack and loses the second request ID.
        if (!local.signal.aborted)
          sdk.sendEvent(
            {
              ...exception(summary),
              event_type: 'exception',
              times: 1,
              source: 'custom',
            } as Parameters<typeof sdk.sendEvent>[0],
            { single: true },
          )
      },
      stop,
    }
  } catch (error) {
    stop()
    throw error
  }
}
