import { createFileRoute } from '@tanstack/react-router'
import { settingsPages } from '@/app/page-loaders'

export const Route = createFileRoute('/settings/ai-services')({
  component: settingsPages['/settings/ai-services'].View,
})
