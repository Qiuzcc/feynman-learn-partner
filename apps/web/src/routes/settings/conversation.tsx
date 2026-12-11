import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/settings/conversation')({
  component: ConversationRouteComponent,
})

function ConversationRouteComponent() {
  return <h1 className="text-lg font-medium">会话配置</h1>
}
