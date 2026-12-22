import { createFileRoute } from '@tanstack/react-router'
import { settingsPages } from '@/app/page-loaders'

export const Route = createFileRoute('/settings/appearance')({
  component: settingsPages['/settings/appearance'].View,
})
