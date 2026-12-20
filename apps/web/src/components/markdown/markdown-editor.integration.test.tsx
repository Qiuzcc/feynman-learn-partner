import { MermaidProvider } from './mermaid/provider'
import { MermaidBlock } from './mermaid/block'
import * as engine from './mermaid/engine'
import { testScope } from '@/test/scope'
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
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

it.each(['comfortable', 'compact'] as const)(
  'in %s copies unknown-language source in read-only mode and announces success without dirtying the document',
  async density => {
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
          density={density}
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
  },
)

if (!('getBBox' in SVGElement.prototype)) {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => new DOMRect(0, 0, 100, 20),
  })
}

it.each(['comfortable', 'compact'] as const)(
  'in %s previews a real Crepe diagram by default without dirtying the document',
  async density => {
    const onChange = vi.fn()
    const source = 'flowchart LR\nA --> ' + density
    const run = vi.spyOn(engine, 'renderDiagram')
    const view = (editor: boolean) => (
      <MermaidProvider scope={testScope}>
        {editor ? (
          <MarkdownEditor
            density={density}
            defaultValue={'```mermaid\n' + source + '\n```'}
            readOnly
            onChange={onChange}
          />
        ) : (
          <MermaidBlock source={source} complete />
        )}
      </MermaidProvider>
    )
    const { rerender, container } = render(view(false))
    await screen.findByRole('img', {}, { timeout: 4000 })
    const result = await run.mock.results[0].value
    expect(result.svg).toContain('marker-end')
    rerender(view(true))
    await waitFor(() =>
      expect(container.querySelector('.cm-editor')).toBeInTheDocument(),
    )
    await screen.findByRole('img')
    expect(run).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()
  },
)

it.each(['comfortable', 'compact'] as const)(
  'in %s updates the existing CodeMirror permission when switching between reading and editing',
  async density => {
    const editor = (readOnly: boolean) => (
      <MarkdownEditor
        density={density}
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
    await waitFor(() =>
      expect(code).not.toHaveAttribute('aria-readonly', 'true'),
    )
    expect(code).toBeInTheDocument()
    rerender(editor(true))
    await waitFor(() => expect(code).toHaveAttribute('aria-readonly', 'true'))
  },
)

it('closes fullscreen on masking and keeps wheel scrolling outside the diagram zoom handler', async () => {
  const onChange = vi.fn()
  const editor = (masked: boolean) => (
    <WorkspaceMask.Provider value={masked}>
      <MermaidProvider scope={testScope}>
        <MarkdownEditor
          readOnly
          defaultValue={'```mermaid\nflowchart LR\nA --> B\n```'}
          onChange={onChange}
        />
      </MermaidProvider>
    </WorkspaceMask.Provider>
  )
  const { container, rerender, unmount } = render(editor(false))
  await waitFor(
    () => expect(container.querySelector('img')).toBeInTheDocument(),
    { timeout: 4000 },
  )
  const node = container.querySelector('img')!
  const wheel = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaY: 50,
  })
  node.dispatchEvent(wheel)
  expect(wheel.defaultPrevented).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '放大查看' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  rerender(editor(true))
  expect(screen.queryByRole('dialog')).toBeNull()
  rerender(editor(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(node).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '放大查看' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  unmount()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onChange).not.toHaveBeenCalled()
})

it('projects imported markup only while reading without changing the original Crepe document', async () => {
  const onChange = vi.fn()
  const match = vi.fn()
  const ocr = '<!-- 这是一张图片，ocr 内容为：示例 -->'
  const source = [
    '## 项目 **说明**',
    ocr,
    '前面 <font style="color:red;">重点</font> 后面',
    '`<font>code</font>`',
    '## 项目 说明',
    '<font>不完整',
    '```html\n' + ocr + '\n```',
  ].join('\n\n')
  const editor = (readOnly: boolean) => (
    <MarkdownEditor
      defaultValue={source}
      onChange={onChange}
      readOnly={readOnly}
      readingTitle="项目 说明"
      onTitleMatch={match}
    />
  )
  const { container, rerender } = render(editor(true))
  const note = await screen.findByRole('button', { name: /图片识别文字/ })
  expect(note).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(note)
  expect(note).toHaveAttribute('aria-expanded', 'true')
  expect(match).toHaveBeenCalledWith(true)
  expect(screen.getAllByRole('heading')).toHaveLength(1)
  expect(screen.getByText('<font style="color:red;">')).not.toBeVisible()
  expect(screen.getByText('<font>code</font>')).toBeVisible()
  expect(screen.getByText('<font>')).toBeVisible()
  const root = container.querySelector('.ProseMirror')!
  const original = root.textContent
  rerender(editor(false))
  expect(screen.getAllByRole('heading')).toHaveLength(2)
  expect(screen.getByText('<font style="color:red;">')).toBeVisible()
  expect(screen.queryByRole('button', { name: /图片识别文字/ })).toBeNull()
  expect(root.textContent).toEqual(original)
  expect(onChange).not.toHaveBeenCalled()
})
