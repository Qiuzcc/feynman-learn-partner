import { useLayoutEffect, useRef, useState } from 'react'
import { ListTree } from 'lucide-react'
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import type { MarkdownHeading } from '@/components/markdown/markdown-editor'

export function useDocumentOutline(title: string, headings: MarkdownHeading[]) {
  const viewport = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const [wide, setWide] = useState(false)
  const [pinned, setPinned] = useState(true)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('start')
  const [pastTitle, setPastTitle] = useState(false)
  const [percent, setPercent] = useState<number | null>(null)
  const available = headings.length > 0
  const expanded = available && wide && pinned

  useLayoutEffect(() => {
    const view = viewport.current
    const content = article.current
    if (!view || !content) return
    let frame = 0
    const measure = () => {
      frame = 0
      const desktop = view.clientWidth >= 980
      setWide(desktop)
      if (desktop || !available) setOpen(false)
      const max = view.scrollHeight - view.clientHeight
      const top = view.getBoundingClientRect().top
      const heading =
        content.querySelector('.document-title') ?? content.firstElementChild
      setPastTitle(!!heading && heading.getBoundingClientRect().bottom < top)
      setPercent(
        max > 0
          ? Math.max(0, Math.min(100, Math.round((view.scrollTop / max) * 100)))
          : null,
      )
      const current =
        max > 0 && view.scrollTop >= max - 1
          ? headings.at(-1)
          : headings.findLast(
              h => h.element.getBoundingClientRect().top <= top + 50,
            )
      setActive(current?.key ?? 'start')
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(view)
    observer.observe(content)
    view.addEventListener('scroll', schedule, { passive: true })
    measure()
    return () => {
      observer.disconnect()
      view.removeEventListener('scroll', schedule)
      cancelAnimationFrame(frame)
    }
  }, [headings, available])

  function go(element: HTMLElement | null) {
    const view = viewport.current
    if (!view) return
    setOpen(false)
    view.scrollTop = element
      ? view.scrollTop +
        element.getBoundingClientRect().top -
        view.getBoundingClientRect().top -
        24
      : 0
  }

  const base = headings.reduce((min, h) => Math.min(min, h.level), 6)
  const links = available && (
    <nav aria-label="本文目录" className="text-meta">
      {[
        { key: 'start', text: title, level: base, element: null },
        ...headings,
      ].map(item => (
        <button
          key={item.key}
          type="button"
          onClick={() => go(item.element)}
          aria-current={active === item.key ? 'location' : undefined}
          style={{
            paddingInlineStart: 14 + Math.min(item.level - base, 3) * 15,
          }}
          className="text-muted-foreground hover:text-foreground block min-h-9 w-full rounded-r-lg border-l-2 py-2 pr-2 text-left wrap-anywhere aria-[current=location]:border-primary aria-[current=location]:from-primary-soft aria-[current=location]:bg-linear-to-r aria-[current=location]:to-transparent aria-[current=location]:font-semibold aria-[current=location]:text-primary"
        >
          {item.text}
        </button>
      ))}
    </nav>
  )
  const label = (
    <>
      <ListTree className="size-4" aria-hidden="true" />
      <span className="@max-[601px]:sr-only">目录</span>
    </>
  )
  const control =
    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-meta text-muted-foreground hover:bg-muted aria-expanded:bg-primary-soft aria-expanded:text-primary'
  const toggle =
    available &&
    (wide ? (
      <button
        type="button"
        className={control}
        aria-expanded={pinned}
        onClick={() => setPinned(!pinned)}
      >
        {label}
      </button>
    ) : (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger className={control}>{label}</DialogTrigger>
        <DialogContent className="top-[69px] right-3 left-auto max-h-[calc(100dvh-88px)] w-[min(280px,92vw)] translate-x-0 translate-y-0 overflow-y-auto">
          <DialogTitle>本文目录</DialogTitle>
          {links}
        </DialogContent>
      </Dialog>
    ))
  const sidebar = expanded && (
    <aside className="sticky top-12 mt-12 max-h-[calc(100dvh-135px)] self-start overflow-y-auto pb-3">
      <div className="mb-4 flex items-center gap-2 text-meta font-semibold">
        <ListTree className="text-muted-foreground size-4" aria-hidden="true" />
        本文目录
      </div>
      {links}
    </aside>
  )
  const progress = percent !== null && (
    <div
      role="progressbar"
      aria-label="阅读进度"
      aria-valuenow={percent}
      className="absolute -bottom-px left-0 h-0.5 bg-primary"
      style={{ width: percent + '%' }}
    />
  )
  return {
    viewport,
    article,
    expanded,
    sidebar,
    toggle,
    progress,
    crumb: pastTitle ? title : undefined,
  }
}
