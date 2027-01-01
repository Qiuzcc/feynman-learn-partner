import { DiagramScrollContext } from './diagram-scroll'
import { ThreadPrimitive, useAuiState } from '@assistant-ui/react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  type ComponentProps,
  type RefObject,
} from 'react'

import type { MessageMinimapController } from './message-rail'

const estimatedMessageHeight = 160
const overscan = 6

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
  navigationRef: RefObject<MessageMinimapController | null>
}

export function VirtualMessageList({
  scrollElement,
  components,
  hasEarlier,
  isLoadingEarlier,
  error,
  onLoadEarlier,
  onRetryEarlier,
  navigationRef,
}: VirtualMessageListProps) {
  const idsKey = useAuiState(state =>
    state.thread.messages.map(item => item.id).join('\u0000'),
  )
  const ids = useMemo(
    () => (idsKey.length === 0 ? [] : idsKey.split('\u0000')),
    [idsKey],
  )
  // History mounts under the loading mask. Never transition its inherited
  // visibility when the mask is removed. Keep entry effects for new replies.
  const [historyIds] = useState(() => new Set(ids))
  const count = ids.length
  const firstId = ids[0] ?? null
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual 返回值无法安全 memo（已知库限制），本组件已用 useMemo/refs 手动控制重渲染。
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollElement,
    estimateSize: () => estimatedMessageHeight,
    getItemKey: index => ids[index] ?? index,
    overscan,
  })
  // Keep the observer margin stable as messages are measured during scrolling.
  const scrolling = virtualizer.isScrolling
  const diagramScroll = useMemo(
    () => ({ scrolling, overscanPx: estimatedMessageHeight * overscan }),
    [scrolling],
  )
  const virtualItems = virtualizer.getVirtualItems()
  const totalSize = virtualizer.getTotalSize()
  const rangeEndIndex = virtualizer.range?.endIndex ?? -1
  const viewportHeight = scrollElement?.clientHeight ?? 0

  useLayoutEffect(() => {
    const controller: MessageMinimapController = {
      jumpToMessageIndex: index =>
        virtualizer.scrollToIndex(index, { align: 'start' }),
      getFirstVisibleMessageIndex: () => virtualizer.range?.startIndex ?? null,
    }
    navigationRef.current = controller
    return () => {
      if (navigationRef.current === controller) navigationRef.current = null
    }
  }, [navigationRef, virtualizer])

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
    if (rangeEndIndex < count - 1) return
    if (totalSize > viewportHeight + 200) return
    if (autoFillRef.current?.count === count) return

    autoFillRef.current = { count }
    onLoadEarlier()
  }, [
    count,
    hasEarlier,
    isLoadingEarlier,
    onLoadEarlier,
    rangeEndIndex,
    scrollElement,
    totalSize,
    viewportHeight,
  ])

  return (
    <DiagramScrollContext.Provider value={diagramScroll}>
      <div
        className={
          count > 0 || isLoadingEarlier || error !== null
            ? 'min-h-6'
            : undefined
        }
        data-slot="aui_history-paging-status"
      >
        {isLoadingEarlier ? (
          <span role="status" className="text-muted-foreground text-xs">
            正在加载更早的消息…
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
              重试
            </button>
          </div>
        ) : null}
      </div>

      <div
        data-slot="aui_virtual-messages"
        style={{
          height: totalSize,
          position: 'relative',
          width: '100%',
        }}
      >
        {virtualItems.map(item => {
          if (item.index >= count) return null

          return (
            <div
              key={item.key}
              data-index={item.index}
              className={
                historyIds.has(ids[item.index]!)
                  ? '[&_[data-role]]:animate-none [&_[data-role]]:transition-none'
                  : undefined
              }
              data-last-message={item.index === count - 1 || undefined}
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
    </DiagramScrollContext.Provider>
  )
}
