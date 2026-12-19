import { WorkspaceMask } from '@/components/workspace/workspace-mask'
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
      takeRecords() {
        return []
      }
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

if (!('getBBox' in SVGElement.prototype)) {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => new DOMRect(0, 0, 100, 20),
  })
}

it('previews a real Crepe diagram by default without dirtying the document', async () => {
  const onChange = vi.fn()
  const { container } = render(
    <MarkdownEditor
      defaultValue={'```mermaid\nflowchart LR\nA --> B\n```'}
      onChange={onChange}
    />,
  )
  await waitFor(() =>
    expect(container.querySelectorAll('.cm-editor')).toHaveLength(1),
  )
  await waitFor(
    () => expect(container.querySelectorAll('svg .node')).toHaveLength(2),
    { timeout: 4000 },
  )
  expect(onChange).not.toHaveBeenCalled()
})

it('updates the existing CodeMirror permission when switching between reading and editing', async () => {
  const editor = (readOnly: boolean) => (
    <MarkdownEditor
      defaultValue={'```ts\nconst a = 1\n```'}
      onChange={vi.fn()}
      readOnly={readOnly}
    />
  )
  const { container, rerender } = render(editor(true))
  await waitFor(() =>
    expect(container.querySelector('.cm-content')).toHaveAttribute(
      'aria-readonly',
      'true',
    ),
  )
  const code = container.querySelector('.cm-content')!
  rerender(editor(false))
  await waitFor(() => expect(code).not.toHaveAttribute('aria-readonly', 'true'))
  expect(code).toBeInTheDocument()
  rerender(editor(true))
  await waitFor(() => expect(code).toHaveAttribute('aria-readonly', 'true'))
})

it('closes fullscreen on masking and keeps wheel scrolling outside the diagram zoom handler', async () => {
  const onChange = vi.fn()
  const editor = (masked: boolean) => (
    <WorkspaceMask.Provider value={masked}>
      <MarkdownEditor
        readOnly
        defaultValue={'```mermaid\nflowchart LR\nA --> B\n```'}
        onChange={onChange}
      />
    </WorkspaceMask.Provider>
  )
  const { container, rerender, unmount } = render(editor(false))
  await waitFor(
    () => expect(container.querySelector('svg .node')).toBeInTheDocument(),
    { timeout: 4000 },
  )
  const node = container.querySelector('svg .node')!
  const zoom = vi.fn()
  node.addEventListener('wheel', zoom)
  const wheel = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaY: 50,
  })
  node.dispatchEvent(wheel)
  expect(wheel.defaultPrevented).toBe(false)
  expect(zoom).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /view fullscreen/i }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  rerender(editor(true))
  expect(screen.queryByRole('dialog')).toBeNull()
  rerender(editor(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(node).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /view fullscreen/i }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  unmount()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onChange).not.toHaveBeenCalled()
})
