import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithRouter } from '@/test/router'

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input)
    switch (new URL(url, location.origin).pathname) {
      case '/conversations/organization/sidebar':
        return Response.json({
          pinned: [],
          folders: [],
          latestThreadId: null,
          ungrouped: { items: [], nextCursor: null },
        })
      case '/conversations':
        return Response.json({ conversations: [] })
      case '/suggestions/welcome':
        return Response.json({ suggestions: [] })
      default:
        return new Response(null, { status: 404 })
    }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('settings routes and layout', () => {
  it('redirects /settings to /settings/ai-services', async () => {
    const view = await renderWithRouter({ initialEntries: ['/settings'] })

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )
    expect(
      await screen.findByRole('heading', { name: 'AI 服务' }),
    ).toBeInTheDocument()
  })

  it('restores the cached settings route for /settings', async () => {
    window.sessionStorage.setItem(
      JSON.stringify([location.origin, 'test', 'settings']),
      '/settings/appearance',
    )
    const view = await renderWithRouter({ initialEntries: ['/settings'] })

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/appearance'),
    )
  })

  it('falls back to AI services for an invalid cached route', async () => {
    window.sessionStorage.setItem(
      JSON.stringify([location.origin, 'test', 'settings']),
      '/settings',
    )
    const view = await renderWithRouter({ initialEntries: ['/settings'] })

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )
  })

  it('updates the cache when a settings deep link is opened', async () => {
    const view = await renderWithRouter({
      initialEntries: ['/settings/web-search'],
    })

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/web-search'),
    )
    expect(
      window.sessionStorage.getItem(
        JSON.stringify([location.origin, 'test', 'settings']),
      ),
    ).toBe('/settings/web-search')
  })

  it('falls back to AI services when sessionStorage is unavailable', async () => {
    const originalGetItem = Storage.prototype.getItem
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (key === JSON.stringify([location.origin, 'test', 'settings'])) {
        throw new Error('storage unavailable')
      }
      return originalGetItem.call(this, key)
    })
    const view = await renderWithRouter({ initialEntries: ['/settings'] })

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )
  })

  it.each([
    ['/settings/ai-services', 'AI 服务'],
    ['/settings/account', '账户设置'],
    ['/settings/speech', '高级配置'],
    ['/settings/models', '高级配置'],
    ['/settings/web-search', '高级配置'],
    ['/settings/conversation', '会话配置'],
    ['/settings/workflow', '工作流'],
    ['/settings/appearance', '外观'],
  ])('renders %s directly', async (path, title) => {
    const view = await renderWithRouter({ initialEntries: [path] })

    const panel = within(await screen.findByRole('tabpanel'))
    const heading = await panel.findByRole('heading', { level: 1, name: title })
    expect(panel.getAllByRole('heading', { level: 1 })).toEqual([heading])
    expect(view.router.state.location.pathname).toBe(path)
    expect(screen.getByRole('button', { name: /会话栏/ })).toBeInTheDocument()
  })

  it('derives the selected tab from the route and navigates between tabs', async () => {
    const user = userEvent.setup()
    const view = await renderWithRouter({
      initialEntries: ['/settings/models'],
    })
    await screen.findByRole('heading', { name: '高级配置' })

    expect(screen.getByRole('tab', { name: 'AI 服务' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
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
      within(screen.getByRole('tablist', { name: '设置分类' })).getByRole(
        'tab',
        { selected: true },
      ).id,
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
      within(screen.getByRole('tablist', { name: '设置分类' })).getByRole(
        'tab',
        { selected: true },
      ).id,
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
      within(screen.getByRole('tablist', { name: '设置分类' })).getByRole(
        'tab',
        { selected: true },
      ).id,
    )
  })

  it('supports arrow, Home and End keyboard navigation with roving focus', async () => {
    const user = userEvent.setup()
    const view = await renderWithRouter({
      initialEntries: ['/settings/models'],
    })
    await screen.findByRole('heading', { name: '高级配置' })
    screen.getByRole('tab', { name: '模型管理' }).focus()
    await user.keyboard('{ArrowRight}')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Web Search' })).toHaveFocus(),
    )
    expect(view.router.state.location.pathname).toBe('/settings/web-search')
    screen.getByRole('tab', { name: 'AI 服务' }).focus()
    await user.keyboard('{End}')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '外观' })).toHaveFocus(),
    )
    expect(view.router.state.location.pathname).toBe('/settings/appearance')
    await user.keyboard('{Home}')
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )
    await user.keyboard('{ArrowLeft}')
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '外观' })).toHaveFocus(),
    )
    expect(view.router.state.location.pathname).toBe('/settings/appearance')
  })
})
