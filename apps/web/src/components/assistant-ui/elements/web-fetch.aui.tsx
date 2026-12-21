import { BookOpen } from 'lucide-react'
import { ProcessStep } from './chain-of-thought.aui'
import { WebSourceLink, type WebSource } from './web-source.aui'

export type WebFetchProps =
  | { status: 'complete'; source: WebSource }
  | { status: 'running' | 'error' | 'cancelled'; host?: string }
const labels = {
  running: '正在阅读…',
  error: '读取失败',
  cancelled: '阅读已中断',
}
export function WebFetch(props: WebFetchProps) {
  return (
    <ProcessStep icon={BookOpen}>
      {props.status === 'complete' ? (
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0">已阅读</span>
          <WebSourceLink source={props.source} />
        </div>
      ) : (
        <span className="wrap-anywhere">
          {labels[props.status]} {props.host}
        </span>
      )}
    </ProcessStep>
  )
}
