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

  it('asks guests to sign in before opening retellings', async () => {
    const openAuth = vi.fn()
    const { router } = await renderWithProbeRouter(
      <AppSidebar guest primaryAction={null} openAuth={openAuth}>
        {null}
      </AppSidebar>,
    )
    await userEvent.click(screen.getByRole('button', { name: '费曼复述' }))
    expect(openAuth).toHaveBeenCalledWith({ path: '/retellings' })
    expect(router.state.location.pathname).toBe('/')
  })

  it('marks settings active on its direct route', async () => {
    await renderSidebar('/settings')
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })
})

it('signals mouse and keyboard intent without navigating or warming guest destinations', async () => {
  const user = userEvent.setup()
  const onIntent = vi.fn()
  await renderWithProbeRouter(
    <>
      <AppSidebar primaryAction={null} onIntent={onIntent}>
        {null}
      </AppSidebar>
      <LocationProbe />
    </>,
    { initialEntries: ['/'] },
  )
  const target = screen.getByRole('button', { name: '知识库' })
  await user.hover(target)
  expect(onIntent).toHaveBeenCalledWith('/knowledge')
  onIntent.mockClear()
  target.focus()
  expect(onIntent).toHaveBeenCalledWith('/knowledge')
  expect(screen.getByTestId('pathname')).toHaveTextContent('/')
})
it.each([{ guest: true }, { offline: true }])(
  'skips intent when unavailable %o',
  async props => {
    const onIntent = vi.fn()
    await renderWithProbeRouter(
      <AppSidebar {...props} primaryAction={null} onIntent={onIntent}>
        {null}
      </AppSidebar>,
      { initialEntries: ['/'] },
    )
    const target = screen.getByRole('button', { name: '知识库' })
    await userEvent.setup().hover(target)
    target.focus()
    expect(onIntent).not.toHaveBeenCalled()
  },
)
