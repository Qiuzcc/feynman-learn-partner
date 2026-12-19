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
