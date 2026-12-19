import { estimateContextTokens } from '@feynman-learn-partner/contracts'
import type { Scope } from '@/lib/workspace'
import { compactContext, getContextUsage } from './api'

export async function compactThreadContext(
  scope: Scope,
  threadId: string,
  onCompacted: (estimate: number) => void,
) {
  const usage = await getContextUsage(scope, threadId)
  scope.signal.throwIfAborted()
  if (usage.isCompacting) return 'idle'
  if (!usage.canCompact) return 'empty'
  const result = await compactContext(scope, threadId)
  scope.signal.throwIfAborted()
  if (!result.observed && !result.reflected) return 'empty'
  onCompacted(estimateContextTokens(result.usage))
  return 'done'
}
