import { expect, it, vi } from 'vitest'
import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import { createSpeechMetrics } from './speech-metrics'
import { createSpeechQuality } from './speech-quality'
it('关闭两次只减一次，未采样仍上报质量且没有动态标签', () => {
  let observe = () => {}
  const active: number[] = []
  const writes = vi.fn()
  const instrument = (name: string) => ({
    add: (...args: unknown[]) => writes(name, ...args),
    record: (...args: unknown[]) => writes(name, ...args),
  })
  const sdk = {
    getMeter: () => ({
      createCounter: instrument,
      createHistogram: instrument,
      createObservableGauge: () => ({
        addCallback: (fn: Function) => {
          observe = () => fn({ observe: (value: number) => active.push(value) })
        },
      }),
    }),
  } as unknown as NodeSDK
  const metrics = createSpeechMetrics(sdk)
  const a = metrics.opened()
  observe()
  const b = metrics.opened()
  observe()
  a('normal')
  a('connection')
  observe()
  b('shutdown')
  observe()
  expect(active).toEqual([1, 2, 1, 0])
  const q = createSpeechQuality(() => 0)
  metrics.record(q.finish('failed'), {})
  expect(writes).toHaveBeenCalledTimes(2)
  const ok = createSpeechQuality(() => 0)
  ok.mark('ready')
  ok.mark('stop')
  metrics.record(ok.finish('succeeded'), {
    operationId: 'PRIVATE_TEST_SENTINEL',
    provider: 'bailian',
  })
  expect(writes).toHaveBeenCalledWith(
    'flp.speech.quality',
    1,
    expect.objectContaining({ provider: 'bailian', quality: 'unknown' }),
  )
  expect(JSON.stringify(writes.mock.calls)).not.toMatch(
    /PRIVATE_TEST_SENTINEL|first_partial|first_final/,
  )
})
