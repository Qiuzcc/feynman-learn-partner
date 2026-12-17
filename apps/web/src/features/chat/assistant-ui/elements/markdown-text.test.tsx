import { testScope } from '@/test/scope'
import type { UIMessage } from 'ai'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Assistant } from '@/features/chat/components/assistant'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { renderableMessages } from '@/features/chat/messages/renderable-messages'
import { ChatActionsProvider } from '@/features/chat/chat-actions-context'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 160,
        size: 160,
      })),
    getTotalSize: () => count * 160,
    measureElement: () => {},
    scrollToIndex: () => {},
    range: { startIndex: 0, endIndex: Math.max(count - 1, 0) },
  }),
}))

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

function MarkdownAssistant({
  initialMessages,
}: {
  initialMessages: UIMessage[]
}) {
  const runtime = useChatRuntime({
    id: 'thread-markdown',
    messages: renderableMessages(initialMessages),
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ChatActionsProvider
        value={{
          setReplaceFromMessageId: vi.fn(),
          clearReplaceFromMessageId: vi.fn(),
          fork: vi.fn(async () => false),
        }}
      >
        <Assistant
          scope={testScope}
          threadId="thread-markdown"
          modelConfig={null}
          onModelConfigChange={vi.fn()}
          modelOptions={{ models: [], status: 'ready' }}
          initialPage={{ hasMore: false, nextCursor: null }}
          canStartRun
        />
      </ChatActionsProvider>
    </AssistantRuntimeProvider>
  )
}

function renderMarkdown(text: string) {
  const initialMessages: UIMessage[] = [
    {
      id: 'message-markdown',
      role: 'assistant',
      parts: [{ type: 'text', text }],
    },
  ]

  return render(<MarkdownAssistant initialMessages={initialMessages} />)
}

describe('MarkdownText', () => {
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

  it('renders a mermaid fence as an SVG diagram', async () => {
    const { container } = renderMarkdown(
      ['```mermaid', 'flowchart LR', '  A --> B', '```'].join('\n'),
    )

    await waitFor(
      () => {
        expect(
          container.querySelector(
            '[data-streamdown="mermaid-block"] svg:not([aria-hidden="true"])',
          ),
        ).toBeInTheDocument()
      },
      { timeout: 5000 },
    )

    const diagram = container.querySelector(
      '[data-streamdown="mermaid-block"] svg:not([aria-hidden="true"])',
    )
    const labels = [...(diagram?.querySelectorAll('.node') ?? [])].map(
      node => node.textContent,
    )
    expect(labels).toStrictEqual(['A', 'B'])
  })

  it('blocks mermaid wheel zoom without preventing page scroll', async () => {
    const { container } = renderMarkdown(
      ['```mermaid', 'flowchart LR', '  A --> B', '```'].join('\n'),
    )

    await waitFor(
      () => {
        expect(
          container.querySelector(
            '[data-streamdown="mermaid-block"] svg:not([aria-hidden="true"])',
          ),
        ).toBeInTheDocument()
      },
      { timeout: 5000 },
    )

    const diagram = container.querySelector(
      '[data-streamdown="mermaid-block"] svg:not([aria-hidden="true"])',
    )!
    const wheelListener = vi.fn()
    diagram.addEventListener('wheel', wheelListener)
    const wheel = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: 100,
    })

    diagram.dispatchEvent(wheel)

    expect(wheelListener).not.toHaveBeenCalled()
    expect(wheel.defaultPrevented).toBe(false)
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

  it('keeps surrounding content visible when mermaid rendering fails', async () => {
    const { container } = renderMarkdown(
      [
        'Before diagram',
        '',
        '```mermaid',
        'not a valid mermaid diagram',
        '```',
        '',
        'After diagram',
      ].join('\n'),
    )

    expect(container).toHaveTextContent('Before diagram')
    await waitFor(
      () => {
        expect(
          container.querySelector('[data-streamdown="mermaid-block"]'),
        ).toHaveTextContent('Mermaid Error:')
      },
      { timeout: 5000 },
    )
    expect(container).toHaveTextContent('After diagram')
  })
})
