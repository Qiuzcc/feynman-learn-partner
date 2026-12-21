import { useAuiState, useScrollLock } from '@assistant-ui/react'
import {
  ChevronRight,
  Globe,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react'
import { useRef, useState, type PropsWithChildren, type ReactNode } from 'react'
import {
  CollapsibleRoot,
  CollapsibleTrigger,
  CollapsibleContent,
} from './collapsible-root'
import type { ThreadGroupPart } from './thread-components-context'

export function ProcessStep({
  icon: Icon,
  children,
}: PropsWithChildren<{ icon: LucideIcon }>) {
  return (
    <div className="relative min-w-0 pb-4 ps-6 text-muted-foreground/95 last:pb-0">
      <Icon
        aria-hidden
        className="absolute -start-2 top-1 size-4 bg-background text-muted-foreground ring-4 ring-background"
      />
      {children}
    </div>
  )
}

export function ChainOfThoughtGroup({
  group,
  summary,
  requiresAction = group.counts.requiresAction > 0,
  children,
}: PropsWithChildren<{
  group: ThreadGroupPart
  summary: ReactNode
  requiresAction?: boolean
}>) {
  const pending = useAuiState(
    s =>
      s.message.status?.type === 'running' &&
      group.indices.at(-1) === s.message.parts.length - 1,
  )
  const [choice, setChoice] = useState<boolean>()
  const open = requiresAction || (choice ?? pending)
  const ref = useRef<HTMLDivElement>(null)
  const lock = useScrollLock(ref, 200)
  return (
    <CollapsibleRoot
      ref={ref}
      data-slot="aui_chain-of-thought"
      className="my-2 min-w-0 text-meta text-muted-foreground"
      open={open}
      onOpenChange={next => {
        if (!requiresAction) {
          lock()
          setChoice(next)
        }
      }}
    >
      <CollapsibleTrigger
        aria-disabled={requiresAction || undefined}
        className="group/process -ms-2 flex max-w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-muted hover:text-foreground focus-visible:ring-2"
      >
        {pending ? (
          <LoaderCircle
            aria-hidden
            className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
          />
        ) : (
          <Globe aria-hidden className="size-4 shrink-0 text-primary" />
        )}
        {summary}
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 transition-transform group-aria-expanded/process:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
        <div className="ms-2 my-3 border-s leading-relaxed">{children}</div>
      </CollapsibleContent>
    </CollapsibleRoot>
  )
}
