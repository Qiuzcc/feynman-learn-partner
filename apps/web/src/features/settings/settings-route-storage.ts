import type { Scope } from '@/lib/workspace'
import { readPosition, writePosition } from '@/lib/storage/workspace-storage'

const VALID_SETTINGS_ROUTES = [
  '/settings/account',
  '/settings/ai-services',
  '/settings/models',
  '/settings/web-search',
  '/settings/speech',
  '/settings/conversation',
  '/settings/workflow',
  '/settings/appearance',
] as const

type SettingsRoute = (typeof VALID_SETTINGS_ROUTES)[number]

function isSettingsRoute(value: string | null): value is SettingsRoute {
  return (
    value !== null && VALID_SETTINGS_ROUTES.includes(value as SettingsRoute)
  )
}

export function getCachedSettingsRoute(scope: Scope): SettingsRoute | null {
  const value = readPosition(scope, 'settings')
  return isSettingsRoute(value) ? value : null
}

export function rememberSettingsRoute(scope: Scope, pathname: string): void {
  if (isSettingsRoute(pathname)) writePosition(scope, 'settings', pathname)
}
