import { useMemo, useState } from 'react'
import type { Scope } from '@/lib/workspace'

export type Navigation = {
  sequence: number
  source: 'startup' | 'select' | 'url' | 'draft' | 'delete' | 'fork'
  targetId: string | null
  phase: 'resolving-next' | 'loading-history' | 'committing'
}
export type Ticket = { sequence: number; signal: AbortSignal }
export type NavigationError = { id: string; message: string }

export function useNavigationIntent(scope: Scope) {
  const [navigation, publish] = useState<Navigation | null>(null)
  const [navigationError, report] = useState<NavigationError | null>(null)
  const intent = useMemo(() => createIntent(scope, publish, report), [scope])
  return { intent, navigation, navigationError }
}

// Admission must be synchronous even when several selections precede a render.
function createIntent(
  scope: Scope,
  publish: (value: Navigation | null) => void,
  report: (value: NavigationError | null) => void,
) {
  let generation = 0
  let active: Navigation | null = null
  let controller: AbortController | undefined
  function current(sequence: number) {
    return !scope.signal.aborted && active?.sequence === sequence
  }
  function invalidate() {
    generation++
    active = null
    controller?.abort()
    controller = undefined
    publish(null)
    report(null)
  }
  function begin(
    source: Navigation['source'],
    targetId: string | null,
    phase: Navigation['phase'],
  ): Ticket {
    invalidate()
    controller = new AbortController()
    active = { sequence: generation, source, targetId, phase }
    publish(active)
    return { sequence: generation, signal: controller.signal }
  }
  function advance(
    sequence: number,
    phase: Navigation['phase'],
    targetId: string | null,
  ) {
    if (!current(sequence) || !active) return
    active = { ...active, phase, targetId }
    publish(active)
  }
  function finish(sequence: number) {
    if (!current(sequence)) return
    active = null
    controller = undefined
    publish(null)
  }
  return {
    begin,
    advance,
    finish,
    invalidate,
    current,
    report,
    sequence: () => generation,
    read: () => active,
  }
}
