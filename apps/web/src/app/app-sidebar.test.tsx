import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'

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

    expect(within(top).getByText('费曼学习搭档')).toBeInTheDocument()
    expect(
      within(top).getByRole('button', { name: 'Primary action' }),
    ).toBeInTheDocument()
    expect(
      within(top).getByRole('button', { name: '知识库' }),
    ).toBeInTheDocument()
    expect(within(middle).getByText('Sidebar content')).toBeInTheDocument()
    expect(
      within(bottom).getByRole('button', { name: '切换到浅色主题' }),
    ).toBeInTheDocument()
    expect(
      within(bottom).getByRole('button', { name: '设置' }),
    ).toBeInTheDocument()
  })

  it('keeps the middle zone flexible and scroll-contained', async () => {
    await renderSidebar()

    expect(screen.getByTestId('sidebar-middle')).toHaveClass(
      'flex',
      'min-h-0',
      'flex-1',
      'flex-col',
    )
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

  it('marks settings active on its direct route', async () => {
    await renderSidebar('/settings')
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })
})
