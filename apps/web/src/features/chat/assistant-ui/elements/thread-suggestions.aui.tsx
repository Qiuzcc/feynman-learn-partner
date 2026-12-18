import {
  SuggestionButton,
  WelcomeSuggestions,
} from '@/components/chat/welcome-suggestions'
import {
  SuggestionPrimitive,
  ThreadPrimitive,
  useAuiState,
} from '@assistant-ui/react'
import type { FC } from 'react'

export const ThreadSuggestions: FC<{ canSend: boolean }> = ({ canSend }) => {
  const isComposerEmpty = useAuiState(s => s.composer.isEmpty)

  return (
    <WelcomeSuggestions hidden={!isComposerEmpty}>
      <ThreadPrimitive.Suggestions>
        {() => (
          <SuggestionPrimitive.Trigger
            send
            render={<SuggestionButton disabled={!canSend} />}
          >
            <SuggestionPrimitive.Title className="aui-thread-welcome-suggestion-text-1 text-foreground" />{' '}
            <SuggestionPrimitive.Description className="aui-thread-welcome-suggestion-text-2 text-muted-foreground empty:hidden" />
          </SuggestionPrimitive.Trigger>
        )}
      </ThreadPrimitive.Suggestions>
    </WelcomeSuggestions>
  )
}
