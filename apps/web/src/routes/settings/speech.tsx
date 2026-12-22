import { createFileRoute } from '@tanstack/react-router'
import { settingsPages } from '@/app/page-loaders'

export const Route = createFileRoute('/settings/speech')({
  component: settingsPages['/settings/speech'].View,
})
