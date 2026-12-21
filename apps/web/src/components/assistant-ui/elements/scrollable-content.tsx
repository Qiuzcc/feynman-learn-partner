import { useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { ScrollViewport } from '@/components/ui/scroll-viewport'
import { cn } from '@/lib/utils'
import { useIsomorphicLayoutEffect } from '../utils/useIsomorphicLayoutEffect'

type ScrollableContentProps = ComponentPropsWithoutRef<'div'> & {
  label: string
  enabled?: boolean
  follow?: boolean
  contentClassName?: string
}

export function ScrollableContent({
  label,
  enabled = true,
  follow = false,
  className,
  contentClassName,
  children,
  ...props
}: ScrollableContentProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ top: false, bottom: false })

  useIsomorphicLayoutEffect(() => {
    const node = viewport.current!
    if (!enabled) {
      node.scrollTop = 0
      return
    }

    let pinned = follow
    let lastTop = node.scrollTop
    function update() {
      const max = Math.max(0, node.scrollHeight - node.clientHeight)
      const top = max > 1 && node.scrollTop > 1
      const bottom = max - node.scrollTop > 1
      setEdges(prev =>
        prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
      )
      lastTop = node.scrollTop
    }
    function resize() {
      if (pinned)
        node.scrollTop = Math.max(0, node.scrollHeight - node.clientHeight)
      update()
    }
    function onScroll() {
      // Content can grow between an automatic scroll and its scroll event.
      // Only upward movement should interrupt following the stream.
      if (node.scrollHeight - node.clientHeight - node.scrollTop <= 1)
        pinned = follow
      else if (node.scrollTop < lastTop) pinned = false
      update()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    observer.observe(content.current!)
    node.addEventListener('scroll', onScroll)
    return () => {
      node.removeEventListener('scroll', onScroll)
      observer.disconnect()
    }
  }, [enabled, follow])

  const overflowing = enabled && (edges.top || edges.bottom)
  return (
    <ScrollViewport
      ref={viewport}
      role={overflowing ? 'region' : undefined}
      aria-label={overflowing ? label : undefined}
      tabIndex={overflowing ? 0 : undefined}
      data-slot="process-scroll"
      className={cn(
        'min-w-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        enabled ? className : 'overflow-hidden',
        overflowing && edges.top && 'mask-t-from-[calc(100%-1rem)]',
        overflowing && edges.bottom && 'mask-b-from-[calc(100%-1rem)]',
      )}
      {...props}
    >
      <div ref={content} className={contentClassName}>
        {children}
      </div>
    </ScrollViewport>
  )
}
