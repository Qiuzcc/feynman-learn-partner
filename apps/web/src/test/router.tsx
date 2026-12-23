import { act, render } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type AnyRoute,
} from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'

import { routeTree as appRouteTree } from '../routeTree.gen'
import { FontSizeProvider } from '@/components/appearance/font-size-provider'

import { vi } from 'vitest'
import * as auth from '@/features/auth/api'
import { SessionProvider } from '@/features/auth/session-provider'

type RouterOptions = { initialEntries?: string[]; liveSession?: boolean }

function makeRouter(routeTree: AnyRoute, options: RouterOptions) {
  return createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries: options.initialEntries ?? ['/'],
    }),
  })
}

/**
 * 等待路由首轮匹配提交。TanStack 的 load 管线是异步的，必须等它完成
 * 才能断言 DOM；同步 act 只冲 React 工作，不冲这条异步管线。
 */
async function flushRouter(router: { load: () => Promise<unknown> }) {
  await act(async () => {
    await router.load()
  })
}

/** 用真实 routeTree + Memory History 渲染，用于路由/Provider 集成测试。 */
export async function renderWithRouter(options: RouterOptions = {}) {
  if (!options.liveSession) {
    vi.spyOn(auth, 'readAccount').mockResolvedValue({
      kind: 'member',
      id: 'test',
      email: 'test@example.org',
      name: 'Test',
    })
  }
  const router = makeRouter(appRouteTree, options)
  const result = render(
    <FontSizeProvider>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </FontSizeProvider>,
  )
  await flushRouter(router)
  // 路由提交后，工作区与页面可能仍在导入。仅等代码，不等待业务请求。
  await act(async () => {
    await vi.dynamicImportSettled()
  })
  return { ...result, router }
}

/**
 * 用最小根路由树渲染任意 UI，用于 Link/useNavigate 等隔离组件测试。
 * 根组件通过内部 state 承载 UI，`rerenderUi` 可以替换 UI 且不重建树，
 * 等价于 Testing Library 的 rerender：同位置同类型组件保持状态。
 */
export async function renderWithProbeRouter(
  ui: ReactNode,
  options: RouterOptions = {},
) {
  let setContent: ((next: ReactNode) => void) | null = null

  function ProbeRoot() {
    const [content, setContentState] = useState<ReactNode>(ui)
    setContent = setContentState
    return content
  }

  const rootRoute = createRootRoute({ component: ProbeRoot })
  const probeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '*',
    component: () => null,
  })
  const routeTree = rootRoute.addChildren([probeRoute])
  const router = makeRouter(routeTree, options)
  const result = render(<RouterProvider router={router} />)
  await flushRouter(router)
  return {
    ...result,
    router,
    rerenderUi(next: ReactNode) {
      act(() => setContent?.(next))
    },
  }
}
