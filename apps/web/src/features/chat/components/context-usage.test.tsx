import { testScope } from '@/test/scope'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ContextCompactResult } from '@feynman-learn-partner/contracts'

import { compactThreadContext } from '../conversations/compact-thread-context'
import { ContextUsageIndicator } from '@/components/assistant-ui/elements/context-usage.aui'

const mocks = vi.hoisted(() => ({
  useContextUsage: vi.fn(),
  onCompacted: vi.fn(),
  compactContext: vi.fn(),
  getContextUsage: vi.fn(),
}))

vi.mock('@/components/assistant-ui/elements/use-context-usage', () => ({
  useContextUsage: mocks.useContextUsage,
}))

vi.mock('@/features/chat/conversations/api', () => ({
  compactContext: mocks.compactContext,
  getContextUsage: mocks.getContextUsage,
}))

function renderIndicator(contextUsageLimit: number, isRunning = false) {
  return render(
    <ContextUsageIndicator
      signal={testScope.signal}
      onCompact={() =>
        compactThreadContext(testScope, 'thread-a', mocks.onCompacted)
      }
      contextUsageLimit={contextUsageLimit}
      isRunning={isRunning}
    />,
  )
}

async function openPanel() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /上下文用量/ }))
  return user
}

beforeEach(() => {
  mocks.useContextUsage.mockReset().mockReturnValue({
    used: 3_420,
    messageId: 'assistant-a',
  })
  mocks.onCompacted.mockReset()
  mocks.compactContext.mockReset()
  mocks.getContextUsage.mockReset().mockResolvedValue({ canCompact: true })
})

describe('ContextUsageIndicator', () => {
  it('renders official runtime usage without requesting the usage endpoint', async () => {
    renderIndicator(6_000)
    await openPanel()

    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '57')
    expect(mocks.getContextUsage).not.toHaveBeenCalled()
  })

  it('shows the real threshold before the first reply', async () => {
    mocks.useContextUsage.mockReturnValue({ used: 0, messageId: '' })
    renderIndicator(200_000)
    await openPanel()
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByRole('meter').getAttribute('aria-valuetext')).toContain(
      '200K',
    )
    expect(screen.getByRole('button', { name: '整理上下文' })).toBeDisabled()
  })

  it('renders a zero state for a new conversation and disables compaction', async () => {
    mocks.useContextUsage.mockReturnValue({ used: 0, messageId: '' })
    renderIndicator(128_000)
    await openPanel()

    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByRole('button', { name: '整理上下文' })).toBeDisabled()
    expect(screen.queryByText('暂无可压缩内容')).not.toBeInTheDocument()
    expect(mocks.getContextUsage).not.toHaveBeenCalled()
  })

  it('warns when usage reaches 80% of the supplied limit', () => {
    mocks.useContextUsage.mockReturnValue({
      used: 102_400,
      messageId: 'assistant-a',
    })
    renderIndicator(128_000)

    expect(screen.getByRole('button', { name: /80%/ })).toHaveAttribute(
      'data-tone',
      'warning',
    )
  })

  it('disables compaction while the assistant is running', async () => {
    renderIndicator(6_000, true)
    const user = await openPanel()

    const button = screen.getByRole('button', { name: '整理上下文' })
    expect(button).toBeDisabled()
    await user.click(button)
    expect(mocks.compactContext).not.toHaveBeenCalled()
  })

  it('disables duplicate compaction and delivers the updated estimate', async () => {
    const user = userEvent.setup()
    let resolveCompact: ((value: ContextCompactResult) => void) | undefined
    mocks.compactContext.mockReturnValue(
      new Promise<ContextCompactResult>(resolve => {
        resolveCompact = resolve
      }),
    )
    renderIndicator(6_000)
    await openPanel()
    const button = screen.getByRole('button', { name: '整理上下文' })

    await user.click(button)
    await user.click(button)

    expect(mocks.compactContext).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()

    await act(async () => {
      resolveCompact?.({
        usage: {
          enabled: true,
          messageTokens: 800,
          messageThreshold: 6_000,
          observationTokens: 0,
          observationThreshold: 40_000,
          isCompacting: false,
          canCompact: true,
          lastObservedAt: null,
          generationCount: 1,
        },
        observed: true,
        reflected: false,
      })
    })

    expect(mocks.onCompacted).toHaveBeenCalledWith(800)
    expect(button).toBeEnabled()
  })

  it('checks server usage before compacting', async () => {
    mocks.getContextUsage.mockResolvedValue({ canCompact: false })
    renderIndicator(6_000)
    const user = await openPanel()
    await user.click(screen.getByRole('button', { name: '整理上下文' }))
    expect(mocks.compactContext).not.toHaveBeenCalled()
  })

  it('keeps the current usage and surfaces compaction failures', async () => {
    mocks.compactContext.mockRejectedValue(new Error('observer failed'))
    renderIndicator(6_000)
    const user = await openPanel()

    await user.click(screen.getByRole('button', { name: '整理上下文' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'observer failed',
    )
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '57')
  })

  it('stays compact when compaction has nothing to do', async () => {
    mocks.compactContext.mockResolvedValue({
      usage: {
        enabled: true,
        messageTokens: 3_420,
        messageThreshold: 6_000,
        observationTokens: 0,
        observationThreshold: 40_000,
        isCompacting: false,
        canCompact: true,
        lastObservedAt: null,
        generationCount: 1,
      },
      observed: false,
      reflected: false,
    })
    renderIndicator(6_000)
    const user = await openPanel()

    await user.click(screen.getByRole('button', { name: '整理上下文' }))

    expect(screen.queryByText('暂无可压缩内容')).not.toBeInTheDocument()
    expect(screen.queryByText('已整理')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '整理上下文' })).toBeDisabled()
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '57')
  })
})
