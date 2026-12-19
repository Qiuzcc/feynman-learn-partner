import { useContext, useState, useRef, useLayoutEffect } from 'react'
import { useTheme } from 'next-themes'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { DiagramContext } from './context'
import type { Diagram, Theme } from './cache'
import { watchVisibility } from './visibility'
import { DiagramViewer } from './viewer'

type Props = {
  source: string
  complete: boolean
  scrolling?: boolean
  overscanPx?: number
}
export function MermaidBlock({ source, complete, ...scroll }: Props) {
  const { resolvedTheme } = useTheme()
  if (!source.trim() && complete)
    return <div role="status">请输入 Mermaid 源码</div>
  if (!complete || !(resolvedTheme === 'light' || resolvedTheme === 'dark'))
    return (
      <div aria-busy="true" className="min-h-32">
        正在准备图表…
      </div>
    )
  return (
    <Preview
      key={JSON.stringify([source, resolvedTheme])}
      source={source}
      theme={resolvedTheme}
      {...scroll}
    />
  )
}

function Preview({
  source,
  theme,
  scrolling,
  overscanPx,
}: Omit<Props, 'complete'> & { theme: Theme }) {
  const runtime = useContext(DiagramContext)
  const masked = useWorkspaceMasked()
  const ref = useRef<HTMLDivElement>(null)
  const [output, setOutput] = useState<Diagram | Error | undefined>(() =>
    runtime?.peek({ source, theme }),
  )
  const [active, setActive] = useState(false)
  const attempts = useRef(0)
  const motion = useRef<((moving?: boolean) => void) | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !runtime || masked || output) return
    const subscription = runtime.subscribe({ source, theme }, setOutput)
    let forced: boolean | undefined
    let zone: 'visible' | 'near' | 'none' = 'none'
    let local = false
    function send() {
      subscription.update(active ? 'active' : zone, forced ?? local)
    }
    motion.current = moving => {
      forced = moving
      send()
    }
    const stop = watchVisibility(
      el,
      (d, m) => {
        zone = d
        local = m
        send()
      },
      overscanPx,
    )
    return () => {
      motion.current = null
      stop()
      subscription.release()
    }
  }, [runtime, masked, source, theme, output, active, overscanPx])
  useLayoutEffect(() => {
    motion.current?.(scrolling)
  }, [scrolling, runtime, masked, source, theme, output, active, overscanPx])

  if (!runtime) return <pre>{source}</pre>
  return (
    <div
      ref={ref}
      data-mermaid-block=""
      className="my-4 min-w-0 overflow-hidden rounded-xl border bg-sidebar p-2"
    >
      <DiagramViewer
        source={source}
        diagram={output instanceof Error ? undefined : output}
        onActivate={() => setActive(true)}
        onInvalid={() => {
          runtime.invalidate({ source, theme })
          setOutput(
            ++attempts.current > 1 ? new Error('Decode failed') : undefined,
          )
        }}
        error={output instanceof Error}
        retry={() => {
          attempts.current = 0
          setOutput(undefined)
          setActive(true)
        }}
      />
    </div>
  )
}
