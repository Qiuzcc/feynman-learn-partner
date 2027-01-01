import { it, expect, vi } from 'vitest'
import {
  render,
  screen,
  fireEvent,
  act,
  within,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useDocumentOutline } from './document-outline'
const target = document.createElement('h2')
const headings = [{ key: 'k', text: '内容', level: 2, element: target }]
function View({ empty = false }) {
  const { viewport, article, sidebar, toggle, progress } = useDocumentOutline(
    empty ? [] : headings,
  )
  return (
    <div>
      {toggle}
      {progress}
      <div ref={viewport}>
        <article ref={article}>文档</article>
        {sidebar}
      </div>
    </div>
  )
}
it('hides navigation on short documents and activates the last section at the bottom', async () => {
  const { rerender } = render(<View empty />)
  expect(screen.queryByRole('button')).toBeNull()
  rerender(<View />)
  const view = screen.getByText('文档').parentElement!
  Object.defineProperties(view, {
    clientWidth: { value: 980 },
    clientHeight: { value: 600 },
    scrollHeight: { value: 640 },
  })
  view.scrollTop = 40
  fireEvent.scroll(view)
  expect(await screen.findByRole('button', { name: '内容' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  await userEvent.click(screen.getByRole('button', { name: '目录' }))
  expect(screen.queryByRole('navigation')).toBeNull()
})
it('closes a narrow outline on Escape and restores the trigger', async () => {
  render(<View />)
  const trigger = screen.getByRole('button', { name: '目录' })
  await userEvent.click(trigger)
  expect(screen.getByRole('navigation')).toBeVisible()
  expect(
    within(screen.getByRole('navigation')).getAllByRole('button'),
  ).toHaveLength(1)
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(screen.queryByRole('navigation')).toBeNull()
})
it('remeasures on a late layout change without requiring a scroll', async () => {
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
  try {
    render(<View />)
    const view = screen.getByText('文档').parentElement!
    Object.defineProperties(view, {
      clientWidth: { value: 980 },
      clientHeight: { value: 600 },
      scrollHeight: { value: 1200 },
    })
    view.scrollTop = 120
    act(() => resize())
    expect(await screen.findByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '20',
    )
  } finally {
    vi.unstubAllGlobals()
  }
})
