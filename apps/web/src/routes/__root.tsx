import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  createRootRoute,
  Navigate,
  useLocation,
  useNavigate,
} from '@tanstack/react-router'

import { IS_DESKTOP } from '@/lib/config'
import { WorkspaceMask } from '@/components/workspace/workspace-mask'
import { AppShell } from '@/app/app-shell'
import { Button } from '@/components/ui/button'
import {
  AuthContext,
  AuthDialog,
  type AuthIntent,
  useAuth,
} from '@/features/auth/auth-dialog'
import type { Scope } from '@/lib/workspace'
import { useSession } from '@/features/auth/session-provider'
import {
  ConversationsProvider,
  DRAFT_THREAD_ID,
  useConversations,
} from '@/features/chat/conversations-provider'
import { ChatRuntimeHost } from '@/features/chat/chat-runtime-host'
import { KnowledgeDocBridge } from '@/features/chat/knowledge-doc-bridge'
import { ChatRuntimeViewProvider } from '@/features/chat/chat-runtime-view-context'

export const Route = createRootRoute({ component: RootComponent })

const targets = new Set([
  '/knowledge',
  '/settings/account',
  '/settings/models',
  '/settings/web-search',
  '/settings/conversation',
])
const publicPaths = new Set([
  '/',
  '/chat/new',
  '/settings',
  '/settings/',
  '/settings/appearance',
])

function DraftTransfer() {
  const { takeGuestDraft } = useAuth()
  const { records, activeRuntimeKey } = useConversations()
  const runtime = records.find(
    r => r.runtimeKey === activeRuntimeKey && r.threadId === DRAFT_THREAD_ID,
  )?.runtime
  useLayoutEffect(() => {
    if (!runtime) return
    const text = takeGuestDraft()
    if (text) runtime.thread.composer.setText(text)
  }, [runtime, takeGuestDraft])
  return null
}

function RootComponent() {
  const { state, verify, signOut } = useSession()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [draft, setDraft] = useState('')
  const transfer = useRef<string | null>(null)
  const takeGuestDraft = useCallback(() => {
    const text = transfer.current
    transfer.current = null
    return text
  }, [])
  const [intent, setIntent] = useState<AuthIntent | null>(null)
  const wasGuest = useRef(false)
  const trigger = useRef<HTMLElement | null>(null)
  const openAuth = (next: AuthIntent) => {
    if (intent || state.kind === 'signingOut') return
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
      setIntent(null)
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
      setIntent(null)
    }
  }, [ready, state, reset, redirect, mounted, draft, pathname, intent])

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
        <div hidden={masked} inert={masked} key={mounted.scope.epoch}>
          <WorkspaceMask.Provider value={masked}>
            <WorkspaceScopeProvider scope={mounted.scope}>
              <ConversationsProvider
                scope={mounted.scope}
                skipSuggestions={mounted.skipSuggestions}
              >
                <KnowledgeDocBridge>
                  <ChatRuntimeViewProvider>
                    <ChatRuntimeHost />
                    <DraftTransfer />
                    <AppShell />
                  </ChatRuntimeViewProvider>
                </KnowledgeDocBridge>
              </ConversationsProvider>
            </WorkspaceScopeProvider>
          </WorkspaceMask.Provider>
        </div>
      )}
      {!ready && (
        <div className="flex h-dvh flex-col">
          {!offline && state.kind === 'unavailable' && (
            <div
              role="alert"
              className="flex shrink-0 items-center justify-center gap-3 border-b bg-primary-soft px-4 py-2 text-sm"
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
              className="flex shrink-0 items-center justify-center gap-3 border-b bg-primary-soft px-4 py-2 text-sm"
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
