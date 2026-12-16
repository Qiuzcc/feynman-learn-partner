import { createFileRoute } from '@tanstack/react-router'
import { AccountSettings } from '@/features/settings/account-settings'

export const Route = createFileRoute('/settings/account')({
  component: AccountSettings,
})
