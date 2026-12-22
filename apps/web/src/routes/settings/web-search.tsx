import { createFileRoute } from '@tanstack/react-router'
import { settingsPages } from '@/app/page-loaders'

export const Route = createFileRoute('/settings/web-search')({
  component: settingsPages['/settings/web-search'].View,
})
