import type { LayoutStorage } from 'react-resizable-panels'

/**
 * `useDefaultLayout` 在渲染期就会读写 storage，服务端没有 `window`。
 * 这里做一层守卫，避免 SSR 时报 `localStorage is not defined`。
 */
export const workspaceLayoutStorage: LayoutStorage = {
  getItem(key) {
    if (typeof window === 'undefined') return null
    return window.localStorage.getItem(key)
  },
  setItem(key, value) {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(key, value)
  },
}
