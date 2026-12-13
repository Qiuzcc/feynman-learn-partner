import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { describe, expect, it, vi } from 'vitest'

import { Assistant } from './assistant'

vi.mock('@/features/chat/assistant-ui/elements/context-usage.aui', () => ({
  ContextUsageIndicator: () => null,
}))

vi.mock('@/features/chat/api', () => ({
  getConversationMessages: vi.fn().mockResolvedValue({
    messages: [],
    hasMore: false,
    nextCursor: null,
  }),
}))

function AssistantHarness() {
  const runtime = useChatRuntime({ id: 'thread-a', messages: [] })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialPage={{ hasMore: false, nextCursor: null }}
        canStartRun
      />
    </AssistantRuntimeProvider>
  )
}

describe('Assistant composer', () => {
  it('keeps the welcome suggestions region mounted but hidden while typing', async () => {
    const user = userEvent.setup()
    const { container } = render(<AssistantHarness />)
    const suggestions = container.querySelector(
      '.aui-thread-welcome-suggestions',
    )

    expect(suggestions).toHaveAttribute('aria-hidden', 'false')

    await user.type(screen.getByLabelText('Message input'), 'a')

    expect(container.querySelector('.aui-thread-welcome-suggestions')).toBe(
      suggestions,
    )
    expect(suggestions).toHaveAttribute('aria-hidden', 'true')
  })
})
