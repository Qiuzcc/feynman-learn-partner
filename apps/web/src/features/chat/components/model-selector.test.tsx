import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ModelEntry } from '@/lib/http/rpc-types'
import { ModelSelector } from './model-selector'

const navigate = vi.hoisted(() => vi.fn())
const retry = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))

const gpt: ModelEntry = {
  id: 'gpt',
  connectionId: 'c',
  providerId: 'openai',
  providerName: 'OpenAI',
  baseUrl: 'https://example.com',
  modelId: 'gpt',
  contextWindow: 400_000,
  defaultReasoningLevel: 'high',
  reasoningLevels: ['none', 'high', 'max'],
  status: 'connected',
}
const claude: ModelEntry = {
  ...gpt,
  id: 'claude',
  providerName: 'Anthropic',
  modelId: 'claude',
  reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
  defaultReasoningLevel: 'max',
  contextWindow: 200_000,
}
const custom: ModelEntry = {
  id: 'custom',
  connectionId: 'c',
  providerId: 'custom',
  providerName: '自定义',
  baseUrl: 'https://example.com',
  modelId: 'local',
  reasoningLevels: [],
  status: 'connected',
}
const config = {
  modelEntryId: 'gpt',
  reasoningLevel: 'high' as const,
  contextUsageLimit: 200_000,
}

function props(overrides: Partial<Parameters<typeof ModelSelector>[0]> = {}) {
  return {
    onRetry: retry,
    modelConfig: config,
    models: [gpt, claude, custom],
    status: 'ready' as const,
    onChange: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  }
}

beforeEach(() => {
  navigate.mockReset()
  retry.mockReset()
})

describe('ModelSelector', () => {
  it('同名 GLM 按接入平台区分，切换时提交对应条目 ID', async () => {
    const user = userEvent.setup()
    const models = [
      { providerId: 'glm', providerName: '智谱 GLM', modelId: 'glm-5.4' },
      { providerId: 'bailian', providerName: '阿里云百炼', modelId: 'glm-5.4' },
      {
        providerId: 'volcengine',
        providerName: '火山方舟',
        modelId: 'glm-5-4-261123',
      },
    ].map((m, i) => ({
      ...custom,
      ...m,
      displayName: 'GLM-5.4',
      id: 'entry-' + i,
      connectionId: 'connection-' + i,
    }))
    const input = props({
      models,
      modelConfig: {
        modelEntryId: 'entry-1',
        reasoningLevel: null,
        contextUsageLimit: null,
      },
    })
    render(<ModelSelector {...input} />)
    await user.click(
      screen.getByRole('button', { name: /GLM-5.4.*阿里云百炼/ }),
    )
    expect(screen.getAllByRole('radio', { name: /GLM-5.4/ })).toHaveLength(3)
    await user.click(screen.getByRole('radio', { name: /GLM-5.4.*火山方舟/ }))
    await waitFor(() =>
      expect(input.onChange).toHaveBeenCalledWith(
        expect.objectContaining({ modelEntryId: 'entry-2' }),
      ),
    )
  })

  it('only dismisses on an outside click, not Escape or focus changes', async () => {
    const user = userEvent.setup()
    render(
      <>
        <ModelSelector {...props()} />
        <button>outside</button>
      </>,
    )
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    const outside = screen.getByRole('button', { name: 'outside' })
    await act(async () => outside.focus())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(outside)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('saves the 1M tier for a model with exactly one million tokens', async () => {
    const user = userEvent.setup()
    const value = props({ models: [{ ...gpt, contextWindow: 1_000_000 }] })
    render(<ModelSelector {...value} />)
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    await user.click(screen.getByRole('radio', { name: '1M' }))
    expect(value.onChange).toHaveBeenCalledWith({
      ...config,
      contextUsageLimit: 1_000_000,
    })
  })

  it('opens the current model settings', async () => {
    const user = userEvent.setup()
    render(<ModelSelector {...props()} />)
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /gpt/i })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('没有搜索框时打开面板聚焦当前模型，避免滚回第一项', async () => {
    const user = userEvent.setup()
    render(
      <ModelSelector
        {...props({ modelConfig: { ...config, modelEntryId: 'claude' } })}
      />,
    )
    await user.click(screen.getByRole('button', { name: /claude/i }))
    const selected = screen.getByRole('radio', { name: /claude/i })
    await waitFor(() => expect(selected).toHaveFocus())
  })

  it('打开后收到会话配置时，将被遮挡的模型完整滚入列表可见区', async () => {
    const user = userEvent.setup()
    const input = props({ modelConfig: null })
    const { rerender } = render(<ModelSelector {...input} />)
    await user.click(screen.getByRole('button', { name: '选择模型' }))
    const list = screen.getByRole('radiogroup', { name: '模型' })
    const row = within(list).getByRole('radio', { name: /claude/i })
    // jsdom 不计算布局，模拟第二行仅露出上半部分。
    Object.defineProperty(list, 'clientHeight', { value: 90 })
    Object.defineProperties(row, {
      offsetTop: { value: 60 },
      offsetHeight: { value: 60 },
    })
    rerender(
      <ModelSelector
        {...input}
        modelConfig={{ ...config, modelEntryId: 'claude' }}
      />,
    )
    expect(list.scrollTop).toBeLessThanOrEqual(row.offsetTop)
    expect(list.scrollTop + list.clientHeight).toBeGreaterThanOrEqual(
      row.offsetTop + row.offsetHeight,
    )
  })

  it('writes the full triple when the model changes', async () => {
    const user = userEvent.setup()
    const value = props()
    render(<ModelSelector {...value} />)
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    await user.click(screen.getByRole('radio', { name: /claude/i }))
    expect(value.onChange).toHaveBeenCalledWith({
      modelEntryId: 'claude',
      reasoningLevel: 'max',
      contextUsageLimit: 200_000,
    })
  })

  it('only offers supported levels and saves the selected native effort', async () => {
    const user = userEvent.setup()
    const value = props({ modelConfig: { ...config, modelEntryId: 'claude' } })
    render(<ModelSelector {...value} />)
    await user.click(screen.getByRole('button', { name: /claude/i }))
    const group = within(screen.getByRole('radiogroup', { name: '思考强度' }))
    expect(group.queryByRole('radio', { name: '关闭' })).not.toBeInTheDocument()
    await user.click(group.getByRole('radio', { name: '极高' }))
    expect(value.onChange).toHaveBeenCalledWith({
      ...config,
      modelEntryId: 'claude',
      reasoningLevel: 'xhigh',
    })
  })

  it('hides unsupported sections', async () => {
    const user = userEvent.setup()
    render(
      <ModelSelector
        {...props({
          modelConfig: {
            ...config,
            modelEntryId: 'custom',
            reasoningLevel: null,
            contextUsageLimit: null,
          },
        })}
      />,
    )
    await user.click(screen.getByRole('button', { name: /local/i }))
    expect(
      screen.queryByRole('radio', { name: '最高' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('radio', { name: '400K' }),
    ).not.toBeInTheDocument()
  })

  it('disables tiers above the model window', async () => {
    const user = userEvent.setup()
    render(
      <ModelSelector
        {...props({ modelConfig: { ...config, modelEntryId: 'claude' } })}
      />,
    )
    await user.click(screen.getByRole('button', { name: /claude/i }))
    expect(screen.getByRole('radio', { name: '1M' })).toBeDisabled()
  })

  it('normalizes a stale snapshot for display without writing', async () => {
    const user = userEvent.setup()
    const value = props({
      models: [
        {
          ...gpt,
          defaultReasoningLevel: 'high',
          reasoningLevels: ['none', 'high'],
        },
      ],
    })
    render(
      <ModelSelector
        {...value}
        modelConfig={{
          ...config,
          reasoningLevel: 'max',
          contextUsageLimit: 1_000_000,
        }}
      />,
    )
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    expect(screen.getByRole('radio', { name: '高' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: '200K' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(value.onChange).not.toHaveBeenCalled()
  })

  it('renders a static row only when the single model is current', async () => {
    const user = userEvent.setup()
    const view = render(<ModelSelector {...props({ models: [gpt] })} />)
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    expect(
      screen.queryByRole('radio', { name: /gpt/i }),
    ).not.toBeInTheDocument()
    view.unmount()
    render(<ModelSelector {...props({ models: [claude] })} />)
    await user.click(screen.getByRole('button', { name: '选择模型' }))
    expect(screen.getByRole('radio', { name: /claude/i })).toBeInTheDocument()
  })

  it('filters many models and keeps search focus', async () => {
    const user = userEvent.setup()
    const models = Array.from({ length: 9 }, (_, index) => ({
      ...gpt,
      id: `m${index}`,
      modelId: `model-${index}`,
    }))
    render(
      <ModelSelector
        {...props({ models, modelConfig: { ...config, modelEntryId: 'm0' } })}
      />,
    )
    await user.click(screen.getByRole('button', { name: /model-0/i }))
    const search = screen.getByRole('searchbox')
    await user.type(search, 'model-8')
    expect(
      within(screen.getByRole('radiogroup', { name: '模型' })).getAllByRole(
        'radio',
      ),
    ).toHaveLength(1)
    expect(search).toHaveFocus()

    const trigger = screen.getByRole('button', { name: /model-0/i })
    await user.click(trigger)
    await user.click(trigger)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.getByRole('radio', { name: /model-0/i })).toBeVisible()
  })

  it('opens AI services when there are no connected models', async () => {
    const user = userEvent.setup()
    render(<ModelSelector {...props({ models: [], modelConfig: null })} />)
    await user.click(screen.getByRole('button'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button'))
    expect(navigate).toHaveBeenCalledWith({ to: '/settings/ai-services' })
  })

  it('rolls back and shows a local error on failure', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn(async () => ({
      ok: false as const,
      message: 'offline',
    }))
    render(<ModelSelector {...props({ onChange })} />)
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    await user.click(screen.getByRole('radio', { name: /claude/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('offline')
    expect(screen.getByRole('radio', { name: /gpt/i })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('ignores a stale response', async () => {
    const user = userEvent.setup()
    let resolveFirst!: (value: { ok: false; message: string }) => void
    const onChange = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirst = resolve
          }),
      )
      .mockResolvedValueOnce({ ok: true })
    render(<ModelSelector {...props({ onChange })} />)
    await user.click(screen.getByRole('button', { name: /gpt/i }))
    await user.click(screen.getByRole('radio', { name: /claude/i }))
    await user.click(screen.getByRole('radio', { name: /自定义/i }))
    resolveFirst({ ok: false, message: 'late failure' })
    await waitFor(() =>
      expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
    )
    expect(
      within(screen.getByRole('dialog')).getByRole('radio', {
        name: /自定义/i,
      }),
    ).toHaveAttribute('aria-checked', 'true')
  })

  it('shows a retry action when model options fail to load', async () => {
    const user = userEvent.setup()
    render(<ModelSelector {...props({ status: 'error' })} />)
    await user.click(screen.getByRole('button'))
    expect(
      screen.queryByRole('button', { name: /AI 服务/ }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('shows a loading state without model rows', async () => {
    const user = userEvent.setup()
    render(
      <ModelSelector {...props({ status: 'loading', modelConfig: null })} />,
    )
    await user.click(screen.getByRole('button'))
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})
