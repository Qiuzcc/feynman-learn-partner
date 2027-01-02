import {
  CircleAlert,
  LoaderCircle,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { Button } from './button'
import { cn } from '@/lib/utils'

export function Spinner() {
  return (
    <LoaderCircle
      aria-hidden
      className="size-4 shrink-0 motion-safe:animate-spin"
    />
  )
}

export function LoadingState({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="m-auto flex items-center justify-center gap-2 p-5 text-meta text-muted-foreground"
    >
      <Spinner />
      {children}
    </div>
  )
}

export function LoadError({
  title,
  detail,
  retry,
  action = '重试',
  compact = false,
  icon: Icon = CircleAlert,
  children,
}: {
  title: string
  detail?: ReactNode
  retry?: () => void
  action?: string
  compact?: boolean
  icon?: LucideIcon
  children?: ReactNode
}) {
  return (
    <div
      role="alert"
      className={cn(
        'm-auto flex w-full max-w-md flex-col items-center text-center wrap-anywhere',
        compact ? 'gap-2 px-2 py-5' : 'gap-3 p-6',
      )}
    >
      <span
        className={cn(
          'grid place-items-center rounded-2xl bg-primary-soft text-primary',
          compact ? 'size-9 rounded-xl' : 'size-12',
        )}
      >
        <Icon aria-hidden className={compact ? 'size-5' : 'size-6'} />
      </span>
      <div className="max-w-full">
        <p
          className={cn(
            'font-semibold text-foreground',
            compact ? 'text-body' : 'text-title',
          )}
        >
          {title}
        </p>
        {detail && (
          <div className="mt-1 text-meta leading-relaxed text-muted-foreground">
            {detail}
          </div>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {retry && (
          <Button
            type="button"
            variant={compact ? 'outline' : 'default'}
            onClick={retry}
          >
            <RefreshCw aria-hidden />
            {action}
          </Button>
        )}
        {children}
      </div>
    </div>
  )
}

const loadingDelay = 200
const LoadingDeadline = createContext<number | null>(null)

// 同一页面连续等待模块、数据和编辑器时，只延迟一次。
export function LoadingSequence({ children }: { children: ReactNode }) {
  const [deadline] = useState(() => Date.now() + loadingDelay)
  return <LoadingDeadline value={deadline}>{children}</LoadingDeadline>
}

export function DelayedLoading({ children }: { children: ReactNode }) {
  const deadline = useContext(LoadingDeadline)
  const [visible, setVisible] = useState(
    () => deadline !== null && Date.now() >= deadline,
  )
  useEffect(() => {
    if (visible) return
    const timer = window.setTimeout(
      () => setVisible(true),
      deadline === null ? loadingDelay : Math.max(0, deadline - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [deadline, visible])
  return visible ? children : null
}

export function LoadingSpinner({ label }: { label: string }) {
  return (
    <DelayedLoading>
      <div
        role="status"
        data-slot="loading-spinner"
        className="m-auto flex items-center justify-center py-8 text-muted-foreground [&_svg]:size-5"
      >
        <Spinner />
        <span className="sr-only">{label}</span>
      </div>
    </DelayedLoading>
  )
}
