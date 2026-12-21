import { Search } from 'lucide-react'
import { useState } from 'react'
import { ProcessStep } from './chain-of-thought.aui'
import { WebSourceLink, type WebSource } from './web-source.aui'

export type WebSearchProps = { query?: string } & (
  | { status: 'complete'; results: readonly WebSource[] }
  | { status: 'running' | 'error' | 'cancelled' }
)
const previewCount = 2
const labels = {
  running: '正在搜索…',
  error: '搜索失败',
  cancelled: '搜索已中断',
}

export function WebSearch(props: WebSearchProps) {
  const [expanded, setExpanded] = useState(false)
  const results = props.status === 'complete' ? props.results : undefined
  return (
    <ProcessStep icon={Search}>
      <div className="font-medium text-foreground wrap-anywhere">
        {props.query ||
          (props.status === 'complete' ? '网页搜索' : labels[props.status])}
      </div>
      {props.status !== 'complete' && props.query && (
        <div>{labels[props.status]}</div>
      )}
      {results && (
        <div className="mt-1 text-meta">
          {!results.length && '未找到结果'}
          {(expanded ? results : results.slice(0, previewCount)).map(
            (source, i) => (
              <WebSourceLink key={source.url + '-' + i} source={source} />
            ),
          )}
          {results.length > previewCount && (
            <button
              type="button"
              aria-expanded={expanded}
              className="py-1 text-meta text-primary hover:underline"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded
                ? '收起结果'
                : '再看 ' + (results.length - previewCount) + ' 条结果'}
            </button>
          )}
        </div>
      )}
    </ProcessStep>
  )
}
