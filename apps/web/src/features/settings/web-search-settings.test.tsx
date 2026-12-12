import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { WebSearchSettings } from './web-search-settings'
import type { SettingsResponse } from '@mastra-demo/contracts'

const apiMocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveWebSearch: vi.fn(),
}))

vi.mock('./api', () => apiMocks)

const snapshot: SettingsResponse = {
  models: [],
  connections: [],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  conversationDefaults: {
    modelEntryId: null,
    reasoningLevel: 'standard',
    contextUsageLimit: null,
  },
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
  it('shows key, recent status and only one save action without a test button', async () => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      webSearch: {
        ...snapshot.webSearch,
        apiKeyConfigured: true,
        status: 'error',
        lastError: '搜索权限不足',
        lastTestedAt: '2026-12-11T10:00:00.000Z',
      },
    })
    render(<WebSearchSettings />)

    expect(await screen.findByText('搜索权限不足')).toBeInTheDocument()
    expect(screen.queryByText('API Key 已配置')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /测试/ }),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('API Key')).toHaveValue('')
    expect(screen.getByLabelText('API Key')).toHaveAttribute(
      'placeholder',
      '已配置，留空则不修改',
    )
    const toggle = screen.getByRole('button', { name: '显示 API Key' })
    expect(toggle.textContent).toBe('')
    expect(toggle).toHaveAttribute('title', '显示 API Key')
  })

  it('saves the entered key and updates the latest status', async () => {
    const user = userEvent.setup()
    render(<WebSearchSettings />)
    const key = await screen.findByLabelText('API Key')

    await user.type(key, 'search-key')
    await user.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() =>
      expect(apiMocks.saveWebSearch).toHaveBeenCalledWith({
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
    render(<WebSearchSettings />)
    const key = await screen.findByLabelText('API Key')

    await user.type(key, 'search-key')
    await user.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('连接失败')
    expect(key).toHaveValue('search-key')
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled()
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
    render(<WebSearchSettings />)

    expect(await screen.findByText('搜索权限不足')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: '保存' })
    expect(save).toBeEnabled()
    await user.click(save)

    await waitFor(() =>
      expect(apiMocks.saveWebSearch).toHaveBeenCalledWith({ apiKey: '' }),
    )
    expect(await screen.findByText('连接正常')).toBeInTheDocument()
    expect(screen.queryByText('搜索权限不足')).not.toBeInTheDocument()
    expect(screen.getByLabelText('API Key')).toHaveValue('')
  })

  it('shows an unconfigured state and disables empty saves', async () => {
    render(<WebSearchSettings />)

    expect(await screen.findByText('未配置')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  })
})
