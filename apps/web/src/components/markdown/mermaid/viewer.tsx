import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Copy,
  Download,
  Maximize2,
  Minus,
  Plus,
  Scan,
  Ratio,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import type { Diagram } from './cache'
import { downloadDiagram, svgBlob } from './export'

const action =
  'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 disabled:opacity-50 [&_svg]:size-4'
const initial = { zoom: 1, x: 0, y: 0 }

function Picture({
  diagram,
  full = false,
  onInvalid,
}: {
  diagram: Diagram
  full?: boolean
  onInvalid?: () => void
}) {
  const ref = useRef<HTMLImageElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [view, setView] = useState(initial)
  function zoom(delta: number) {
    setView(v => ({ ...v, zoom: Math.max(0.1, Math.min(10, v.zoom * delta)) }))
  }
  useLayoutEffect(() => {
    const img = ref.current!
    const url = URL.createObjectURL(svgBlob(diagram))
    img.src = url
    return () => URL.revokeObjectURL(url)
  }, [diagram])
  useLayoutEffect(() => {
    const el = surface.current!
    if (!full) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [full])
  const control = (name: string, icon: ReactNode, run: () => void) => (
    <button
      type="button"
      aria-label={name}
      title={name}
      className={action}
      onClick={run}
    >
      {icon}
    </button>
  )
  return (
    <div className="relative min-h-0 pb-10">
      <div className="absolute end-1 bottom-1 z-10 flex gap-0.5 rounded-lg border bg-background/90 p-0.5">
        {control('缩小', <Minus />, () => zoom(0.8))}
        {control('放大', <Plus />, () => zoom(1.25))}
        {control('适应窗口', <Scan />, () => setView(initial))}
        <button
          type="button"
          className={action}
          aria-label="实际大小"
          title="实际大小"
          onClick={() =>
            setView({
              ...initial,
              zoom: diagram.width / (ref.current?.clientWidth || diagram.width),
            })
          }
        >
          <Ratio />
        </button>
      </div>
      <div
        ref={surface}
        className={
          'flex items-center justify-center overflow-hidden ' +
          (full ? 'h-full touch-none' : 'min-h-32 touch-pan-y')
        }
        style={{ cursor: 'grab' }}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = {
            id: event.pointerId,
            x: event.clientX - view.x,
            y: event.clientY - view.y,
          }
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerMove={e => {
          const start = drag.current
          if (start?.id === e.pointerId)
            setView({ ...view, x: e.clientX - start.x, y: e.clientY - start.y })
        }}
      >
        <img
          ref={ref}
          alt="Mermaid 图表"
          draggable={false}
          onError={onInvalid}
          className="block max-w-full select-none"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            aspectRatio: diagram.width / diagram.height,
            width: full
              ? `min(100%, ${(diagram.width / diagram.height) * 74}vh)`
              : `min(100%, ${(diagram.width / diagram.height) * 60}vh, ${diagram.width}px)`,
            height: 'auto',
          }}
        />
      </div>
    </div>
  )
}

type ViewerProps = {
  source: string
  diagram?: Diagram
  onActivate: () => void
  error?: boolean
  retry?: () => void
  onInvalid?: () => void
}
export function DiagramViewer({
  source,
  diagram,
  onActivate,
  error,
  retry,
  onInvalid,
}: ViewerProps) {
  const masked = useWorkspaceMasked()
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useLayoutEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(source)
      setCopied(true)
      setMessage('')
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setMessage('复制失败，请重试')
    }
  }
  return (
    <>
      <div className="flex min-h-8 items-center justify-between gap-1">
        <span
          data-mermaid-label=""
          className="ps-1 font-mono text-caption text-muted-foreground"
        >
          mermaid
        </span>
        {!masked && (
          <div data-mermaid-actions="" className="flex items-center gap-1">
            <button
              type="button"
              aria-label="复制源码"
              title="复制源码"
              className={action}
              onClick={copy}
            >
              {copied ? <Check /> : <Copy />}
            </button>
            <label
              title="下载图表"
              className={action + ' relative focus-within:ring-2'}
            >
              <Download />
              <select
                aria-label="下载图表"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                value=""
                onFocus={onActivate}
                onChange={e => {
                  const format = e.target.value as 'mmd' | 'svg' | 'png'
                  if (format) {
                    setMessage('')
                    void downloadDiagram(format, source, diagram).catch(() =>
                      setMessage('下载失败，请重试'),
                    )
                  }
                }}
              >
                <option value="" disabled>
                  下载
                </option>
                <option value="svg" disabled={!diagram}>
                  SVG
                </option>
                <option value="png" disabled={!diagram}>
                  PNG
                </option>
                <option value="mmd">MMD</option>
              </select>
            </label>
            <Dialog>
              <DialogTrigger
                aria-label="放大查看"
                title="放大查看"
                className={action}
                onClick={onActivate}
              >
                <Maximize2 />
              </DialogTrigger>
              <DialogContent className="h-[92vh] w-[94vw] grid-rows-[auto_1fr] sm:max-w-none">
                <DialogTitle>Mermaid 图表</DialogTitle>
                {diagram ? (
                  <Picture full diagram={diagram} />
                ) : (
                  <div>{error ? '图表渲染失败' : '正在生成图表…'}</div>
                )}
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>
      {message && <div role="status">{message}</div>}
      {diagram ? (
        <Picture diagram={diagram} onInvalid={onInvalid} />
      ) : error ? (
        <div role="alert" className="text-meta">
          图表渲染失败，请检查 Mermaid 语法。
          <button
            type="button"
            className="text-primary underline"
            onClick={retry}
          >
            重试
          </button>
          <pre className="overflow-x-auto">{source}</pre>
        </div>
      ) : (
        <div
          role="status"
          className="grid min-h-40 place-items-center text-meta text-muted-foreground"
        >
          正在生成图表…
        </div>
      )}
    </>
  )
}
