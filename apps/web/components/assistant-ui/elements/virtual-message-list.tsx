'use client'

import { ThreadPrimitive, useAuiState } from '@assistant-ui/react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentProps,
} from 'react'

type MessageComponents = ComponentProps<
  typeof ThreadPrimitive.MessageByIndex
>['components']

export type PrependScrollSnapshot = {
  firstId: string | null
  count: number
  scrollHeight: number
  scrollTop: number
}

export function computePrependScrollTop(
  prev: PrependScrollSnapshot,
  next: { firstId: string | null; count: number; scrollHeight: number },
): number | null {
  if (next.count <= prev.count) return null
  if (next.firstId === prev.firstId) return null
  return prev.scrollTop + (next.scrollHeight - prev.scrollHeight)
}

export type VirtualMessageListProps = {
  scrollElement: HTMLDivElement | null
  components: MessageComponents
  hasEarlier: boolean
  isLoadingEarlier: boolean
  error: string | null
  onLoadEarlier: () => void
  onRetryEarlier: () => void
}

export function VirtualMessageList({
  scrollElement,
  components,
  hasEarlier,
  isLoadingEarlier,
  error,
  onLoadEarlier,
  onRetryEarlier,
}: VirtualMessageListProps) {
  const count = useAuiState(state => state.thread.messages.length)
  const firstId = useAuiState(state => state.thread.messages[0]?.id ?? null)
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollElement,
    estimateSize: () => 160,
    overscan: 6,
  })
  const virtualItems = virtualizer.getVirtualItems()

  const didInitialAlignRef = useRef(false)
  const prevSnapshotRef = useRef<PrependScrollSnapshot | null>(null)
  const pendingCorrectionRef = useRef<{ scrollHeight: number } | null>(null)
  const autoFillRef = useRef<{ count: number } | null>(null)

  useEffect(() => {
    if (!scrollElement || count === 0 || didInitialAlignRef.current) return
    didInitialAlignRef.current = true
    virtualizer.scrollToIndex(count - 1, { align: 'end' })
  }, [count, scrollElement, virtualizer])

  useLayoutEffect(() => {
    if (!scrollElement) return
    const prev = prevSnapshotRef.current
    const next = { firstId, count, scrollHeight: scrollElement.scrollHeight }

    if (prev) {
      const adjusted = computePrependScrollTop(prev, next)
      if (adjusted !== null) {
        scrollElement.scrollTop = adjusted
        pendingCorrectionRef.current = {
          scrollHeight: scrollElement.scrollHeight,
        }
      } else if (pendingCorrectionRef.current) {
        const delta =
          scrollElement.scrollHeight - pendingCorrectionRef.current.scrollHeight
        if (Math.abs(delta) > 8) scrollElement.scrollTop += delta
        pendingCorrectionRef.current = null
      }
    }

    prevSnapshotRef.current = {
      ...next,
      scrollTop: scrollElement.scrollTop,
    }
  })

  useEffect(() => {
    if (!scrollElement) return

    const handleScroll = () => {
      if (!hasEarlier || isLoadingEarlier) return
      if (scrollElement.scrollTop < 200) onLoadEarlier()
    }

    scrollElement.addEventListener('scroll', handleScroll, { passive: true })
    return () => scrollElement.removeEventListener('scroll', handleScroll)
  }, [hasEarlier, isLoadingEarlier, onLoadEarlier, scrollElement])

  useEffect(() => {
    if (!scrollElement || !hasEarlier || isLoadingEarlier || count === 0) {
      return
    }
    const range = virtualizer.range
    if (!range || range.endIndex < count - 1) return
    if (virtualizer.getTotalSize() > scrollElement.clientHeight + 200) return
    if (autoFillRef.current?.count === count) return

    autoFillRef.current = { count }
    onLoadEarlier()
  }, [count, hasEarlier, isLoadingEarlier, onLoadEarlier, scrollElement, virtualizer])

  return (
    <>
      <div className="min-h-6" data-slot="aui_history-paging-status">
        {isLoadingEarlier ? (
          <span role="status" className="text-muted-foreground text-xs">
            Loading earlier messages…
          </span>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="text-destructive flex items-center gap-2 text-xs"
          >
            <span>{error}</span>
            <button
              type="button"
              className="underline"
              onClick={onRetryEarlier}
            >
              Retry
            </button>
          </div>
        ) : null}
      </div>

      <div
        data-slot="aui_virtual-messages"
        style={{
          height: virtualizer.getTotalSize(),
          position: 'relative',
          width: '100%',
        }}
      >
        {virtualItems.map(item => {
          if (item.index >= count) return null

          return (
            <div
              key={item.index}
              data-index={item.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${item.start}px)`,
              }}
            >
              <div className={item.index === count - 1 ? '' : 'pb-6'}>
                <ThreadPrimitive.MessageByIndex
                  index={item.index}
                  components={components}
                />
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
