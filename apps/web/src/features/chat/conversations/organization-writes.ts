import type { Scope } from '@/lib/workspace'

type Write = { operation: string; result: Promise<unknown> }
const active = new WeakMap<Scope, Map<string, Write>>()

// Mutation keys group observables, but do not coalesce synchronous submits.
export function runExclusive<T>(
  scope: Scope,
  resource: 'thread' | 'folder' | 'create',
  id: string,
  operation: string,
  work: () => Promise<T>,
): Promise<T> {
  if (scope.signal.aborted) return Promise.reject(scope.signal.reason)
  const key = resource + ':' + id
  const requests = active.get(scope) ?? new Map<string, Write>()
  active.set(scope, requests)
  const existing = requests.get(key)
  if (existing)
    return existing.operation === operation
      ? (existing.result as Promise<T>)
      : Promise.reject(new Error('操作进行中，请稍后重试'))
  const result = Promise.resolve()
    .then(() => {
      scope.signal.throwIfAborted()
      return work()
    })
    .finally(() => requests.delete(key))
  requests.set(key, { operation, result })
  return result
}

export function activeThreadWrite(scope: Scope, id: string) {
  return active.get(scope)?.get('thread:' + id)?.operation ?? null
}
export function blocksGeneration(scope: Scope, id: string) {
  const op = activeThreadWrite(scope, id)
  return op === 'delete' || !!op?.startsWith('fork:')
}
