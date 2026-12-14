import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  MessageMinimap,
  MessageMinimapPreview,
  MessageMinimapTrack,
  type MessageMinimapTrackProps,
} from './message-minimap.aui'

const mocks = vi.hoisted(() => ({
  state: {
    thread: {
      messages: [] as Array<{
        id: string
        role: string
        parts: Array<{ type: string; text?: string }>
      }>,
    },
  },
}))

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (state: typeof mocks.state) => unknown) =>
    selector(mocks.state),
}))

const bars = [
  { id: 'u1', turnIndex: 0, messageIndex: 0, turnCount: 1 },
  { id: 'u2', turnIndex: 1, messageIndex: 2, turnCount: 1 },
  { id: 'u3', turnIndex: 2, messageIndex: 4, turnCount: 1 },
]

function trackProps(
  overrides: Partial<MessageMinimapTrackProps> = {},
): MessageMinimapTrackProps {
  return {
    bars,
    selectedId: null,
    onSelect: vi.fn(),
    onPreview: vi.fn(),
    onPreviewClose: vi.fn(),
    ...overrides,
  }
}

describe('MessageMinimapTrack', () => {
  it('renders one button per bar and selects by message index', () => {
    const onSelect = vi.fn()
    const { getAllByRole } = render(
      <MessageMinimapTrack {...trackProps({ onSelect, selectedId: 'u2' })} />,
    )

    const buttons = getAllByRole('button')
    expect(buttons).toHaveLength(3)
    expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(buttons[1]!)
    expect(onSelect).toHaveBeenCalledWith(2)
  })

  it('keeps button identity when equivalent bars are recreated', () => {
    const { getAllByRole, rerender } = render(
      <MessageMinimapTrack {...trackProps()} />,
    )
    const first = getAllByRole('button')[0]

    rerender(
      <MessageMinimapTrack
        {...trackProps({ bars: bars.map(bar => ({ ...bar })) })}
      />,
    )

    expect(getAllByRole('button')[0]).toBe(first)
  })

  it('keeps the selected button after earlier turns are prepended', () => {
    const { getAllByRole, rerender } = render(
      <MessageMinimapTrack {...trackProps({ selectedId: 'u1' })} />,
    )

    rerender(
      <MessageMinimapTrack
        {...trackProps({
          bars: [
            { id: 'u0', turnIndex: 0, messageIndex: 0, turnCount: 1 },
            ...bars.map(bar => ({ ...bar, turnIndex: bar.turnIndex + 1 })),
          ],
          selectedId: 'u1',
        })}
      />,
    )

    const selected = getAllByRole('button').filter(
      button => button.getAttribute('aria-pressed') === 'true',
    )
    expect(selected).toHaveLength(1)
    expect(selected[0]?.getAttribute('data-turn-id')).toBe('u1')
  })

  it('requests a preview on hover and focus', () => {
    const onPreview = vi.fn()
    const { getAllByRole } = render(
      <MessageMinimapTrack {...trackProps({ onPreview })} />,
    )
    const button = getAllByRole('button')[0]!

    fireEvent.mouseEnter(button)
    fireEvent.focus(button)

    expect(onPreview).toHaveBeenCalledTimes(2)
    expect(onPreview).toHaveBeenCalledWith(bars[0])
  })
})

describe('MessageMinimapPreview', () => {
  it('renders only the user summary and model summary blocks', () => {
    const { container } = render(
      <MessageMinimapPreview
        userSummary="用户摘要"
        modelSummary="模型摘要"
        top={12}
        onClose={vi.fn()}
      />,
    )

    expect(container.firstElementChild?.children).toHaveLength(2)
    expect(container.querySelectorAll('hr, [data-preview-label]')).toHaveLength(
      0,
    )
  })
})

type TestObserver = {
  callback: ResizeObserverCallback
  observed: Element[]
}

const observers: TestObserver[] = []

class TestResizeObserver {
  callback: ResizeObserverCallback
  observed: Element[] = []

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    observers.push(this)
  }

  observe(element: Element) {
    this.observed.push(element)
  }

  unobserve() {}

  disconnect() {}
}

function setMessages(count: number) {
  mocks.state.thread.messages = Array.from({ length: count }, (_, index) => ({
    id: `${index % 2 === 0 ? 'u' : 'a'}${Math.floor(index / 2)}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    parts: [
      {
        type: 'text',
        text: `${index % 2 === 0 ? '用户' : '模型'}${Math.floor(index / 2)}`,
      },
    ],
  }))
}

function createViewport({
  width = 1280,
  height = 600,
  scrollHeight = 1000,
  scrollTop = 0,
}: {
  width?: number
  height?: number
  scrollHeight?: number
  scrollTop?: number
} = {}) {
  const viewport = document.createElement('div')
  Object.defineProperties(viewport, {
    clientWidth: { value: width, configurable: true },
    clientHeight: { value: height, configurable: true },
    offsetWidth: { value: width, configurable: true },
    scrollHeight: { value: scrollHeight, configurable: true },
    scrollTop: { value: scrollTop, writable: true, configurable: true },
  })
  const footer = document.createElement('div')
  footer.dataset.slot = 'aui_thread-viewport-footer'
  Object.defineProperty(footer, 'offsetHeight', { value: 100 })
  const virtualMessages = document.createElement('div')
  virtualMessages.dataset.slot = 'aui_virtual-messages'
  const root = document.createElement('div')
  root.append(viewport, footer)
  viewport.append(virtualMessages)
  return { viewport, footer, virtualMessages }
}

afterEach(() => {
  observers.length = 0
  vi.unstubAllGlobals()
})

describe('MessageMinimap integration', () => {
  it('stays hidden when multiple messages still form a single conversation turn', async () => {
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      setTimeout(() => callback(Date.now()), 0),
    )
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    mocks.state.thread.messages = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: '用户消息' }] },
      {
        id: 'a1',
        role: 'assistant',
        parts: [{ type: 'text', text: '回复一' }],
      },
      {
        id: 'a2',
        role: 'assistant',
        parts: [{ type: 'text', text: '回复二' }],
      },
    ]
    const { viewport } = createViewport({ height: 600, scrollHeight: 1200 })
    const navigationRef = {
      current: {
        jumpToMessageIndex: vi.fn(),
        getFirstVisibleMessageIndex: () => 0,
      },
    }

    render(<MessageMinimap viewport={viewport} navigationRef={navigationRef} />)
    await waitFor(() => expect(observers.at(-1)?.observed).toContain(viewport))
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })

    expect(
      screen.queryByRole('group', { name: '消息缩略轨' }),
    ).not.toBeInTheDocument()
  })

  it('observes message content and appears when streaming crosses one screen', async () => {
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      setTimeout(() => callback(Date.now()), 0),
    )
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    setMessages(4)
    const { viewport, virtualMessages } = createViewport({
      height: 600,
      scrollHeight: 600,
    })
    const navigationRef = {
      current: {
        jumpToMessageIndex: vi.fn(),
        getFirstVisibleMessageIndex: () => 0,
      },
    }

    render(<MessageMinimap viewport={viewport} navigationRef={navigationRef} />)
    expect(
      screen.queryByRole('group', { name: '消息缩略轨' }),
    ).not.toBeInTheDocument()

    const observer = observers.at(-1)!
    expect(observer.observed).toContain(virtualMessages)
    Object.defineProperty(viewport, 'scrollHeight', {
      value: 601,
      configurable: true,
    })
    act(() => observer.callback([], observer as unknown as ResizeObserver))

    await waitFor(() =>
      expect(
        screen.getByRole('group', { name: '消息缩略轨' }),
      ).toBeInTheDocument(),
    )
  })

  it('hides immediately when a conversation drops to one message', async () => {
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      setTimeout(() => callback(Date.now()), 0),
    )
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    setMessages(4)
    const { viewport } = createViewport({ height: 600, scrollHeight: 1200 })
    const navigationRef = {
      current: {
        jumpToMessageIndex: vi.fn(),
        getFirstVisibleMessageIndex: () => 0,
      },
    }

    const { rerender } = render(
      <MessageMinimap viewport={viewport} navigationRef={navigationRef} />,
    )
    await waitFor(() =>
      expect(
        screen.getByRole('group', { name: '消息缩略轨' }),
      ).toBeInTheDocument(),
    )

    mocks.state.thread.messages = [
      {
        id: 'a0',
        role: 'assistant',
        parts: [{ type: 'text', text: '长回复' }],
      },
    ]
    rerender(
      <MessageMinimap viewport={viewport} navigationRef={navigationRef} />,
    )

    expect(
      screen.queryByRole('group', { name: '消息缩略轨' }),
    ).not.toBeInTheDocument()
  })

  it('previews the visible turn from the narrow fallback button', async () => {
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      setTimeout(() => callback(Date.now()), 0),
    )
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    setMessages(6)
    const { viewport } = createViewport({
      width: 380,
      height: 600,
      scrollHeight: 1200,
      scrollTop: 500,
    })
    const navigationRef = {
      current: {
        jumpToMessageIndex: vi.fn(),
        getFirstVisibleMessageIndex: () => 2,
      },
    }

    render(<MessageMinimap viewport={viewport} navigationRef={navigationRef} />)
    const fallback = await screen.findByRole('button', {
      name: '消息缩略轨',
    })
    fireEvent.click(fallback)

    expect(screen.getByRole('tooltip').getAttribute('data-turn-id')).toBe('u1')
  })
})
