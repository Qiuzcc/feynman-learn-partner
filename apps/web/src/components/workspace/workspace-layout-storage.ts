import type { LayoutStorage } from 'react-resizable-panels'

/**
 * `useDefaultLayout` 在渲染期就会读写 storage，服务端没有 `window`。
 * 这里做一层守卫，避免 SSR 时报 `sessionStorage is not defined`。
 *
 * 布局宽度只在本次运行期间记住：sessionStorage 在窗口会话结束时清空，
 * 刷新页面仍保留，关闭窗口或退出应用后回到默认尺寸。
 */
export const workspaceLayoutStorage: LayoutStorage = {
  getItem(key) {
    if (typeof window === 'undefined') return null
    try {
      return window.sessionStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key, value) {
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.setItem(key, value)
    } catch {
      // 布局持久化失败不应影响应用启动。
    }
  },
}
