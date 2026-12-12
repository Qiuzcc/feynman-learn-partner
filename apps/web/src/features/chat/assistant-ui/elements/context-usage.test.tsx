import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ContextCompactResult, ContextUsage } from '@mastra-demo/contracts'
import { compactContext, getContextUsage } from '@/features/chat/api'

import { ContextUsageIndicator } from './context-usage.aui'

vi.mock('@/features/chat/api', () => ({
  getContextUsage: vi.fn(),
  compactContext: vi.fn(),
}))

const getContextUsageMock = vi.mocked(getContextUsage)
const compactContextMock = vi.mocked(compactContext)

function usage(overrides: Partial<ContextUsage> = {}): ContextUsage {
  return {
    enabled: true,
    messageTokens: 3420,
    messageThreshold: 6000,
    observationTokens: 0,
    observationThreshold: 40000,
    isCompacting: false,
    canCompact: true,
    lastObservedAt: null,
    generationCount: 0,
    ...overrides,
  }
}

function renderIndicator(props: Partial<{ isRunning: boolean }> = {}) {
  return render(
    <ContextUsageIndicator
      resourceId="resource-a"
      threadId="thread-a"
      {...props}
    />,
  )
}

beforeEach(() => {
  getContextUsageMock.mockReset()
  compactContextMock.mockReset()
})

describe('ContextUsageIndicator', () => {
  it('shows the rounded usage percent and a normal tone below 80%', async () => {
    getContextUsageMock.mockResolvedValue(usage())

    renderIndicator()

    const trigger = await screen.findByRole('button', {
      name: 'Context usage: 57%',
    })
    expect(trigger).toHaveAttribute('data-tone', 'normal')
  })

  it('warns at or above 80% and turns critical at 100%', async () => {
    getContextUsageMock.mockResolvedValue(usage({ messageTokens: 5400 }))

    const { unmount } = renderIndicator()
    expect(
      await screen.findByRole('button', { name: 'Context usage: 90%' }),
    ).toHaveAttribute('data-tone', 'warning')
    unmount()

    getContextUsageMock.mockResolvedValue(usage({ messageTokens: 6000 }))
    renderIndicator()
    expect(
      await screen.findByRole('button', { name: 'Context usage: 100%' }),
    ).toHaveAttribute('data-tone', 'critical')
  })

  it('treats a zero threshold as zero percent instead of NaN', async () => {
    getContextUsageMock.mockResolvedValue(usage({ messageThreshold: 0 }))

    renderIndicator()

    expect(
      await screen.findByRole('button', { name: 'Context usage: 0%' }),
    ).toBeInTheDocument()
  })

  it('opens a panel with token numbers, remaining budget, and copy', async () => {
    const user = userEvent.setup()
    getContextUsageMock.mockResolvedValue(usage())

    renderIndicator()
    await user.click(
      await screen.findByRole('button', { name: 'Context usage: 57%' }),
    )

    expect(await screen.findByText('3,420 / 6,000 token')).toBeInTheDocument()
    expect(screen.getByText('还能再放约 2,580 token')).toBeInTheDocument()
    expect(screen.getByText('观察笔记 0 / 40,000')).toBeInTheDocument()
    expect(screen.getByText('尚未压缩')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '立即压缩上下文' }),
    ).toBeInTheDocument()
  })

  it('describes the last compaction in relative time', async () => {
    const user = userEvent.setup()
    vi.spyOn(Date, 'now').mockReturnValue(
      new Date('2026-12-10T10:03:00.000Z').getTime(),
    )
    getContextUsageMock.mockResolvedValue(
      usage({
        lastObservedAt: '2026-12-10T10:00:00.000Z',
        generationCount: 2,
      }),
    )

    renderIndicator()
    await user.click(
      await screen.findByRole('button', { name: 'Context usage: 57%' }),
    )

    expect(
      await screen.findByText('上次压缩 3 分钟前 · 第 2 代'),
    ).toBeInTheDocument()
  })

  it('compacts once per click and renders the refreshed usage', async () => {
    const user = userEvent.setup()
    getContextUsageMock.mockResolvedValue(usage())
    let resolveCompact: ((value: ContextCompactResult) => void) | undefined
    compactContextMock.mockReturnValue(
      new Promise<ContextCompactResult>(resolve => {
        resolveCompact = resolve
      }),
    )

    renderIndicator()
    await user.click(
      await screen.findByRole('button', { name: 'Context usage: 57%' }),
    )

    const compactButton = await screen.findByRole('button', {
      name: '立即压缩上下文',
    })
    await user.click(compactButton)
    await user.click(compactButton)

    expect(compactContextMock).toHaveBeenCalledTimes(1)
    expect(compactButton).toBeDisabled()

    await act(async () => {
      resolveCompact?.({
        usage: usage({
          messageTokens: 800,
          lastObservedAt: '2026-12-10T10:00:00.000Z',
          generationCount: 1,
        }),
        observed: true,
        reflected: false,
      })
    })

    expect(await screen.findByText('已压缩')).toBeInTheDocument()
    expect(screen.getByText('800 / 6,000 token')).toBeInTheDocument()
  })

  it('reports nothing to compact and disables the button', async () => {
    const user = userEvent.setup()
    getContextUsageMock.mockResolvedValue(usage())
    compactContextMock.mockResolvedValue({
      usage: usage(),
      observed: false,
      reflected: false,
    })

    renderIndicator()
    await user.click(
      await screen.findByRole('button', { name: 'Context usage: 57%' }),
    )
    await user.click(
      await screen.findByRole('button', { name: '立即压缩上下文' }),
    )

    expect(await screen.findByText('暂无可压缩内容')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '立即压缩上下文' }),
    ).toBeDisabled()
  })

  it('disables compaction for an empty thread and explains why', async () => {
    const user = userEvent.setup()
    getContextUsageMock.mockResolvedValue(
      usage({ messageTokens: 0, canCompact: false }),
    )

    renderIndicator()
    await user.click(
      await screen.findByRole('button', { name: 'Context usage: 0%' }),
    )

    expect(
      await screen.findByRole('button', { name: '立即压缩上下文' }),
    ).toBeDisabled()
    expect(screen.getByText('暂无可压缩内容')).toBeInTheDocument()
  })

  it('keeps the compaction error when a later usage read succeeds', async () => {
    const user = userEvent.setup()
    getContextUsageMock.mockResolvedValue(usage())
    compactContextMock.mockRejectedValue(new Error('observer failed'))

    let resolveLateRead: ((value: ContextUsage) => void) | undefined
    const lateRead = new Promise<ContextUsage>(resolve => {
      resolveLateRead = resolve
    })
    renderIndicator()
    await screen.findByRole('button', { name: 'Context usage: 57%' })
    getContextUsageMock.mockReturnValueOnce(lateRead)
    await user.click(screen.getByRole('button', { name: 'Context usage: 57%' }))
    await user.click(
      await screen.findByRole('button', { name: '立即压缩上下文' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'observer failed',
    )

    await act(async () => {
      resolveLateRead?.(usage())
    })

    expect(screen.getByRole('alert')).toHaveTextContent('observer failed')
  })

  it('surfaces a compaction failure and keeps the previous numbers', async () => {
    const user = userEvent.setup()
    getContextUsageMock.mockResolvedValue(usage())
    compactContextMock.mockRejectedValue(new Error('observer failed'))

    renderIndicator()
    await user.click(
      await screen.findByRole('button', { name: 'Context usage: 57%' }),
    )
    await user.click(
      await screen.findByRole('button', { name: '立即压缩上下文' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'observer failed',
    )
    expect(screen.getByText('3,420 / 6,000 token')).toBeInTheDocument()
  })

  it('renders nothing when observational memory is unavailable', async () => {
    getContextUsageMock.mockResolvedValue(usage({ enabled: false }))

    renderIndicator()

    await waitFor(() => expect(getContextUsageMock).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /Context usage/ })).toBeNull()
  })

  it('ignores a late response from a previous thread', async () => {
    let resolveFirst: ((value: ContextUsage) => void) | undefined
    const first = new Promise<ContextUsage>(resolve => {
      resolveFirst = resolve
    })
    getContextUsageMock.mockReturnValueOnce(first)
    getContextUsageMock.mockResolvedValue(usage({ messageTokens: 800 }))

    const { rerender } = render(
      <ContextUsageIndicator resourceId="resource-a" threadId="thread-a" />,
    )
    rerender(
      <ContextUsageIndicator resourceId="resource-a" threadId="thread-b" />,
    )

    expect(
      await screen.findByRole('button', { name: 'Context usage: 13%' }),
    ).toBeInTheDocument()

    await act(async () => {
      resolveFirst?.(usage())
    })

    expect(
      screen.getByRole('button', { name: 'Context usage: 13%' }),
    ).toBeInTheDocument()
  })

  it('refetches when a run finishes', async () => {
    getContextUsageMock.mockResolvedValue(usage())

    const { rerender } = render(
      <ContextUsageIndicator
        resourceId="resource-a"
        threadId="thread-a"
        isRunning
      />,
    )
    await screen.findByRole('button', { name: 'Context usage: 57%' })

    rerender(
      <ContextUsageIndicator
        resourceId="resource-a"
        threadId="thread-a"
        isRunning={false}
      />,
    )

    await waitFor(() => expect(getContextUsageMock).toHaveBeenCalledTimes(2))
  })
})
