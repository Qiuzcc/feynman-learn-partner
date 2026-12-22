import type { UIMessage } from 'ai'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ThreadHarness } from './test/thread-harness'

class TestIntersectionObserver implements IntersectionObserver {
  readonly root = null
  readonly rootMargin = '0px'
  readonly thresholds = [0]

  constructor(private readonly callback: IntersectionObserverCallback) {}

  observe(target: Element): void {
    this.callback(
      [{ isIntersecting: true, target } as IntersectionObserverEntry],
      this,
    )
  }

  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

globalThis.IntersectionObserver = TestIntersectionObserver

if (!('getBBox' in SVGElement.prototype)) {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => new DOMRect(0, 0, 100, 20),
  })
}

function renderMarkdown(text: string) {
  const initialMessages: UIMessage[] = [
    {
      id: 'message-markdown',
      role: 'assistant',
      parts: [{ type: 'text', text }],
    },
  ]

  return render(<ThreadHarness initialMessages={initialMessages} />)
}

const imports = vi.hoisted(() => ({ count: 0 }))
vi.mock('./markdown-text', async importOriginal => {
  imports.count++
  return importOriginal<typeof import('./markdown-text')>()
})
describe('MarkdownText', () => {
  it('keeps a new conversation usable without the message renderer', async () => {
    const { getByRole } = render(<ThreadHarness initialMessages={[]} />)
    expect(getByRole('textbox', { name: '消息输入框' })).toBeEnabled()
    await vi.dynamicImportSettled()
    expect(imports.count).toBe(0)
  })
  it('shares the renderer across reasoning and text', async () => {
    const { findByText } = render(
      <ThreadHarness
        initialMessages={[
          {
            id: 'thought',
            role: 'assistant',
            parts: [
              { type: 'reasoning', text: 'prior' },
              { type: 'text', text: 'final' },
            ],
          },
        ]}
      />,
    )
    expect(await findByText('final')).toBeVisible()
    expect(imports.count).toBe(1)
  })

  it('highlights fenced code instead of leaving it as plain text', async () => {
    const { container } = renderMarkdown(
      ['```ts', 'const answer = 42', '```'].join('\n'),
    )

    await waitFor(
      () => {
        const tokens = container.querySelectorAll<HTMLElement>(
          '[data-streamdown="code-block-body"] code span[style]',
        )
        expect(
          [...tokens].some(token => {
            const color = token.style.getPropertyValue('--sdm-c')
            return color !== '' && color !== 'inherit'
          }),
        ).toBe(true)
      },
      { timeout: 5000 },
    )

    expect(
      container.querySelector('[data-streamdown="code-block-body"]'),
    ).toHaveTextContent('const answer = 42')
  })

  it('renders math and CJK-friendly emphasis', async () => {
    const { container } = renderMarkdown(
      [
        'Inline $$E = mc^2$$',
        '',
        '$$\\frac{a}{b}$$',
        '',
        '中文、日本語、한국어',
        '',
        '**中文。**测试',
      ].join('\n'),
    )

    await waitFor(() => {
      expect(container.querySelectorAll('.katex')).toHaveLength(2)
    })
    expect(container).toHaveTextContent('中文')
    expect(container).toHaveTextContent('日本語')
    expect(container).toHaveTextContent('한국어')
    expect(container.querySelector('strong')).toHaveTextContent('中文。')
    expect(container).toHaveTextContent('测试')
  })

  it('passes complete diagram source to the injected component', async () => {
    const source = 'flowchart LR\n  A --> B'
    const { findByRole } = render(
      <ThreadHarness
        initialMessages={[
          {
            id: 'd',
            role: 'assistant',
            parts: [{ type: 'text', text: '~~~mermaid\n' + source + '\n~~~' }],
          },
        ]}
        components={{
          Mermaid: ({ source, complete }) => (
            <output>{complete && source}</output>
          ),
        }}
      />,
    )
    expect((await findByRole('status')).textContent).toBe(source)
  })
  it('keeps source readable without a diagram slot', async () => {
    const { container } = renderMarkdown('~~~mermaid\nA --> B\n~~~')
    await waitFor(() =>
      expect(container.querySelector('code')).toHaveTextContent('A --> B'),
    )
  })

  it('preserves GFM formatting and native inline code', () => {
    const { container } = renderMarkdown(
      [
        '**Bold** ~~Removed~~ `inline`',
        '',
        '| Name | Value |',
        '| --- | --- |',
        '| A | 1 |',
      ].join('\n'),
    )

    expect(container.querySelector('strong')).toHaveTextContent('Bold')
    expect(container.querySelector('del')).toHaveTextContent('Removed')
    expect(
      container.querySelector('[data-streamdown="inline-code"]'),
    ).toHaveTextContent('inline')
    expect(container.querySelector('table')).toHaveTextContent('Name')
    expect(container.querySelector('table')).toHaveTextContent('Value')
    expect(container.querySelector('table')).toHaveTextContent('1')
  })
})
