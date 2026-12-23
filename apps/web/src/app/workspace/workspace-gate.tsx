import { GuestEntryFeedback } from '@/features/auth/service-feedback'
import { GuestSwitchDialog } from '@/features/auth/guest-switch-dialog'
import { useEffect, useRef, useState } from 'react'
import { chatPage } from '../page-loaders'
import { Navigate, useMatches } from '@tanstack/react-router'
import { IS_DESKTOP } from '@/lib/config'
import { Button } from '@/components/ui/button'
import { AuthContext } from '@/features/auth/auth-context'
import { AuthDialog } from '@/features/auth/auth-dialog'
import { useSession } from '@/features/auth/session-provider'
import { AppShell } from '../app-shell'
import { createAsyncView } from '@/components/ui/async-view'
import { useWorkspaceLifecycle } from './use-workspace-lifecycle'

const { View: WorkspaceProviders } = createAsyncView(
  async () => ({
    default: (await import('../providers/workspace-providers'))
      .WorkspaceProviders,
  }),
  '工作区',
)

export function WorkspaceGate() {
  const { state, verify, signOut } = useSession()
  // 导航开始时 location 已切换，Outlet 可能仍对应上一个账号。等路由实际匹配再挂载。
  const pathname = useMatches({
    select: matches => matches.at(-1)?.pathname.replace(/\/$/, '') || '/',
  })
  const { auth, mounted, masked, redirectTo, showAuth, deepLink, cancel } =
    useWorkspaceLifecycle(state, pathname)
  useEffect(() => {
    if (
      mounted &&
      !mounted.scope.signal.aborted &&
      (pathname === '/' || pathname.startsWith('/chat/'))
    )
      void chatPage.preload().catch(() => {})
  }, [mounted, pathname])
  const [switching, setSwitching] = useState<{
    epoch: number
    confirmed: boolean
  } | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const drain = useRef<(() => Promise<void>) | null>(null)
  const anonymous = mounted?.scope.kind === 'anonymous' ? mounted.scope : null
  const switchActive =
    switching && anonymous && switching.epoch === anonymous.epoch
  function returnToWork() {
    setSwitching(null)
    window.setTimeout(() => trigger.current?.focus(), 0)
  }
  const context = {
    ...auth,
    registerDrain: (fn: () => Promise<void>) => {
      drain.current = fn
      return () => {
        if (drain.current === fn) drain.current = null
      }
    },
    openAuth: (next: Parameters<typeof auth.openAuth>[0]) => {
      if (!anonymous) return auth.openAuth(next)
      trigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
      void (drain.current?.() ?? Promise.resolve())
        .then(() => {
          if (!anonymous.signal.aborted)
            setSwitching({ epoch: anonymous.epoch, confirmed: false })
        })
        .catch(() => {})
    },
  }
  const ready = state.kind === 'ready'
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
    showAuth
  return (
    <AuthContext.Provider value={context}>
      {switchActive &&
        (switching.confirmed ? (
          <AuthDialog cancel={returnToWork} />
        ) : (
          <GuestSwitchDialog
            onReturn={returnToWork}
            onContinue={() => setSwitching({ ...switching, confirmed: true })}
          />
        ))}
      {mounted !== null && (
        <WorkspaceProviders
          key={mounted.scope.epoch}
          scope={mounted.scope}
          skipSuggestions={mounted.skipSuggestions}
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
      {auth.guestProblem &&
        auth.guestProblem.source !== 'send' &&
        !showDialog && (
          <GuestEntryFeedback
            problem={auth.guestProblem}
            onDismiss={auth.guestProblem.dismiss}
          />
        )}
      {redirectTo && <Navigate to={redirectTo} replace />}
      {!redirectTo && showDialog && <AuthDialog cancel={cancel} />}
    </AuthContext.Provider>
  )
}
