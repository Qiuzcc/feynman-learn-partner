import { LoadError, LoadingState } from '@/components/ui/feedback'
import { HardDrive, WifiOff, UserRoundX, Sparkles } from 'lucide-react'
import type { SessionState } from '@/features/auth/session'
import { RuntimeContext } from '../telemetry/context'
import { useContext, useEffect, useRef, useState } from 'react'
import { chatPage } from '../page-loaders'
import { Navigate, useMatches, useNavigate } from '@tanstack/react-router'
import { IS_DESKTOP } from '@/lib/config'
import { Button } from '@/components/ui/button'
import { AuthContext } from '@/features/auth/auth-context'
import { AuthDialog } from '@/features/auth/auth-dialog'
import { useSession } from '@/features/auth/session-provider'
import { AppShell } from '../app-shell'
import { createAsyncView } from '@/components/ui/async-view'
import { useWorkspaceLifecycle } from './use-workspace-lifecycle'

const { View: WorkspaceProviders, preload: preloadWorkspace } = createAsyncView(
  async () => ({
    default: (await import('../providers/workspace-providers'))
      .WorkspaceProviders,
  }),
  '工作区',
  'startup',
)

export function WorkspaceGate() {
  const { state, verify, signOut } = useSession()
  // 导航开始时 location 已切换，Outlet 可能仍对应上一个账号。等路由实际匹配再挂载。
  const pathname = useMatches({
    select: matches => matches.at(-1)?.pathname.replace(/\/$/, '') || '/',
  })
  const { mounted, masked, redirectTo, publicEntry } = useWorkspaceLifecycle(
    state,
    pathname,
  )
  const runtime = useContext(RuntimeContext)
  const signal = mounted?.scope.signal
  useEffect(
    () => (signal ? runtime?.bindScope(signal) : undefined),
    [runtime, signal],
  )
  const preparing =
    publicEntry && !mounted && state.kind === 'checking' && !state.reconnecting
  useEffect(() => {
    // 在等待 Cookie 的同时只加载代码，业务数据仍要等到 Scope 就绪。
    if (preparing) void preloadWorkspace().catch(() => {})
    if (
      (preparing || (mounted && !mounted.scope.signal.aborted)) &&
      (pathname === '/' || pathname.startsWith('/chat/'))
    )
      void chatPage.preload().catch(() => {})
  }, [mounted, pathname, preparing])
  const [loginEpoch, setLoginEpoch] = useState<number | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const drain = useRef<(() => Promise<void>) | null>(null)
  const anonymous = mounted?.scope.kind === 'anonymous' ? mounted.scope : null
  function returnToWork() {
    setLoginEpoch(null)
    window.setTimeout(() => trigger.current?.focus(), 0)
  }
  const context = {
    registerDrain: (fn: () => Promise<void>) => {
      drain.current = fn
      return () => {
        if (drain.current === fn) drain.current = null
      }
    },
    openAuth: () => {
      if (!anonymous) return
      trigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
      void (drain.current?.() ?? Promise.resolve())
        .then(() => {
          if (!anonymous.signal.aborted) setLoginEpoch(anonymous.epoch)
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
  return (
    <AuthContext.Provider value={context}>
      {anonymous?.epoch === loginEpoch && <AuthDialog cancel={returnToWork} />}
      {mounted !== null && (
        <WorkspaceProviders
          key={mounted.scope.epoch}
          scope={mounted.scope}
          skipSuggestions={mounted.skipSuggestions}
          masked={masked}
        />
      )}
      {!ready && !redirectTo && (
        <div className="flex h-dvh flex-col">
          {!offline && state.kind === 'unavailable' && (
            <LoadError
              icon={storageBlocked ? HardDrive : WifiOff}
              title={storageBlocked ? '无法访问本地存储' : '暂时无法连接到服务'}
              detail={
                storageBlocked
                  ? '请允许本地存储并检查可用空间。'
                  : '请检查网络连接或稍后再试。'
              }
              retry={() => void verify()}
              action={storageBlocked ? '重新检查' : '重新连接'}
            />
          )}
          {!offline &&
            state.kind === 'signingOut' &&
            (state.retry ? (
              <LoadError
                title="暂时无法退出登录"
                detail={
                  storageBlocked
                    ? '请恢复本地存储后重试退出。'
                    : '尚未确认退出结果，请检查网络后重试。'
                }
                retry={() => void signOut()}
                action="重试退出"
              />
            ) : (
              <LoadingState>正在退出…</LoadingState>
            ))}
          {offline ? (
            <AppShell offline />
          ) : (
            (state.kind === 'signedOut' || state.kind === 'checking') && (
              <SessionEntry state={state} publicEntry={publicEntry} />
            )
          )}
        </div>
      )}
      {redirectTo && <Navigate to={redirectTo} replace />}
    </AuthContext.Provider>
  )
}

function SessionEntry({
  state,
  publicEntry,
}: {
  state: Extract<SessionState, { kind: 'signedOut' | 'checking' }>
  publicEntry: boolean
}) {
  const { resetGuestEntry } = useSession()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<boolean | null>(null)
  const [previous, setPrevious] = useState(state)
  if (state.kind === 'signedOut' && previous !== state) setPrevious(state)
  // 复核时保留登录表单，避免清掉注册失败的信息和重复打开已取消的弹窗。
  const entry = state.kind === 'signedOut' ? state : previous
  const busy = state.kind === 'checking'
  if (entry.kind === 'checking' || (entry.reason === 'empty' && publicEntry))
    return (
      <main className="m-auto flex flex-col items-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
          <Sparkles aria-hidden />
        </span>
        <h1 className="mt-3 text-title font-semibold">费曼学习搭档</h1>
        <LoadingState>正在准备工作区…</LoadingState>
      </main>
    )
  const failed = entry.reason === 'creationFailed'
  const message = failed
    ? entry.status === 429
      ? '创建游客账号过于频繁，请稍后重试'
      : entry.status === 400 || entry.status === 404
        ? '当前服务版本不支持游客体验，请登录或升级服务'
        : '暂时无法建立游客工作区，请重试或登录'
    : entry.reason === 'expired'
      ? '会话已失效，请重新登录'
      : '请登录后继续访问'
  return (
    <main className="m-auto flex max-w-md flex-col items-center gap-4 p-6 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
        <UserRoundX aria-hidden />
      </span>
      {failed && (
        <h1 className="text-title font-semibold">暂时无法进入工作区</h1>
      )}
      <p className="text-muted-foreground" role={failed ? 'alert' : 'status'}>
        {message}
      </p>
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => setDialog(true)}>
          登录
        </Button>
        {failed && publicEntry ? (
          <Button disabled={busy} variant="outline" onClick={resetGuestEntry}>
            重试
          </Button>
        ) : (
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              await navigate({ to: '/', replace: true })
              resetGuestEntry()
            }}
          >
            返回首页体验
          </Button>
        )}
      </div>
      {(dialog ?? !failed) && <AuthDialog cancel={() => setDialog(false)} />}
    </main>
  )
}
