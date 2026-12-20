import { createFileRoute } from '@tanstack/react-router'
import { SpeechSettings } from '@/features/settings/speech-settings'

export const Route = createFileRoute('/settings/speech')({
  component: SpeechSettings,
})
