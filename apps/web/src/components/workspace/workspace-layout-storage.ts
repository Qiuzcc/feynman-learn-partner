import type { LayoutStorage } from 'react-resizable-panels'

/**
 * `useDefaultLayout` 在渲染期就会读写 storage，服务端没有 `window`。
 * 这里做一层守卫，避免 SSR 时报 `localStorage is not defined`。
 */
export const workspaceLayoutStorage: LayoutStorage = {
  getItem(key) {
    if (typeof window === 'undefined') return null
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key, value) {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // 布局持久化失败不应影响应用启动。
    }
  },
}
