import { randomUUID } from 'node:crypto'
import type { Owner } from '../../auth/identity'
import type { Usage, Reservation } from './usage'
import { PublicServiceError } from './errors'

export function publicFetch(
  owner: Owner,
  service: 'model' | 'search',
  usage: Usage,
  transport: typeof fetch,
  first?: Reservation | Reservation[],
): typeof fetch {
  const pending = Array.isArray(first) ? first : first ? [first] : []
  return async (input, init) => {
    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : undefined)
    signal?.throwIfAborted()
    const call =
      pending.shift() ?? (await usage.reserve(owner, service, 1, randomUUID()))
    if (call.userId !== owner.userId || call.service !== service)
      throw new PublicServiceError(service)
    let sent = false
    try {
      signal?.throwIfAborted()
      await usage.markSent(call.callId, service)
      sent = true
      const response = await transport(input, { ...init, redirect: 'error' })
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel()
        throw new PublicServiceError(service)
      }
      return response
    } finally {
      await usage.settle(call.callId, sent ? 1 : 0)
    }
  }
}
