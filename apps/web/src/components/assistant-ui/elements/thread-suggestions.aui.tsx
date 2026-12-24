import { SuggestionButton, WelcomeSuggestions } from './welcome-suggestions'
import {
  SuggestionPrimitive,
  ThreadPrimitive,
  useAuiState,
} from '@assistant-ui/react'
type SuggestionProps = {
  canEditInput: boolean
  onFill: () => void
}

export function ThreadSuggestions(props: SuggestionProps) {
  const hasText = useAuiState(s => !!s.composer.text.trim())
  const hasAttachments = useAuiState(s => s.composer.attachments.length > 0)

  return (
    <WelcomeSuggestions hasText={hasText} hasAttachments={hasAttachments}>
      <ThreadPrimitive.Suggestions>
        {() => <ThreadSuggestion {...props} />}
      </ThreadPrimitive.Suggestions>
    </WelcomeSuggestions>
  )
}

function ThreadSuggestion({ canEditInput, onFill }: SuggestionProps) {
  const title = useAuiState(s => s.suggestion.title)
  const description = useAuiState(s => s.suggestion.label)
  return (
    <SuggestionPrimitive.Trigger
      send={false}
      onClick={onFill}
      disabled={!canEditInput}
      render={<SuggestionButton description={description} />}
    >
      {title}
    </SuggestionPrimitive.Trigger>
  )
}
