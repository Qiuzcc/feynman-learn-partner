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
    ['/settings/appearance', '外观'],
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
    expect(
      within(header).queryByText('内容由大模型生成，请注意甄别'),
    ).toBeNull()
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

    expect(screen.getByRole('tab', { name: '模型管理' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('tab', { name: 'Web Search' })).toHaveAttribute(
      'aria-selected',
      'false',
    )
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'settings-tab-0',
    )

    await user.click(screen.getByRole('tab', { name: '会话配置' }))

    await screen.findByRole('heading', { name: '会话配置' })
    expect(view.router.state.location.pathname).toBe('/settings/conversation')
    expect(screen.getByRole('tab', { name: '会话配置' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('tab', { name: '外观' })).toHaveAttribute(
      'aria-selected',
      'false',
    )
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'settings-tab-2',
    )

    await user.click(screen.getByRole('tab', { name: '外观' }))

    await screen.findByRole('heading', { name: '外观' })
    expect(view.router.state.location.pathname).toBe('/settings/appearance')
    expect(screen.getByRole('tab', { name: '外观' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'settings-tab-3',
    )
  })

  it('supports arrow, Home and End keyboard navigation with roving focus', async () => {
    const user = userEvent.setup()
    const view = await renderWithRouter({
      initialEntries: ['/settings/models'],
    })
    await screen.findByRole('heading', { name: '模型管理' })
    screen.getByRole('tab', { name: '模型管理' }).focus()
    await user.keyboard('{ArrowRight}')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Web Search' })).toHaveFocus(),
    )
    expect(view.router.state.location.pathname).toBe('/settings/web-search')
    await user.keyboard('{End}')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '外观' })).toHaveFocus(),
    )
    expect(view.router.state.location.pathname).toBe('/settings/appearance')
    await user.keyboard('{Home}')
    expect(view.router.state.location.pathname).toBe('/settings/models')
    await user.keyboard('{ArrowLeft}')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '外观' })).toHaveFocus(),
    )
    expect(view.router.state.location.pathname).toBe('/settings/appearance')
  })
})
