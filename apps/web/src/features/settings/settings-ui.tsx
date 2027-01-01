import { Spinner } from '@/components/ui/feedback'
import { usePageReady } from '@/components/workspace/page-ready'
import { Link } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import { ChevronDown, CircleAlert, CircleCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

export const settingsCardPadding = 'p-4 @min-[620px]:p-6'
export const settingsControlClass =
  'h-9 w-full min-w-0 rounded-md border bg-background px-3 text-body focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'
export const settingsSelectClass = cn(
  settingsControlClass,
  'appearance-none truncate pr-9 enabled:hover:border-primary disabled:bg-muted/40',
)

export function ModelSetupHint({ className }: { className?: string }) {
  return (
    <p className={cn('text-meta text-muted-foreground', className)}>
      暂无已连接的模型，请先在「
      <Link className="text-primary underline" to="/settings/ai-services">
        AI 服务
      </Link>
      」中接入模型。
    </p>
  )
}

export function SettingsSelect({
  className,
  ...props
}: ComponentProps<'select'>) {
  return (
    <span className="relative block min-w-0">
      <select className={cn(settingsSelectClass, className)} {...props} />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  )
}

export function SettingsPage({
  ready = true,
  title,
  secondary,
  description,
  action,
  children,
}: {
  ready?: boolean
  title: string
  secondary?: boolean
  description: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const Heading = secondary ? 'h2' : 'h1'
  usePageReady(ready)
  return (
    <section className="@container mx-auto max-w-[880px] wrap-anywhere">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-[min(100%,17rem)]">
          <Heading className="text-title font-medium">{title}</Heading>
          <p className="mt-1 text-meta text-muted-foreground">{description}</p>
        </div>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-4">{children}</div>
    </section>
  )
}

export function SettingsCard({
  title,
  aside,
  children,
}: {
  title?: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div
      className={cn('min-w-0 rounded-xl border bg-card', settingsCardPadding)}
    >
      {title && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2.5 text-body font-semibold">
            {title}
          </h2>
          {aside}
        </div>
      )}
      {children}
    </div>
  )
}

export function SettingsActions({
  feedback,
  secondary,
  primary,
}: {
  feedback?: ReactNode
  secondary?: ReactNode
  primary: ReactNode
}) {
  return (
    <footer className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t pt-4">
      {feedback && (
        <div className="mr-auto min-w-0 basis-full text-meta text-muted-foreground empty:hidden @min-[430px]:basis-auto">
          {feedback}
        </div>
      )}
      <div className="ml-auto flex max-w-full flex-wrap justify-end gap-2">
        {secondary}
        {primary}
      </div>
    </footer>
  )
}

export function SettingsFeedback({
  error,
  success,
  hint,
  id,
}: {
  error?: string | null
  success?: string | null
  hint?: string
  id?: string
}) {
  const text = error || success || hint
  if (!text) return null
  const Icon = error ? CircleAlert : success ? CircleCheck : null
  return (
    <p
      id={id}
      role={error ? 'alert' : 'status'}
      className={cn(
        'flex items-center gap-1.5',
        error ? 'text-destructive' : success && 'text-primary',
      )}
    >
      {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
      {text}
    </p>
  )
}

export function SettingsFormActions({
  feedback,
  dirty,
  saving,
  disabled,
  onCancel,
  onReload,
}: {
  feedback: ReactNode
  dirty: boolean
  saving: boolean
  disabled: boolean
  onCancel: () => void
  onReload?: () => void
}) {
  return (
    <SettingsActions
      feedback={!saving && feedback}
      secondary={
        (onReload || dirty) && (
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={saving}
            onClick={onReload ?? onCancel}
          >
            {onReload ? '重新加载' : '取消更改'}
          </Button>
        )
      }
      primary={
        <Button
          type="submit"
          size="lg"
          disabled={disabled || saving || !!onReload}
        >
          {saving ? (
            <>
              <Spinner />
              保存中…
            </>
          ) : (
            '保存设置'
          )}
        </Button>
      }
    />
  )
}

export function SettingsField({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5">
      <label className="text-body font-medium" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && (
        <p id={id + '-hint'} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  )
}

export function SettingsStatus({
  tone,
  children,
}: {
  tone: 'positive' | 'neutral' | 'negative'
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-meta',
        tone === 'positive' &&
          'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
        tone === 'neutral' && 'bg-muted text-muted-foreground',
        tone === 'negative' && 'bg-destructive/10 text-destructive',
      )}
    >
      {tone !== 'neutral' && (
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
      )}
      {children}
    </span>
  )
}

export function ConnectionStatus({
  status,
}: {
  status: 'connected' | 'untested' | 'error'
}) {
  if (status === 'connected')
    return <SettingsStatus tone="positive">连接正常</SettingsStatus>
  if (status === 'error')
    return <SettingsStatus tone="negative">连接失败</SettingsStatus>
  return <SettingsStatus tone="neutral">未测试</SettingsStatus>
}

export function RefreshWarning({ retry }: { retry?: () => void }) {
  if (!retry) return null
  return (
    <div
      role="status"
      className="flex items-center gap-3 text-meta text-muted-foreground"
    >
      设置刷新失败，当前显示上次加载的内容。
      <Button variant="outline" onClick={retry} type="button">
        重试
      </Button>
    </div>
  )
}
