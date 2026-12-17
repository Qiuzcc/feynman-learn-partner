import { testScope } from '@/test/scope'
import { AssistantRuntimeProvider, useAuiState } from '@assistant-ui/react'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import type { UIMessage } from 'ai'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  HistoryPagingProvider,
  useHistoryPaging,
  type HistoryPage,
} from './history-paging'

const apiMocks = vi.hoisted(() => ({ getConversationMessages: vi.fn() }))

vi.mock('@/features/chat/conversations/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

function message(id: string, text: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text }] }
}

function Probe() {
  const { hasEarlier, isLoadingEarlier, error, loadEarlier, retryEarlier } =
    useHistoryPaging()
  const ids = useAuiState(state =>
    state.thread.messages.map(item => item.id).join(','),
  )
  const texts = useAuiState(state =>
    state.thread.messages
      .map(item =>
        item.parts
          .filter(part => part.type === 'text')
          .map(part => part.text)
          .join(''),
      )
      .join('|'),
  )

  return (
    <div>
      <span data-testid="ids">{ids}</span>
      <span data-testid="texts">{texts}</span>
      <span data-testid="has-earlier">{String(hasEarlier)}</span>
      <span data-testid="loading">{String(isLoadingEarlier)}</span>
      <span data-testid="error">{error ?? ''}</span>
      <button type="button" onClick={loadEarlier}>
        load
      </button>
      <button type="button" onClick={retryEarlier}>
        retry
      </button>
    </div>
  )
}

function Harness({ initialPage }: { initialPage: HistoryPage }) {
  const runtime = useChatRuntime({
    id: 'thread-a',
    messages: [message('m1', 'hello')],
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <HistoryPagingProvider
        scope={testScope}
        threadId="thread-a"
        initialPage={initialPage}
      >
        <Probe />
      </HistoryPagingProvider>
    </AssistantRuntimeProvider>
  )
}

describe('HistoryPagingProvider', () => {
  beforeEach(() => {
    apiMocks.getConversationMessages.mockReset()
  })

  it('prepends the older page and updates the cursor', async () => {
    const user = userEvent.setup()
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [message('m0', 'older'), message('m1', 'hello')],
      hasMore: false,
      nextCursor: null,
    })

    render(
      <Harness
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:02.000Z' }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'load' }))

    await waitFor(() =>
      expect(screen.getByTestId('ids')).toHaveTextContent('m0,m1'),
    )
    expect(screen.getByTestId('has-earlier')).toHaveTextContent('false')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledWith(
      testScope,
      'thread-a',
      { limit: 50, before: '2026-01-01T00:00:02.000Z' },
    )
  })

  it('keeps the cursor and shows an error when the page fails', async () => {
    const user = userEvent.setup()
    apiMocks.getConversationMessages
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({
        messages: [message('m0', 'older')],
        hasMore: false,
        nextCursor: null,
      })

    render(
      <Harness
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:02.000Z' }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'load' }))
    await waitFor(() =>
      expect(screen.getByTestId('error')).toHaveTextContent('boom'),
    )
    expect(screen.getByTestId('ids')).toHaveTextContent('m1')

    await user.click(screen.getByRole('button', { name: 'retry' }))
    await waitFor(() =>
      expect(screen.getByTestId('ids')).toHaveTextContent('m0,m1'),
    )
    expect(apiMocks.getConversationMessages).toHaveBeenLastCalledWith(
      testScope,
      'thread-a',
      { limit: 50, before: '2026-01-01T00:00:02.000Z' },
    )
  })

  it('does not request when there is no earlier page', async () => {
    const user = userEvent.setup()

    render(<Harness initialPage={{ hasMore: false, nextCursor: null }} />)

    await user.click(screen.getByRole('button', { name: 'load' }))

    expect(apiMocks.getConversationMessages).not.toHaveBeenCalled()
  })

  it('renders persisted error parts from older pages as text', async () => {
    const user = userEvent.setup()
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [
        {
          id: 'm0',
          role: 'assistant',
          parts: [
            {
              type: 'error',
              error: { name: 'Error', message: 'older failure' },
            },
          ],
        } as unknown as UIMessage,
      ],
      hasMore: false,
      nextCursor: null,
    })

    render(
      <Harness
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:02.000Z' }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'load' }))

    await waitFor(() =>
      expect(screen.getByTestId('texts')).toHaveTextContent(
        'Error: older failure',
      ),
    )
  })
})
