import { expect, it } from 'vitest'
import { createTelemetry } from './telemetry'
import type { Signal } from './operation'
import { createDocumentObserver } from './document-operation'
it('suspension drops handles, only current generation records once with anonymous operation id', () => {
  const events: Signal[] = []
  const observer = createDocumentObserver(createTelemetry(s => events.push(s)))
  observer.start('internal', 1, {})
  observer.release('internal', 1)
  observer.start('internal', 2, { recovered: true })
  observer.committed('internal', 1, { outcome: 'failed' })
  expect(events).toHaveLength(0)
  observer.committed('internal', 2, { outcome: 'succeeded' })
  observer.committed('internal', 2, { outcome: 'succeeded' })
  expect(events).toHaveLength(1)
  expect(events[0]?.recovered).toBe(true)
  expect(JSON.stringify(events)).not.toContain('internal')
  expect(events[0]?.operationId).toBeTruthy()
})
