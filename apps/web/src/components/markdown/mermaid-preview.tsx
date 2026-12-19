import { MermaidBlock } from './mermaid/block'
import { memo, useEffect, useState } from 'react'

export const MermaidPreview = memo(function MermaidPreview({
  source,
  editing,
}: {
  source: string
  editing: boolean
}) {
  const [settled, setSettled] = useState(source)
  useEffect(() => {
    if (settled === source) return
    const timer = window.setTimeout(() => setSettled(source), 250)
    return () => window.clearTimeout(timer)
  }, [settled, source])
  if (!source.trim()) return <div role="status">请输入 Mermaid 源码</div>
  if (editing && settled !== source)
    return <div aria-busy="true">正在更新图表…</div>

  return <MermaidBlock source={source} complete />
})
