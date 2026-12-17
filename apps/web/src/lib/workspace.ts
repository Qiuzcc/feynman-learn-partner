import { resolveServiceOrigin } from './service-origin.mjs'

export { resolveServiceOrigin }

export type Scope = Readonly<{
  origin: string
  userId: string
  epoch: number
  signal: AbortSignal
  onInvalid?: () => void
}>

export function workspaceFetch({ origin, userId, signal, onInvalid }: Scope, fetchImpl: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined
    const url = new URL(request?.url ?? String(input), origin)
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) {
      throw new TypeError('Unexpected workspace origin')
    }
    const headers = new Headers(init?.headers ?? request?.headers)
    headers.set('X-Expected-User-Id', userId)
    const caller = init?.signal ?? request?.signal
    const combined = caller ? AbortSignal.any([signal, caller]) : signal
    combined.throwIfAborted()
    const response = await fetchImpl(request ?? url.href, {
      ...init, headers, credentials: 'include', redirect: 'error', signal: combined,
    })
    if (onInvalid && (response.status === 401 || await isIdentityChanged(response)) && !combined.aborted) {
      onInvalid()
    }
    return response
  }
}

export async function isIdentityChanged(response: Response): Promise<boolean> {
  if (response.status !== 409) return false
  const payload = await response.clone().json().catch(() => null)
  return payload?.error === 'identity_changed'
}
