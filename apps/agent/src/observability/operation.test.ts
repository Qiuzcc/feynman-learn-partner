import { test, expect, vi } from 'vitest'
import { createTelemetry, noopTelemetry } from './telemetry'
test('isolate concurrent operations, project terminal once and ignore sink errors', () => {
  const sink = vi.fn(() => {
    throw Error('offline')
  })
  const telemetry = createTelemetry(sink)
  const begin = () =>
    telemetry.beginOperation('chat.stream', { actor: 'anonymous' })
  const a = begin(),
    b = begin()
  a.mark('first_text')
  a.mark('first_text')
  a.finish({ outcome: 'failed', code: 'unknown' })
  a.finish({ outcome: 'succeeded' })
  b.finish({ outcome: 'cancelled' })
  expect(sink).toHaveBeenCalledTimes(2)
  expect(sink).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      outcome: 'failed',
      firstTextMs: expect.any(Number),
    }),
  )
  expect(sink).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ outcome: 'cancelled', stage: 'accepted' }),
  )
  expect(noopTelemetry.beginOperation('chat.stream', {})).toBe(
    noopTelemetry.beginOperation('chat.stream', {}),
  )
})
