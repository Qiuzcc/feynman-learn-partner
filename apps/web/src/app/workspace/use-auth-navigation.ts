import { useCallback, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { AuthIntent } from '@/features/auth/auth-context'

const targets = new Set([
  '/knowledge',
  '/retellings',
  '/settings/account',
  '/settings/ai-services',
  '/settings/models',
  '/settings/web-search',
  '/settings/speech',
  '/settings/conversation',
  '/settings/workflow',
])
const publicPaths = new Set([
  '/',
  '/chat/new',
  '/settings',
  '/settings/',
  '/settings/appearance',
])

export function useAuthNavigation(pathname: string, signingOut: boolean) {
  const navigate = useNavigate()
  const [intent, setIntent] = useState<AuthIntent | null>(null)
  const clearIntent = useCallback(() => setIntent(null), [])
  const trigger = useRef<HTMLElement | null>(null)
  const openAuth = (next: AuthIntent) => {
    if (intent || signingOut) return
    if (typeof next === 'object' && !targets.has(next.path)) return
    trigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setIntent(next)
  }
  const deepLink = !publicPaths.has(pathname)
  function cancel() {
    setIntent(null)
    if (deepLink) void navigate({ to: '/', replace: true })
    else {
      const previous = trigger.current
      window.setTimeout(() => previous?.focus(), 0)
    }
  }

  return { intent, deepLink, openAuth, cancel, clearIntent }
}
