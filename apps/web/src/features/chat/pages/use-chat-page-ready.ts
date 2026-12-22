import { useContext, useEffect, type RefObject } from 'react'
import { PageReadyContext } from '@/components/workspace/page-ready'

// 运行时通过 portal 接入。只在首屏观察当前聊天，避免把虚拟列表的预渲染行当成可见历史。
export function useChatPageReady(
  root: RefObject<HTMLElement | null>,
  available: boolean,
  hasMessages: boolean,
) {
  const report = useContext(PageReadyContext)
  useEffect(() => {
    const container = root.current
    if (!available || !report || !container) return
    return observeChat(container, hasMessages, report)
  }, [root, report, available, hasMessages])
}

function observeChat(
  container: HTMLElement,
  hasMessages: boolean,
  report: () => void,
) {
  let frame = 0
  let stopped = false
  let row: Element | null = null
  let visible = false
  const mutations = new MutationObserver(check)
  const intersection = hasMessages
    ? new IntersectionObserver(entries => {
        for (const entry of entries)
          if (entry.target === row) visible = entry.isIntersecting
        check()
      })
    : null

  function stop() {
    stopped = true
    cancelAnimationFrame(frame)
    mutations.disconnect()
    intersection?.disconnect()
  }
  function check() {
    if (stopped) return
    cancelAnimationFrame(frame)
    const input = container.querySelector(
      '[data-slot="aui_composer-shell"] textarea:enabled:not([readonly])',
    )
    const next = hasMessages
      ? container.querySelector('[data-last-message]')
      : null
    if (row !== next) {
      intersection?.disconnect()
      visible = false
      row = next
      if (row) intersection?.observe(row)
    }
    if (
      !input ||
      input.closest('[hidden],[inert]') ||
      container.querySelector('[data-slot="aui_thread-history-skeleton"]')
    )
      return
    if (
      hasMessages &&
      (!visible || !row || row.querySelector('[data-async-pending]'))
    )
      return
    frame = requestAnimationFrame(() => {
      stop()
      report()
    })
  }

  mutations.observe(container, {
    subtree: true,
    childList: true,
    attributeFilter: [
      'hidden',
      'inert',
      'disabled',
      'readonly',
      'data-last-message',
      'data-async-pending',
    ],
  })
  check()
  return stop
}
