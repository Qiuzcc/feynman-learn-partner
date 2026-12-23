import { it, expect } from 'vitest'
import { createTelemetry } from './telemetry'
import type { Signal } from './operation'
import { observeChat } from './chat-operation'
it('settles once, including cancellation, quota priority and optional search', () => {
  const signals: Signal[] = []
  const begin = () =>
    observeChat(
      createTelemetry(s => signals.push(s)).beginOperation('chat.stream', {}),
    )
  const a = begin()
  a.note({ outcome: 'failed', code: 'stream' })
  a.note({ outcome: 'cancelled' })
  a.settle()
  a.settle()
  const b = begin()
  b.note({ outcome: 'rejected', code: 'public_quota_exhausted' })
  b.note({ outcome: 'failed' })
  b.settle()
  const c = begin()
  c.issue({ error: 'x', code: 'public_service_busy', service: 'search' }, false)
  c.firstText()
  c.firstText()
  c.settle()
  expect(signals.map(s => s.outcome)).toEqual([
    'failed',
    'rejected',
    'succeeded',
  ])
  expect(signals[0]?.firstTextMs).toBeUndefined()
  expect(signals[2]?.issues).toHaveLength(1)
  expect(signals[2]?.firstTextMs).toEqual(expect.any(Number))
})
