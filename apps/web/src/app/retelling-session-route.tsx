import { useEffect, useContext } from 'react'
import { AuthContext } from '@/features/auth/auth-context'
import { usePageReady } from '@/components/workspace/page-ready'
import { useBlocker } from '@tanstack/react-router'
import { RoomPage } from '@/features/retelling/room-page'
import { useRetelling } from '@/features/retelling/use-retelling'

export function RetellingSessionRoute({
  sessionId,
  onBack,
}: {
  sessionId: string
  onBack: () => void
}) {
  const room = useRetelling(sessionId)
  usePageReady(room.session?.id === sessionId)
  const busy =
    room.phase === 'recording' ||
    room.phase === 'connecting' ||
    room.phase === 'draining' ||
    room.saving
  const drain = useContext(AuthContext)?.drain
  useEffect(() => {
    if (!drain || !busy) return
    drain.current = async () => {
      await room.drain()
    }
    return () => {
      drain.current = null
    }
  }, [busy, drain, room])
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
  return <RoomPage key={sessionId} room={room} onBack={onBack} />
}
