import { clientRelease, MASTRA_URL } from '@/lib/config'
import {
  projector,
  allowRequest,
  type ViewVisit,
  exception,
} from '@/lib/rum-policy'
import { parseConfig, type PublicConfig } from './config'
import { trackViews, type ViewSource } from './views'
import type { ClientAdapter } from './runtime'
import { guardFetch } from './fetch-guard'
const off = { enabled: false } as const
export async function readDesktop(
  signal: AbortSignal,
  disable: () => void,
  bridge = window.diagnostics,
) {
  if (signal.aborted || !bridge) return off
  const unsubscribe = bridge.onDisabled(disable)
  signal.addEventListener('abort', () => unsubscribe(), { once: true })
  const config = await bridge.read()
  if (
    signal.aborted ||
    !config ||
    typeof config !== 'object' ||
    !('origin' in config) ||
    config.origin !== MASTRA_URL
  )
    return off
  const parsed = parseConfig(config)
  return parsed?.release.startsWith('desktop-') ? parsed : off
}
export function electronOptions(
  config: PublicConfig,
  signal: AbortSignal,
  visits: ViewVisit[] = [],
) {
  const project = projector(config, MASTRA_URL, signal, 'renderer', visits)
  const epoch = crypto.randomUUID()
  const match = (url: string) =>
    !signal.aborted && allowRequest(url, MASTRA_URL)
  return {
    endpoint: config.endpoint,
    env: config.deploymentMode === 'dev' ? 'local' : 'prod',
    version: clientRelease,
    spaMode: 'hash',
    trackViewsManually: true,
    remoteConfig: false,
    selfMonitor: false,
    replay: false,
    offlineQueue: { enable: false },
    sessionConfig: { sampleRate: config.sessionPercent / 100 },
    tracing: config.tracePercent
      ? {
          enable: true,
          sample: config.tracePercent,
          allowedUrls: [match],
          tracestate: false,
          baggage: false,
          propagatorTypes: ['tracecontext'],
        }
      : false,
    collectors: {
      api: {
        enable: true,
        xhr: false,
        fetch: true,
        filters: [(url: string) => !match(url)],
      },
      perf: true,
      webVitals: true,
      jsError: false,
      consoleError: false,
      crash: false,
      click: false,
      staticResource: false,
      memory: false,
      rpc: false,
      profiling: false,
      longTask: false,
    },
    beforeReport(raw: unknown) {
      const clean = project(raw)
      if (!clean) return null
      return {
        ...clean,
        events: clean.events.map(e => ({
          ...e,
          properties: {
            ...(e && 'properties' in e ? e.properties : {}),
            epoch,
            release: clientRelease,
            route: (e.view ?? clean.view).name,
            viewId: (e.view ?? clean.view).id,
          },
        })),
      }
    },
  }
}
export async function loadElectron(
  config: PublicConfig,
  signal: AbortSignal,
  source: ViewSource,
): Promise<ClientAdapter> {
  signal.throwIfAborted()
  if (!window.ArmsEventBridge?.send) throw Error('Missing native bridge')
  const { ArmsRum } = await import('virtual:rum-renderer')
  signal.throwIfAborted()
  const sdk = new ArmsRum(),
    local = new AbortController()
  const original = window.fetch
  const visits: ViewVisit[] = []
  let restore = () => {}
  function stop() {
    if (local.signal.aborted) return
    local.abort()
    signal.removeEventListener('abort', stop)
    restore()
    try {
      for (const c of sdk.getCollectors()) c.destroy?.()
    } finally {
      sdk.destroy()
    }
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    sdk.init(electronOptions(config, local.signal, visits))
    const wrapped = window.fetch
    if (original !== wrapped) {
      const gated = guardFetch(original, wrapped, local.signal, MASTRA_URL)
      window.fetch = gated
      restore = () => {
        if (window.fetch === gated) window.fetch = wrapped
      }
    }
    trackViews(source, sdk, visits, local.signal)
    return {
      stop,
      reportRecording(payload) {
        if (!local.signal.aborted) sdk.sendCustom(payload)
      },
      reportError(summary) {
        if (!local.signal.aborted) sdk.sendException(exception(summary))
      },
    }
  } catch (e) {
    stop()
    throw e
  }
}
