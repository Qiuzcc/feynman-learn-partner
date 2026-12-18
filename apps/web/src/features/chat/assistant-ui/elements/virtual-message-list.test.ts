import { render } from '@testing-library/react'
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { MessageMinimapController } from '../../messages/message-rail'
import {
  computePrependScrollTop,
  VirtualMessageList,
  type VirtualMessageListProps,
} from './virtual-message-list'

const { scrollToIndex } = vi.hoisted(() => ({ scrollToIndex: vi.fn() }))

vi.mock('@assistant-ui/react', () => ({
  useAuiState: () => '',
  ThreadPrimitive: { MessageByIndex: () => null },
}))

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: () => ({
    getVirtualItems: () => [],
    getTotalSize: () => 0,
    range: { startIndex: 3, endIndex: 3 },
    scrollToIndex,
    measureElement: () => {},
  }),
}))

describe('computePrependScrollTop', () => {
  it('keeps the reading position when older messages are prepended', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 2, scrollHeight: 800, scrollTop: 300 },
        { firstId: 'm0', count: 4, scrollHeight: 1200 },
      ),
    ).toBe(700)
  })

  it('does nothing when the first message did not change', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 2, scrollHeight: 800, scrollTop: 300 },
        { firstId: 'm1', count: 3, scrollHeight: 900 },
      ),
    ).toBeNull()
  })

  it('does nothing when messages were only removed', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 3, scrollHeight: 900, scrollTop: 300 },
        { firstId: 'm1', count: 2, scrollHeight: 800 },
      ),
    ).toBeNull()
  })
})

describe('VirtualMessageList navigation', () => {
  it('exposes index jumping and clears the controller on unmount', () => {
    const navigationRef: { current: MessageMinimapController | null } = {
      current: null,
    }
    const props: VirtualMessageListProps = {
      scrollElement: null,
      components: { Message: () => null },
      hasEarlier: false,
      isLoadingEarlier: false,
      error: null,
      onLoadEarlier: () => {},
      onRetryEarlier: () => {},
      navigationRef,
    }

    const { unmount } = render(createElement(VirtualMessageList, props))

    navigationRef.current?.jumpToMessageIndex(7)
    expect(scrollToIndex).toHaveBeenCalledWith(7, { align: 'start' })
    expect(navigationRef.current?.getFirstVisibleMessageIndex()).toBe(3)

    unmount()
    expect(navigationRef.current).toBeNull()
  })
})
