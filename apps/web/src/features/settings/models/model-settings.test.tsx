import { withWorkspaceScope } from '@/test/workspace-scope'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ModelSettings } from './model-settings'
import type { SettingsResponse } from '@/lib/http/rpc-types'

const apiMocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  createModels: vi.fn(),
  updateModel: vi.fn(),
  deleteModel: vi.fn(),
  manageService: vi.fn(),
}))

vi.mock('../api', () => ({ settingsApi: () => apiMocks }))

const snapshot: SettingsResponse & { version: number } = {
  version: 7,
  models: [
    {
      id: 'model-1',
      connectionId: 'connection-1',
      providerId: 'openai',
      providerName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      modelId: 'gpt-5',
      displayName: 'GPT-5',
      contextWindow: 400000,
      reasoningLevels: ['high', 'max'],
      status: 'connected',
    },
  ],
  connections: [
    {
      id: 'connection-1',
      providerId: 'openai',
      providerName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKeyConfigured: true,
    },
  ],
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
  providerPresets: [
    {
      id: 'openai',
      displayName: 'OpenAI',
      shortName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKeyUrl: 'https://example.com/keys',
      enabled: true,
      models: [
        { id: 'gpt-5', displayName: 'GPT-5', contextWindow: 400000 },
        { id: 'gpt-5-mini', displayName: 'GPT-5 mini', contextWindow: 200000 },
      ],
    },
  ],
}

beforeEach(() => {
  vi.resetAllMocks()
  apiMocks.getSettings.mockResolvedValue(snapshot)
  apiMocks.createModels.mockResolvedValue(snapshot)
  apiMocks.updateModel.mockResolvedValue(snapshot)
  apiMocks.deleteModel.mockResolvedValue({
    ...snapshot,
    models: [],
    connections: [],
    conversationDefaults: {
      ...snapshot.conversationDefaults,
      modelEntryId: null,
    },
  })
})

describe('ModelSettings', () => {
  it.each([snapshot, { ...snapshot, models: [] }])(
    'has exactly one add-model entry, including when empty',
    async settings => {
      apiMocks.getSettings.mockResolvedValue(settings)
      render(<ModelSettings />, { wrapper: withWorkspaceScope() })

      await screen.findByRole('button', { name: '添加模型' })
      expect(screen.queryByRole('radio')).toBeNull()
      expect(screen.getAllByRole('button', { name: '添加模型' })).toHaveLength(
        1,
      )
    },
  )

  it('shows a retryable error when loading fails', async () => {
    const user = userEvent.setup()
    apiMocks.getSettings.mockRejectedValue(new Error('offline'))
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })

    expect(await screen.findByRole('alert')).toHaveTextContent('offline')
    const before = apiMocks.getSettings.mock.calls.length
    apiMocks.getSettings.mockResolvedValue(snapshot)
    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(apiMocks.getSettings).toHaveBeenCalledTimes(before + 1)
    expect(await screen.findByText('gpt-5')).toBeInTheDocument()
  })

  it('closes the add dialog and refreshes the list after saving', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    const before = apiMocks.getSettings.mock.calls.length
    await user.click(screen.getByRole('button', { name: '添加模型' }))
    expect(
      await screen.findByRole('dialog', { name: '添加模型' }),
    ).toBeInTheDocument()
    await user.selectOptions(
      screen.getByRole('combobox', { name: '供应商' }),
      'openai',
    )
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await user.click(screen.getAllByRole('checkbox')[1]!)
    await user.type(screen.getByLabelText('API Key'), 'new-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: '添加模型' }),
      ).not.toBeInTheDocument(),
    )
    expect(apiMocks.createModels).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        providerId: 'openai',
        models: [{ modelId: 'gpt-5-mini', contextWindow: 200000 }],
        apiKey: 'new-key',
      }),
    )
    expect(apiMocks.createModels).toHaveBeenCalledTimes(1)
    expect(apiMocks.getSettings).toHaveBeenCalledTimes(before)
  })

  it('keeps the dialog and entered key visible when saving fails', async () => {
    const user = userEvent.setup()
    apiMocks.createModels.mockRejectedValueOnce(new Error('连接失败'))
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    const before = apiMocks.getSettings.mock.calls.length
    await user.click(screen.getByRole('button', { name: '添加模型' }))
    expect(
      await screen.findByRole('dialog', { name: '添加模型' }),
    ).toBeInTheDocument()
    await user.selectOptions(
      screen.getByRole('combobox', { name: '供应商' }),
      'openai',
    )
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await user.click(screen.getAllByRole('checkbox')[1]!)
    await user.type(screen.getByLabelText('API Key'), 'new-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))

    const dialog = screen.getByRole('dialog', { name: '添加模型' })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '连接失败',
    )
    expect(within(dialog).getByLabelText('API Key')).toHaveValue('new-key')
    expect(apiMocks.createModels).toHaveBeenCalledTimes(1)
    expect(apiMocks.getSettings).toHaveBeenCalledTimes(before)
  })

  it('re-tests a row through an idempotent update without creating a model', async () => {
    const user = userEvent.setup()
    apiMocks.updateModel.mockResolvedValue({
      ...snapshot,
      models: [{ ...snapshot.models[0]!, status: 'connected' }],
    })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')

    const testButton = screen.getByRole('button', { name: '测试连接 gpt-5' })
    expect(testButton).toHaveAttribute('title', '测试连接')
    expect(testButton.textContent).toBe('')
    await user.click(testButton)
    await waitFor(() =>
      expect(apiMocks.updateModel).toHaveBeenCalledWith(7, 'model-1', {
        displayName: 'GPT-5',
      }),
    )
    expect(apiMocks.createModels).not.toHaveBeenCalled()
  })

  it('shows success feedback after a row connection test', async () => {
    const user = userEvent.setup()
    apiMocks.updateModel.mockResolvedValue({
      ...snapshot,
      models: [{ ...snapshot.models[0]!, status: 'connected' }],
    })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')

    await user.click(screen.getByRole('button', { name: '测试连接 gpt-5' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'gpt-5 连接测试成功',
    )
  })

  it('shows failure feedback after a row connection test fails', async () => {
    const user = userEvent.setup()
    apiMocks.updateModel.mockRejectedValue(new Error('连接超时'))
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')

    await user.click(screen.getByRole('button', { name: '测试连接 gpt-5' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('连接超时')
  })

  it('closes an unchanged edit dialog without confirmation', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    await user.click(screen.getByRole('button', { name: '编辑 gpt-5' }))

    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(
      screen.queryByRole('dialog', { name: '编辑模型' }),
    ).not.toBeInTheDocument()
  })

  it('asks before discarding a changed edit dialog', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    await user.click(screen.getByRole('button', { name: '编辑 gpt-5' }))
    await user.clear(screen.getByLabelText('模型名称'))
    await user.type(screen.getByLabelText('模型名称'), 'GPT-5 Updated')

    await user.click(screen.getByRole('button', { name: 'Close' }))

    const alert = await screen.findByRole('alertdialog')
    await user.click(within(alert).getByRole('button', { name: '取消' }))
    expect(screen.getByLabelText('模型名称')).toHaveValue('GPT-5 Updated')
    expect(screen.getByRole('dialog', { name: '编辑模型' })).toBeInTheDocument()
  })

  it('keeps capabilities read-only and rotates a masked shared key', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    await user.click(screen.getByRole('button', { name: '编辑 gpt-5' }))
    const key = screen.getByLabelText('API Key')
    expect(key).toHaveAccessibleName('API Key')
    expect(key).toHaveAttribute('type', 'password')
    expect(key).toHaveValue('')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.type(key, 'rotated-key')
    expect(
      screen.getByText(/轮换密钥会影响此连接下的所有模型/),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '显示 API Key' }))
    expect(key).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() =>
      expect(apiMocks.updateModel).toHaveBeenCalledWith(7, 'model-1', {
        displayName: 'GPT-5',
        apiKey: 'rotated-key',
      }),
    )
  })

  it('omits the API key when editing with a blank key', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    await user.click(screen.getByRole('button', { name: '编辑 gpt-5' }))
    await user.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() =>
      expect(apiMocks.updateModel).toHaveBeenCalledWith(
        7,
        'model-1',
        expect.not.objectContaining({ apiKey: expect.anything() }),
      ),
    )
  })

  it('keeps model capacity out of the editor', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')
    await user.click(screen.getByRole('button', { name: '编辑 gpt-5' }))
    expect(screen.queryByLabelText('上下文窗口')).toBeNull()
    expect(screen.queryByText(/400K/)).toBeNull()
  })

  it('only replaces the shared cloud key after confirmation', async () => {
    const user = userEvent.setup()
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      models: snapshot.models.map(m => ({ ...m, providerId: 'bailian' })),
    })
    apiMocks.manageService.mockResolvedValue({
      settings: snapshot,
      results: [],
    })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await user.click(await screen.findByRole('button', { name: '编辑 gpt-5' }))
    await user.type(screen.getByLabelText('API Key'), 'new-key')
    await user.click(screen.getByRole('button', { name: '保存' }))
    await screen.findByRole('alertdialog')
    expect(apiMocks.manageService).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '确认更换' }))
    expect(apiMocks.manageService).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        apiKey: 'new-key',
        confirmedModelIds: ['gpt-5'],
      }),
    )
  })

  it('removes a model after confirmation', async () => {
    const user = userEvent.setup()
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')

    await user.click(screen.getByRole('button', { name: '删除 gpt-5' }))
    expect(apiMocks.deleteModel).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('button', { name: '删除' }))
    await waitFor(() =>
      expect(apiMocks.deleteModel).toHaveBeenCalledWith(7, 'model-1'),
    )
    expect(await screen.findByText('还没有添加模型')).toBeInTheDocument()
  })

  it('protects a model referenced by workflow settings', async () => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      workflowModels: {
        mode: 'custom',
        outline: { modelEntryId: 'other', reasoningLevel: 'max' },
        document: { modelEntryId: 'model-1', reasoningLevel: 'high' },
      },
    })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    expect(
      await screen.findByRole('button', { name: '删除 gpt-5' }),
    ).toBeDisabled()
  })

  it('prevents deleting the default model', async () => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      conversationDefaults: {
        ...snapshot.conversationDefaults,
        modelEntryId: 'model-1',
      },
    })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByText('gpt-5')

    expect(screen.getByRole('button', { name: '删除 gpt-5' })).toBeDisabled()
    expect(
      screen.getByTitle('默认模型不可删除，请先在会话配置中更换'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('默认模型不可删除，请先在会话配置中更换'),
    ).toBeInTheDocument()
  })
})

it.each([
  ['connected', '连接正常'],
  ['untested', '未测试'],
  ['error', '连接失败'],
] as const)(
  'associates the %s connection state with its model row',
  async (status, label) => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      models: [{ ...snapshot.models[0]!, status }],
    })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    const row = await screen.findByRole('listitem')
    expect(row).toContainElement(screen.getByText(label))
    expect(row).toContainElement(
      screen.getByRole('button', { name: '测试连接 gpt-5' }),
    )
    expect(
      screen.queryByRole('button', { name: '保存设置' }),
    ).not.toBeInTheDocument()
  },
)
