import { it, expect, vi } from 'vitest'
import { createSpeechUsage } from './speech-usage'
import type { Usage } from './usage'

it('按上海时间的精确日界拆分语音，断开只结算一次', async () => {
  const midnight = Date.parse('2026-12-23T00:00:00+08:00')
  let time = midnight - 100
  const settle = vi.fn()
  const meter = createSpeechUsage(
    { userId: 'a', resourceId: 'a', kind: 'anonymous' },
    {
      reserveSpeech: vi
        .fn()
        .mockResolvedValueOnce({ day: '2026-12-22', units: 1, callId: 'a' })
        .mockResolvedValueOnce({ day: '2026-12-23', units: 15, callId: 'b' }),
      markSent: vi.fn(),
      settle,
    } as unknown as Usage,
    () => time,
  )
  await meter.start()
  await meter.markSent()
  expect(meter.remaining()).toBe(100)
  time = midnight
  await meter.renew()
  time += 1200
  await meter.close()
  await meter.close()
  expect(settle.mock.calls).toEqual([
    ['a', 0.1],
    ['b', 1.2],
  ])
})
