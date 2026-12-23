import type { ClientTelemetry } from '@/lib/telemetry'
import { parseConfig, type PublicConfig } from './config'
export interface ClientAdapter extends ClientTelemetry {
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
  const listeners = new Set<() => void>()
  let disposed = false,
    config: PublicConfig | null = null,
    allowed = false
  let adapter: ClientAdapter | undefined,
    generation: AbortController | undefined
  let scope: AbortSignal | undefined, binding: symbol | undefined
  let starting: Promise<void> | undefined, loading: Promise<void> | undefined
  const read = new AbortController()
  const notify = () => listeners.forEach(safely)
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
    if (!config || !allowed || disposed || scope?.aborted) return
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
      if (deps.desktop) allowed = !!config
      notify()
    } catch {
      return
    } finally {
      clearTimeout(timer)
    }
    await activate()
  }
  const client: ClientTelemetry = {
    reportError(summary) {
      if (allowed && !scope?.aborted && !disposed)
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
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    available: () => !!config && !disposed && !deps.desktop,
    allowed: () => allowed && !disposed,
    setAllowed(value: boolean) {
      if (disposed || value === allowed) return
      allowed = value
      if (value) void activate()
      else stop()
      notify()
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
      notify()
      listeners.clear()
    },
  }
}
export type ClientRuntime = ReturnType<typeof createRuntime>
