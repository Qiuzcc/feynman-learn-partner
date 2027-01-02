import { Spinner } from '@/components/ui/feedback'
import { useEffect, useRef, type ReactNode } from 'react'
import type { Sidebar } from '../conversations/use-sidebar-pages'

export function ConversationSection({
  sidebar,
  sectionKey,
  children,
  empty = false,
}: {
  sidebar: Sidebar
  sectionKey: string | null
  children?: ReactNode
  empty?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const page = sidebar.state.pages.get(sectionKey)
  const { loadMore, setVisible } = sidebar
  const more = !page?.initialized || page.stale || !!page.nextCursor
  const auto = sectionKey === null || !page?.initialized || page.stale
  const shouldFetch = !empty && more && auto && !page?.loading && !page?.error
  useEffect(() => {
    const target = ref.current
    if (!target) return
    const show = (visible: boolean) => {
      setVisible(sectionKey, visible)
      if (visible && shouldFetch) void loadMore(sectionKey)
    }
    if (typeof IntersectionObserver === 'undefined') {
      if (sectionKey !== null) show(true)
    } else {
      const observer = new IntersectionObserver(
        entries => show(!!entries[0]?.isIntersecting),
        {
          root: target.closest('nav'),
          rootMargin: sectionKey === null ? '160px' : '0px',
        },
      )
      observer.observe(target)
      return () => {
        observer.disconnect()
        if (sectionKey) setVisible(sectionKey, false)
      }
    }
    return () => {
      if (sectionKey) setVisible(sectionKey, false)
    }
  }, [sectionKey, setVisible, loadMore, shouldFetch, page?.nextCursor])
  return (
    <div ref={ref}>
      {children}
      {!empty && (more || page?.error) && (
        <button
          type="button"
          className="text-muted-foreground hover:bg-accent w-full rounded-md p-2 text-meta"
          disabled={page?.loading}
          onClick={() => void loadMore(sectionKey)}
        >
          {page?.error ? (
            '加载失败，重试'
          ) : page?.loading ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              加载中…
            </span>
          ) : (
            '加载更多'
          )}
        </button>
      )}
    </div>
  )
}
