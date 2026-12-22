import { randomUUID } from 'node:crypto'
import type { Owner } from '../../auth/identity'
import type { Usage, Reservation } from './usage'
import { publicError } from './errors'
export function createSpeechUsage(
  owner: Owner,
  usage: Usage,
  now: () => number,
) {
  let current: Reservation | undefined
  let exhaustedScope: 'global' | 'user' | undefined
  let since = 0
  async function start() {
    current = await usage.reserveSpeech(owner, randomUUID())
  }
  async function markSent() {
    if (!current) throw Error('Missing reservation')
    await usage.markSent(current.callId, 'speech')
    since = now()
  }
  async function close() {
    const call = current
    current = undefined
    if (call) await usage.settle(call.callId, (now() - since) / 1000)
  }
  async function renew() {
    await close()
    try {
      await start()
      await markSent()
      return true
    } catch (error) {
      const issue = publicError(error)
      if (issue?.code === 'public_quota_exhausted') {
        exhaustedScope = issue.scope
        return false
      }
      throw error
    }
  }
  return {
    start,
    markSent,
    renew,
    close,
    exhaustedScope: () => exhaustedScope,
    remaining: () =>
      current ? Math.max(0, since + current.units * 1000 - now()) : 0,
  }
}
