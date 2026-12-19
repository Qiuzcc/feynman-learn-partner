import { mermaid } from '@streamdown/mermaid'
import { memo, useEffect, useState } from 'react'
import { Streamdown, type MermaidErrorComponentProps } from 'streamdown'

import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'

const plugins = { mermaid }

function DiagramError({ chart, retry }: MermaidErrorComponentProps) {
  return (
    <div role="alert" className="text-start text-meta">
      图表渲染失败，请检查 Mermaid 语法。
      <button type="button" className="text-primary underline" onClick={retry}>
        重试
      </button>
      <pre className="overflow-x-auto">{chart}</pre>
    </div>
  )
}

const options = { errorComponent: DiagramError }

export const MermaidPreview = memo(function MermaidPreview({
  source,
  editing,
}: {
  source: string
  editing: boolean
}) {
  const masked = useWorkspaceMasked()
  const [settled, setSettled] = useState(source)
  useEffect(() => {
    if (settled === source) return
    const timer = window.setTimeout(() => setSettled(source), 250)
    return () => window.clearTimeout(timer)
  }, [settled, source])
  if (!source.trim()) return <div role="status">请输入 Mermaid 源码</div>
  if (editing && settled !== source)
    return <div aria-busy="true">正在更新图表…</div>

  // 围栏必须比源码内任何连续反引号更长，避免把图中的文本解释为第二个 Markdown 块。
  const length = (source.match(/`+/g) ?? []).reduce(
    (n, s) => Math.max(n, s.length + 1),
    3,
  )
  const fence = '`'.repeat(length)
  return (
    <div
      onWheelCapture={event => {
        if (
          event.target instanceof Element &&
          event.target.closest('[data-streamdown="mermaid-block"]')
        )
          event.stopPropagation()
      }}
    >
      {/* Streamdown 的 memo 忽略 controls，切换可见性让全屏与下载浮层同步卸载。 */}
      <Streamdown
        className={masked ? 'invisible' : undefined}
        controls={!masked}
        key={source}
        mode="static"
        plugins={plugins}
        mermaid={options}
      >
        {fence + 'mermaid\n' + source + '\n' + fence}
      </Streamdown>
    </div>
  )
})
