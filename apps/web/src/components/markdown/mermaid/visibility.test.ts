import { it, vi, expect } from 'vitest'
import { watchVisibility } from './visibility'
it('keeps scroll state local and releases the listener', () => {
  vi.useFakeTimers()
  const root = document.createElement('div'),
    child = document.createElement('div')
  root.style.overflowY = 'auto'
  root.append(child)
  document.body.append(root)
  const fn = vi.fn(),
    stop = watchVisibility(child, fn)
  try {
    root.dispatchEvent(new Event('scroll'))
    expect(fn).toHaveBeenLastCalledWith('visible', true)
    vi.advanceTimersByTime(149)
    expect(fn).toHaveBeenLastCalledWith('visible', true)
    if ('onscrollend' in root) root.dispatchEvent(new Event('scrollend'))
    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenLastCalledWith('visible', false)
    stop()
    fn.mockClear()
    root.dispatchEvent(new Event('scroll'))
    expect(fn).not.toHaveBeenCalled()
  } finally {
    stop()
    root.remove()
    vi.useRealTimers()
  }
})

it('prefetches a nearby list diagram without expanding the document range', () => {
  const target = document.createElement('div')
  const list = vi.fn()
  const documentPreview = vi.fn()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private callback: (entries: { isIntersecting: boolean }[]) => void,
        private options: IntersectionObserverInit,
      ) {}
      observe() {
        // The target is below the viewport, outside the document's default range.
        const distance = 600
        const isIntersecting =
          parseFloat(this.options.rootMargin ?? '0') >= distance
        this.callback([{ isIntersecting }])
      }
      disconnect() {}
    },
  )
  const stopList = watchVisibility(target, list, 900)
  const stopDocument = watchVisibility(target, documentPreview)
  try {
    expect(list).toHaveBeenLastCalledWith('near', false)
    expect(documentPreview).toHaveBeenLastCalledWith('none', false)
  } finally {
    stopList()
    stopDocument()
    vi.unstubAllGlobals()
  }
})
