import { createFileRoute } from '@tanstack/react-router'

import { ConversationSettings } from '@/features/settings/conversation-settings'

export const Route = createFileRoute('/settings/conversation')({
  component: ConversationRouteComponent,
})

function ConversationRouteComponent() {
  return <ConversationSettings />
}
