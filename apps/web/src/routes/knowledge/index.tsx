import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { knowledgePage } from '@/app/page-loaders'

export const Route = createFileRoute('/knowledge/')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { fromRetelling?: boolean } =>
    search.fromRetelling === true ? { fromRetelling: true } : {},
  component: KnowledgeRouteComponent,
})

function KnowledgeRouteComponent() {
  const { fromRetelling } = Route.useSearch()
  const navigate = Route.useNavigate()
  const layout = useWorkspaceLayout()
  return (
    <knowledgePage.View
      fromRetelling={fromRetelling}
      onReturn={
        fromRetelling
          ? () => void navigate({ to: '/retellings', replace: true })
          : undefined
      }
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
