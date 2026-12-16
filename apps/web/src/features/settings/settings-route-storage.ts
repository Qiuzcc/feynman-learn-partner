export const SETTINGS_ROUTE_STORAGE_KEY = 'mastra-demo.settings-route'

const VALID_SETTINGS_ROUTES = [
  '/settings/account',
  '/settings/models',
  '/settings/web-search',
  '/settings/conversation',
  '/settings/appearance',
] as const

type SettingsRoute = (typeof VALID_SETTINGS_ROUTES)[number]

function isSettingsRoute(value: string | null): value is SettingsRoute {
  return (
    value !== null && VALID_SETTINGS_ROUTES.includes(value as SettingsRoute)
  )
}

export function getCachedSettingsRoute(): SettingsRoute | null {
  if (typeof window === 'undefined') return null
  try {
    const value = window.sessionStorage.getItem(SETTINGS_ROUTE_STORAGE_KEY)
    return isSettingsRoute(value) ? value : null
  } catch {
    return null
  }
}

export function rememberSettingsRoute(pathname: string): void {
  if (!isSettingsRoute(pathname) || typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(SETTINGS_ROUTE_STORAGE_KEY, pathname)
  } catch {
    // 会话缓存不可用时不影响路由。
  }
}
