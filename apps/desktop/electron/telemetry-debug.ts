import { channel } from 'node:diagnostics_channel'

export function logRum(message: string) {
  try {
    console.info('[RUM]', message)
  } catch {
    // A closed terminal must not break reporting.
  }
}

// rum-electron uses Node fetch in the main process. Match the entire endpoint
// privately, including the query, without reading request or response bodies.
export function watchRumUploads(endpoint: string, signal: AbortSignal) {
  const pending = new WeakSet<object>()
  const url = new URL(endpoint)
  const path = url.pathname + url.search
  const create = channel('undici:request:create')
  const headers = channel('undici:request:headers')
  const error = channel('undici:request:error')
  // Subscriber exceptions become uncaught exceptions in Node.
  function safe(handle: (message: unknown) => void) {
    return (message: unknown) => {
      try {
        handle(message)
      } catch {
        /* ignore incompatible diagnostic payloads */
      }
    }
  }
  const start = safe(message => {
    const { request } = message as {
      request: { origin: string; path: string; method: string }
    }
    if (
      request.method !== 'POST' ||
      request.origin !== url.origin ||
      request.path !== path
    )
      return
    pending.add(request)
    logRum('upload sending')
  })
  const response = safe(message => {
    const { request, response } = message as {
      request: object
      response: { statusCode: number }
    }
    if (pending.delete(request) && Number.isInteger(response.statusCode))
      logRum(`upload HTTP ${response.statusCode}`)
  })
  const failed = safe(message => {
    const { request } = message as { request: object }
    if (pending.delete(request)) logRum('upload network_error')
  })
  create.subscribe(start)
  headers.subscribe(response)
  error.subscribe(failed)
  signal.addEventListener(
    'abort',
    () => {
      create.unsubscribe(start)
      headers.unsubscribe(response)
      error.unsubscribe(failed)
    },
    { once: true },
  )
}
