import type { UIMessage } from 'ai'
import { vi } from 'vitest'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { Thread, type ThreadProps } from '../thread.aui'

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

export function ThreadHarness({
  initialMessages,
  ...props
}: {
  initialMessages: UIMessage[]
} & Pick<
  ThreadProps,
  | 'actions'
  | 'components'
  | 'overlaysDisabled'
  | 'canSend'
  | 'canEditInput'
  | 'sendDisabledReason'
>) {
  const runtime = useChatRuntime({
    id: 'thread-test',
    messages: initialMessages,
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread
        {...props}
        paging={{
          hasEarlier: false,
          isLoadingEarlier: false,
          error: null,
          onLoadEarlier: vi.fn(),
          onRetryEarlier: vi.fn(),
        }}
      />
    </AssistantRuntimeProvider>
  )
}
