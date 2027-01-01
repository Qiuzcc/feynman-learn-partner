import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import { AppSidebar } from './app-sidebar'

function LocationProbe() {
  const { pathname } = useLocation()
  return <output data-testid="pathname">{pathname}</output>
}

async function renderSidebar(initialEntry = '/chat/thread-a') {
  return renderWithProbeRouter(
    <>
      <AppSidebar primaryAction={<button>Primary action</button>}>
        <div>Sidebar content</div>
      </AppSidebar>
      <LocationProbe />
    </>,
    { initialEntries: [initialEntry] },
  )
}

describe('AppSidebar', () => {
  it('renders global zones and injected slots', async () => {
    await renderSidebar()

    const top = screen.getByTestId('sidebar-top')
    const middle = screen.getByTestId('sidebar-middle')
    const bottom = screen.getByTestId('sidebar-bottom')

    expect(top).toBeInTheDocument()
    expect(middle).toBeInTheDocument()
    expect(bottom).toBeInTheDocument()
    const mainNav = within(top).getByRole('navigation', { name: '主导航' })
    expect(
      within(mainNav).getByRole('button', { name: 'Primary action' }),
    ).toBeInTheDocument()
    expect(
      within(mainNav).getByRole('button', { name: '知识库' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Primary action' }),
    ).not.toHaveAttribute('aria-current')
    expect(within(middle).getByText('Sidebar content')).toBeInTheDocument()
  })

  it('navigates to the knowledge base and settings routes', async () => {
    const user = userEvent.setup()
    await renderSidebar()

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
    expect(screen.getByRole('button', { name: '知识库' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByTestId('pathname')).toHaveTextContent('/settings')
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('marks global navigation active on direct routes', async () => {
    await renderSidebar('/knowledge')
    expect(screen.getByRole('button', { name: '知识库' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('opens retellings and keeps its entry active in sessions', async () => {
    const user = userEvent.setup()
    const { router } = await renderSidebar('/retellings/s1')
    const button = screen.getByRole('button', { name: '费曼复述' })
    expect(button).toHaveAttribute('aria-current', 'page')
    await user.click(button)
    expect(router.state.location.pathname).toBe('/retellings')
  })

  it('navigates directly to retellings as an anonymous user', async () => {
    const openAuth = vi.fn()
    const { router } = await renderWithProbeRouter(
      <AppSidebar anonymous primaryAction={null} openAuth={openAuth}>
        {null}
      </AppSidebar>,
    )
    await userEvent.click(screen.getByRole('button', { name: '费曼复述' }))
    expect(openAuth).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/retellings')
  })

  it('opens login directly when the guest button is clicked', async () => {
    const openAuth = vi.fn()
    const user = userEvent.setup()
    await renderWithProbeRouter(
      <AppSidebar anonymous primaryAction={null} openAuth={openAuth}>
        {null}
      </AppSidebar>,
    )
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
    const guest = screen.getByRole('button', { name: '游客' })
    await user.click(guest)
    expect(openAuth).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(guest).toHaveFocus()
  })

  it('marks settings active on its direct route', async () => {
    await renderSidebar('/settings')
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it.each([
    '/settings/ai-services',
    '/settings/models',
    '/settings/appearance',
  ])('closes the drawer without navigating again from %s', async pathname => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    const { router } = await renderWithProbeRouter(
      <AppSidebar primaryAction={null} onNavigate={onNavigate}>
        {null}
      </AppSidebar>,
      { initialEntries: [pathname] },
    )
    const navigate = vi.fn()
    const unsubscribe = router.subscribe('onBeforeNavigate', navigate)
    const settings = screen.getByRole('button', { name: '设置' })
    await user.click(settings)
    unsubscribe()
    expect(onNavigate).toHaveBeenCalledOnce()
    expect(navigate).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe(pathname)
    expect(settings).toHaveAttribute('aria-current', 'page')
  })
})

it('waits for keyboard activation before navigating', async () => {
  const user = userEvent.setup()
  await renderSidebar('/')
  const target = screen.getByRole('button', { name: '知识库' })
  await user.hover(target)
  target.focus()
  expect(screen.getByTestId('pathname')).toHaveTextContent(/^\/$/)
  await user.keyboard('{Enter}')
  expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
})
