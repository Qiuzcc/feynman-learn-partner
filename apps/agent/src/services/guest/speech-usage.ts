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
  let until = 0
  // 单位按整秒预占，实际转发窗口不能越过这笔预占所属的上海自然日。
  const midnight = (day: string) =>
    Date.parse(day + 'T00:00:00+08:00') + 86_400_000
  async function start() {
    current = await usage.reserveSpeech(owner, randomUUID())
  }
  async function markSent(from = now()) {
    if (!current) throw Error('Missing reservation')
    if (from >= midnight(current.day)) {
      // 握手期间已经跨日，旧预占尚未使用。
      await close()
      await start()
    }
    await usage.markSent(current.callId, 'speech')
    const end = midnight(current.day)
    since = Math.max(from, end - 86_400_000)
    until = Math.min(end, since + current.units * 1000)
  }
  async function close() {
    const call = current
    current = undefined
    const seconds = until
      ? Math.max(0, Math.min(now(), until) - since) / 1000
      : 0
    until = 0
    if (call) await usage.settle(call.callId, seconds)
  }
  async function renew() {
    const boundary = until
    await close()
    try {
      await start()
      await markSent(boundary)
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
    remaining: () => Math.max(0, until - now()),
  }
}
