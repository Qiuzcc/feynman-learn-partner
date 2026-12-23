import { useAuth } from '@/features/auth/auth-context'
import { createFileRoute, Navigate, useMatches } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useSession } from '@/features/auth/session-provider'
import { settingsLayout } from '@/app/page-loaders'
import { rememberSettingsRoute } from '@/features/settings/settings-route-storage'

export const Route = createFileRoute('/settings')({
  component: function Settings() {
    const { state } = useSession()
    // 离开设置时 location 会先变为目标地址，只检查已匹配的设置子路由。
    const routeId = useMatches({ select: matches => matches.at(-1)?.routeId })
    const { openAuth } = useAuth()
    const blocked =
      state.kind === 'ready' &&
      state.scope.kind === 'anonymous' &&
      routeId?.startsWith('/settings/') &&
      routeId !== '/settings/' &&
      routeId !== '/settings/appearance'
    useEffect(() => {
      if (blocked) openAuth('login')
    }, [blocked, openAuth])
    useEffect(() => {
      if (state.kind === 'ready' && routeId)
        rememberSettingsRoute(state.scope, routeId)
    }, [state, routeId])
    if (blocked) return <Navigate to="/settings/appearance" replace />
    return <settingsLayout.View />
  },
})
