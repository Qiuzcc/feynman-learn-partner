import {
  ThreadFrame,
  ThreadViewport,
  ThreadContent,
  ThreadFooter,
} from './thread-layout'
import { ThreadFollowupSuggestions } from './follow-up-suggestions.aui'
import { MessageMinimap } from './message-minimap.aui'

import { TooltipIconButton } from './tooltip-icon-button'
import {
  VirtualMessageList,
  type VirtualMessageListProps,
} from './virtual-message-list'

import type { MessageMinimapController } from './message-rail'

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
import {
  EMPTY_ACTIONS,
  ThreadActionsContext,
  type ThreadActions,
} from './thread-actions-context'
import { ThreadOverlaysDisabledContext } from './thread-overlays-context'
import { ThreadWelcome } from './thread-welcome.aui'
import { ThreadSuggestions } from './thread-suggestions.aui'

import { AssistantMessage } from './assistant-message.aui'
import { UserMessage } from './user-message.aui'
import { Composer } from './composer.aui'
import { EditComposer } from './edit-composer.aui'

export { ThreadWelcome }
export type { ThreadActions } from './thread-actions-context'
export type {
  ThreadComponents,
  ThreadGroupPart,
} from './thread-components-context'
export type ThreadProps = {
  paging: Pick<
    VirtualMessageListProps,
    | 'hasEarlier'
    | 'isLoadingEarlier'
    | 'error'
    | 'onLoadEarlier'
    | 'onRetryEarlier'
  >
  components?: ThreadComponents | undefined
  actions?: ThreadActions
  overlaysDisabled?: boolean
  autoFocus?: boolean | undefined
  canEditInput?: boolean
  canSend?: boolean
  sendDisabledReason?: ComponentProps<typeof Composer>['sendDisabledReason']
}

// Startup exposes a loading placeholder thread; treat it as a new chat so
// the composer mounts centered. Loads after startup keep the docked layout.
const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 && (!s.thread.isLoading || s.threads.isLoading)

export const Thread: FC<ThreadProps> = ({
  paging,
  components = EMPTY_COMPONENTS,
  actions = EMPTY_ACTIONS,
  overlaysDisabled = false,
  autoFocus = true,
  canSend = true,
  canEditInput = canSend,
  sendDisabledReason,
}) => {
  const isEmpty = useAuiState(isNewChatView)

  return (
    <ThreadComponentsContext.Provider value={components}>
      <ThreadActionsContext.Provider value={{ ...actions, canSend }}>
        <ThreadOverlaysDisabledContext.Provider value={overlaysDisabled}>
          <ThreadRoot
            paging={paging}
            isEmpty={isEmpty}
            autoFocus={autoFocus}
            canSend={canSend}
            canEditInput={canEditInput}
            sendDisabledReason={sendDisabledReason}
          />
        </ThreadOverlaysDisabledContext.Provider>
      </ThreadActionsContext.Provider>
    </ThreadComponentsContext.Provider>
  )
}

const Viewport = ThreadPrimitive.Viewport as ComponentType<
  ComponentProps<typeof ThreadPrimitive.Viewport> & {
    ref?: Ref<HTMLDivElement>
  }
>

const ThreadRoot: FC<{
  paging: ThreadProps['paging']
  isEmpty: boolean
  autoFocus: boolean
  canEditInput: boolean
  canSend: boolean
  sendDisabledReason?: ThreadProps['sendDisabledReason']
}> = ({
  paging,
  isEmpty,
  autoFocus,
  canEditInput,
  canSend,
  sendDisabledReason,
}) => {
  const { Welcome = ThreadWelcome, ExchangeTail } = useContext(
    ThreadComponentsContext,
  )
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [isScrolling, setIsScrolling] = useState(false)
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const navigationRef = useRef<MessageMinimapController | null>(null)
  const hasMessages = useAuiState(s => s.thread.messages.length > 0)
  const handleScroll = useCallback(() => {
    setIsScrolling(true)
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current)
    scrollTimeoutRef.current = setTimeout(() => setIsScrolling(false), 500)
  }, [])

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

  return (
    <ThreadPrimitive.Root render={<ThreadFrame />}>
      <Viewport
        ref={setViewport}
        turnAnchor="bottom"
        scrollToBottomOnInitialize={false}
        scrollToBottomOnThreadSwitch={false}
        render={<ThreadViewport />}
        data-scrolling={isScrolling ? 'true' : 'false'}
      >
        <ThreadContent centered={isEmpty}>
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
              {...paging}
              navigationRef={navigationRef}
            />
          </div>

          <ThreadPrimitive.ViewportFooter
            render={<ThreadFooter docked={!isEmpty} />}
          >
            <ThreadScrollToBottom />
            <ThreadFollowupSuggestions canSend={canSend} />
            <Composer
              autoFocus={autoFocus}
              canSend={canSend}
              canEditInput={canEditInput}
              sendDisabledReason={sendDisabledReason}
            />
            <AuiIf condition={isNewChatView}>
              <ThreadSuggestions canSend={canSend} />
            </AuiIf>
          </ThreadPrimitive.ViewportFooter>
        </ThreadContent>
      </Viewport>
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
