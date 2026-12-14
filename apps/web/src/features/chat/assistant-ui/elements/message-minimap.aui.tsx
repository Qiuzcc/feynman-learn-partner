import { useAuiState } from '@assistant-ui/react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type FC,
  type RefObject,
} from 'react'

import {
  aggregateMessageTurns,
  getMessageRailMaxBars,
  MESSAGE_RAIL_GAP,
  projectMessageTurns,
  shouldShowMessageMinimap,
  summarizeMessageParts,
  type MessageMinimapController,
  type MessageRailBar,
  type MessageRailTurn,
} from '../../message-rail'

export type MessageMinimapProps = {
  viewport: HTMLDivElement | null
  navigationRef: RefObject<MessageMinimapController | null>
}

export type MessageMinimapTrackProps = {
  bars: readonly MessageRailBar[]
  selectedId: string | null
  onSelect: (messageIndex: number) => void
  onPreview: (bar: MessageRailBar) => void
  onPreviewClose: () => void
}

export type MessageMinimapPreviewProps = {
  userSummary: string
  modelSummary: string
  top: number
  right?: number
  turnId?: string
  onClose: () => void
}

type MinimapMetrics = {
  narrow: boolean
  railHeight: number
  right: number
  bottom: number
  scrollHeight: number
  clientHeight: number
}

const EMPTY_METRICS: MinimapMetrics = {
  narrow: false,
  railHeight: 0,
  right: 4,
  bottom: 0,
  scrollHeight: 0,
  clientHeight: 0,
}

export const MessageMinimapTrack: FC<MessageMinimapTrackProps> = ({
  bars,
  selectedId,
  onSelect,
  onPreview,
  onPreviewClose,
}) => (
  <div className="relative h-full w-[22px]">
    {bars.map((bar, index) => (
      <button
        key={bar.id}
        type="button"
        data-turn-id={bar.id}
        data-selected={selectedId === bar.id ? 'true' : undefined}
        aria-pressed={selectedId === bar.id}
        aria-label={`跳到第 ${bar.turnIndex + 1} 轮${bar.turnCount > 1 ? `起的 ${bar.turnCount} 轮` : ''}`}
        className="group absolute flex h-[3px] w-[7px] cursor-pointer border-0 bg-transparent p-0 transition-[width] duration-150 after:absolute after:-inset-x-2 after:-inset-y-1 after:content-[''] hover:w-[11px] focus-visible:w-[11px] data-[selected=true]:w-[11px] pointer-events-auto"
        style={{ top: index * MESSAGE_RAIL_GAP, right: 0 }}
        onClick={() => onSelect(bar.messageIndex)}
        onMouseEnter={() => onPreview(bar)}
        onFocus={() => onPreview(bar)}
        onMouseLeave={onPreviewClose}
        onBlur={onPreviewClose}
      >
        <span className="h-[3px] w-[38%] rounded-l-[2px] bg-foreground/45 transition-colors group-hover:bg-foreground/75 group-focus-visible:bg-foreground/75 group-data-[selected=true]:bg-foreground/75" />
        <span className="h-[3px] w-[62%] rounded-r-[2px] bg-foreground/20 transition-colors group-hover:bg-foreground/45 group-focus-visible:bg-foreground/45 group-data-[selected=true]:bg-foreground/45" />
      </button>
    ))}
  </div>
)

export const MessageMinimapPreview: FC<MessageMinimapPreviewProps> = ({
  userSummary,
  modelSummary,
  top,
  right = 62,
  turnId,
  onClose,
}) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      role="tooltip"
      data-turn-id={turnId}
      className="absolute z-40 w-[306px] max-w-[calc(100%-76px)] rounded-[14px] border border-foreground/10 bg-popover p-[13px_14px_14px] text-popover-foreground shadow-[0_8px_24px_rgb(20_27_48/0.14),0_2px_6px_rgb(20_27_48/0.06)]"
      style={{ top, right }}
    >
      <div className="line-clamp-2 text-meta font-semibold leading-[1.5]">
        {userSummary}
      </div>
      <div className="mt-1.5 line-clamp-3 text-caption leading-[1.65] text-muted-foreground">
        {modelSummary}
      </div>
    </div>
  )
}

const MessagePreviewContent: FC<{
  turn: MessageRailTurn
  top: number
  right: number
  onClose: () => void
}> = ({ turn, top, right, onClose }) => {
  const messages = useAuiState(state => state.thread.messages)
  const byId = new Map(messages.map(message => [message.id, message]))
  const turnMessages = turn.messageIds
    .map(id => byId.get(id))
    .filter((message): message is NonNullable<typeof message> => !!message)
  const user = turnMessages.find(message => message.role === 'user')
  const model = turnMessages.find(
    message =>
      message.role === 'assistant' &&
      message.parts.some(part => part.type === 'text' && part.text.trim()),
  )

  return (
    <MessageMinimapPreview
      userSummary={summarizeMessageParts(user?.parts ?? [], 72)}
      modelSummary={summarizeMessageParts(model?.parts ?? [], 240)}
      top={top}
      right={right}
      turnId={turn.id}
      onClose={onClose}
    />
  )
}

export const MessageMinimap: FC<MessageMinimapProps> = ({
  viewport,
  navigationRef,
}) => {
  const structureKey = useAuiState(state =>
    state.thread.messages
      .map(message => `${message.id}:${message.role}`)
      .join('\0'),
  )
  const messages = useMemo(
    () =>
      structureKey.length === 0
        ? []
        : structureKey.split('\0').map(entry => {
            const separator = entry.lastIndexOf(':')
            return {
              id: entry.slice(0, separator),
              role: entry.slice(separator + 1),
            }
          }),
    [structureKey],
  )
  const messageCount = useMemo(
    () =>
      messages.filter(
        message => message.role === 'user' || message.role === 'assistant',
      ).length,
    [messages],
  )
  const turns = useMemo(() => projectMessageTurns(messages), [messages])
  const [metrics, setMetrics] = useState<MinimapMetrics>(EMPTY_METRICS)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [previewTurn, setPreviewTurn] = useState<MessageRailTurn | null>(null)

  const measure = useCallback(() => {
    if (!viewport) {
      setMetrics(EMPTY_METRICS)
      return
    }

    const footer = viewport.parentElement?.querySelector<HTMLElement>(
      '[data-slot="aui_thread-viewport-footer"]',
    )
    const footerHeight = footer?.offsetHeight ?? 0
    const scrollbarWidth = viewport.offsetWidth - viewport.clientWidth
    setMetrics({
      narrow: viewport.clientWidth < 420,
      railHeight: Math.max(3, viewport.clientHeight - footerHeight - 16),
      right: scrollbarWidth + 4,
      bottom: footerHeight,
      scrollHeight: viewport.scrollHeight,
      clientHeight: viewport.clientHeight,
    })
  }, [viewport])

  useLayoutEffect(() => {
    if (!viewport) return

    let frame = 0
    const scheduleMeasure = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }

    scheduleMeasure()
    viewport.addEventListener('scroll', scheduleMeasure, { passive: true })
    const observer = new ResizeObserver(scheduleMeasure)
    observer.observe(viewport)
    const footer = viewport.parentElement?.querySelector<HTMLElement>(
      '[data-slot="aui_thread-viewport-footer"]',
    )
    const virtualMessages = viewport.querySelector<HTMLElement>(
      '[data-slot="aui_virtual-messages"]',
    )
    if (footer) observer.observe(footer)
    if (virtualMessages) observer.observe(virtualMessages)

    return () => {
      viewport.removeEventListener('scroll', scheduleMeasure)
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [measure, viewport])

  const maxBars = getMessageRailMaxBars(metrics.railHeight)
  const bars = useMemo(
    () => aggregateMessageTurns(turns, maxBars),
    [maxBars, turns],
  )
  const groupHeight = Math.max(3, (bars.length - 1) * MESSAGE_RAIL_GAP + 3)
  const groupOffset = (metrics.railHeight - groupHeight) / 2
  const previewIndex = previewTurn
    ? bars.findIndex(bar => bar.id === previewTurn.id)
    : -1
  const previewTop = Math.min(
    Math.max(
      8,
      groupOffset + Math.max(0, previewIndex) * MESSAGE_RAIL_GAP - 36,
    ),
    Math.max(8, metrics.railHeight - 130),
  )
  const selectedTurnIndex = turns.findIndex(turn => turn.id === selectedId)
  const activeSelectedId =
    selectedTurnIndex < 0
      ? null
      : (bars.find(
          bar =>
            selectedTurnIndex >= bar.turnIndex &&
            selectedTurnIndex < bar.turnIndex + bar.turnCount,
        )?.id ?? null)

  const closePreview = useCallback(() => setPreviewTurn(null), [])
  const previewCurrentTurn = useCallback(() => {
    let messageIndex =
      navigationRef.current?.getFirstVisibleMessageIndex() ?? null
    if (viewport) {
      const viewportTop = viewport.getBoundingClientRect().top
      const firstVisible = [
        ...viewport.querySelectorAll<HTMLElement>('[data-index]'),
      ].find(
        element => element.getBoundingClientRect().bottom > viewportTop + 1,
      )
      if (firstVisible) messageIndex = Number(firstVisible.dataset.index)
    }
    if (messageIndex === null && viewport) {
      messageIndex = Math.floor(
        (viewport.scrollTop / Math.max(1, viewport.scrollHeight)) *
          turns.length,
      )
    }
    if (messageIndex === null) {
      setPreviewTurn(turns.at(-1) ?? null)
      return
    }
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      if (turns[index]!.messageIndex <= messageIndex) {
        setPreviewTurn(turns[index]!)
        return
      }
    }
    setPreviewTurn(turns[0] ?? null)
  }, [navigationRef, turns, viewport])
  const showPreview = useCallback(
    (bar: MessageRailBar) => setPreviewTurn(turns[bar.turnIndex] ?? null),
    [turns],
  )
  const selectBar = useCallback(
    (messageIndex: number) => {
      const bar = bars.find(item => item.messageIndex === messageIndex)
      if (!bar) return
      setSelectedId(bar.id)
      setPreviewTurn(null)
      navigationRef.current?.jumpToMessageIndex(bar.messageIndex)

      const flash = () => {
        const target = viewport?.querySelector<HTMLElement>(
          `[data-index="${bar.messageIndex}"]`,
        )
        target?.animate(
          [
            { boxShadow: '0 0 0 0 rgb(49 87 213 / 0.42)' },
            { boxShadow: '0 0 0 10px rgb(49 87 213 / 0)' },
          ],
          { duration: 1200, easing: 'ease-out' },
        )
      }
      requestAnimationFrame(flash)
    },
    [bars, navigationRef, viewport],
  )

  const visible = shouldShowMessageMinimap(
    messageCount,
    metrics.scrollHeight,
    metrics.clientHeight,
  )

  if (!visible || bars.length === 0) return null

  return (
    <>
      {metrics.narrow ? (
        <button
          type="button"
          aria-label="消息缩略轨"
          className="absolute z-20 grid h-[34px] w-[34px] cursor-pointer place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm"
          style={{ right: metrics.right, bottom: metrics.bottom + 12 }}
          onClick={previewCurrentTurn}
        >
          <span aria-hidden className="flex flex-col gap-[3px]">
            <span className="block h-px w-3 bg-foreground/50" />
            <span className="block h-px w-3 bg-foreground/30" />
            <span className="block h-px w-2 bg-foreground/20" />
          </span>
        </button>
      ) : (
        <div
          role="group"
          aria-label="消息缩略轨"
          className="pointer-events-none absolute top-0 z-20 flex w-[56px] justify-end py-2 pr-2 pl-[25px]"
          style={{ right: metrics.right, bottom: metrics.bottom }}
        >
          <div
            className="h-full"
            style={{ transform: `translateY(${groupOffset}px)` }}
          >
            <MessageMinimapTrack
              bars={bars}
              selectedId={activeSelectedId}
              onSelect={selectBar}
              onPreview={showPreview}
              onPreviewClose={closePreview}
            />
          </div>
        </div>
      )}
      {previewTurn ? (
        <MessagePreviewContent
          turn={previewTurn}
          top={previewTop}
          right={metrics.right + 62}
          onClose={closePreview}
        />
      ) : null}
    </>
  )
}
