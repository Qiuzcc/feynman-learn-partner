import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useLocation } from '@tanstack/react-router'
import { IS_DESKTOP } from '@/lib/config'
import type { Scope } from '@/lib/workspace'
import { Button } from '@/components/ui/button'
import { AuthContext } from '@/features/auth/auth-context'
import { AuthDialog } from '@/features/auth/auth-dialog'
import { useSession } from '@/features/auth/session-provider'
import { AppShell } from '../app-shell'
import { WorkspaceProviders } from '../providers/workspace-providers'
import { useAuthNavigation } from './use-auth-navigation'

export function WorkspaceGate() {
  const { state, verify, signOut } = useSession()
  const { pathname } = useLocation()
  const [draft, setDraft] = useState('')
  const transfer = useRef<string | null>(null)
  const takeGuestDraft = useCallback(() => {
    const text = transfer.current
    transfer.current = null
    return text
  }, [])
  const wasGuest = useRef(false)
  const { intent, deepLink, openAuth, cancel, clearIntent } = useAuthNavigation(
    pathname,
    state.kind === 'signingOut',
  )

  // Keep the existing tree during revalidation, never create one before verification.
  const [mounted, setMounted] = useState<{
    scope: Scope
    skipSuggestions: boolean
  } | null>(null)
  const ready = state.kind === 'ready'
  const reset =
    mounted !== null &&
    (state.kind === 'guest' ||
      state.kind === 'signingOut' ||
      (ready && mounted.scope.epoch !== state.scope.epoch))
  const target = reset
    ? '/'
    : intent === 'account'
      ? '/settings/account'
      : typeof intent === 'object' && intent
        ? intent.path
        : draft.trim() && (pathname === '/' || pathname === '/chat/new')
          ? '/chat/new'
          : pathname
  const redirect = (ready || reset) && target !== pathname
  useLayoutEffect(() => {
    // Direct links can prompt for sign-in without an explicit navigation intent.
    if (state.kind === 'guest') wasGuest.current = true
    if (redirect) return
    if (reset) {
      transfer.current = null
      setMounted(null)
      clearIntent()
      setDraft('')
    } else if (ready && (mounted === null || intent || draft)) {
      if (mounted === null)
        transfer.current = pathname === '/chat/new' ? draft : null
      setMounted(
        mounted ?? {
          scope: state.scope,
          skipSuggestions: wasGuest.current || Boolean(intent || draft.trim()),
        },
      )
      wasGuest.current = false
      setDraft('')
      clearIntent()
    }
  }, [
    ready,
    state,
    reset,
    redirect,
    mounted,
    draft,
    pathname,
    intent,
    clearIntent,
  ])

  const masked = mounted !== null && (!ready || redirect) && !reset
  const storageBlocked = 'reason' in state && state.reason === 'storage'
  const offline =
    IS_DESKTOP &&
    (storageBlocked ||
      state.kind === 'unavailable' ||
      (state.kind === 'checking' && state.reconnecting === true))
  const showDialog =
    !offline &&
    !storageBlocked &&
    (state.kind === 'guest' || state.kind === 'checking') &&
    (intent || deepLink)
  return (
    <AuthContext.Provider value={{ openAuth, draft, setDraft, takeGuestDraft }}>
      {mounted !== null && !reset && (
        <WorkspaceProviders
          key={mounted.scope.epoch}
          {...mounted}
          masked={masked}
        />
      )}
      {!ready && (
        <div className="flex h-dvh flex-col">
          {!offline && state.kind === 'unavailable' && (
            <div
              role="alert"
              className="flex shrink-0 items-center justify-center gap-3 border-b bg-primary-soft px-4 py-2 text-meta"
            >
              {storageBlocked
                ? '无法访问本地存储，请允许存储并检查可用空间。'
                : '服务不可用'}
              <Button onClick={() => void verify()}>重试</Button>
            </div>
          )}
          {!offline && state.kind === 'signingOut' && (
            <div
              role="status"
              className="flex shrink-0 items-center justify-center gap-3 border-b bg-primary-soft px-4 py-2 text-meta"
            >
              {storageBlocked
                ? '无法访问本地存储，请恢复存储后重试退出。'
                : '正在退出'}
              {state.retry && (
                <Button onClick={() => void signOut()}>重试退出</Button>
              )}
            </div>
          )}
          <AppShell guest protectedPath={deepLink} offline={offline} />
        </div>
      )}
      {redirect && <Navigate to={target} replace />}
      {!redirect && showDialog && <AuthDialog cancel={cancel} />}
    </AuthContext.Provider>
  )
}
