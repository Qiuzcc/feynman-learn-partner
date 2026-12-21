import type { ToolCallMessagePartComponent } from '@assistant-ui/react'
import { Box } from 'lucide-react'
import { ProcessStep } from '@/components/assistant-ui/elements/chain-of-thought.aui'
import { ToolFallback } from '@/components/assistant-ui/elements/tool-fallback.aui'
import { WebSearch } from '@/components/assistant-ui/elements/web-search.aui'
import { WebFetch } from '@/components/assistant-ui/elements/web-fetch.aui'
import {
  parsePage,
  parseResults,
  readHost,
  readQuery,
  toolKind,
  toolState,
} from './web-tool'

export const ChatTool: ToolCallMessagePartComponent = props => {
  const state = toolState(props)
  const kind = toolKind(props.toolName)
  const fallback = (
    <ProcessStep icon={Box}>
      <ToolFallback {...props} />
    </ProcessStep>
  )
  if (state === 'action' || kind === 'other') return fallback
  const status = state === 'failed' ? 'error' : state
  if (kind === 'search') {
    const query = readQuery(props.args)
    if (status !== 'success') return <WebSearch status={status} query={query} />
    const results = parseResults(props.result)
    return results ? (
      <WebSearch status="complete" query={query} results={results} />
    ) : (
      fallback
    )
  }
  if (status !== 'success')
    return <WebFetch status={status} host={readHost(props.args)} />
  const source = parsePage(props.args, props.result)
  return source ? <WebFetch status="complete" source={source} /> : fallback
}
