import { QueryClientProvider } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import type { PropsWithChildren } from 'react'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import type { Scope } from '@/lib/workspace'
import { testScope } from './scope'

export function withWorkspaceScope(
  scope: Scope | (() => Scope) = {
    ...testScope,
    signal: new AbortController().signal,
  },
) {
  return function TestWorkspace({ children }: PropsWithChildren) {
    const current = typeof scope === 'function' ? scope() : scope
    return (
      <WorkspaceScopeProvider key={current.epoch} scope={current}>
        <QueryClientProvider client={getWorkspaceQueryClient(current)}>
          {children}
        </QueryClientProvider>
      </WorkspaceScopeProvider>
    )
  }
}
