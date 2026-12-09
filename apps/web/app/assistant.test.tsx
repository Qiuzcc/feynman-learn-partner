import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Assistant } from './assistant'

const initialMessages: UIMessage[] = [
  {
    id: 'message-user',
    role: 'user',
    parts: [{ type: 'text', text: 'Search DeepSeek news' }],
  },
  {
    id: 'message-assistant',
    role: 'assistant',
    parts: [
      { type: 'text', text: 'I found one result.' },
      {
        type: 'tool-web-search',
        toolCallId: 'call-1',
        state: 'output-available',
        input: { query: 'DeepSeek news' },
        output: { results: [] },
      },
    ],
  },
]

describe('Assistant', () => {
  it('renders seeded text and an inspectable completed tool call', async () => {
    const user = userEvent.setup()
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        onFinish={vi.fn()}
      />,
    )

    expect(screen.getByText('Search DeepSeek news')).toBeInTheDocument()
    expect(screen.getByText('I found one result.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '1 tool call' }))
    const toolTrigger = screen.getByRole('button', {
      name: /Used tool: web-search/,
    })
    await user.click(toolTrigger)

    const toolDetails = toolTrigger.closest(
      '[data-slot="tool-fallback-root"]',
    )
    expect(toolDetails).toHaveTextContent('query')
    expect(toolDetails).toHaveTextContent('DeepSeek news')
    expect(toolDetails).toHaveTextContent('results')
    expect(toolDetails).toHaveTextContent('[]')
  })

  it('renders a persisted error part after history reload', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorMessage = {
      id: 'message-error',
      role: 'assistant',
      parts: [
        {
          type: 'error',
          error: { name: 'Error', message: 'Model unavailable' },
        },
      ],
    } as unknown as UIMessage

    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={[errorMessage]}
        onFinish={vi.fn()}
      />,
    )

    expect(screen.getByText('Error: Model unavailable')).toBeInTheDocument()
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('Unsupported message part type: error'),
    )
  })

  it('exposes the active runtime for cancellation', () => {
    const onRuntimeReady = vi.fn<(runtime: AssistantRuntime) => void>()
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        onFinish={vi.fn()}
        onRuntimeReady={onRuntimeReady}
      />,
    )

    expect(onRuntimeReady).toHaveBeenCalledTimes(1)
    const runtime = onRuntimeReady.mock.calls[0]?.[0]
    expect(runtime?.thread.getState().messages).toHaveLength(2)
    expect(runtime?.thread.cancelRun).toEqual(expect.any(Function))
  })

  it('renders the context usage indicator in the composer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            usage: {
              enabled: true,
              messageTokens: 3420,
              messageThreshold: 6000,
              observationTokens: 0,
              observationThreshold: 40000,
              isCompacting: false,
              canCompact: true,
              lastObservedAt: null,
              generationCount: 0,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )

    try {
      render(
        <Assistant
          resourceId="resource-a"
          threadId="thread-a"
          initialMessages={initialMessages}
          onFinish={vi.fn()}
        />,
      )

      expect(
        await screen.findByRole('button', { name: 'Context usage: 57%' }),
      ).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
