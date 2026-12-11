import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithRouter } from '@/test/router'

const apiMocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  getContextUsage: vi.fn(),
}))

vi.mock('@/features/chat/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

beforeEach(() => {
  window.localStorage.clear()
  apiMocks.listConversations.mockReset().mockResolvedValue([])
})

describe('settings routes and layout', () => {
  it('redirects /settings to /settings/models', async () => {
    const view = await renderWithRouter({ initialEntries: ['/settings'] })

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/models'),
    )
    expect(
      await screen.findByRole('heading', { name: '模型管理' }),
    ).toBeInTheDocument()
  })

  it.each([
    ['/settings/models', '模型管理'],
    ['/settings/web-search', 'Web Search'],
    ['/settings/conversation', '会话配置'],
  ])('renders %s directly', async (path, title) => {
    const view = await renderWithRouter({ initialEntries: [path] })

    expect(
      await screen.findByRole('heading', { name: title }),
    ).toBeInTheDocument()
    expect(view.router.state.location.pathname).toBe(path)
    expect(screen.getByRole('button', { name: /会话栏/ })).toBeInTheDocument()
  })

  it('centers the exact page title without a subtitle or saved status', async () => {
    await renderWithRouter({ initialEntries: ['/settings/models'] })

    const header = await screen.findByTestId('page-header')
    expect(within(header).getByText('设置')).toBeInTheDocument()
    expect(within(header).queryByText('内容由大模型生成，请注意甄别')).toBeNull()
    expect(header.querySelector('.items-center')).not.toBeNull()
    expect(screen.queryByText(/已保存|保存状态/)).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '面包屑' })).toBeNull()
  })

  it('derives the selected tab from the route and navigates between tabs', async () => {
    const user = userEvent.setup()
    const view = await renderWithRouter({
      initialEntries: ['/settings/models'],
    })
    await screen.findByRole('heading', { name: '模型管理' })

    expect(screen.getByRole('link', { name: '模型管理' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('link', { name: 'Web Search' })).not.toHaveAttribute(
      'aria-current',
    )

    await user.click(screen.getByRole('link', { name: '会话配置' }))

    await screen.findByRole('heading', { name: '会话配置' })
    expect(view.router.state.location.pathname).toBe('/settings/conversation')
    expect(screen.getByRole('link', { name: '会话配置' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('link', { name: '模型管理' })).not.toHaveAttribute(
      'aria-current',
    )
  })
})
