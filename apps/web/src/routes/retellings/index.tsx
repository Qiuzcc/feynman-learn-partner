import { createFileRoute } from '@tanstack/react-router'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { OverviewPage } from '@/features/retelling/overview-page'

export const Route = createFileRoute('/retellings/')({
  component: RetellingsRoute,
})

function RetellingsRoute() {
  const navigate = Route.useNavigate()
  const { sidebarCollapsed, onToggleSidebar } = useWorkspaceLayout()
  return (
    <div className="flex h-full min-w-0 flex-col">
      <PageHeader
        title="费曼复述"
        subtitle=""
        reserveTrafficLights={useDesktopTrafficLightInset(sidebarCollapsed)}
        leading={
          <PanelToggle
            side="left"
            collapsed={sidebarCollapsed}
            onToggle={onToggleSidebar}
          />
        }
      />
      <OverviewPage
        onOpen={sessionId =>
          void navigate({ to: '/retellings/$sessionId', params: { sessionId } })
        }
      />
    </div>
  )
}
