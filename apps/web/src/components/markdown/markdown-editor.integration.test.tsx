import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { MarkdownEditor } from './markdown-editor'

if (!Range.prototype.getClientRects) {
  Object.defineProperties(Range.prototype, {
    getClientRects: { value: () => [] },
    getBoundingClientRect: { value: () => new DOMRect() },
  })
}
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private notify: IntersectionObserverCallback) {}
      observe(target: Element) {
        queueMicrotask(() =>
          this.notify(
            [{ target, isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        )
      }
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

it('copies unknown-language source in read-only mode and announces success without dirtying the document', async () => {
  const source = 'raw **text**'
  const onChange = vi.fn()
  const writeText = vi.fn().mockResolvedValue(undefined)
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
  try {
    const { container } = render(
      <MarkdownEditor
        defaultValue={[
          '```ts',
          'const x = 42',
          '```',
          '',
          '```unknown',
          source,
          '```',
        ].join('\n')}
        readOnly
        onChange={onChange}
      />,
    )
    await waitFor(() =>
      expect(container.querySelectorAll('.copy-button')).toHaveLength(2),
    )
    fireEvent.click(container.querySelectorAll('.copy-button')[1])
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(source))
    expect(await screen.findByRole('status')).not.toBeEmptyDOMElement()
    expect(onChange).not.toHaveBeenCalled()
  } finally {
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})
