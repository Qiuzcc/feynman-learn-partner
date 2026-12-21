import { useChatRuntime } from '@assistant-ui/ai-sdk'
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useAssistantToolUI,
} from '@assistant-ui/react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'
import { expect, it } from 'vitest'
import { AssistantMessage } from '@/components/assistant-ui/elements/assistant-message.aui'
import { ThreadComponentsContext } from '@/components/assistant-ui/elements/thread-components-context'
import { renderableMessages } from '../messages/renderable-messages'
import { ChatProcessGroup } from './chat-process'
import { ChatTool } from './chat-tool'

// Synthetic data for both SDK paths. No network or user conversations.
const page = { title: 'Guide', url: 'https://docs.test/guide' }
const search = {
  type: 'tool-webSearchTool',
  toolCallId: 's',
  state: 'output-available',
  input: { query: 'react memo' },
  output: { results: [page] },
} as const
const read = {
  type: 'tool-webFetchTool',
  toolCallId: 'r',
  state: 'output-available',
  input: { url: page.url },
  output: { title: page.title, content: 'hidden page' },
} as const
const thought = { type: 'reasoning', text: '**sample**' } as const
const body = { type: 'text', text: '**sample**' } as const
const components = { ProcessGroup: ChatProcessGroup, ToolFallback: ChatTool }
const Registered = () => <div>registered</div>
function Messages() {
  useAssistantToolUI({ toolName: 'widget', render: Registered })
  return (
    <ThreadPrimitive.Messages
      components={{ AssistantMessage, UserMessage: () => null }}
    />
  )
}
function Chat({
  parts,
  transport,
}: {
  parts?: UIMessage['parts']
  transport?: ChatTransport<UIMessage>
}) {
  const runtime = useChatRuntime({
    id: 'process',
    messages: renderableMessages(
      parts ? [{ id: 'm', role: 'assistant', parts }] : [],
    ),
    transport,
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <button onClick={() => runtime.thread.append('question')}>send</button>
      <button onClick={() => runtime.thread.cancelRun()}>stop</button>
      <ThreadComponentsContext.Provider value={components}>
        <Messages />
      </ThreadComponentsContext.Provider>
    </AssistantRuntimeProvider>
  )
}
function groups() {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="aui_chain-of-thought"] > button',
    ),
  )
}
it('keeps raw reasoning inside the disclosure and markdown in the answer', async () => {
  const { container } = render(<Chat parts={[thought, search, read, body]} />)
  await waitFor(() => expect(groups()).toHaveLength(1))
  expect(groups()[0]).toHaveAttribute('aria-expanded', 'false')
  expect(groups()[0].textContent?.match(/\d+/g)).toEqual(['1', '1'])
  fireEvent.click(groups()[0])
  expect(await screen.findByText(thought.text)).toBeVisible()
  expect(container.querySelectorAll('strong')).toHaveLength(1)
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(container).not.toHaveTextContent('hidden page')
})
it('splits at prose, preserves failures and defers to registered tools', async () => {
  const failure = {
    type: 'tool-webFetchTool',
    toolCallId: 'fail',
    input: read.input,
    state: 'output-error',
    errorText: 'timeout',
  } as const
  render(
    <Chat
      parts={[
        search,
        body,
        read,
        failure,
        { ...search, type: 'tool-widget', toolCallId: 'widget' },
        {
          ...search,
          type: 'tool-other',
          toolCallId: 'other',
          output: { value: 'fallback result' },
        },
      ]}
    />,
  )
  await waitFor(() => expect(groups()).toHaveLength(2))
  expect(groups()[1].textContent?.match(/\d+/g)).toEqual(['1', '2', '1'])
  fireEvent.click(groups()[1])
  expect(await screen.findAllByText('registered')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /other/ }))
  expect(await screen.findByText(/fallback result/)).toBeVisible()
  expect(groups()[0]).toHaveAttribute('aria-expanded', 'false')
})
it('presents the same search in a controlled stream and reloaded history', async () => {
  let stream: ReadableStreamDefaultController<UIMessageChunk>
  const transport: ChatTransport<UIMessage> = {
    sendMessages: async () =>
      new ReadableStream({
        start(controller) {
          stream = controller
        },
      }),
    reconnectToStream: async () => null,
  }
  const { unmount } = render(<Chat transport={transport} />)
  fireEvent.click(screen.getByText('send'))
  await waitFor(() => expect(stream).toBeDefined())
  await act(async () => {
    stream.enqueue({ type: 'start', messageId: 'm' })
    stream.enqueue({
      type: 'tool-input-available',
      toolCallId: 's',
      toolName: 'webSearchTool',
      input: search.input,
    })
  })
  expect(await screen.findByText(search.input.query)).toBeVisible()
  expect(groups()[0]).toHaveAttribute('aria-expanded', 'true')
  await act(async () => {
    stream.enqueue({
      type: 'tool-output-available',
      toolCallId: 's',
      output: search.output,
    })
    stream.enqueue({ type: 'text-start', id: 'a' })
    stream.enqueue({ type: 'text-delta', id: 'a', delta: body.text })
    stream.enqueue({ type: 'text-end', id: 'a' })
    stream.enqueue({ type: 'finish' })
    stream.close()
  })
  await waitFor(() =>
    expect(groups()[0]).toHaveAttribute('aria-expanded', 'false'),
  )
  const label = groups()[0].textContent
  fireEvent.click(groups()[0])
  expect(await screen.findByRole('link')).toHaveAttribute('href', page.url)
  unmount()
  render(<Chat parts={[search, body]} />)
  await waitFor(() => expect(groups()[0]?.textContent).toEqual(label))
  fireEvent.click(groups()[0])
  expect(await screen.findByRole('link')).toHaveAttribute('href', page.url)
})

it('exposes pending approval for an otherwise specialized tool', async () => {
  render(
    <Chat
      parts={[
        {
          type: 'tool-webSearchTool',
          toolCallId: 'approval',
          state: 'approval-requested',
          approval: { id: 'confirm' },
          input: search.input,
        },
      ]}
    />,
  )
  await waitFor(() =>
    expect(groups()[0]).toHaveAttribute('aria-expanded', 'true'),
  )
  expect(await screen.findByRole('button', { name: '允许' })).toBeVisible()
})

it.each(['stop', 'abort'])(
  'marks incomplete server searches as interrupted on %s',
  async mode => {
    let stream: ReadableStreamDefaultController<UIMessageChunk>
    const transport: ChatTransport<UIMessage> = {
      sendMessages: async () =>
        new ReadableStream({
          start(controller) {
            stream = controller
          },
        }),
      reconnectToStream: async () => null,
    }
    render(<Chat transport={transport} />)
    fireEvent.click(screen.getByText('send'))
    await waitFor(() => expect(stream).toBeDefined())
    await act(async () => {
      stream.enqueue({ type: 'start', messageId: 'm' })
      stream.enqueue({
        type: 'tool-input-available',
        toolCallId: 's',
        toolName: 'webSearchTool',
        input: search.input,
      })
    })
    expect(await screen.findByText(search.input.query)).toBeVisible()
    await act(async () => {
      if (mode === 'stop') fireEvent.click(screen.getByText('stop'))
      else stream.enqueue({ type: 'abort' })
      stream.close()
    })
    await waitFor(() =>
      expect(groups()[0]).toHaveAttribute('aria-expanded', 'false'),
    )
    expect(groups()[0]).toHaveTextContent(/中断/)
  },
)
