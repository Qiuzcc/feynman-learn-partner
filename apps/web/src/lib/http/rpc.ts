import { hc } from 'hono/client'
import type { AppType, StreamAppType } from '@agent-rpc'
import type { Scope } from '../workspace'
import { workspaceFetch } from './workspace-fetch'
import { throwApiError } from './request'

export function publicClient(origin: string, fetchImpl: typeof fetch = fetch) {
  return hc<AppType>(origin, {
    fetch: fetchImpl,
    init: { credentials: 'include', redirect: 'error', cache: 'no-store' },
  })
}

export function workspaceClient(scope: Scope, fetchImpl?: typeof fetch) {
  return hc<AppType>(scope.origin, { fetch: workspaceFetch(scope, fetchImpl) })
}

export async function readJson<T>(
  response: { ok: true; json(): Promise<T> } | (Response & { ok: false }),
  signal?: AbortSignal,
): Promise<T> {
  if (!response.ok) return throwApiError(response, signal)
  try {
    const result = await response.json()
    signal?.throwIfAborted()
    return result
  } catch {
    signal?.throwIfAborted()
    throw new Error('Mastra returned an invalid response')
  }
}
export async function readEmpty(response: Response, signal?: AbortSignal) {
  if (!response.ok) return throwApiError(response, signal)
  signal?.throwIfAborted()
}
export const streamClient = (origin: string, protocols?: readonly string[]) =>
  hc<StreamAppType>(
    origin,
    protocols
      ? { webSocket: url => new WebSocket(url, [...protocols]) }
      : undefined,
  )
