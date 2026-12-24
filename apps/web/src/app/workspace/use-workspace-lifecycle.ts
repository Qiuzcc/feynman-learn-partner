import { useEffect, useState } from 'react'
import type { SessionState } from '@/features/auth/session'
import { useSession } from '@/features/auth/session-provider'
import type { Scope } from '@/lib/workspace'

const entryPaths = new Set([
  '/',
  '/chat/new',
  '/knowledge',
  '/retellings',
  '/settings',
  '/settings/appearance',
])

type MountedWorkspace = { scope: Scope; skipSuggestions: boolean }

export function useWorkspaceLifecycle(state: SessionState, pathname: string) {
  const { ensureAnonymous } = useSession()
  const [workspace, setWorkspace] = useState<
    'initial' | 'entry' | MountedWorkspace
  >('initial')
  const mounted = typeof workspace === 'object' ? workspace : null
  const ready = state.kind === 'ready'
  const publicEntry = entryPaths.has(pathname)
  const reset =
    mounted &&
    (state.kind === 'signedOut' ||
      state.kind === 'signingOut' ||
      (ready && mounted.scope.epoch !== state.scope.epoch))
  // 换户先离开旧地址。未登录时直达私有地址，只允许正式登录后恢复。
  const redirectTo =
    pathname !== '/' &&
    (reset ||
      (ready &&
        workspace === 'entry' &&
        (!state.entryConfirmed ||
          (!publicEntry && state.scope.kind === 'anonymous'))))
      ? '/'
      : null

  if (!redirectTo) {
    if (reset || (state.kind === 'signedOut' && workspace !== 'entry')) {
      setWorkspace('entry')
    } else if (ready && !mounted) {
      setWorkspace({
        scope: state.scope,
        skipSuggestions: workspace === 'entry',
      })
    }
  }

  // 创建期间保持入口信号稳定，路由离开或卸载才取消尚未发出的写入。
  const shouldCreate =
    publicEntry &&
    !redirectTo &&
    ((state.kind === 'signedOut' && state.reason === 'empty') ||
      (state.kind === 'checking' && state.creating === true))
  useEffect(() => {
    if (!shouldCreate) return
    const controller = new AbortController()
    // StrictMode 先清理首轮 Effect，再由仍有效的入口发起创建。
    queueMicrotask(() => {
      if (!controller.signal.aborted) void ensureAnonymous(controller.signal)
    })
    return () => controller.abort()
  }, [ensureAnonymous, shouldCreate])

  return {
    mounted: reset ? null : mounted,
    masked: !ready || !!redirectTo,
    redirectTo,
    publicEntry,
  }
}
