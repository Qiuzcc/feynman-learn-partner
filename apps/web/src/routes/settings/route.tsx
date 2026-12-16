import { useEffect } from 'react'
import { createFileRoute, useLocation } from '@tanstack/react-router'
import { useSession } from '@/features/auth/session-provider'
import { SettingsRouteLayout } from '@/features/settings/settings-layout'
import { rememberSettingsRoute } from '@/features/settings/settings-route-storage'

export const Route = createFileRoute('/settings')({
  component: function Settings() {
    const { state } = useSession()
    const { pathname } = useLocation()
    useEffect(() => {
      if (state.kind === 'ready') rememberSettingsRoute(state.scope, pathname)
    }, [state, pathname])
    return <SettingsRouteLayout />
  },
})
