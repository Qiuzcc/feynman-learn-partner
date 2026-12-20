import { ArrowUpRight } from 'lucide-react'
import { useContext, type ComponentProps, type ReactNode } from 'react'
import { HasTextBeforeComposition } from './thread-layout'

export function WelcomeSuggestions({
  hasText,
  hasAttachments = false,
  children,
}: {
  hasText: boolean
  hasAttachments?: boolean
  children: ReactNode
}) {
  const hadText = useContext(HasTextBeforeComposition)
  const hidden = hasAttachments || (hadText ?? hasText)
  return (
    <div
      role="group"
      aria-label="推荐问题"
      aria-hidden={hidden}
      inert={hidden}
      className={`aui-thread-welcome-suggestions flex w-full flex-col gap-0.5${hidden ? ' invisible pointer-events-none' : ''}`}
    >
      {children}
    </div>
  )
}

export function SuggestionButton({
  children,
  description,
  ...props
}: ComponentProps<'button'> & { description?: ReactNode }) {
  return (
    <button
      type="button"
      {...props}
      className="aui-thread-welcome-suggestion aui-thread-welcome-suggestion-display fade-in slide-in-from-bottom-2 animate-in fill-mode-both duration-200 group flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-start text-meta text-foreground/75 transition-colors outline-none hover:bg-primary-soft/45 hover:text-primary focus-visible:bg-primary-soft/45 focus-visible:text-primary focus-visible:ring-1 focus-visible:ring-ring/50 motion-reduce:transition-none"
    >
      <ArrowUpRight
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-muted-foreground/75 group-hover:text-primary group-focus-visible:text-primary"
      />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span className="aui-thread-welcome-suggestion-text-1">{children}</span>
        {description ? (
          <span className="aui-thread-welcome-suggestion-text-2 text-muted-foreground">
            {' '}
            {description}
          </span>
        ) : null}
      </span>
    </button>
  )
}
