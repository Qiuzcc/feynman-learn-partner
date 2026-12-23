import { randomUUID } from 'node:crypto'
import type { Telemetry } from './telemetry'
import type { OperationContext, OperationHandle, Result } from './operation'
export function createDocumentObserver(telemetry: Telemetry) {
  const active = new Map<string, OperationHandle>()
  const key = (id: string, generation: number) => id + ':' + generation
  return {
    start(id: string, generation: number, context: OperationContext) {
      const k = key(id, generation)
      if (active.has(k)) return
      const handle = telemetry.beginOperation('document.generate', {
        ...context,
        operationId: randomUUID(),
      })
      handle.mark('generation')
      active.set(k, handle)
    },
    saving(id: string, generation: number) {
      active.get(key(id, generation))?.mark('save')
    },
    committed(id: string, generation: number, result: Result) {
      const k = key(id, generation),
        handle = active.get(k)
      active.delete(k)
      handle?.finish(result)
    },
    release(id: string, generation: number) {
      active.delete(key(id, generation))
    },
  }
}
export type DocumentObserver = ReturnType<typeof createDocumentObserver>
