import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ToolCallMessagePartProps } from '@assistant-ui/react'
import { ChatTool } from './chat-tool'

vi.mock('@/components/assistant-ui/elements/tool-fallback.aui', () => ({
  ToolFallback: ({
    toolName,
    resume,
    argsText,
    result,
  }: ToolCallMessagePartProps) => (
    <button onClick={() => resume(true)}>
      {toolName}
      {argsText}
      {JSON.stringify(result)}
    </button>
  ),
}))
const base = {
  type: 'tool-call',
  toolCallId: 't',
  toolName: 'webSearchTool',
  argsText: '{}',
  args: {},
  status: { type: 'complete' },
  addResult: vi.fn(),
  respondToApproval: vi.fn(),
  resume: vi.fn(),
} as const
it('handles partial arguments, preliminary results and empty success without fallback', () => {
  const { rerender } = render(
    <ChatTool {...base} status={{ type: 'running' }} />,
  )
  expect(screen.queryByRole('button')).toBeNull()
  rerender(
    <ChatTool
      {...base}
      isPreliminary
      result={{ results: [{ url: 'https://a.test' }] }}
    />,
  )
  expect(screen.queryByRole('link')).toBeNull()
  rerender(<ChatTool {...base} result={{ results: [] }} />)
  expect(screen.queryByRole('button')).toBeNull()
})
it('keeps raw content out of page links', () => {
  const { container } = render(
    <ChatTool
      {...base}
      toolName="web-fetch"
      args={{ url: 'https://a.test' }}
      result={{ content: 'secret', title: 'Guide' }}
    />,
  )
  expect(screen.getByRole('link')).toHaveTextContent('Guide')
  expect(container).not.toHaveTextContent('secret')
})
it('delegates unrecognized data and resumable actions intact', () => {
  const { rerender } = render(<ChatTool {...base} result={{ unexpected: 1 }} />)
  expect(screen.getByRole('button')).toHaveTextContent('unexpected')
  rerender(<ChatTool {...base} toolName="other" result="note" />)
  expect(screen.getByRole('button')).toHaveTextContent('note')
  rerender(
    <ChatTool
      {...base}
      status={{ type: 'requires-action', reason: 'interrupt' }}
    />,
  )
  fireEvent.click(screen.getByRole('button'))
  expect(base.resume).toHaveBeenCalledTimes(1)
})
