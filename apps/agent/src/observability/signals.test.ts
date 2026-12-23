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
