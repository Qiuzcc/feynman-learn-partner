import { createContext, useContext, type ReactNode } from 'react'
import type { Scope } from '@/lib/workspace'

const WorkspaceScopeContext = createContext<Scope | null>(null)
export function WorkspaceScopeProvider({
  scope,
  children,
}: {
  scope: Scope
  children: ReactNode
}) {
  return (
    <WorkspaceScopeContext.Provider value={scope}>
      {children}
    </WorkspaceScopeContext.Provider>
  )
}
export function useOptionalWorkspaceScope() {
  return useContext(WorkspaceScopeContext)
}
export function useWorkspaceScope(): Scope {
  const scope = useOptionalWorkspaceScope()
  if (!scope) throw new Error('Missing WorkspaceScopeProvider')
  return scope
}
