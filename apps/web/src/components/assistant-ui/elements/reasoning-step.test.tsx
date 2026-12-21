import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ReasoningTextPreview } from './reasoning-step.aui'

afterEach(() => vi.unstubAllGlobals())

const markdown =
  '**a** [link](https://example.org) 😀\n```mermaid\n  graph TD\n```'
function layout() {
  let resize = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resize = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  let lines = 3
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    () => lines * 20,
  )
  render(<style>{'div { line-height: 20px }'}</style>)
  return (count: number) => {
    lines = count
    act(() => resize())
  }
}
it('remeasures on append and resize without changing the raw text', () => {
  const setLines = layout()
  const { rerender, container } = render(
    <ReasoningTextPreview text="**short**" />,
  )
  expect(screen.queryByRole('button')).toBeNull()
  expect(container.textContent).toContain('**short**')
  setLines(4)
  rerender(<ReasoningTextPreview text={markdown} />)
  expect(screen.getByRole('button')).toHaveTextContent(
    String(Array.from(markdown).length),
  )
  setLines(3)
  expect(screen.queryByRole('button')).toBeNull()
})
it('changes only visibility and keeps each disclosure independent', async () => {
  const user = userEvent.setup()
  const setLines = layout()
  setLines(4)
  const { container } = render(
    <>
      <ReasoningTextPreview text={markdown} />
      <ReasoningTextPreview text="second" />
    </>,
  )
  const [a, b] = screen.getAllByRole('button')
  const node = document.getElementById(a.getAttribute('aria-controls')!)!
  expect(node.textContent).toBe(markdown)
  a.focus()
  await user.keyboard('{Enter}')
  expect(a).toHaveAttribute('aria-expanded', 'true')
  expect(b).toHaveAttribute('aria-expanded', 'false')
  expect(node).toBeInTheDocument()
  expect(node.textContent).toBe(markdown)
  expect(container.querySelector('a,strong,pre,code')).toBeNull()
  await user.keyboard('{Enter}')
  expect(a).toHaveAttribute('aria-expanded', 'false')
  expect(a).toHaveFocus()
})
