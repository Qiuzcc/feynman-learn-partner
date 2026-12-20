import { createFileRoute, useBlocker } from '@tanstack/react-router'
import { RoomPage } from '@/features/retelling/room-page'
import { useRetelling } from '@/features/retelling/use-retelling'

export const Route = createFileRoute('/retellings/$sessionId')({
  component: SessionRoute,
})

function SessionRoute() {
  const { sessionId } = Route.useParams()
  const navigate = Route.useNavigate()
  const room = useRetelling(sessionId)
  const busy =
    room.phase === 'recording' ||
    room.phase === 'connecting' ||
    room.phase === 'draining' ||
    room.saving
  useBlocker({
    disabled: !busy || !room.session,
    shouldBlockFn: async () => {
      try {
        await room.drain()
        return false
      } catch {
        return true
      }
    },
  })
  return (
    <RoomPage
      key={sessionId}
      room={room}
      onBack={() => void navigate({ to: '/retellings' })}
    />
  )
}
