import { act, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MermaidPreview } from './mermaid-preview'

vi.mock('streamdown', () => ({
  Streamdown: ({ children }: { children: string }) => <pre>{children}</pre>,
}))

it('keeps backticks and HTML inside one fenced diagram', () => {
  const source = 'flowchart LR\nA --> B\n```\n<input>'
  const { container } = render(
    <MermaidPreview source={source} editing={false} />,
  )
  expect(container.querySelector('pre')?.textContent).toBe(
    '````mermaid\n' + source + '\n````',
  )
  expect(container.querySelector('input')).toBeNull()
})

it('debounces each editing block, never shows stale output and flushes on completion', () => {
  vi.useFakeTimers()
  try {
    const view = (source: string, editing = true) => (
      <>
        <MermaidPreview source={source} editing={editing} />
        <MermaidPreview source="other" editing={false} />
      </>
    )
    const { rerender } = render(view('first'))
    expect(screen.getByText(/first/)).toBeInTheDocument()
    rerender(view('second'))
    act(() => vi.advanceTimersByTime(249))
    expect(screen.queryByText(/first|second/)).toBeNull()
    expect(screen.getByText(/other/)).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.getByText(/second/)).toBeInTheDocument()
    rerender(view('third'))
    rerender(view('final', false))
    expect(screen.getByText(/final/)).toBeInTheDocument()
    rerender(view(''))
    expect(screen.getByRole('status')).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})
