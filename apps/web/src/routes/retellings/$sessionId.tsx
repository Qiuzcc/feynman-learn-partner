import { createFileRoute } from '@tanstack/react-router'
import { retellingSession } from '@/app/page-loaders'
export const Route = createFileRoute('/retellings/$sessionId')({
  component: SessionRoute,
})

function SessionRoute() {
  const { sessionId } = Route.useParams()
  const navigate = Route.useNavigate()
  return (
    <retellingSession.View
      sessionId={sessionId}
      onBack={() => void navigate({ to: '/retellings' })}
    />
  )
}
