import { act, render, screen } from '@testing-library/react'
import * as auth from '@/features/auth/api'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiMocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  createConversation: vi.fn(),
  getConversation: vi.fn(),
  getConversationMessages: vi.fn(),
  renameConversation: vi.fn(),
  deleteConversation: vi.fn(),
  getWelcomeSuggestions: vi.fn(async () => []),
}))

vi.mock('@/features/chat/conversations/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

// Hash History 在模块加载时读取地址；先设置初始路由，避免冷加载占用用例超时。
window.location.hash = '#/settings/appearance'
const { App } = await import('./app')

beforeEach(() => {
  window.localStorage.clear()
  window.location.hash = '#/settings/appearance'
  apiMocks.listConversations.mockReset().mockResolvedValue([])
})

describe('app startup with unavailable storage', () => {
  it('blocks workspace access when pending logout cannot be checked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    render(<App />)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('heading', { name: '外观' })).toBeNull()
  })

  it('mounts and switches font size when writes throw', async () => {
    vi.spyOn(auth, 'readAccount').mockResolvedValue({
      kind: 'anonymous',
      id: 'test',
      email: '',
      name: '',
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    const user = userEvent.setup()

    render(<App />)
    await act(() => vi.dynamicImportSettled())

    expect(
      await screen.findByRole('heading', { name: '外观' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: '大' }))
    expect(document.documentElement.dataset.fontSize).toBe('large')
  })
})

vi.mock(
  '@/features/chat/conversations/organization-api',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/features/chat/conversations/organization-api')
    >()),
    ...(await import('@/test/sidebar-api')),
  }),
)
