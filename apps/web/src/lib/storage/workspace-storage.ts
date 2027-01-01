import type { Scope } from '../workspace'

type Kind = 'thread' | 'settings' | 'folders'
const fallback = new Map<string, string | null>()

export function scopeKey(scope: Scope, kind: Kind): string {
  return JSON.stringify([scope.origin, scope.userId, kind])
}

function storage(kind: Kind) {
  return kind !== 'settings' ? window.localStorage : window.sessionStorage
}

export function readPosition(scope: Scope, kind: Kind): string | null {
  const key = scopeKey(scope, kind)
  const value = fallback.get(key)
  if (value !== undefined) return value
  try {
    return storage(kind).getItem(key)
  } catch {
    return null
  }
}

export function writePosition(scope: Scope, kind: Kind, value: string): void {
  if (scope.signal.aborted) return
  const key = scopeKey(scope, kind)
  try {
    storage(kind).setItem(key, value)
    fallback.delete(key)
  } catch {
    fallback.set(key, value)
  }
}

export function clearPositionIfMatches(
  scope: Scope,
  kind: Kind,
  expected: string,
): void {
  if (scope.signal.aborted || readPosition(scope, kind) !== expected) return
  const key = scopeKey(scope, kind)
  fallback.delete(key)
  try {
    const store = storage(kind)
    if (store.getItem(key) === expected) store.removeItem(key)
  } catch {
    fallback.set(key, null)
  }
}

export function selectThread(
  ids: readonly string[],
  target: string | null,
  last: string | null,
): string | null {
  if (target !== null) return ids.includes(target) ? target : null
  return last !== null && ids.includes(last) ? last : (ids[0] ?? null)
}

export function clearPositions(scope: Scope) {
  for (const kind of ['thread', 'settings', 'folders'] as const) {
    const key = scopeKey(scope, kind)
    fallback.delete(key)
    try {
      storage(kind).removeItem(key)
    } catch {
      /* 身份已隔离，存储可能被禁用 */
    }
  }
}
