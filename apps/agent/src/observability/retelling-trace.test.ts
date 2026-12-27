import { it, expect, vi } from 'vitest'
import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import { createTelemetry } from './telemetry'
import { createSignalSink } from './signals'
function fixture(fail = false) {
  const spans: {
    name: string
    parent?: unknown
    end: ReturnType<typeof vi.fn>
    kind: number
  }[] = []
  const add = vi.fn()
  const meter = {
    createCounter: () => ({ add }),
    createHistogram: () => ({ record: vi.fn() }),
  }
  const sdk = {
    getMeter: () => meter,
    getContextManager: () => ({ active: () => ({}) }),
    getTracerManager: () => ({
      deleteSpan: () => ({}),
      setSpan: (_: unknown, span: unknown) => ({ span }),
      getTracer: () => ({
        startSpan(
          name: string,
          { kind }: { kind: number },
          ctx?: { span?: unknown },
        ) {
          if (fail) throw Error('offline')
          const span = {
            name,
            kind,
            parent: ctx?.span,
            end: vi.fn(),
            setStatus: vi.fn(),
            setAttributes: vi.fn(),
            addEvent: vi.fn(),
          }
          spans.push(span)
          return span
        },
      }),
    }),
  } as unknown as NodeSDK
  return { spans, add, telemetry: createTelemetry(createSignalSink(sdk), sdk) }
}
it('交错完成时保持独立父子关系，指标与 span 都只结算一次', () => {
  const { spans, add, telemetry } = fixture()
  const a = telemetry.startRetelling({ operationId: 'a' })
  const b = telemetry.startRetelling({ operationId: 'b' })
  const client = a.recognize('bailian')
  expect(spans.map(s => s.kind)).toEqual([1, 1, 2])
  expect(spans[2]?.parent).toBe(spans[0])
  expect(spans[1]?.parent).toBeUndefined()
  b.stream.finish({ outcome: 'interrupted' })
  client.finish({ outcome: 'succeeded' })
  a.stream.finish({ outcome: 'succeeded' })
  a.stream.finish({ outcome: 'failed' })
  expect(spans).toHaveLength(3)
  for (const s of spans) expect(s.end).toHaveBeenCalledTimes(1)
  expect(add).toHaveBeenCalledTimes(3)
})
it('启动 span 失败仍导出业务指标', () => {
  const { add, telemetry } = fixture(true)
  const trace = telemetry.startRetelling({})
  trace.recognize('volcengine').finish({ outcome: 'succeeded' })
  trace.stream.finish({ outcome: 'succeeded' })
  expect(add).toHaveBeenCalledTimes(2)
})
