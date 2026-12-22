import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { createFileRoute } from '@tanstack/react-router'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { overviewPage } from '@/app/page-loaders'

export const Route = createFileRoute('/retellings/')({
  component: RetellingsRoute,
})

function RetellingsRoute() {
  const scope = useWorkspaceScope()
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
      <overviewPage.View
        onImportSample={
          scope.kind === 'anonymous'
            ? () =>
                void navigate({
                  to: '/knowledge',
                  search: { fromRetelling: true },
                })
            : undefined
        }
        onOpen={sessionId =>
          void navigate({ to: '/retellings/$sessionId', params: { sessionId } })
        }
      />
    </div>
  )
}
