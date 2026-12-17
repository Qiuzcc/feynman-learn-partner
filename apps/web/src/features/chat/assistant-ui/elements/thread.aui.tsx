import { ThreadFollowupSuggestions } from '@/features/chat/assistant-ui/elements/follow-up-suggestions.aui'
import { MessageMinimap } from '@/features/chat/assistant-ui/elements/message-minimap.aui'

import { TooltipIconButton } from '@/features/chat/assistant-ui/elements/tooltip-icon-button'
import { VirtualMessageList } from '@/features/chat/assistant-ui/elements/virtual-message-list'
import { useHistoryPaging } from '@/features/chat/components/history-paging'

import type { MessageMinimapController } from '@/features/chat/messages/message-rail'

import { cn } from '@/lib/utils'
import {
  ActionBarPrimitive,
  AuiIf,
  type AssistantState,
  MessagePrimitive,
  ThreadPrimitive,
  type TextMessagePartComponent,
  useAuiState,
} from '@assistant-ui/react'
import {
  ArrowDownIcon,
  AudioLinesIcon,
  CheckIcon,
  CopyIcon,
  MicIcon,
  PhoneIcon,
} from 'lucide-react'
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type FC,
  type Ref,
} from 'react'

import {
  ThreadComponentsContext,
  EMPTY_COMPONENTS,
  type ThreadComponents,
} from './thread-components-context'
import { ThreadWelcome } from './thread-welcome.aui'
import { ThreadSuggestions } from './thread-suggestions.aui'

import { AssistantMessage } from './assistant-message.aui'
import { UserMessage } from './user-message.aui'
import { Composer } from './composer.aui'
import { EditComposer } from './edit-composer.aui'

export { ThreadWelcome }
export type {
  ThreadComponents,
  ThreadGroupPart,
} from './thread-components-context'
export type ThreadProps = {
  components?: ThreadComponents | undefined
  autoFocus?: boolean | undefined
  onKnowledgeDocCommand?: (() => void) | undefined
  canSend?: boolean
  sendDisabledReason?: string
}

// Startup exposes a loading placeholder thread; treat it as a new chat so
// the composer mounts centered. Loads after startup keep the docked layout.
const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 && (!s.thread.isLoading || s.threads.isLoading)

export const Thread: FC<ThreadProps> = ({
  components = EMPTY_COMPONENTS,
  autoFocus = true,
  onKnowledgeDocCommand,
  canSend = true,
  sendDisabledReason,
}) => {
  const isEmpty = useAuiState(isNewChatView)

  return (
    <ThreadComponentsContext.Provider value={components}>
      <ThreadRoot
        isEmpty={isEmpty}
        autoFocus={autoFocus}
        onKnowledgeDocCommand={onKnowledgeDocCommand}
        canSend={canSend}
        sendDisabledReason={sendDisabledReason}
      />
    </ThreadComponentsContext.Provider>
  )
}

const Viewport = ThreadPrimitive.Viewport as ComponentType<
  ComponentProps<typeof ThreadPrimitive.Viewport> & {
    ref?: Ref<HTMLDivElement>
  }
>

const ThreadRoot: FC<{
  isEmpty: boolean
  autoFocus: boolean
  onKnowledgeDocCommand?: (() => void) | undefined
  canSend: boolean
  sendDisabledReason?: string
}> = ({
  isEmpty,
  autoFocus,
  onKnowledgeDocCommand,
  canSend,
  sendDisabledReason,
}) => {
  const { Welcome = ThreadWelcome, ExchangeTail } = useContext(
    ThreadComponentsContext,
  )
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [scrollbarWidth, setScrollbarWidth] = useState(0)
  const [isScrolling, setIsScrolling] = useState(false)
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const navigationRef = useRef<MessageMinimapController | null>(null)
  const paging = useHistoryPaging()
  const hasMessages = useAuiState(s => s.thread.messages.length > 0)
  const handleScroll = useCallback(() => {
    if (viewport) {
      setScrollbarWidth(viewport.offsetWidth - viewport.clientWidth)
    }
    setIsScrolling(true)
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current)
    scrollTimeoutRef.current = setTimeout(() => setIsScrolling(false), 500)
  }, [viewport])

  useEffect(
    () => () => {
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current)
    },
    [],
  )
  useEffect(() => {
    if (!viewport) return
    viewport.addEventListener('scroll', handleScroll, { passive: true })
    return () => viewport.removeEventListener('scroll', handleScroll)
  }, [handleScroll, viewport])
  useLayoutEffect(() => {
    if (!viewport) return
    const measureScrollbar = () =>
      setScrollbarWidth(viewport.offsetWidth - viewport.clientWidth)
    measureScrollbar()
    // The virtual list can add overflow after the first layout pass.
    const timeout = setTimeout(measureScrollbar, 0)
    const observer = new ResizeObserver(measureScrollbar)
    observer.observe(viewport)
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
    const virtualMessages = viewport.querySelector<HTMLElement>(
      '[data-slot="aui_virtual-messages"]',
    )
    if (virtualMessages) observer.observe(virtualMessages)
    return () => {
      clearTimeout(timeout)
      observer.disconnect()
    }
  }, [viewport])

  return (
    <ThreadPrimitive.Root
      className="aui-root aui-thread-root bg-background @container relative flex h-full flex-col"
      style={{
        ['--composer-bg' as string]:
          'color-mix(in oklab, var(--color-muted) 30%, transparent)',
        ['--composer-radius' as string]: '1rem',
        ['--composer-padding' as string]: '8px',
        ['--thread-scrollbar-width' as string]: `${scrollbarWidth}px`,
      }}
    >
      <Viewport
        ref={setViewport}
        turnAnchor="bottom"
        scrollToBottomOnInitialize={false}
        scrollToBottomOnThreadSwitch={false}
        data-slot="aui_thread-viewport"
        data-scrolling={isScrolling ? 'true' : 'false'}
        className="relative flex flex-1 flex-col overflow-x-auto overflow-y-auto scroll-smooth"
      >
        <div
          data-slot="aui_thread-content"
          className={cn(
            'mx-auto flex w-full flex-1 flex-col px-4 pt-4',
            isEmpty && 'justify-center',
          )}
        >
          <AuiIf condition={isNewChatView}>
            <Welcome />
          </AuiIf>

          {ExchangeTail ? <ExchangeTail messageId={null} /> : null}

          <div
            data-slot="aui_message-group"
            className={cn('flex flex-col', hasMessages && 'mb-14')}
          >
            <VirtualMessageList
              scrollElement={viewport}
              components={{ Message: ThreadMessage }}
              hasEarlier={paging.hasEarlier}
              isLoadingEarlier={paging.isLoadingEarlier}
              error={paging.error}
              onLoadEarlier={paging.loadEarlier}
              onRetryEarlier={paging.retryEarlier}
              navigationRef={navigationRef}
            />
          </div>
        </div>
      </Viewport>
      <div
        data-slot="aui_thread-viewport-footer"
        style={{ paddingRight: 'var(--thread-scrollbar-width, 0px)' }}
        className="aui-thread-viewport-footer bg-background relative flex shrink-0 flex-col overflow-visible pb-4 md:pb-6"
      >
        <div
          data-slot="aui_thread-footer-content"
          className="mx-auto flex w-full flex-col gap-4 px-4"
        >
          <ThreadScrollToBottom />
          <ThreadFollowupSuggestions />
          <Composer
            autoFocus={autoFocus}
            onKnowledgeDocCommand={onKnowledgeDocCommand}
            canSend={canSend}
            sendDisabledReason={sendDisabledReason}
          />
          <AuiIf condition={isNewChatView}>
            <ThreadSuggestions canSend={canSend} />
          </AuiIf>
        </div>
      </div>
      <MessageMinimap viewport={viewport} navigationRef={navigationRef} />
    </ThreadPrimitive.Root>
  )
}

const ThreadMessage: FC = () => {
  const {
    AssistantMessage: AssistantMessageComponent = AssistantMessage,
    ExchangeTail,
  } = useContext(ThreadComponentsContext)
  const role = useAuiState(s => s.message.role)
  const messageId = useAuiState(s => s.message.id)
  const isEditing = useAuiState(s => s.message.composer.isEditing)
  const isSpoken = useAuiState(s => s.message.metadata.modality === 'voice')

  if (isEditing) return <EditComposer />
  if (isSpoken) return <SpokenMessage />

  const content =
    role === 'user' ? <UserMessage /> : <AssistantMessageComponent />

  if (!ExchangeTail) return content

  return (
    <>
      {content}
      <ExchangeTail messageId={messageId} />
    </>
  )
}

type VoiceRunPosition = 'single' | 'start' | 'middle' | 'end'

const useVoiceRunPosition = (): VoiceRunPosition =>
  useAuiState(s => {
    const before =
      s.thread.messages[s.message.index - 1]?.metadata.modality === 'voice'
    const after =
      s.thread.messages[s.message.index + 1]?.metadata.modality === 'voice'
    if (before) return after ? 'middle' : 'end'
    return after ? 'start' : 'single'
  })

const SpokenText: TextMessagePartComponent = ({ text }) => (
  <p className="aui-spoken-message-text m-0">{text}</p>
)

const SpokenMessage: FC = () => {
  const role = useAuiState(s => s.message.role)
  const position = useVoiceRunPosition()
  const isSpeaking = useAuiState(
    s => s.message.role === 'assistant' && s.message.status?.type === 'running',
  )
  const opensExchange = position === 'start' || position === 'single'

  return (
    <MessagePrimitive.Root
      data-slot="aui_spoken-message-root"
      data-role={role}
      data-voice-run={position}
      className={cn(
        'aui-spoken-message bg-muted/40 mx-2 px-3 py-1.5 [contain-intrinsic-size:auto_48px] [content-visibility:auto]',
        position === 'single' && 'rounded-xl py-2',
        position === 'start' && 'rounded-t-xl pt-2',
        position === 'middle' && '-mt-6',
        position === 'end' && '-mt-6 rounded-b-xl pb-2',
      )}
    >
      {opensExchange && (
        <div
          data-slot="aui_spoken-exchange-header"
          className="text-muted-foreground mb-1.5 flex items-center gap-1.5 text-caption"
        >
          <PhoneIcon className="size-3" aria-hidden />
          <span>语音对话</span>
        </div>
      )}
      <div
        data-slot="aui_spoken-message-content"
        className="text-foreground flex items-start gap-2 text-body leading-relaxed"
      >
        <span className="text-muted-foreground mt-1 shrink-0" aria-hidden>
          {role === 'user' ? (
            <MicIcon className="size-3.5" />
          ) : (
            <AudioLinesIcon className="size-3.5" />
          )}
        </span>
        <span className="sr-only">
          {role === 'user' ? '你说了' : '助手说了'}
        </span>
        <div className="min-w-0 flex-1 wrap-break-word">
          <MessagePrimitive.Parts components={{ Text: SpokenText }} />
          {isSpeaking && (
            <span
              data-slot="aui_spoken-message-indicator"
              role="status"
              className="text-muted-foreground ms-1 animate-pulse font-sans"
              aria-label="助手正在说话"
            >
              ●
            </span>
          )}
        </div>
        <SpokenActionBar />
      </div>
    </MessagePrimitive.Root>
  )
}

const SpokenActionBar: FC = () => {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="always"
      className="aui-spoken-action-bar text-muted-foreground flex shrink-0 gap-1"
    >
      <ActionBarPrimitive.Copy
        render={<TooltipIconButton tooltip="复制" className="size-6" />}
      >
        <AuiIf condition={s => s.message.isCopied}>
          <CheckIcon className="animate-in zoom-in-50 fade-in duration-200 ease-out" />
        </AuiIf>
        <AuiIf condition={s => !s.message.isCopied}>
          <CopyIcon className="animate-in zoom-in-75 fade-in duration-150" />
        </AuiIf>
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  )
}

const ThreadScrollToBottom: FC = () => {
  return (
    <ThreadPrimitive.ScrollToBottom
      render={
        <TooltipIconButton
          tooltip="滚动到底部"
          variant="outline"
          className="aui-thread-scroll-to-bottom dark:border-border dark:bg-background dark:hover:bg-accent absolute -top-12 z-10 self-center rounded-full p-4 disabled:invisible"
        />
      }
    >
      <ArrowDownIcon />
    </ThreadPrimitive.ScrollToBottom>
  )
}
