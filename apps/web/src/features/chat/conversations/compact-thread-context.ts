import type { Scope } from '@/lib/workspace'
import { compactContext, getContextUsage } from './api'

export async function compactThreadContext(scope: Scope, threadId: string) {
  const usage = await getContextUsage(scope, threadId)
  scope.signal.throwIfAborted()
  if (usage.isCompacting) return 'idle'
  if (!usage.canCompact) return 'empty'
  const result = await compactContext(scope, threadId)
  return result.observed || result.reflected ? 'done' : 'empty'
}
