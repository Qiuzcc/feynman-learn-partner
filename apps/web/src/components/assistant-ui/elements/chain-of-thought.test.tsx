import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  useAssistantToolUI,
  type ThreadAssistantMessagePart,
  type MessageStatus,
} from '@assistant-ui/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { AssistantMessage } from './assistant-message.aui'
import { ChainOfThoughtGroup } from './chain-of-thought.aui'
import {
  ThreadComponentsContext,
  type ThreadComponents,
} from './thread-components-context'

const thought = { type: 'reasoning', text: 'first' } as const
const text = { type: 'text', text: 'body' } as const
const tool = {
  type: 'tool-call',
  toolName: 'other',
  toolCallId: 't',
  args: {},
  argsText: '{}',
  result: 'ok',
} as const
const slots: ThreadComponents = {
  ProcessGroup: props => <ChainOfThoughtGroup {...props} summary="group" />,
  ToolFallback: ({ toolCallId }) => <span>{toolCallId}</span>,
}
const Independent = () => <span>independent</span>
function RegisterStandalone() {
  useAssistantToolUI({
    toolName: 'standalone',
    display: 'standalone',
    render: Independent,
  })
  return null
}
function Harness({
  parts,
  status,
  components = slots,
  id = 'm',
}: {
  parts: ThreadAssistantMessagePart[]
  status?: MessageStatus
  components?: ThreadComponents
  id?: string
}) {
  const runtime = useExternalStoreRuntime({
    messages: [{ role: 'assistant' as const, id, content: parts, status }],
    isRunning: status?.type === 'running',
    convertMessage: m => m,
    onNew: async () => {},
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadComponentsContext.Provider value={components}>
        <RegisterStandalone />
        <ThreadPrimitive.Messages components={{ Message: AssistantMessage }} />
      </ThreadComponentsContext.Provider>
    </AssistantRuntimeProvider>
  )
}
const trigger = () => screen.getByRole('button', { name: 'group' })
it('separates groups only at prose and exposes direct tool children by keyboard', async () => {
  const user = userEvent.setup()
  render(
    <Harness
      parts={[
        thought,
        tool,
        { ...tool, toolCallId: 'second' },
        text,
        { ...thought, text: 'after' },
      ]}
    />,
  )
  const groups = screen.getAllByRole('button', { name: 'group' })
  expect(groups).toHaveLength(2)
  expect(groups[0]).toHaveAttribute('aria-expanded', 'false')
  groups[0].focus()
  await user.keyboard('{Enter}')
  expect(await screen.findByText('second')).toBeVisible()
  expect(groups[1]).toHaveAttribute('aria-expanded', 'false')
  expect(await screen.findByText('body')).toBeVisible()
})
it('keeps a pending group open until prose arrives', async () => {
  const view = (parts: ThreadAssistantMessagePart[]) => (
    <Harness parts={parts} status={{ type: 'running' }} />
  )
  const { rerender } = render(view([thought]))
  expect(trigger()).toHaveAttribute('aria-expanded', 'true')
  rerender(view([thought, tool]))
  expect(trigger()).toHaveAttribute('aria-expanded', 'true')
  rerender(view([thought, tool, thought, text]))
  await waitFor(() =>
    expect(trigger()).toHaveAttribute('aria-expanded', 'false'),
  )
})
it('overrides user collapse during approval, then restores the choice', async () => {
  const { rerender } = render(
    <Harness parts={[thought]} status={{ type: 'running' }} />,
  )
  fireEvent.click(trigger())
  expect(trigger()).toHaveAttribute('aria-expanded', 'false')
  rerender(
    <Harness
      parts={[thought, { ...tool, result: undefined }]}
      status={{ type: 'requires-action', reason: 'interrupt' }}
    />,
  )
  await waitFor(() =>
    expect(trigger()).toHaveAttribute('aria-expanded', 'true'),
  )
  rerender(<Harness parts={[thought, tool]} status={{ type: 'running' }} />)
  await waitFor(() =>
    expect(trigger()).toHaveAttribute('aria-expanded', 'false'),
  )
})
it('keeps manual expansion on completion and resets on message change', async () => {
  const { rerender } = render(
    <Harness parts={[thought]} status={{ type: 'running' }} />,
  )
  fireEvent.click(trigger())
  fireEvent.click(trigger())
  rerender(<Harness parts={[thought, text]} />)
  expect(trigger()).toHaveAttribute('aria-expanded', 'true')
  rerender(<Harness id="next" parts={[thought]} />)
  await waitFor(() =>
    expect(trigger()).toHaveAttribute('aria-expanded', 'false'),
  )
})
it('keeps explicit group overrides and nested tasks', async () => {
  render(
    <Harness
      parts={[thought, tool, { ...tool, toolCallId: 'nested', messages: [] }]}
      components={{
        ...slots,
        ToolGroup: () => <div>tools</div>,
        ReasoningGroup: () => <div>reasons</div>,
        TaskGroup: () => <div>task</div>,
      }}
    />,
  )
  fireEvent.click(trigger())
  for (const value of ['tools', 'reasons', 'task'])
    expect(await screen.findByText(value)).toBeVisible()
})
it('leaves ordinary prose and legacy threads ungrouped by the new container', () => {
  const { rerender } = render(<Harness parts={[text]} />)
  expect(screen.queryByText('group')).toBeNull()
  rerender(
    <Harness
      parts={[tool]}
      components={{ ToolGroup: () => <div>legacy</div> }}
    />,
  )
  expect(screen.getByText('legacy')).toBeVisible()
})

it('leaves standalone tool UI outside collapsed groups', async () => {
  render(
    <Harness parts={[thought, { ...tool, toolName: 'standalone' }, thought]} />,
  )
  expect(await screen.findByText('independent')).toBeVisible()
  expect(screen.getAllByRole('button', { name: 'group' })).toHaveLength(2)
})
