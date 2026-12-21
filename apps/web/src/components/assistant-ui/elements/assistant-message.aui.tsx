import { Image as MessageImage } from './image'
import { MarkdownText } from './markdown-text'
import {
  Reasoning,
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from './reasoning.aui'
import { ToolFallback } from './tool-fallback.aui'
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from './tool-group.aui'
import { TooltipIconButton } from './tooltip-icon-button'

import { ThreadActionsContext } from './thread-actions-context'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  ActionBarMorePrimitive,
  ActionBarPrimitive,
  AuiIf,
  ErrorPrimitive,
  groupPartByType,
  MessagePrimitive,
  useAuiState,
} from '@assistant-ui/react'
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  GitForkIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  Loader2Icon,
  PlayIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from 'lucide-react'
import { useContext, useState, type FC, type PropsWithChildren } from 'react'

import {
  ThreadComponentsContext,
  type ThreadGroupPart,
} from './thread-components-context'

import { MessageTimestamp } from './message-timestamp.aui'
import { MessageFile } from './message-file.aui'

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

const reasoningDuration = (timing: ThreadGroupPart['timing']) =>
  timing?.completedAt === undefined
    ? undefined
    : Math.round((timing.completedAt - timing.startedAt) / 1000)

const messageGroupBy = groupPartByType({
  reasoning: ['group-chainOfThought', 'group-reasoning'],
  'tool-call': ['group-chainOfThought', 'group-tool'],
  'standalone-tool-call': [],
})

const processGroupBy = groupPartByType({
  reasoning: ['group-chainOfThought', 'group-reasoning'],
  'tool-call': ['group-chainOfThought'],
  'standalone-tool-call': [],
})

type ThreadGroupKey =
  'group-chainOfThought' | 'group-reasoning' | 'group-tool' | 'group-task'

const TASK_GROUP_PATH: readonly ThreadGroupKey[] = [
  'group-chainOfThought',
  'group-task',
]

const withTasks =
  (base: typeof messageGroupBy) =>
  (
    part: Parameters<typeof messageGroupBy>[0],
    context?: Parameters<typeof messageGroupBy>[1],
  ): readonly ThreadGroupKey[] => {
    const path = base(part, context)
    return part.type === 'tool-call' &&
      part.messages !== undefined &&
      path.length > 0 &&
      !context?.toolUIs?.[part.toolName]?.length
      ? TASK_GROUP_PATH
      : path
  }

const taskAwareGroupBy = withTasks(messageGroupBy)
const processWithTasks = withTasks(processGroupBy)

function ProcessText({ group }: { group: ThreadGroupPart }) {
  return useAuiState(s =>
    group.indices
      .map(i => {
        const p = s.message.parts[i]
        return p?.type === 'reasoning' ? p.text : ''
      })
      .join(''),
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

export const AssistantMessage: FC = () => {
  const {
    Indicator,
    ToolFallback: ToolFallbackComponent = ToolFallback,
    ProcessGroup,
    ToolGroup,
    ReasoningGroup,
    TaskGroup: TaskGroupComponent,
  } = useContext(ThreadComponentsContext)
  const messageId = useAuiState(s => s.message.id)
  const groupBy =
    ProcessGroup && !ToolGroup
      ? TaskGroupComponent
        ? processWithTasks
        : processGroupBy
      : TaskGroupComponent
        ? taskAwareGroupBy
        : messageGroupBy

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
        <MessagePrimitive.GroupedParts
          groupBy={groupBy}
          indicator={ProcessGroup ? 'empty' : 'no-text'}
        >
          {({ part, children }) => {
            switch (part.type) {
              case 'group-chainOfThought':
                if (ProcessGroup)
                  return (
                    <ProcessGroup
                      key={messageId + '-' + part.indices[0]}
                      group={part}
                    >
                      {children}
                    </ProcessGroup>
                  )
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
                if (ProcessGroup) return <ProcessText group={part} />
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
  const { onFork } = useContext(ThreadActionsContext)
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
      {onFork ? (
        <TooltipIconButton
          tooltip="Fork"
          disabled={forking || isRunning}
          onClick={async () => {
            setForking(true)
            try {
              await onFork(messageId)
            } finally {
              setForking(false)
            }
          }}
        >
          {forking ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <GitForkIcon className="size-3.5" />
          )}
        </TooltipIconButton>
      ) : null}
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
