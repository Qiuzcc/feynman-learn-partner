import { cn } from '@/lib/utils'
import {
  SuggestionPrimitive,
  ThreadPrimitive,
  useAuiState,
} from '@assistant-ui/react'

import { type FC } from 'react'

export const ThreadSuggestions: FC<{ canSend: boolean }> = ({ canSend }) => {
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
