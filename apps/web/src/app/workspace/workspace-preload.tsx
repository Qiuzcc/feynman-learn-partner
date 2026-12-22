import { useRouter, useRouterState } from '@tanstack/react-router'
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { PageReadyContext } from '@/components/workspace/page-ready'
import type { Scope } from '@/lib/workspace'
import { getIdleLoaders } from '../page-loaders'
import { createIdlePreloader } from './idle-preload'

export function WorkspacePreload({
  scope,
  masked,
  children,
}: {
  scope: Scope
  masked: boolean
  children: ReactNode
}) {
  const router = useRouter()
  const [ready, setReady] = useState<Scope | null>(null)
  const queue = useRef<ReturnType<typeof createIdlePreloader> | null>(null)
  const active = useRef<(() => void) | null>(null)
  const target = useRouterState({
    select: state =>
      ready !== scope && !masked && state.status === 'idle'
        ? state.location
        : null,
  })

  // 首屏完成前只接受当前已提交路由的信号，之后不再跟随导航。
  const report = useMemo(() => {
    if (!target || masked || ready === scope) return null
    function accept() {
      if (
        active.current === accept &&
        !scope.signal.aborted &&
        router.state.status === 'idle' &&
        router.state.location === target
      )
        setReady(scope)
    }
    return accept
  }, [target, masked, ready, scope, router])

  useLayoutEffect(() => {
    const current = createIdlePreloader(getIdleLoaders(), scope.signal)
    queue.current = current
    return () => {
      current.dispose()
      queue.current = null
    }
  }, [scope])
  useLayoutEffect(() => {
    active.current = report
    queue.current?.setEnabled(ready === scope && !masked)
    return () => {
      active.current = null
    }
  }, [report, ready, scope, masked])
  return (
    <PageReadyContext.Provider value={report}>
      {children}
    </PageReadyContext.Provider>
  )
}
