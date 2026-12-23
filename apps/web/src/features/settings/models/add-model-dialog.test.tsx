import { withWorkspaceScope } from '@/test/workspace-scope'
import { render, screen, waitFor, within } from '@testing-library/react'
import { ConversationApiError } from '@/lib/http/request'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AddModelDialog } from './add-model-dialog'
import type { ModelEntry, SettingsResponse } from '@/lib/http/rpc-types'

const apiMocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  createModels: vi.fn(),
  connectServices: vi.fn(),
}))

vi.mock('../api', () => ({ settingsApi: () => apiMocks }))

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
  providerPresets: [
    {
      id: 'deepseek',
      displayName: 'DeepSeek',
      shortName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKeyUrl: 'https://example.com/keys',
      enabled: true,
      models: [
        {
          id: 'deepseek-chat',
          displayName: 'DeepSeek Chat',
          contextWindow: 200000,
          reasoningLevels: ['none', 'high'],
        },
        {
          id: 'deepseek-reasoner',
          displayName: 'DeepSeek Reasoner',
          contextWindow: 400000,
          reasoningLevels: ['high', 'max'],
        },
      ],
    },
  ],
}

beforeEach(() => {
  vi.resetAllMocks()
  apiMocks.getSettings.mockResolvedValue(snapshot)
  apiMocks.createModels.mockResolvedValue(snapshot)
})

function renderDialog(settings: Partial<SettingsResponse> = {}) {
  const props = {
    open: true,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    initial: { ...snapshot, ...settings },
  }
  const view = render(<AddModelDialog {...props} />, {
    wrapper: withWorkspaceScope(),
  })
  return { ...view, props }
}

function existingModel(modelId: string): ModelEntry {
  return {
    id: `model-${modelId}`,
    connectionId: 'connection-1',
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    modelId,
    reasoningLevels: [],
    status: 'connected' as const,
  }
}

describe('AddModelDialog', () => {
  it('keeps the provider placeholder selected until an explicit choice', async () => {
    const user = userEvent.setup()
    renderDialog()
    await screen.findByRole('option', { name: 'DeepSeek' })

    expect(screen.getByRole('combobox', { name: '供应商' })).toHaveValue('')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    expect(screen.getByRole('button', { name: '保存模型' })).toBeDisabled()

    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    expect(screen.getByRole('combobox', { name: '供应商' })).toHaveValue(
      'deepseek',
    )
    expect(
      screen.getByRole('checkbox', { name: /deepseek-chat/ }),
    ).toBeEnabled()
    expect(screen.getByRole('button', { name: '保存模型' })).toBeDisabled()
    expect(screen.getByRole('link', { name: '获取 API Key' })).toHaveAttribute(
      'href',
      'https://example.com/keys',
    )
    expect(
      screen.queryByRole('link', { name: /获取 DeepSeek API Key/ }),
    ).not.toBeInTheDocument()
  })

  it('loads presets, supports multi-select and toggles API key visibility', async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    const firstModel = await screen.findByRole('checkbox', {
      name: /deepseek-chat/,
    })
    await user.click(firstModel)
    await user.click(
      screen.getByRole('checkbox', { name: /deepseek-reasoner/ }),
    )
    const key = screen.getByLabelText('API Key')
    expect(key).toHaveAccessibleName('API Key')
    expect(key).toHaveAttribute('type', 'password')
    await user.type(key, 'secret-key')
    const showButton = screen.getByRole('button', { name: '显示 API Key' })
    expect(showButton.textContent).toBe('')
    expect(showButton).toHaveAttribute('title', '显示 API Key')
    await user.click(showButton)
    expect(key).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: '隐藏 API Key' }))
    expect(key).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: '保存模型' }))
    await waitFor(() =>
      expect(apiMocks.createModels).toHaveBeenCalledWith(7, {
        providerId: 'deepseek',
        providerName: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'secret-key',
        models: [
          {
            modelId: 'deepseek-chat',
            contextWindow: 200000,
            reasoningLevels: ['none', 'high'],
          },
          {
            modelId: 'deepseek-reasoner',
            contextWindow: 400000,
            reasoningLevels: ['high', 'max'],
          },
        ],
      }),
    )
  })

  it('disables all models and save when every preset model is already added', async () => {
    const user = userEvent.setup()
    renderDialog({
      models: [
        existingModel('deepseek-chat'),
        existingModel('deepseek-reasoner'),
      ],
    })

    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    const checkboxes = await screen.findAllByRole('checkbox')
    expect(checkboxes).toHaveLength(2)
    for (const checkbox of checkboxes) expect(checkbox).toBeDisabled()
    expect(screen.getByRole('button', { name: '保存模型' })).toBeDisabled()
    expect(screen.getByText('该供应商下的模型均已添加')).toBeInTheDocument()
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    expect(screen.getByRole('button', { name: '保存模型' })).toBeDisabled()
    expect(apiMocks.createModels).not.toHaveBeenCalled()
  })

  it('allows only available models when some preset models already exist', async () => {
    const user = userEvent.setup()
    renderDialog({ models: [existingModel('deepseek-chat')] })

    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    expect(
      await screen.findByRole('checkbox', { name: /deepseek-chat/ }),
    ).toBeDisabled()
    const available = screen.getByRole('checkbox', {
      name: /deepseek-reasoner/,
    })
    expect(available).toBeEnabled()
    await user.click(available)
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))

    await waitFor(() =>
      expect(apiMocks.createModels).toHaveBeenCalledWith(
        7,
        expect.objectContaining({
          models: [
            {
              modelId: 'deepseek-reasoner',
              contextWindow: 400000,
              reasoningLevels: ['high', 'max'],
            },
          ],
        }),
      ),
    )
  })

  it('filters models loaded with presets by the matching connection', async () => {
    const user = userEvent.setup()
    apiMocks.getSettings.mockResolvedValue({
      ...snapshot,
      models: [existingModel('deepseek-chat')],
    })
    render(<AddModelDialog open onClose={vi.fn()} onSaved={vi.fn()} />, {
      wrapper: withWorkspaceScope(),
    })

    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    expect(
      await screen.findByRole('checkbox', { name: /deepseek-chat/ }),
    ).toBeDisabled()
    expect(
      screen.getByRole('checkbox', { name: /deepseek-reasoner/ }),
    ).toBeEnabled()
  })

  it('retries loading provider presets after a failure', async () => {
    const user = userEvent.setup()
    apiMocks.getSettings.mockRejectedValue(new Error('offline'))
    render(<AddModelDialog open onClose={vi.fn()} onSaved={vi.fn()} />, {
      wrapper: withWorkspaceScope(),
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('offline')
    const before = apiMocks.getSettings.mock.calls.length
    apiMocks.getSettings.mockResolvedValue(snapshot)
    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(apiMocks.getSettings).toHaveBeenCalledTimes(before + 1)
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    expect(
      await screen.findByRole('checkbox', { name: /deepseek-chat/ }),
    ).toBeEnabled()
  })

  it('offers only context window in custom advanced configuration', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await screen.findByRole('checkbox', { name: /deepseek-chat/ })

    await user.click(screen.getByRole('tab', { name: '自定义' }))
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/思考强度/)).not.toBeInTheDocument()
    expect(screen.queryByText(/推理/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '测试连接' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByLabelText('上下文窗口')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /高级配置/ }))
    const contextWindow = screen.getByLabelText('上下文窗口')
    expect(contextWindow).toHaveAttribute('type', 'number')
    expect(screen.queryByLabelText(/思考强度/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '测试连接' }),
    ).not.toBeInTheDocument()
  })

  it('trims and deduplicates custom model IDs and sends only custom context window', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await screen.findByRole('checkbox', { name: /deepseek-chat/ })
    await user.click(screen.getByRole('tab', { name: '自定义' }))

    await user.type(
      screen.getByLabelText('Base URL'),
      'https://models.example.com/v1',
    )
    await user.type(
      screen.getByLabelText('模型名称'),
      ' local-model , cloud-model, local-model ',
    )
    await user.click(screen.getByRole('button', { name: /高级配置/ }))
    await user.type(screen.getByLabelText('上下文窗口'), '64000')
    await user.type(screen.getByLabelText('API Key'), 'custom-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))

    await waitFor(() =>
      expect(apiMocks.createModels).toHaveBeenCalledWith(7, {
        providerId: 'custom',
        providerName: '自定义',
        baseUrl: 'https://models.example.com/v1',
        apiKey: 'custom-key',
        models: [
          { modelId: 'local-model', contextWindow: 64000 },
          { modelId: 'cloud-model', contextWindow: 64000 },
        ],
      }),
    )
  })

  it('disables save until required fields are valid and prevents duplicate submission', async () => {
    const user = userEvent.setup()
    const { props } = renderDialog()
    const save = screen.getByRole('button', { name: '保存模型' })
    expect(save).toBeDisabled()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await screen.findByRole('checkbox', { name: /deepseek-chat/ })
    await user.click(screen.getByRole('checkbox', { name: /deepseek-chat/ }))
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    expect(save).toBeEnabled()

    let resolveSave!: (value: SettingsResponse) => void
    apiMocks.createModels.mockReturnValueOnce(
      new Promise(resolve => {
        resolveSave = resolve
      }),
    )
    await user.click(save)
    expect(save).toBeDisabled()
    await user.click(save)
    expect(apiMocks.createModels).toHaveBeenCalledTimes(1)
    resolveSave(snapshot)
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1))
  })

  it('shows save errors, retains input and keeps the dialog open', async () => {
    const user = userEvent.setup()
    apiMocks.createModels.mockRejectedValueOnce(new Error('模型测试失败'))
    const { props } = renderDialog()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await screen.findByRole('checkbox', { name: /deepseek-chat/ })
    await user.click(screen.getByRole('checkbox', { name: /deepseek-chat/ }))
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))

    const dialog = screen.getByRole('dialog', { name: '添加模型' })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '模型测试失败',
    )
    expect(within(dialog).getByLabelText('API Key')).toHaveValue('secret-key')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onSaved).not.toHaveBeenCalled()
    expect(
      within(dialog).getByRole('button', { name: '保存模型' }),
    ).toBeEnabled()
  })

  it('renders sanitized per-model batch failures', async () => {
    const user = userEvent.setup()
    apiMocks.createModels.mockRejectedValueOnce(
      new ConversationApiError('reasoner failed', 502, [
        { modelId: 'deepseek-chat', success: true },
        {
          modelId: 'deepseek-reasoner',
          success: false,
          error: 'quota exhausted',
        },
      ]),
    )
    renderDialog()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await user.click(
      await screen.findByRole('checkbox', { name: /deepseek-chat/ }),
    )
    await user.click(
      screen.getByRole('checkbox', { name: /deepseek-reasoner/ }),
    )
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))
    const results = await screen.findByRole('list', { name: '逐模型测试结果' })
    expect(
      within(results).getByText(/deepseek-chat：连接成功/),
    ).toBeInTheDocument()
    expect(
      within(results).getByText(/deepseek-reasoner：quota exhausted/),
    ).toBeInTheDocument()
  })

  it('asks before discarding entered values and keeps the dialog when cancelled', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { props } = renderDialog()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await screen.findByRole('checkbox', { name: /deepseek-chat/ })
    await user.type(screen.getByLabelText('API Key'), 'secret-key')

    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(props.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '添加模型' })).toBeInTheDocument()
    confirm.mockRestore()
  })

  it('calls onSaved then onClose after a successful save', async () => {
    const user = userEvent.setup()
    const { props } = renderDialog()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '供应商' }),
      'deepseek',
    )
    await screen.findByRole('checkbox', { name: /deepseek-chat/ })
    await user.click(screen.getByRole('checkbox', { name: /deepseek-chat/ }))
    await user.type(screen.getByLabelText('API Key'), 'secret-key')
    await user.click(screen.getByRole('button', { name: '保存模型' }))

    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith(snapshot))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(props.onSaved.mock.invocationCallOrder[0]).toBeLessThan(
      props.onClose.mock.invocationCallOrder[0]!,
    )
  })
})

it('火山引擎仅列出自研模型时也提示先开通服务', async () => {
  const user = userEvent.setup()
  renderDialog({
    providerPresets: [
      {
        ...snapshot.providerPresets[0]!,
        id: 'volcengine',
        displayName: '火山引擎',
        models: [{ id: 'seed' }],
      },
    ],
  })
  await user.selectOptions(screen.getByLabelText('供应商'), 'volcengine')
  expect(screen.getByText(/在火山方舟控制台开通所选模型的服务/)).toBeVisible()
})

it('百炼按模型多选，复用已有工作空间且不提交默认值', async () => {
  const user = userEvent.setup()
  apiMocks.connectServices.mockResolvedValue({
    settings: snapshot,
    results: [{ service: 'models', status: 'saved' }],
  })
  renderDialog({
    providerPresets: [
      {
        ...snapshot.providerPresets[0]!,
        id: 'bailian',
        displayName: '百炼',
        models: [{ id: 'qwen' }, { id: 'glm', family: 'GLM' }],
      },
    ],
    reusableConnections: [
      {
        provider: 'bailian',
        connectionId: 'existing',
        workspaceId: 'ws',
        services: ['speech'],
      },
    ],
  })
  await user.selectOptions(screen.getByLabelText('供应商'), 'bailian')
  expect(screen.queryByText(/火山方舟控制台/)).toBeNull()
  await user.click(screen.getByText('第三方模型'))
  expect(screen.getByText(/需先在阿里云百炼控制台开通/)).toBeVisible()
  await user.click(screen.getByLabelText('qwen'))
  expect(screen.queryByLabelText('API Key')).toBeNull()
  await user.click(screen.getByRole('button', { name: '保存模型' }))
  expect(apiMocks.connectServices).toHaveBeenCalledWith(7, {
    provider: 'bailian',
    modelIds: ['qwen'],
    speech: false,
    webSearch: false,
    credentials: { shared: { connectionId: 'existing' } },
  })
})
