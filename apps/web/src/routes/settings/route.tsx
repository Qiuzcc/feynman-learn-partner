import { useAuth } from '@/features/auth/auth-context'
import { Navigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { createFileRoute, useLocation } from '@tanstack/react-router'
import { useSession } from '@/features/auth/session-provider'
import { settingsLayout } from '@/app/page-loaders'
import { rememberSettingsRoute } from '@/features/settings/settings-route-storage'

export const Route = createFileRoute('/settings')({
  component: function Settings() {
    const { state } = useSession()
    const { pathname } = useLocation()
    const { openAuth } = useAuth()
    const blocked =
      state.kind === 'ready' &&
      state.scope.kind === 'anonymous' &&
      !['/settings', '/settings/', '/settings/appearance'].includes(pathname)
    useEffect(() => {
      if (blocked) openAuth('login')
    }, [blocked, openAuth])
    useEffect(() => {
      if (state.kind === 'ready') rememberSettingsRoute(state.scope, pathname)
    }, [state, pathname])
    if (blocked) return <Navigate to="/settings/appearance" replace />
    return <settingsLayout.View />
  },
})
