import { ToolFallback } from './tool-fallback.aui'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ScrollableContent } from './scrollable-content'

afterEach(() => vi.unstubAllGlobals())

function mockLayout() {
  let resize = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  let height = 400
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    () => height,
  )
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100)
  return {
    resize(next: number) {
      height = next
      act(() => resize())
    },
    disconnect,
  }
}

it('only offers keyboard scrolling while content overflows and resets on collapse', () => {
  const layout = mockLayout()
  const view = (enabled: boolean) => (
    <ScrollableContent enabled={enabled} label="details">
      text
    </ScrollableContent>
  )
  const { rerender, unmount } = render(view(true))
  const viewport = screen.getByRole('region', { name: 'details' })
  expect(viewport.tabIndex).toBe(0)
  viewport.scrollTop = 120
  rerender(view(false))
  expect(viewport.scrollTop).toBe(0)
  expect(screen.queryByRole('region')).toBeNull()
  rerender(view(true))
  layout.resize(90)
  expect(screen.queryByRole('region')).toBeNull()
  unmount()
  expect(layout.disconnect).toHaveBeenCalled()
})

it('follows live content until the reader scrolls up, resuming only at the bottom', () => {
  const layout = mockLayout()
  const view = (follow: boolean) => (
    <ScrollableContent follow={follow} label="stream">
      text
    </ScrollableContent>
  )
  const { rerender } = render(view(true))
  const viewport = screen.getByRole('region')
  expect(viewport.scrollTop).toBe(300)
  layout.resize(500)
  expect(viewport.scrollTop).toBe(400)
  fireEvent.scroll(viewport, { target: { scrollTop: 200 } })
  layout.resize(600)
  expect(viewport.scrollTop).toBe(200)
  fireEvent.scroll(viewport, { target: { scrollTop: 500 } })
  layout.resize(700)
  expect(viewport.scrollTop).toBe(600)
  rerender(view(false))
  layout.resize(800)
  expect(viewport.scrollTop).toBe(600)
})

it('follows streaming tool parameters and results without moving finished content', () => {
  const layout = mockLayout()
  const { rerender } = render(
    <>
      <ToolFallback.Args argsText="args" streaming />
      <ToolFallback.Result result="result" streaming />
    </>,
  )
  const [args, result] = screen.getAllByRole('region')
  expect(args.scrollTop).toBe(300)
  expect(result.scrollTop).toBe(300)
  rerender(
    <>
      <ToolFallback.Args argsText="args" />
      <ToolFallback.Result result="result" />
    </>,
  )
  layout.resize(700)
  expect(result.scrollTop).toBe(300)
})
