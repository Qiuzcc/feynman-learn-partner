import { Profiler } from 'react'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { SessionState } from '@/features/auth/session'
import type { Scope } from '@/lib/workspace'
import { testScope } from '@/test/scope'
import { WorkspaceGate } from './workspace-gate'
import { useWorkspaceLifecycle } from './use-workspace-lifecycle'

let session: SessionState

vi.mock('@/features/auth/session-provider', () => ({
  useSession: () => ({ state: session }),
}))
vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: '/' }),
  useNavigate: () => vi.fn(),
}))
vi.mock('@/features/auth/auth-dialog', () => ({ AuthDialog: () => null }))
vi.mock('../app-shell', () => ({ AppShell: () => null }))
vi.mock('../providers/workspace-providers', () => ({
  WorkspaceProviders: ({
    scope,
    masked,
  }: {
    scope: Scope
    masked: boolean
  }) => <input aria-label={scope.userId} hidden={masked} />,
}))

function ready(scope: Scope): SessionState {
  return {
    kind: 'ready',
    scope,
    account: {
      kind: scope.kind,
      id: scope.userId,
      name: 'Test',
      email: 'test@example.org',
    },
  }
}

beforeEach(() => {
  session = { kind: 'guest' }
})

it('does not mount a delayed workspace after logout', async () => {
  session = ready(testScope)
  const gate = render(<WorkspaceGate />)
  expect(screen.queryByRole('textbox')).toBeNull()
  session = { kind: 'guest' }
  gate.rerender(<WorkspaceGate />)
  session = ready({ ...testScope, userId: 'other', epoch: testScope.epoch + 1 })
  gate.rerender(<WorkspaceGate />)
  expect(await screen.findByRole('textbox')).toHaveAccessibleName('other')
})

it('commits login and logout without nested workspace updates', async () => {
  const phases: string[] = []
  const gate = () => (
    <Profiler id="gate" onRender={(_, phase) => phases.push(phase)}>
      <WorkspaceGate />
    </Profiler>
  )
  const view = render(gate())
  expect(screen.queryByRole('textbox')).toBeNull()
  session = ready(testScope)
  view.rerender(gate())
  expect(await screen.findByRole('textbox')).toBeVisible()
  session = { kind: 'signingOut', retry: false }
  view.rerender(gate())
  expect(screen.queryByRole('textbox', { hidden: true })).toBeNull()
  expect(phases).not.toContain('nested-update')
})

it('preserves the masked workspace only for the same session epoch', async () => {
  session = ready(testScope)
  const view = render(<WorkspaceGate />)
  const input = await screen.findByRole('textbox')
  fireEvent.change(input, { target: { value: 'private edit' } })
  session = { kind: 'checking' }
  view.rerender(<WorkspaceGate />)
  expect(input).not.toBeVisible()
  session = ready(testScope)
  view.rerender(<WorkspaceGate />)
  expect(screen.getByRole('textbox')).toHaveValue('private edit')
  session = ready({ ...testScope, epoch: testScope.epoch + 1 })
  view.rerender(<WorkspaceGate />)
  expect(input).not.toBeInTheDocument()
  expect(screen.getByRole('textbox')).toHaveValue('')
})

it('waits for the requested private page and discards a guest draft outside new chat', () => {
  const view = renderHook(
    (path: string) => useWorkspaceLifecycle(session, path),
    {
      initialProps: '/',
    },
  )
  act(() => {
    view.result.current.auth.setDraft('guest text')
    view.result.current.auth.openAuth('account')
  })
  session = ready(testScope)
  view.rerender('/')
  expect(view.result.current.redirectTo).toBe('/settings/account')
  expect(view.result.current.mounted).toBeNull()
  view.rerender('/settings/account')
  expect(view.result.current.mounted?.skipSuggestions).toBe(true)
  expect(view.result.current.auth.draft).toBe('')
  view.rerender('/chat/new')
  expect(view.result.current.redirectTo).toBeNull()
  expect(view.result.current.auth.takeGuestDraft()).toBeNull()
})

it('does not create a preload queue for a guest', async () => {
  const load = vi.spyOn(await import('../page-loaders'), 'getIdleLoaders')
  render(<WorkspaceGate />)
  await vi.dynamicImportSettled()
  expect(load).not.toHaveBeenCalled()
  load.mockRestore()
})
