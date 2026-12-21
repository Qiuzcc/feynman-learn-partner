import type { WebSource } from '@/components/assistant-ui/elements/web-source.aui'
import {
  parsePage,
  parseResults,
  readHost,
  readQuery,
  toolKind,
  type ToolState,
} from './web-tool'

type Interval = { startedAt: number; completedAt?: number }
type Call = {
  type: 'tool-call'
  toolName: string
  toolCallId: string
  args: unknown
  result: unknown
  state: ToolState
}
export type ProcessPart =
  | Call
  | {
      type: 'reasoning'
      text: string
      timing?: Interval
      running?: boolean
      cancelled?: boolean
    }
export type ProcessSummary = {
  hasReasoning: boolean
  reasoningSeconds?: number
  searchCount: number
  fetchCount: number
  otherToolCount: number
  failedCount: number
  cancelledCount: number
  sources: WebSource[]
  activeLabel?: string
}

function duration(times: (Interval | undefined)[]) {
  let end = -Infinity,
    total = 0
  for (const time of times.sort(
    (a, b) => (a?.startedAt ?? 0) - (b?.startedAt ?? 0),
  )) {
    if (
      !time ||
      time.completedAt === undefined ||
      time.completedAt < time.startedAt
    )
      return
    total += Math.max(0, time.completedAt - Math.max(end, time.startedAt))
    end = Math.max(end, time.completedAt)
  }
  return Math.round(total / 1000) || undefined
}

function activity(call: Call) {
  if (call.state === 'action') return '等待操作'
  switch (toolKind(call.toolName)) {
    case 'search':
      return '正在搜索 ' + (readQuery(call.args) ?? '') + '…'
    case 'fetch':
      return '正在阅读 ' + (readHost(call.args) ?? '') + '…'
    default:
      return '正在执行 ' + call.toolName + '…'
  }
}

export function summarizeProcess(
  parts: readonly ProcessPart[],
): ProcessSummary {
  const summary: ProcessSummary = {
    hasReasoning: false,
    searchCount: 0,
    fetchCount: 0,
    otherToolCount: 0,
    failedCount: 0,
    cancelledCount: 0,
    sources: [],
  }
  const times: (Interval | undefined)[] = []
  const hosts = new Set<string>()
  const latest = new Map<string, Call>()
  for (const part of parts)
    if (part.type === 'tool-call') latest.set(part.toolCallId, part)
  for (const part of parts) {
    if (part.type === 'reasoning') {
      times.push(part.timing)
      if (part.running) summary.activeLabel = '正在思考…'
      if (part.cancelled) summary.cancelledCount++
      continue
    }
    if (latest.get(part.toolCallId) !== part) continue
    latest.delete(part.toolCallId)
    switch (part.state) {
      case 'running':
      case 'action':
        summary.activeLabel = activity(part)
        continue
      case 'failed':
        summary.failedCount++
        continue
      case 'cancelled':
        summary.cancelledCount++
        continue
    }
    const kind = toolKind(part.toolName)
    if (kind === 'search') summary.searchCount++
    else if (kind === 'fetch') summary.fetchCount++
    else summary.otherToolCount++
    if (hosts.size === 3 || kind === 'other') continue
    const sources =
      kind === 'search'
        ? parseResults(part.result)
        : [parsePage(part.args, part.result)]
    for (const source of sources ?? []) {
      if (!source || hosts.has(source.host)) continue
      hosts.add(source.host)
      summary.sources.push(source)
      if (hosts.size === 3) break
    }
  }
  summary.hasReasoning = times.length > 0
  summary.reasoningSeconds = duration(times)
  return summary
}
export function formatSummary(s: ProcessSummary) {
  if (s.activeLabel) return s.activeLabel
  return (
    [
      s.hasReasoning &&
        (s.reasoningSeconds
          ? '已思考 ' + s.reasoningSeconds + ' 秒'
          : '已思考'),
      s.searchCount && '搜索 ' + s.searchCount + ' 次',
      s.fetchCount && '阅读 ' + s.fetchCount + ' 个网页',
      s.otherToolCount && '其他工具 ' + s.otherToolCount + ' 次',
      s.failedCount && s.failedCount + ' 个失败',
      s.cancelledCount && s.cancelledCount + ' 个中断',
    ]
      .filter(Boolean)
      .join(' · ') || '回答过程'
  )
}
