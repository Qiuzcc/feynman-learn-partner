import type { ComponentProps, ReactNode } from 'react'

export function WelcomeSuggestions({
  hidden,
  children,
}: {
  hidden: boolean
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label="推荐问题"
      aria-hidden={hidden}
      inert={hidden}
      className={`aui-thread-welcome-suggestions flex w-full flex-col${hidden ? ' invisible pointer-events-none' : ''}`}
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
      className="aui-thread-welcome-suggestion aui-thread-welcome-suggestion-display fade-in slide-in-from-bottom-2 animate-in fill-mode-both duration-200 group hover:bg-foreground/[0.03] focus-visible:ring-ring/50 flex w-full items-baseline gap-2.5 rounded-md px-2 py-2 text-start text-body transition-colors outline-none focus-visible:ring-1 motion-reduce:transition-none"
    >
      <span
        aria-hidden
        className="text-muted-foreground/60 group-hover:text-foreground font-mono text-caption transition-colors motion-reduce:transition-none"
      >
        {'>'}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className="aui-thread-welcome-suggestion-text-1 text-foreground">
          {children}
        </span>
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
