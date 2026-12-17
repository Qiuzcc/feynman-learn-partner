import type { PropsWithChildren } from 'react'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import type { Scope } from '@/lib/workspace'
import { testScope } from './scope'

export function withWorkspaceScope(scope: Scope | (() => Scope) = testScope) {
  return function TestWorkspace({ children }: PropsWithChildren) {
    return (
      <WorkspaceScopeProvider
        scope={typeof scope === 'function' ? scope() : scope}
      >
        {children}
      </WorkspaceScopeProvider>
    )
  }
}
