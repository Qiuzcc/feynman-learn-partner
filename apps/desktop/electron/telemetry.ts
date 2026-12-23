import { APP_ENTRY_URL } from './app-protocol'
import {
  ipcProperties,
  projector,
  projectEvent,
} from '../../web/src/lib/rum-policy'
import type { PublicConfig } from '../../web/src/app/telemetry/config'
import type { IpcMain, IpcMainEvent } from 'electron'
export type DesktopConfig =
  ({ origin: string } & PublicConfig) | { enabled: false }
const off = { enabled: false } as const
export function trusted(url: string, dev = false) {
  const path = url.split('#')[0]
  return (
    path === APP_ENTRY_URL ||
    (dev &&
      (path === 'http://localhost:3000/' || path === 'http://127.0.0.1:3000/'))
  )
}
interface NativeSdk {
  init(options: object): Promise<unknown>
  destroy(): void
  sendException?(value: object): void
  sendEvent?(value: object): void
}
interface DesktopDeps {
  config: DesktopConfig
  origin: string
  partition: string
  allowed: boolean
  load(): NativeSdk
  notify(): void
  ipc?: IpcMain
  valid?: (ev: IpcMainEvent) => boolean
}
// The pinned SDK registers two permissive listeners synchronously, even with autoInject off.
// Retain only the native event channel, after frame verification and projection.
export function fence(
  ipc: IpcMain,
  valid: (e: IpcMainEvent) => boolean,
  origin: string,
) {
  const channel = 'arms:rum-bridge',
    custom = 'arms:rum-custom-report'
  const original = ipc.listeners(channel),
    methods = ipc.listeners(custom)
  if (original.length !== 1 || methods.length !== 1)
    throw Error('Unexpected RUM bridge')
  const native = original[0] as (
    event: IpcMainEvent,
    payload: string,
  ) => unknown
  ipc.removeListener(channel, native)
  ipc.removeListener(custom, methods[0] as () => void)
  function receive(event: IpcMainEvent, payload: unknown) {
    try {
      if (
        !valid(event) ||
        typeof payload !== 'string' ||
        payload.length > 65536
      )
        return
      const batch: unknown = JSON.parse(payload)
      if (!Array.isArray(batch) || batch.length > 64) return
      const clean = batch
        .map(item => {
          const safe = projectEvent(item, origin)
          return safe
            ? {
                ...safe,
                properties: {
                  ...('properties' in safe ? safe.properties : {}),
                  ...ipcProperties(item),
                },
              }
            : null
        })
        .filter(
          item =>
            item &&
            item.event_type !== 'application' &&
            (!('message' in item) || item.message !== 'main.client_error'),
        )
      if (clean.length)
        void Promise.resolve(native(event, JSON.stringify(clean))).catch(
          () => {},
        )
    } catch {
      /* bad frame or payload */
    }
  }
  ipc.on(channel, receive)
  return () => {
    ipc.removeListener(channel, receive)
  }
}
export function startDesktopTelemetry(deps: DesktopDeps) {
  const { config, ipc } = deps
  const token = new AbortController()
  let sdk: NativeSdk | undefined,
    ready = false,
    release = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  function disable() {
    if (token.signal.aborted) return
    token.abort()
    ready = false
    clearTimeout(timer)
    release()
    try {
      sdk?.destroy()
    } catch {
      /* optional */
    }
    deps.notify()
  }
  const controller = {
    read: (): DesktopConfig => (ready ? config : off),
    disable,
    dispose: disable,
  }
  if (!config.enabled || config.origin !== deps.origin || !deps.allowed)
    return controller
  const project = projector(config, config.origin, token.signal, 'electron')
  try {
    if (
      ipc &&
      (ipc.listenerCount('arms:rum-bridge') ||
        ipc.listenerCount('arms:rum-custom-report'))
    )
      return controller
    sdk = deps.load()
    const initializing = sdk.init({
      endpoint: config.endpoint,
      version: config.release,
      env: config.deploymentMode === 'dev' ? 'local' : 'prod',
      sessionConfig: { sampleRate: config.sessionPercent / 100 },
      partition: deps.partition,
      autoInject: false,
      remoteConfig: false,
      offlineQueue: { enable: false },
      selfMonitor: false,
      documentPolicy: 'manual',
      tracing: false,
      reportConfig: { maxRetryCount: 0, maxEventCount: 1 },
      collectors: {
        // Renderer owns initial and SPA views. The main SDK also emits a delayed initial PV by default.
        pv: false,
        application: false,
        crash: false,
        api: false,
        anr: false,
        memory: false,
        jsError: false,
        consoleError: false,
        rpc: false,
        profiling: false,
      },
      beforeReport(raw: unknown) {
        return ready ? project(raw) : null
      },
    })
    if (ipc)
      release = fence(ipc, e => ready && !!deps.valid?.(e), config.origin)
    timer = setTimeout(disable, 5000)
    void initializing
      .then(() => {
        clearTimeout(timer)
        if (token.signal.aborted) {
          sdk?.destroy()
          return
        }
        // Profiling has its own request channel, separate from beforeReport.
        for (const name of ['context', 'control', 'payload'])
          ipc?.removeHandler('arms:profiling-' + name + '-v1')
        ready = true
        const onError = () => {
          if (ready)
            try {
              sdk?.sendException?.({
                name: 'Error',
                type: 'error',
                message: 'main.client_error',
              })
            } catch {
              /* optional */
            }
        }
        process.on('uncaughtExceptionMonitor', onError)
        const detach = release
        release = () => {
          process.off('uncaughtExceptionMonitor', onError)
          detach()
        }
        sdk?.sendEvent?.({
          event_type: 'application',
          type: 'launch',
          timestamp: Date.now(),
        })
      })
      .catch(disable)
  } catch {
    disable()
  }
  return controller
}
