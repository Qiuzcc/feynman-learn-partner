import { SuggestionButton, WelcomeSuggestions } from './welcome-suggestions'
import {
  SuggestionPrimitive,
  ThreadPrimitive,
  useAuiState,
} from '@assistant-ui/react'
import type { FC } from 'react'

export const ThreadSuggestions: FC<{ canSend: boolean }> = ({ canSend }) => {
  const hasText = useAuiState(s => !!s.composer.text.trim())
  const hasAttachments = useAuiState(s => s.composer.attachments.length > 0)

  return (
    <WelcomeSuggestions hasText={hasText} hasAttachments={hasAttachments}>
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
