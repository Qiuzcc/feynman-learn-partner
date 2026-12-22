import { createFileRoute, Navigate } from '@tanstack/react-router'
import { useSession } from '@/features/auth/session-provider'
import { getCachedSettingsRoute } from '@/features/settings/settings-route-storage'

export const Route = createFileRoute('/settings/')({
  component: function SettingsIndex() {
    const { state } = useSession()
    if (state.kind === 'checking') return null
    const to =
      state.kind === 'ready' && state.scope.kind === 'member'
        ? (getCachedSettingsRoute(state.scope) ?? '/settings/ai-services')
        : '/settings/appearance'
    return <Navigate to={to} replace />
  },
})
