import { render, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { testScope } from '@/test/scope'
import {
  useOptionalWorkspaceScope,
  useWorkspaceScope,
  WorkspaceScopeProvider,
} from './workspace-scope'

it('requires a private workspace only for strict readers', () => {
  expect(renderHook(useOptionalWorkspaceScope).result.current).toBeNull()
  expect(() => renderHook(useWorkspaceScope)).toThrow()
})

it('passes the original scope and follows a new epoch', () => {
  const scopes: (typeof testScope)[] = []
  function Probe() {
    scopes.push(useWorkspaceScope())
    return null
  }
  const tree = (scope: typeof testScope) => (
    <WorkspaceScopeProvider scope={scope}>
      <Probe />
    </WorkspaceScopeProvider>
  )
  const view = render(tree(testScope))
  expect(scopes.at(-1)).toBe(testScope)
  const next = { ...testScope, epoch: 2, signal: new AbortController().signal }
  view.rerender(tree(next))
  expect(scopes.at(-1)).toBe(next)
})
