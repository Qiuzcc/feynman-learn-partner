import { ArrowUpIcon, ChevronDown, Loader2, PlusIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import TextareaAutosize from 'react-textarea-autosize'
import { cn } from '@/lib/utils'
import { TooltipIconButton } from './tooltip-icon-button'

export function ComposerForm(props: ComponentProps<'form'>) {
  return (
    <form
      {...props}
      className="aui-composer-root relative flex w-full flex-col"
    />
  )
}

type PureComposerProps = ComponentProps<'div'> & {
  attachments?: ReactNode
  input: ReactNode
  startActions: ReactNode
  endActions: ReactNode
}

export function PureComposer({
  attachments,
  input,
  startActions,
  endActions,
  ...props
}: PureComposerProps) {
  return (
    <div
      {...props}
      data-slot="aui_composer-shell"
      className={cn(
        'border-foreground/10 hover:border-foreground/20 hover:shadow-sm focus-within:border-foreground/25 data-[dragging=true]:border-ring flex w-full cursor-text flex-col gap-2 rounded-(--composer-radius) border bg-(--composer-bg) p-(--composer-padding) transition-[border-color,box-shadow] data-[dragging=true]:border-dashed data-[dragging=true]:bg-[color-mix(in_oklab,var(--color-accent)_50%,var(--color-background))]',
        'in-data-[welcome=true]:[--composer-bg:var(--card)] in-data-[welcome=true]:[--composer-radius:18px] in-data-[welcome=true]:[--composer-padding:12px] in-data-[welcome=true]:border-foreground/15 in-data-[welcome=true]:shadow-[0_2px_5px_rgb(36_57_95/0.04),0_6px_24px_rgb(36_57_95/0.035)]',
        'in-data-[welcome=true]:hover:border-foreground/25 in-data-[welcome=true]:focus-within:border-primary/60 in-data-[welcome=true]:focus-within:ring-3 in-data-[welcome=true]:focus-within:ring-primary/10',
      )}
    >
      {attachments}
      {input}
      <div className="aui-composer-action-wrapper relative flex items-center justify-between">
        <div className="aui-composer-action-start flex min-w-0 items-center gap-1.5">
          {startActions}
        </div>
        <div className="flex items-center gap-1.5">{endActions}</div>
      </div>
    </div>
  )
}

export function ComposerInput(props: ComponentProps<typeof TextareaAutosize>) {
  return (
    <TextareaAutosize
      rows={1}
      aria-label="消息输入框"
      enterKeyHint="send"
      placeholder="问点什么…"
      {...props}
      className="aui-composer-input caret-primary placeholder:text-muted-foreground/60 max-h-48 min-h-10 w-full resize-none bg-transparent px-2.5 py-1 text-body leading-6 outline-none in-data-[welcome=true]:min-h-12 in-data-[welcome=true]:px-2 in-data-[welcome=true]:placeholder:text-muted-foreground/75"
    />
  )
}

type ButtonProps = ComponentProps<'button'>

export function AttachmentButton(props: ButtonProps) {
  return (
    <TooltipIconButton
      type="button"
      tooltip="添加附件"
      aria-label="添加附件"
      {...props}
      className="aui-composer-add-attachment text-muted-foreground hover:text-foreground hover:bg-muted-foreground/15 dark:border-muted-foreground/15 dark:hover:bg-muted-foreground/30 size-7 rounded-full active:scale-[0.96] motion-reduce:transition-none"
    >
      <PlusIcon className="aui-attachment-add-icon size-4" />
    </TooltipIconButton>
  )
}

export function SendButton(props: ButtonProps) {
  return (
    <TooltipIconButton
      type="button"
      tooltip="发送消息"
      aria-label="发送消息"
      variant="default"
      {...props}
      className="aui-composer-send hover:bg-primary-hover size-7 rounded-full"
    >
      <ArrowUpIcon className="aui-composer-send-icon size-4" />
    </TooltipIconButton>
  )
}

export function ModelTrigger({
  children = '选择模型',
  loading,
  ...props
}: ButtonProps & { loading?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className="text-muted-foreground hover:bg-muted hover:text-foreground data-[popup-open]:bg-primary-soft data-[popup-open]:text-primary inline-flex h-7 max-w-56 items-center gap-1 rounded-lg px-2 text-meta min-w-0"
    >
      <span className="truncate">{children}</span>
      {loading ? (
        <Loader2 className="size-3 animate-spin" aria-hidden />
      ) : (
        <ChevronDown className="size-3 opacity-70" aria-hidden />
      )}
    </button>
  )
}
