import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import type { Scope } from '@/lib/workspace'
import { createDiagramRuntime } from './runtime'
import { DiagramContext } from './context'

export function MermaidProvider({
  scope,
  children,
}: {
  scope: Scope
  children: ReactNode
}) {
  const runtime = useMemo(() => createDiagramRuntime(scope), [scope])
  const current = useRef<typeof runtime | null>(null)
  useEffect(() => {
    current.current = runtime
    return () => {
      current.current = null
      // StrictMode remounts the same runtime before this microtask.
      queueMicrotask(() => {
        if (current.current !== runtime) runtime.dispose()
      })
    }
  }, [runtime])
  return (
    <DiagramContext.Provider value={runtime} key={scope.epoch}>
      {children}
    </DiagramContext.Provider>
  )
}
