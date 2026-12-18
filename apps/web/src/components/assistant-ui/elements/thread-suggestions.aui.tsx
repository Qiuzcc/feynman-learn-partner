import { SuggestionButton, WelcomeSuggestions } from './welcome-suggestions'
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
        {() => <ThreadSuggestion canSend={canSend} />}
      </ThreadPrimitive.Suggestions>
    </WelcomeSuggestions>
  )
}

function ThreadSuggestion({ canSend }: { canSend: boolean }) {
  const title = useAuiState(s => s.suggestion.title)
  const description = useAuiState(s => s.suggestion.label)
  return (
    <SuggestionPrimitive.Trigger
      send
      disabled={!canSend}
      render={<SuggestionButton description={description} />}
    >
      {title}
    </SuggestionPrimitive.Trigger>
  )
}
