import {
  ComposerAddAttachment,
  ComposerAttachments,
  UserMessageAttachments,
} from '@/features/chat/assistant-ui/elements/attachment.aui'
import { File, getFileHref } from '@/features/chat/assistant-ui/elements/file'
import { ThreadFollowupSuggestions } from '@/features/chat/assistant-ui/elements/follow-up-suggestions.aui'
import { MessageMinimap } from '@/features/chat/assistant-ui/elements/message-minimap.aui'
import {
  KnowledgeDocSlashCommand,
  KNOWLEDGE_DOC_COMMAND_LABEL,
} from '@/features/chat/assistant-ui/elements/slash-command.aui'
import { Image as MessageImage } from '@/features/chat/assistant-ui/elements/image'
import { MarkdownText } from '@/features/chat/assistant-ui/elements/markdown-text'
import {
  Reasoning,
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from '@/features/chat/assistant-ui/elements/reasoning.aui'
import { ToolFallback } from '@/features/chat/assistant-ui/elements/tool-fallback.aui'
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from '@/features/chat/assistant-ui/elements/tool-group.aui'
import { TooltipIconButton } from '@/features/chat/assistant-ui/elements/tooltip-icon-button'
import { VirtualMessageList } from '@/features/chat/assistant-ui/elements/virtual-message-list'
import { useHistoryPaging } from '@/features/chat/components/history-paging'
import { useChatActions } from '@/features/chat/chat-actions-context'
import { isLatestMessageOfRole } from '@/features/chat/messages/message-actions'
import type { MessageMinimapController } from '@/features/chat/messages/message-rail'
import { formatMessageTime } from '@/features/chat/messages/message-time'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  ActionBarMorePrimitive,
  ActionBarPrimitive,
  AuiIf,
  type AssistantState,
  ComposerPrimitive,
  ErrorPrimitive,
  groupPartByType,
  MessagePrimitive,
  SuggestionPrimitive,
  ThreadPrimitive,
  type FileMessagePartComponent,
  type ImageMessagePartComponent,
  type TextMessagePartComponent,
  type ToolCallMessagePartComponent,
  useAuiState,
} from '@assistant-ui/react'
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  AudioLinesIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  GitForkIcon,
  MessageCircleQuestionIcon,
  MicIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PhoneIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  Loader2Icon,
  SquareIcon,
  PlayIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type FC,
  type PropsWithChildren,
  type Ref,
} from 'react'

export type ThreadGroupPart = MessagePrimitive.GroupedParts.GroupPart

const DefaultToolGroup: FC<PropsWithChildren<{ group: ThreadGroupPart }>> = ({
  group,
  children,
}) => {
  const [open, setOpen] = useState(false)

  return (
    <ToolGroupRoot
      variant="ghost"
      open={open || group.counts.requiresAction > 0}
      onOpenChange={setOpen}
    >
      <ToolGroupTrigger
        count={group.indices.length}
        active={group.status.type === 'running'}
      />
      <ToolGroupContent>{children}</ToolGroupContent>
    </ToolGroupRoot>
  )
}

const shouldShowComposerResume = (s: AssistantState) =>
  !!s.thread.canResume && s.composer.type === 'thread' && s.composer.isEmpty

const reasoningDuration = (timing: ThreadGroupPart['timing']) =>
  timing?.completedAt === undefined
    ? undefined
    : Math.round((timing.completedAt - timing.startedAt) / 1000)

/**
 * Optional component overrides for the thread. `AssistantMessage` and
 * `Welcome` replace whole sections; the message slots override tool calls,
 * part groups, and the pending indicator. Tool UIs registered
 * by name (toolkit `render`, `useAssistantDataUI`) take precedence over
 * `ToolFallback`. When `TaskGroup` is set, tool calls that carry a nested
 * conversation and have no registered UI render through it instead of the
 * tool group; without it they render like any other tool call.
 * `ComposerExtra` renders in the composer's action row beside the attach
 * button. `ComposerContextUsage` renders at the end of that row, before the
 * dictation and send controls.
 */
export type ThreadComponents = {
  AssistantMessage?: ComponentType | undefined
  Welcome?: ComponentType | undefined
  Indicator?: ComponentType | undefined
  ToolFallback?: ToolCallMessagePartComponent | undefined
  ToolGroup?:
    ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>> | undefined
  ReasoningGroup?:
    ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>> | undefined
  TaskGroup?: ComponentType<{ group: ThreadGroupPart }> | undefined
  ComposerExtra?: ComponentType | undefined
  ComposerContextUsage?: ComponentType | undefined
  ExchangeTail?: ComponentType<{ messageId: string | null }> | undefined
}

const messageGroupBy = groupPartByType({
  reasoning: ['group-chainOfThought', 'group-reasoning'],
  'tool-call': ['group-chainOfThought', 'group-tool'],
  'standalone-tool-call': [],
})

type ThreadGroupKey =
  'group-chainOfThought' | 'group-reasoning' | 'group-tool' | 'group-task'

const TASK_GROUP_PATH: readonly ThreadGroupKey[] = [
  'group-chainOfThought',
  'group-task',
]

const taskAwareGroupBy = (
  part: Parameters<typeof messageGroupBy>[0],
  context?: Parameters<typeof messageGroupBy>[1],
): readonly ThreadGroupKey[] => {
  const path = messageGroupBy(part, context)
  return part.type === 'tool-call' &&
    part.messages !== undefined &&
    path.length > 0 &&
    !context?.toolUIs?.[part.toolName]?.length
    ? TASK_GROUP_PATH
    : path
}

export type ThreadProps = {
  components?: ThreadComponents | undefined
  autoFocus?: boolean | undefined
  onKnowledgeDocCommand?: (() => void) | undefined
  canSend?: boolean
  sendDisabledReason?: string
}

const EMPTY_COMPONENTS: ThreadComponents = {}

const ThreadComponentsContext =
  createContext<ThreadComponents>(EMPTY_COMPONENTS)

// Startup exposes a loading placeholder thread; treat it as a new chat so
// the composer mounts centered. Loads after startup keep the docked layout.
const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 && (!s.thread.isLoading || s.threads.isLoading)

const MessageTimestamp: FC<{ className?: string }> = ({ className }) => {
  const createdAt = useAuiState(s => s.message.metadata.custom.createdAt)
  const formatted = formatMessageTime(createdAt)
  if (!formatted) return null

  return (
    <time
      data-slot="aui_message-timestamp"
      dateTime={typeof createdAt === 'string' ? createdAt : undefined}
      className={cn(
        'text-muted-foreground text-caption tabular-nums',
        className,
      )}
    >
      {formatted}
    </time>
  )
}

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

export const ThreadWelcome: FC = () => {
  return (
    <div className="aui-thread-welcome-root fade-in slide-in-from-bottom-1 animate-in fill-mode-both mb-6 flex flex-col items-center gap-1 px-2 text-center duration-200">
      <p className="text-title font-semibold tracking-tight">
        费曼学习法 · 从问题到理解
      </p>
      <p className="text-meta text-muted-foreground">
        把好奇变成结构化知识，再用自己的话讲清楚
      </p>
      <ol
        aria-label="使用流程"
        className="mt-4 flex list-none flex-wrap items-center justify-center gap-2 text-meta font-medium"
      >
        <li className="flex items-center gap-1.5">
          <MessageCircleQuestionIcon
            className="text-primary size-4"
            aria-hidden
          />
          提问
        </li>
        <li aria-hidden role="presentation" className="text-muted-foreground">
          <ArrowRightIcon className="size-3.5" />
        </li>
        <li className="border-primary/45 bg-primary-soft/45 inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-dashed px-3 py-1">
          <code className="bg-primary-soft text-primary border-primary/25 rounded-md border px-1.5 py-0.5 font-mono text-caption font-semibold">
            /{KNOWLEDGE_DOC_COMMAND_LABEL}
          </code>
          <span className="text-muted-foreground text-caption font-normal">
            大纲 → 文档，自动完成
          </span>
        </li>
        <li aria-hidden role="presentation" className="text-muted-foreground">
          <ArrowRightIcon className="size-3.5" />
        </li>
        <li className="flex items-center gap-1.5">
          <MicIcon className="text-primary size-4" aria-hidden />
          费曼复述
        </li>
      </ol>
    </div>
  )
}

const ThreadSuggestions: FC<{ canSend: boolean }> = ({ canSend }) => {
  const isComposerEmpty = useAuiState(s => s.composer.isEmpty)

  return (
    <div
      aria-hidden={!isComposerEmpty}
      className={cn(
        'aui-thread-welcome-suggestions flex w-full flex-col',
        !isComposerEmpty && 'invisible pointer-events-none',
      )}
    >
      <ThreadPrimitive.Suggestions>
        {() => <ThreadSuggestionItem canSend={canSend} />}
      </ThreadPrimitive.Suggestions>
    </div>
  )
}

const ThreadSuggestionItem: FC<{ canSend: boolean }> = ({ canSend }) => {
  return (
    <div className="aui-thread-welcome-suggestion-display fade-in slide-in-from-bottom-2 animate-in fill-mode-both duration-200">
      <SuggestionPrimitive.Trigger
        send
        render={
          <button
            type="button"
            disabled={!canSend}
            className="aui-thread-welcome-suggestion group hover:bg-foreground/[0.03] focus-visible:ring-ring/50 flex w-full items-baseline gap-2.5 rounded-md px-2 py-2 text-start text-body transition-colors outline-none focus-visible:ring-1 motion-reduce:transition-none"
          />
        }
      >
        <span
          aria-hidden
          className="text-muted-foreground/60 group-hover:text-foreground font-mono text-caption transition-colors motion-reduce:transition-none"
        >
          {'>'}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <SuggestionPrimitive.Title className="aui-thread-welcome-suggestion-text-1 text-foreground" />{' '}
          <SuggestionPrimitive.Description className="aui-thread-welcome-suggestion-text-2 text-muted-foreground empty:hidden" />
        </span>
      </SuggestionPrimitive.Trigger>
    </div>
  )
}

const Composer: FC<{
  autoFocus: boolean
  onKnowledgeDocCommand?: (() => void) | undefined
  canSend: boolean
  sendDisabledReason?: string
}> = ({ autoFocus, onKnowledgeDocCommand, canSend, sendDisabledReason }) => {
  return (
    <ComposerPrimitive.Root className="aui-composer-root relative flex w-full flex-col">
      <ComposerPrimitive.TriggerPopoverRoot>
        {onKnowledgeDocCommand ? (
          <KnowledgeDocSlashCommand onExecute={onKnowledgeDocCommand} />
        ) : null}
        <ComposerPrimitive.AttachmentDropzone
          render={
            <div
              data-slot="aui_composer-shell"
              className="border-foreground/10 hover:border-foreground/20 hover:shadow-sm focus-within:border-foreground/25 data-[dragging=true]:border-ring flex w-full cursor-text flex-col gap-2 rounded-(--composer-radius) border bg-(--composer-bg) p-(--composer-padding) transition-[border-color,box-shadow] data-[dragging=true]:border-dashed data-[dragging=true]:bg-[color-mix(in_oklab,var(--color-accent)_50%,var(--color-background))]"
            />
          }
        >
          <ComposerAttachments />
          <ComposerPrimitive.Input
            placeholder="问点什么，或输入 / 唤起命令…"
            className="aui-composer-input caret-primary placeholder:text-muted-foreground/60 max-h-48 min-h-10 w-full resize-none bg-transparent px-2.5 py-1 text-body leading-6 outline-none"
            rows={1}
            autoFocus={autoFocus}
            enterKeyHint="send"
            aria-label="消息输入框"
            disabled={!canSend}
          />
          <ComposerAction canSend={canSend} />
          {!canSend && sendDisabledReason ? (
            <p
              role="alert"
              className="text-destructive px-2.5 pb-1 text-caption"
            >
              {sendDisabledReason}
            </p>
          ) : null}
        </ComposerPrimitive.AttachmentDropzone>
      </ComposerPrimitive.TriggerPopoverRoot>
    </ComposerPrimitive.Root>
  )
}

const ComposerAction: FC<{ canSend: boolean }> = ({ canSend }) => {
  const { ComposerExtra, ComposerContextUsage } = useContext(
    ThreadComponentsContext,
  )
  // The stop control only cancels the send while no run it could stop is going.
  const isSending = useAuiState(
    s =>
      s.composer.submission !== undefined &&
      !(s.thread.isRunning && s.thread.capabilities.cancel),
  )

  return (
    <div className="aui-composer-action-wrapper relative flex items-center justify-between">
      {ComposerExtra ? (
        <div className="aui-composer-action-start flex items-center gap-1.5">
          <ComposerAddAttachment />
          <ComposerExtra />
        </div>
      ) : (
        <ComposerAddAttachment />
      )}
      <div className="flex items-center gap-1.5">
        {ComposerContextUsage ? <ComposerContextUsage /> : null}
        <AuiIf condition={s => s.thread.capabilities.dictation}>
          <AuiIf condition={s => s.composer.dictation == null}>
            <ComposerPrimitive.Dictate
              render={
                <TooltipIconButton
                  tooltip="语音输入"
                  side="bottom"
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="aui-composer-dictate text-muted-foreground hover:text-foreground size-7 rounded-full"
                  aria-label="开始语音输入"
                />
              }
            >
              <MicIcon className="aui-composer-dictate-icon size-4" />
            </ComposerPrimitive.Dictate>
          </AuiIf>
          <AuiIf condition={s => s.composer.dictation != null}>
            <ComposerPrimitive.StopDictation
              render={
                <TooltipIconButton
                  tooltip="停止听写"
                  side="bottom"
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="aui-composer-stop-dictation text-destructive size-7 rounded-full"
                  aria-label="停止语音输入"
                />
              }
            >
              <SquareIcon className="aui-composer-stop-dictation-icon size-3.5 animate-pulse fill-current" />
            </ComposerPrimitive.StopDictation>
          </AuiIf>
        </AuiIf>
        <AuiIf
          condition={s =>
            (!s.composer.canCancel ||
              (s.thread.voice !== undefined &&
                s.composer.submission === undefined)) &&
            !shouldShowComposerResume(s)
          }
        >
          <ComposerPrimitive.Send
            render={
              <TooltipIconButton
                tooltip="发送消息"
                side="bottom"
                type="button"
                variant="default"
                size="icon"
                className="aui-composer-send hover:bg-primary-hover size-7 rounded-full"
                aria-label="发送消息"
                disabled={!canSend}
              />
            }
          >
            <ArrowUpIcon className="aui-composer-send-icon size-4" />
          </ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={shouldShowComposerResume}>
          <ComposerPrimitive.Resume
            render={
              <TooltipIconButton
                tooltip="继续生成"
                side="bottom"
                type="button"
                variant="default"
                size="icon"
                className="aui-composer-resume size-7 rounded-full"
                aria-label="继续生成"
              />
            }
          >
            <PlayIcon className="aui-composer-resume-icon size-4" />
          </ComposerPrimitive.Resume>
        </AuiIf>
        <AuiIf
          condition={s =>
            s.composer.canCancel &&
            (s.thread.voice === undefined ||
              s.composer.submission !== undefined)
          }
        >
          <ComposerPrimitive.Cancel
            render={
              <Button
                type="button"
                variant="default"
                size="icon"
                className="aui-composer-cancel size-7 rounded-full"
                aria-label={isSending ? '取消发送' : '停止生成'}
              />
            }
          >
            <SquareIcon className="aui-composer-cancel-icon size-3.5 fill-current" />
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </div>
  )
}

const MessageError: FC = () => {
  return (
    <MessagePrimitive.Error>
      <ErrorPrimitive.Root className="aui-message-error-root group/error border-destructive bg-destructive/10 text-destructive dark:bg-destructive/5 data-[run-state=in-progress]:border-border data-[run-state=in-progress]:bg-muted/40 data-[run-state=in-progress]:text-muted-foreground mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border p-3 text-meta data-[run-state=stale]:border-amber-500/40 data-[run-state=stale]:bg-amber-500/10 data-[run-state=stale]:text-amber-800 dark:text-red-200 dark:data-[run-state=stale]:bg-amber-500/5 dark:data-[run-state=stale]:text-amber-200">
        <TriangleAlertIcon className="hidden size-4 shrink-0 group-data-[run-state=stale]/error:block" />
        <Loader2Icon className="hidden size-4 shrink-0 animate-spin group-data-[run-state=in-progress]/error:block motion-reduce:animate-none" />
        <ErrorPrimitive.Message className="aui-message-error-message line-clamp-2 min-w-0 flex-1" />
        <ActionBarPrimitive.Resume
          render={
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 border-amber-500/40 bg-transparent hover:bg-amber-500/15 disabled:hidden dark:border-amber-400/30"
            />
          }
        >
          <PlayIcon className="size-3.5" />
          继续生成
        </ActionBarPrimitive.Resume>
        <ActionBarPrimitive.RefreshRun
          render={
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 disabled:hidden"
            />
          }
        >
          <RefreshCwIcon className="size-3.5" />
          重试
        </ActionBarPrimitive.RefreshRun>
      </ErrorPrimitive.Root>
    </MessagePrimitive.Error>
  )
}

const AssistantMessage: FC = () => {
  const {
    Indicator,
    ToolFallback: ToolFallbackComponent = ToolFallback,
    ToolGroup,
    ReasoningGroup,
    TaskGroup: TaskGroupComponent,
  } = useContext(ThreadComponentsContext)
  const groupBy = TaskGroupComponent ? taskAwareGroupBy : messageGroupBy

  const ACTION_BAR_PT = 'pt-1.5'
  // Keep the action bar inside the contained root's paint box, then cancel its reserved space in flow.
  const ACTION_BAR_HEIGHT = `min-h-7.5 ${ACTION_BAR_PT}`

  return (
    <MessagePrimitive.Root
      data-slot="aui_assistant-message-root"
      data-role="assistant"
      className="fade-in slide-in-from-bottom-1 animate-in relative -mb-7.5 pb-7.5 duration-150"
    >
      <div
        data-slot="aui_assistant-message-content"
        className="text-body text-foreground px-2 leading-relaxed wrap-break-word"
      >
        <MessagePrimitive.GroupedParts groupBy={groupBy}>
          {({ part, children }) => {
            switch (part.type) {
              case 'group-chainOfThought':
                return <div data-slot="aui_chain-of-thought">{children}</div>
              case 'group-task':
                return TaskGroupComponent ? (
                  <TaskGroupComponent group={part} />
                ) : null
              case 'group-tool':
                if (ToolGroup) {
                  return <ToolGroup group={part}>{children}</ToolGroup>
                }
                return (
                  <DefaultToolGroup group={part}>{children}</DefaultToolGroup>
                )
              case 'group-reasoning': {
                if (ReasoningGroup) {
                  return (
                    <ReasoningGroup group={part}>{children}</ReasoningGroup>
                  )
                }
                const running = part.status.type === 'running'
                return (
                  <ReasoningRoot streaming={running}>
                    <ReasoningTrigger
                      active={running}
                      duration={reasoningDuration(part.timing)}
                    />
                    <ReasoningContent aria-busy={running}>
                      <ReasoningText>{children}</ReasoningText>
                    </ReasoningContent>
                  </ReasoningRoot>
                )
              }
              case 'text':
                return <MarkdownText />
              case 'reasoning':
                return <Reasoning {...part} />
              case 'tool-call':
                return part.toolUI ?? <ToolFallbackComponent {...part} />
              case 'data':
                return part.dataRendererUI
              case 'file':
                return (
                  <div data-slot="aui_assistant-message-file" className="py-1">
                    <MessageFile {...part} />
                  </div>
                )
              case 'image':
                return (
                  <div data-slot="aui_assistant-message-image" className="py-1">
                    <MessageImage {...part} />
                  </div>
                )
              case 'indicator':
                return Indicator ? (
                  <Indicator />
                ) : (
                  <span
                    data-slot="aui_assistant-message-indicator"
                    className="animate-pulse font-sans"
                    aria-label="助手正在处理"
                  >
                    {'●'}
                  </span>
                )
              default:
                return null
            }
          }}
        </MessagePrimitive.GroupedParts>
        <MessageError />
      </div>

      <div
        data-slot="aui_assistant-message-footer"
        className={cn('ms-2 flex items-center pe-2', ACTION_BAR_HEIGHT)}
      >
        <AssistantActionBar />
      </div>
    </MessagePrimitive.Root>
  )
}

const AssistantActionBar: FC = () => {
  const messageId = useAuiState(s => s.message.id)
  const isRunning = useAuiState(s => s.thread.isRunning)
  const { fork } = useChatActions()
  const [forking, setForking] = useState(false)

  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="not-last"
      className="aui-assistant-action-bar-root text-muted-foreground animate-in fade-in col-start-3 row-start-2 -ms-1 flex items-center gap-1 duration-200"
    >
      <ActionBarPrimitive.Copy render={<TooltipIconButton tooltip="复制" />}>
        <AuiIf condition={s => s.message.isCopied}>
          <CheckIcon className="animate-in zoom-in-50 fade-in duration-200 ease-out" />
        </AuiIf>
        <AuiIf condition={s => !s.message.isCopied}>
          <CopyIcon className="animate-in zoom-in-75 fade-in duration-150" />
        </AuiIf>
      </ActionBarPrimitive.Copy>
      <AuiIf condition={s => s.thread.capabilities.feedback}>
        <ActionBarPrimitive.FeedbackPositive
          render={
            <TooltipIconButton
              tooltip="有帮助"
              className="data-[submitted=true]:bg-accent data-[submitted=true]:text-accent-foreground"
            />
          }
        >
          <ThumbsUpIcon />
        </ActionBarPrimitive.FeedbackPositive>
        <ActionBarPrimitive.FeedbackNegative
          render={
            <TooltipIconButton
              tooltip="无帮助"
              className="data-[submitted=true]:bg-accent data-[submitted=true]:text-accent-foreground"
            />
          }
        >
          <ThumbsDownIcon />
        </ActionBarPrimitive.FeedbackNegative>
      </AuiIf>
      <TooltipIconButton
        tooltip="Fork"
        disabled={forking || isRunning}
        onClick={() => {
          setForking(true)
          void fork(messageId).finally(() => setForking(false))
        }}
      >
        {forking ? (
          <Loader2Icon className="size-3.5 animate-spin" />
        ) : (
          <GitForkIcon className="size-3.5" />
        )}
      </TooltipIconButton>
      <ActionBarMorePrimitive.Root>
        <ActionBarMorePrimitive.Trigger
          render={
            <TooltipIconButton
              tooltip="更多"
              className="data-[state=open]:bg-accent"
            />
          }
        >
          <MoreHorizontalIcon />
        </ActionBarMorePrimitive.Trigger>
        <ActionBarMorePrimitive.Content
          side="bottom"
          align="start"
          sideOffset={6}
          className="aui-action-bar-more-content bg-popover text-popover-foreground data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:animate-out data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] overflow-hidden rounded-xl border p-1.5"
        >
          <ActionBarPrimitive.ExportMarkdown
            render={
              <ActionBarMorePrimitive.Item className="aui-action-bar-more-item hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-meta outline-none select-none" />
            }
          >
            <DownloadIcon className="size-4" />
            导出为 Markdown
          </ActionBarPrimitive.ExportMarkdown>
        </ActionBarMorePrimitive.Content>
      </ActionBarMorePrimitive.Root>
      <MessageTimestamp className="opacity-0" />
    </ActionBarPrimitive.Root>
  )
}

const MessageFile: FileMessagePartComponent = part => {
  const image =
    typeof part.mimeType === 'string' &&
    typeof part.data === 'string' &&
    part.mimeType.toLowerCase().startsWith('image/')
      ? getFileHref(part.data, part.mimeType, part.sourceType)
      : null
  if (!image) return <File {...part} />
  return (
    <MessageImage
      type="image"
      image={image}
      status={part.status}
      {...(typeof part.filename === 'string' && { filename: part.filename })}
    />
  )
}

const UserFilePart: FileMessagePartComponent = part => (
  <div data-slot="aui_user-message-file" className="py-1">
    <MessageFile {...part} />
  </div>
)

const UserImagePart: ImageMessagePartComponent = part => (
  <div data-slot="aui_user-message-image" className="py-1">
    <MessageImage {...part} />
  </div>
)

const UserMessage: FC = () => {
  return (
    <MessagePrimitive.Root
      data-slot="aui_user-message-root"
      className="fade-in slide-in-from-bottom-1 animate-in grid auto-rows-auto grid-cols-[minmax(72px,1fr)_auto] content-start gap-y-2 px-2 duration-150 [&:where(>*)]:col-start-2"
      data-role="user"
    >
      <UserMessageAttachments />

      <div className="aui-user-message-content-wrapper relative col-start-2 min-w-0">
        <div className="aui-user-message-content peer bg-muted text-body text-foreground rounded-(--composer-radius) px-4 py-2 wrap-break-word empty:hidden">
          <MessagePrimitive.Parts
            components={{ File: UserFilePart, Image: UserImagePart }}
          />
        </div>
        <div className="aui-user-action-bar-wrapper peer-empty:hidden mt-1 flex min-h-6 items-center justify-end gap-1">
          <UserActionBar />
        </div>
      </div>
    </MessagePrimitive.Root>
  )
}

const UserActionBar: FC = () => {
  const canEdit = useAuiState(s =>
    isLatestMessageOfRole(s.thread.messages, s.message.index, 'user'),
  )

  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="always"
      className="aui-user-action-bar-root flex items-center gap-1"
    >
      <MessageTimestamp />
      {canEdit ? (
        <ActionBarPrimitive.Edit
          render={
            <TooltipIconButton
              tooltip="编辑"
              className="aui-user-action-edit"
            />
          }
        >
          <PencilIcon />
        </ActionBarPrimitive.Edit>
      ) : null}
      <ActionBarPrimitive.Copy render={<TooltipIconButton tooltip="复制" />}>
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

const EditComposer: FC = () => {
  const messageId = useAuiState(s => s.message.id)
  const canSend = useAuiState(s => s.composer.canSend)
  const { setReplaceFromMessageId, clearReplaceFromMessageId } =
    useChatActions()

  return (
    <MessagePrimitive.Root
      data-slot="aui_edit-composer-wrapper"
      className="flex flex-col px-2"
    >
      <ComposerPrimitive.Root
        className="aui-edit-composer-root border-foreground/10 focus-within:border-foreground/25 ms-auto flex w-full max-w-[85%] cursor-text flex-col rounded-(--composer-radius) border bg-(--composer-bg) transition-[border-color]"
        onSubmit={() => {
          if (canSend) setReplaceFromMessageId(messageId)
        }}
      >
        <ComposerPrimitive.Input
          className="aui-edit-composer-input text-foreground min-h-14 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-body outline-none"
          autoFocus
        />
        <div className="aui-edit-composer-footer mx-2.5 mb-2.5 flex items-center gap-1.5 self-end">
          <ComposerPrimitive.Cancel
            render={
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-3"
                onClick={clearReplaceFromMessageId}
              />
            }
          >
            取消
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send
            render={
              <Button
                size="sm"
                className="h-8 px-3"
                onClick={() => {
                  if (canSend) setReplaceFromMessageId(messageId)
                }}
              />
            }
          >
            更新
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  )
}
