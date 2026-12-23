import type { ClientTelemetry, ClientStage } from '@/lib/telemetry'
export function createCapture(client: ClientTelemetry) {
  const seen = new WeakSet<object>()
  return (error: unknown, stage: ClientStage) => {
    try {
      if (typeof error === 'object' && error) {
        if (seen.has(error)) return
        seen.add(error)
      }
      const prefix = location.protocol + '//' + location.host + '/assets/'
      const frames =
        error instanceof Error
          ? error.stack
              ?.split('\n')
              .slice(1)
              .flatMap(line => {
                const token = line
                  .trim()
                  .split(/[ (]/)
                  .at(-1)
                  ?.replace(/\)$/, '')
                if (!token?.startsWith(prefix)) return []
                const file = token.slice(prefix.length)
                return /^[\w-]+-[\w-]{6,20}\.js:\d{1,8}:\d{1,8}$/.test(file)
                  ? ['assets/' + file]
                  : []
              })
              .slice(0, 5)
          : undefined
      client.reportError({
        code: stage === 'resource' ? 'resource_error' : 'client_error',
        stage,
        frames,
      })
    } catch {
      /* unknown exceptions must not affect the UI */
    }
  }
}
export function listen(
  capture: ReturnType<typeof createCapture>,
  signal: AbortSignal,
) {
  window.addEventListener(
    'error',
    event => {
      if (
        event.target instanceof HTMLScriptElement ||
        event.target instanceof HTMLLinkElement
      )
        capture(event, 'resource')
      else if (event.error) capture(event.error, 'script')
    },
    { capture: true, signal },
  )
  window.addEventListener(
    'unhandledrejection',
    event => capture(event.reason, 'promise'),
    { signal },
  )
}
