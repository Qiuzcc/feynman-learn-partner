import {
  MicrophoneStatusSchema,
  type ClientSpeechSummary,
} from '@feynman-learn-partner/contracts'
import { requestId } from '@/lib/request-id'
import type { DisplayState, ClientTelemetry } from '@/lib/telemetry'
import { parseConfig, type PublicConfig } from './config'
export interface ClientAdapter extends ClientTelemetry {
  reportRecording?(value: {
    name: 'retelling.recording'
    type: 'retelling'
    value: number
    properties: ClientSpeechSummary & {
      display: DisplayState
      operation_id?: string
      samplePercent: number
    }
  }): void
  stop(): void
}
interface RuntimeDeps {
  desktop: boolean
  readWeb?: (signal: AbortSignal) => Promise<unknown>
  readDesktop?: (signal: AbortSignal) => Promise<unknown>
  load: (config: PublicConfig, signal: AbortSignal) => Promise<ClientAdapter>
}
async function readWeb(signal: AbortSignal) {
  const response = await fetch('/rum-config.json', {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  if (
    !response.ok ||
    response.redirected ||
    response.headers.get('content-type')?.split(';')[0] !== 'application/json'
  )
    return null
  const config = parseConfig(await response.json())
  return config?.release === import.meta.env.VITE_CLIENT_RELEASE ? config : null
}
function safely(fn: () => void) {
  try {
    fn()
  } catch {
    /* optional instrumentation */
  }
}
export function createRuntime(deps: RuntimeDeps) {
  let disposed = false,
    config: PublicConfig | null = null
  let adapter: ClientAdapter | undefined,
    generation: AbortController | undefined
  let scope: AbortSignal | undefined, binding: symbol | undefined
  let starting: Promise<void> | undefined, loading: Promise<void> | undefined
  const read = new AbortController()
  function stop() {
    const active = adapter,
      previous = generation
    adapter = undefined
    generation = undefined
    loading = undefined
    previous?.abort()
    if (active) safely(() => active.stop())
  }
  function activate() {
    if (!config || disposed || scope?.aborted) return
    if (loading) return loading
    const token = (generation = new AbortController()),
      target = config
    loading = Promise.resolve()
      .then(async () => {
        if (token.signal.aborted) return
        const next = await deps.load(target, token.signal)
        if (token.signal.aborted) next.stop()
        else adapter = next
      })
      .catch(() => {
        if (!token.signal.aborted) {
          stop()
          console.warn('诊断采集不可用')
        }
      })
    return loading
  }
  async function initialize() {
    const timer = setTimeout(() => read.abort(), 1500)
    try {
      const reader = deps.desktop ? deps.readDesktop : (deps.readWeb ?? readWeb)
      if (!reader) return
      const raw = await Promise.race([
        reader(read.signal),
        new Promise<null>(resolve =>
          read.signal.addEventListener('abort', () => resolve(null), {
            once: true,
          }),
        ),
      ])
      if (disposed || read.signal.aborted) return
      config = parseConfig(raw)
    } catch {
      return
    } finally {
      clearTimeout(timer)
    }
    await activate()
  }
  const client: ClientTelemetry = {
    beginRecording(signal) {
      const target = adapter,
        token = generation,
        samplePercent = config?.tracePercent
      if (
        !target?.reportRecording ||
        !token ||
        !samplePercent ||
        signal !== scope ||
        signal.aborted ||
        Math.random() * 100 >= samplePercent
      )
        return
      let operationId: string | undefined,
        finished = false
      const active = () =>
        !finished &&
        !disposed &&
        !signal.aborted &&
        !token.signal.aborted &&
        scope === signal &&
        adapter === target
      return {
        active,
        bind(id) {
          if (active()) operationId ??= requestId(id)
        },
        async permission() {
          if (!active()) return 'unknown'
          try {
            if (deps.desktop)
              return (
                MicrophoneStatusSchema.safeParse(
                  await window.diagnostics?.microphoneStatus?.(),
                ).data ?? 'unknown'
              )
            const { state } = await navigator.permissions.query({
              name: 'microphone' as PermissionName,
            })
            return state === 'prompt' ? 'not-determined' : state
          } catch {
            return 'unknown'
          }
        },
        finish(value, display) {
          if (!active()) return
          finished = true
          safely(() =>
            target.reportRecording?.({
              name: 'retelling.recording',
              type: 'retelling',
              value: 1,
              properties: {
                ...value,
                display,
                samplePercent,
                ...(operationId && { operation_id: operationId }),
              },
            }),
          )
        },
      }
    },
    reportError(summary) {
      if (!scope?.aborted && !disposed)
        safely(() => adapter?.reportError(summary))
    },
  }
  function onAbort() {
    stop()
  }
  function releaseScope() {
    scope?.removeEventListener('abort', onAbort)
  }
  return {
    client,
    start() {
      return disposed ? Promise.resolve() : (starting ??= initialize())
    },
    bindScope(signal: AbortSignal) {
      if (disposed) return () => {}
      if (scope !== signal) {
        if (scope) stop()
        releaseScope()
        scope = signal
        if (signal.aborted) stop()
        else {
          signal.addEventListener('abort', onAbort, { once: true })
          void activate()
        }
      }
      const id = (binding = Symbol())
      return () => {
        if (binding === id) binding = undefined
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      read.abort()
      stop()
      releaseScope()
    },
  }
}
export type ClientRuntime = ReturnType<typeof createRuntime>
