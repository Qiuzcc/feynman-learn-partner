import { withWorkspaceScope } from '@/test/workspace-scope'
import { renderWithProbeRouter } from '@/test/router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ConversationSettings } from './conversation-settings'
import type { ModelEntry, SettingsResponse } from '@/lib/http/rpc-types'

const apiMocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveConversationDefaults: vi.fn(),
}))

vi.mock('./api', () => ({ settingsApi: () => apiMocks }))

const models: ModelEntry[] = [
  {
    id: 'reasoning',
    connectionId: 'connection-1',
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    modelId: 'deepseek-reasoner',
    contextWindow: 1_000_000,
    defaultReasoningLevel: 'high',
    reasoningLevels: ['none', 'high', 'max'],
    status: 'connected',
  },
  {
    id: 'large',
    connectionId: 'connection-1',
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    modelId: 'deepseek-large',
    contextWindow: 500_000,
    reasoningLevels: [],
    status: 'connected',
  },
  {
    id: 'small',
    connectionId: 'connection-1',
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    modelId: 'deepseek-small',
    contextWindow: 128_000,
    reasoningLevels: [],
    status: 'connected',
  },
  {
    id: 'custom',
    connectionId: 'connection-custom',
    providerId: 'custom',
    providerName: '自定义',
    baseUrl: 'https://example.com/v1',
    modelId: 'local-model',
    contextWindow: 1_000_000,
    reasoningLevels: [],
    status: 'connected',
  },
]

const snapshot: SettingsResponse & { version: number } = {
  version: 7,
  models,
  connections: [],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  workflowModels: { mode: 'follow' },
  conversationDefaults: {
    modelEntryId: 'reasoning',
    reasoningLevel: 'high',
    contextUsageLimit: 200_000,
  },
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  providerPresets: [],
}

beforeEach(() => {
  vi.resetAllMocks()
  apiMocks.getSettings.mockResolvedValue(snapshot)
  apiMocks.saveConversationDefaults.mockResolvedValue(snapshot)
})

async function selectModel(
  user: ReturnType<typeof userEvent.setup>,
  id: string,
) {
  await user.selectOptions(screen.getByLabelText('默认模型'), id)
}

describe('ConversationSettings', () => {
  it('shows provider reasoning levels and all supported context tiers', async () => {
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    expect(screen.getByLabelText('思考强度')).toHaveValue('high')
    expect(screen.getAllByRole('option', { name: '关闭' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: '高' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: '最高' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: '200K' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: '400K' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: '1M' })).toHaveLength(1)
    expect(
      screen.getByText('当前模型窗口 1M，已选择 200K 作为历史上限'),
    ).toBeInTheDocument()
  })

  it('filters context tiers to those within a 500K model window', async () => {
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    await selectModel(user, 'large')

    expect(screen.getAllByRole('option', { name: '200K' })).toHaveLength(1)
    expect(screen.getAllByRole('option', { name: '400K' })).toHaveLength(1)
    expect(screen.queryByRole('option', { name: '1M' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('思考强度')).not.toBeInTheDocument()
    expect(
      screen.getByText('当前模型窗口 500K，已选择 200K 作为历史上限'),
    ).toBeInTheDocument()
  })

  it('hides context tiers for a 128K model and saves a null limit', async () => {
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    await selectModel(user, 'small')

    expect(
      screen.queryByLabelText('上下文窗口用量上限'),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '保存设置' }))
    await waitFor(() =>
      expect(apiMocks.saveConversationDefaults).toHaveBeenCalledWith(7, {
        modelEntryId: 'small',
        contextUsageLimit: null,
      }),
    )
  })

  it('hides thinking strength for custom models', async () => {
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    await selectModel(user, 'custom')

    expect(screen.queryByLabelText('思考强度')).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: '高' })).not.toBeInTheDocument()
  })

  it('only offers connected models and defaults to the preset level and 200K', async () => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      models: [...models, { ...models[0]!, id: 'offline', status: 'error' }],
      conversationDefaults: {
        modelEntryId: null,
        reasoningLevel: 'high',
        contextUsageLimit: null,
      },
    })
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    expect(
      screen.queryByRole('option', { name: /deepseek-reasoner.*离线/ }),
    ).not.toBeInTheDocument()
    expect(
      screen.getAllByRole('option', { name: /deepseek-reasoner/ }),
    ).toHaveLength(1)
    expect(
      screen.queryByRole('option', { name: '请选择默认模型' }),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('默认模型')).toHaveValue('reasoning')
    expect(screen.getByLabelText('思考强度')).toHaveValue('high')
    expect(screen.getByLabelText('上下文窗口用量上限')).toHaveValue('200000')
  })

  it('offers AI services instead of saving when no model is connected', async () => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      models: [],
      conversationDefaults: {
        modelEntryId: null,
        reasoningLevel: 'high',
        contextUsageLimit: null,
      },
    })
    const Workspace = withWorkspaceScope()
    const { router } = await renderWithProbeRouter(
      <Workspace>
        <ConversationSettings />
      </Workspace>,
    )
    expect(await screen.findByLabelText('默认模型')).toHaveValue('')
    expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole('link'))
    expect(router.state.location.pathname).toBe('/settings/ai-services')
  })

  it('saves the selected reasoning and context values', async () => {
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    await user.selectOptions(screen.getByLabelText('思考强度'), 'max')
    await user.selectOptions(
      screen.getByLabelText('上下文窗口用量上限'),
      '400000',
    )
    await user.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() =>
      expect(apiMocks.saveConversationDefaults).toHaveBeenCalledWith(7, {
        modelEntryId: 'reasoning',
        reasoningLevel: 'max',
        contextUsageLimit: 400000,
      }),
    )
  })

  it('shows success feedback after saving defaults', async () => {
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    apiMocks.saveConversationDefaults.mockResolvedValueOnce({
      ...snapshot,
      conversationDefaults: {
        ...snapshot.conversationDefaults,
        reasoningLevel: 'max',
      },
    })
    await user.selectOptions(screen.getByLabelText('思考强度'), 'max')
    await user.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '取消更改' }),
      ).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
    expect(screen.getByLabelText('思考强度')).toHaveValue('max')
  })

  it('restores the persisted defaults without saving immediately', async () => {
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    await user.selectOptions(screen.getByLabelText('思考强度'), 'max')
    await user.click(screen.getByRole('button', { name: '取消更改' }))

    expect(screen.getByLabelText('默认模型')).toHaveValue('reasoning')
    expect(screen.getByLabelText('思考强度')).toHaveValue('high')
    expect(screen.getByLabelText('上下文窗口用量上限')).toHaveValue('200000')
    expect(apiMocks.saveConversationDefaults).not.toHaveBeenCalled()
  })

  it('retains selections and shows an error when saving fails', async () => {
    const user = userEvent.setup()
    apiMocks.saveConversationDefaults.mockRejectedValueOnce(
      new Error('保存失败'),
    )
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')

    await user.selectOptions(screen.getByLabelText('思考强度'), 'max')
    await user.click(screen.getByRole('button', { name: '保存设置' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败')
    expect(screen.getByLabelText('思考强度')).toHaveValue('max')
  })
})

it('disables unchanged defaults even after reverting a selection', async () => {
  const user = userEvent.setup()
  render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
  const level = await screen.findByLabelText('思考强度')
  const save = screen.getByRole('button', { name: '保存设置' })
  expect(save).toBeDisabled()
  await user.selectOptions(level, 'max')
  expect(save).toBeEnabled()
  expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
  await user.selectOptions(level, 'high')
  expect(save).toBeDisabled()
})
it.each([null, 'offline'])(
  'allows explicitly saving a fallback for %s',
  async modelEntryId => {
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      conversationDefaults: { ...snapshot.conversationDefaults, modelEntryId },
    })
    const user = userEvent.setup()
    render(<ConversationSettings />, { wrapper: withWorkspaceScope() })
    await screen.findByLabelText('默认模型')
    expect(
      screen.queryByRole('button', { name: '取消更改' }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '保存设置' }))
    expect(apiMocks.saveConversationDefaults).toHaveBeenCalledWith(
      7,
      snapshot.conversationDefaults,
    )
  },
)
