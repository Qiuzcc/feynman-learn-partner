import { createFileRoute } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/workspace/page-header'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { loadSession, useRetellingQuery } from '@/features/retelling/api'

export const Route = createFileRoute('/retellings/$sessionId')({
  component: SessionRoute,
})

function SessionRoute() {
  const { sessionId } = Route.useParams()
  const navigate = Route.useNavigate()
  const { sidebarCollapsed } = useWorkspaceLayout()
  const { data, failed, retry } = useRetellingQuery(loadSession, sessionId)
  return (
    <div className="flex h-full min-w-0 flex-col">
      <PageHeader
        title={data?.title ?? '费曼复述'}
        subtitle=""
        reserveTrafficLights={useDesktopTrafficLightInset(sidebarCollapsed)}
        leading={
          <Button
            className="[-webkit-app-region:no-drag]"
            variant="ghost"
            onClick={() => navigate({ to: '/retellings' })}
          >
            返回概览
          </Button>
        }
      />
      <div className="min-h-0 overflow-auto p-6">
        {failed ? (
          <p role="alert">
            无法加载复述。
            <Button variant="link" onClick={retry}>
              重试
            </Button>
          </p>
        ) : !data ? (
          <p role="status">加载中…</p>
        ) : (
          data.segments.map(segment => (
            <p
              key={segment.id}
              className="mb-4 whitespace-pre-wrap wrap-anywhere"
            >
              {segment.text}
            </p>
          ))
        )}
      </div>
    </div>
  )
}
