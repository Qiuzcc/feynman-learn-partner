import { ConversationApiError } from '@/lib/http/request'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { WebSearchSettings } from './web-search-settings'
import type { SettingsResponse } from '@/lib/http/rpc-types'

const apiMocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveWebSearch: vi.fn(),
}))

vi.mock('./api', () => ({ settingsApi: () => apiMocks }))

const snapshot: SettingsResponse & { version: number } = {
  version: 7,
  models: [],
  connections: [],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  workflowModels: { mode: 'follow' },
  conversationDefaults: {
    modelEntryId: null,
    reasoningLevel: 'high',
    contextUsageLimit: null,
  },
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  providerPresets: [],
}

beforeEach(() => {
  vi.resetAllMocks()
  apiMocks.getSettings.mockResolvedValue(snapshot)
  apiMocks.saveWebSearch.mockResolvedValue({
    ...snapshot,
    webSearch: {
      ...snapshot.webSearch,
      apiKeyConfigured: true,
      status: 'connected',
      lastTestedAt: '2026-12-11T10:00:00.000Z',
    },
  })
})

describe('WebSearchSettings', () => {
  it('saves the entered key and updates the latest status', async () => {
    const user = userEvent.setup()
    render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })
    const key = await screen.findByLabelText('API Key')

    await user.type(key, 'search-key')
    await user.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() =>
      expect(apiMocks.saveWebSearch).toHaveBeenCalledWith(7, {
        apiKey: 'search-key',
      }),
    )
    expect(await screen.findByText('连接正常')).toBeInTheDocument()
    expect(screen.queryByText('API Key 已配置')).not.toBeInTheDocument()
    expect(key).toHaveValue('')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the entered key when saving fails', async () => {
    const user = userEvent.setup()
    apiMocks.saveWebSearch.mockRejectedValueOnce(new Error('连接失败'))
    render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })
    const key = await screen.findByLabelText('API Key')

    await user.type(key, 'search-key')
    await user.click(screen.getByRole('button', { name: '保存设置' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('连接失败')
    expect(key).toHaveValue('search-key')
    expect(screen.getByRole('button', { name: '保存设置' })).toBeEnabled()
  })

  it('saves an already configured blank key and shows the refreshed status', async () => {
    const user = userEvent.setup()
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      webSearch: {
        ...snapshot.webSearch,
        apiKeyConfigured: true,
        status: 'error',
        lastError: '搜索权限不足',
        lastTestedAt: '2026-12-10T10:00:00.000Z',
      },
    })
    apiMocks.saveWebSearch.mockResolvedValue({
      ...snapshot,
      webSearch: {
        ...snapshot.webSearch,
        apiKeyConfigured: true,
        status: 'connected',
        lastTestedAt: '2026-12-11T10:00:00.000Z',
      },
    })
    render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })

    expect(await screen.findByText('搜索权限不足')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: '保存设置' })
    expect(save).toBeEnabled()
    await user.click(save)

    await waitFor(() =>
      expect(apiMocks.saveWebSearch).toHaveBeenCalledWith(7, { apiKey: '' }),
    )
    expect(await screen.findByText('连接正常')).toBeInTheDocument()
    expect(screen.queryByText('搜索权限不足')).not.toBeInTheDocument()
    expect(screen.getByLabelText('API Key')).toHaveValue('')
  })

  it('shows an unconfigured state and disables empty saves', async () => {
    render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })

    expect(await screen.findByText('未配置')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled()
  })
})

it('discards a revealed draft key locally and masks the input again', async () => {
  const user = userEvent.setup()
  render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })
  const key = await screen.findByLabelText('API Key')
  await user.type(key, 'test-key')
  await user.click(screen.getByRole('button', { name: '显示 API Key' }))
  await user.click(screen.getByRole('button', { name: '取消更改' }))
  expect(key).toHaveValue('')
  expect(key).toHaveAttribute('type', 'password')
  expect(apiMocks.saveWebSearch).not.toHaveBeenCalled()
})
it('blocks resubmission until explicit conflict recovery without replaying the key', async () => {
  apiMocks.saveWebSearch.mockRejectedValueOnce(
    new ConversationApiError('conflict', 409),
  )
  const user = userEvent.setup()
  render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })
  await user.type(await screen.findByLabelText('API Key'), 'test-key')
  const save = screen.getByRole('button', { name: '保存设置' })
  await user.click(save)
  const reload = await screen.findByRole('button', { name: '重新加载' })
  expect(save).toBeDisabled()
  expect(apiMocks.getSettings).toHaveBeenCalledTimes(1)
  await user.click(reload)
  expect(await screen.findByLabelText('API Key')).toHaveValue('')
  expect(apiMocks.getSettings).toHaveBeenCalledTimes(2)
  expect(apiMocks.saveWebSearch).toHaveBeenCalledTimes(1)
})
