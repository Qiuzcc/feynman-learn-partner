import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import {
  useExternalStoreRuntime,
  AssistantRuntimeProvider,
  ThreadPrimitive,
  MessagePrimitive,
} from '@assistant-ui/react'
import { it, vi, expect } from 'vitest'
import { MarkdownText } from '@/components/assistant-ui/elements/markdown-text'
import { ThreadComponentsContext } from '@/components/assistant-ui/elements/thread-components-context'
import { MermaidProvider } from '@/components/markdown/mermaid/provider'
import { MermaidBlock } from '@/components/markdown/mermaid/block'
import * as engine from '@/components/markdown/mermaid/engine'
import { testScope } from '@/test/scope'

vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
function Message() {
  return (
    <MessagePrimitive.Parts
      components={{ Text: MarkdownText, Reasoning: MarkdownText }}
    />
  )
}
function Harness({
  text,
  running,
  reasoning,
}: {
  text: string
  running: boolean
  reasoning: boolean
}) {
  const runtime = useExternalStoreRuntime({
    messages: [
      {
        id: 'message',
        role: 'assistant' as const,
        content: [
          {
            type: reasoning ? ('reasoning' as const) : ('text' as const),
            text,
          },
        ],
      },
    ],
    isRunning: running,
    convertMessage: m => m,
    onNew: async () => {},
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Messages components={{ Message }} />
    </AssistantRuntimeProvider>
  )
}
function view(text: string, type = 'running') {
  return (
    <MermaidProvider scope={testScope}>
      <ThreadComponentsContext.Provider value={{ Mermaid: MermaidBlock }}>
        <Harness
          reasoning={type === 'reasoning'}
          text={text}
          running={type === 'running'}
        />
      </ThreadComponentsContext.Provider>
    </MermaidProvider>
  )
}
it.each([
  ['~~~', 'flowchart LR\n A --> B'],
  ['````', 'flowchart TD\n X --> Y'],
])(
  'waits for the real closing fence %s then reuses it across updates',
  async (fence, source) => {
    const renderDiagram = vi
      .spyOn(engine, 'renderDiagram')
      .mockResolvedValue({ svg: '<svg/>', width: 1, height: 1 })
    const open = fence + 'mermaid\n' + source + '\n'
    const { rerender } = render(view(open))
    await waitFor(() =>
      expect(document.querySelector('[aria-busy=true]')).toBeTruthy(),
    )
    expect(renderDiagram).not.toHaveBeenCalled()
    rerender(view(open + fence))
    await screen.findByRole('img')
    expect(renderDiagram).toHaveBeenCalledWith({ source, theme: 'light' })
    rerender(view(open + fence + '\n\nBody\n\n' + open + fence, 'complete'))
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2))
    expect(renderDiagram).toHaveBeenCalledTimes(1)
  },
)
it('shows unfinished source on termination without scheduling it', async () => {
  const run = vi.spyOn(engine, 'renderDiagram')
  render(view('~~~mermaid\ngraph TD\n A-->B', 'complete'))
  expect(await screen.findByText(/A-->B/)).toBeVisible()
  expect(run).not.toHaveBeenCalled()
})
it('keeps diagram failure local and supports retry', async () => {
  const run = vi
    .spyOn(engine, 'renderDiagram')
    .mockRejectedValueOnce(Error())
    .mockResolvedValue({ svg: '<svg/>', width: 1, height: 1 })
  render(view('Before\n\n~~~mermaid\ninvalid\n~~~\n\nAfter', 'complete'))
  expect(await screen.findByRole('alert')).toHaveTextContent('invalid')
  expect(screen.getByText('Before')).toBeInTheDocument()
  expect(screen.getByText('After')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await screen.findByRole('img')
  expect(run).toHaveBeenCalledTimes(2)
})
it('supports reasoning and keeps a shorter fence inside the source', async () => {
  const run = vi
    .spyOn(engine, 'renderDiagram')
    .mockResolvedValue({ svg: '<svg/>', width: 1, height: 1 })
  render(view('~~~~mermaid\nflowchart LR\n~~~\n~~~~', 'reasoning'))
  await screen.findByRole('img')
  expect(run).toHaveBeenCalledWith({
    source: 'flowchart LR\n~~~',
    theme: 'light',
  })
})
it('renders a complete quoted diagram', async () => {
  vi.spyOn(engine, 'renderDiagram').mockResolvedValue({
    svg: '<svg/>',
    width: 1,
    height: 1,
  })
  render(view('> ~~~mermaid\n> flowchart TD\n> A --> B\n> ~~~', 'complete'))
  await screen.findByRole('img')
})
