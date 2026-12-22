import { useEffect } from 'react'
import { chatPage } from '../page-loaders'
import { Navigate, useLocation } from '@tanstack/react-router'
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
  const { pathname } = useLocation()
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
    <AuthContext.Provider value={auth}>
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
      {redirectTo && <Navigate to={redirectTo} replace />}
      {!redirectTo && showDialog && <AuthDialog cancel={cancel} />}
    </AuthContext.Provider>
  )
}
