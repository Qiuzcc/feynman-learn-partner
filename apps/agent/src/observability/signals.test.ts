import { test, expect } from 'vitest'
import { createSignalSink } from './signals'
import type { NodeSDK } from '@loongsuite/cms_node_sdk'
test('unsampled signal exports metrics without raw fields or ids', () => {
  const data: unknown[] = []
  function instrument(name: string) {
    const write = (...args: unknown[]) => data.push([name, ...args])
    return { add: write, record: write }
  }
  const logs: string[] = []
  const sink = createSignalSink(
    {
      getMeter: () => ({
        createHistogram: instrument,
        createCounter: instrument,
      }),
    } as unknown as NodeSDK,
    message => logs.push(message),
  )
  const extra = {
    message: 'PRIVATE_TEST_SENTINEL',
    requestId: crypto.randomUUID(),
  }
  sink({
    ...extra,
    operation: 'chat.stream',
    stage: 'generation',
    outcome: 'failed',
    durationMs: 2,
    firstTextMs: 1,
  })
  expect(logs.join(' ')).toContain('chat.stream')
  expect(logs.join(' ')).toContain('flp.chat.first_text')
  expect(logs.join(' ')).not.toContain(extra.message)
  expect(logs.join(' ')).not.toContain(extra.requestId)
  expect(data).toHaveLength(4)
  sink({
    operation: 'SECRET' as never,
    outcome: 'SECRET' as never,
    stage: 'generation',
    durationMs: 1,
  })
  expect(logs.join(' ')).not.toContain('SECRET')
  expect(JSON.stringify(data)).toContain('flp.operation.total')
  expect(JSON.stringify(data)).not.toContain(extra.message)
  expect(JSON.stringify(data)).not.toContain(extra.requestId)
})
test('only speech recognition labels provider on metrics and spans', () => {
  const labels: Record<string, string>[] = []
  const write = (_: number, attrs: Record<string, string>) => labels.push(attrs)
  const instrument = () => ({ add: write, record: write })
  const sink = createSignalSink({
    getMeter: () => ({
      createHistogram: instrument,
      createCounter: instrument,
    }),
    getTracerManager: () => ({
      getTracer: () => ({
        startSpan: (
          _: string,
          { attributes }: { attributes: Record<string, string> },
        ) => {
          labels.push(attributes)
          return { setStatus() {}, end() {} }
        },
      }),
    }),
  } as unknown as NodeSDK)
  for (const operation of ['speech.recognize', 'retelling.stream'] as const) {
    sink({
      operation,
      provider: 'volcengine',
      stage: 'recognition',
      durationMs: 1,
      outcome: 'failed',
    })
  }
  expect(labels).toHaveLength(8)
  expect(labels.slice(0, 3).every(d => d.provider === 'volcengine')).toBe(true)
  expect(labels[3]?.['flp.provider']).toBe('volcengine')
  expect(JSON.stringify(labels.slice(4))).not.toContain('volcengine')
})
