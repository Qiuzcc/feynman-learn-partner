import type { ToolCallMessagePartStatus } from '@assistant-ui/react'
import type { WebSource } from '@/components/assistant-ui/elements/web-source.aui'

export function toolKind(name: string) {
  switch (name) {
    case 'webSearchTool':
    case 'web-search':
      return 'search'
    case 'webFetchTool':
    case 'web-fetch':
      return 'fetch'
    default:
      return 'other'
  }
}

export type ToolState =
  'running' | 'action' | 'success' | 'failed' | 'cancelled'
type ToolStateInput = {
  toolName?: string
  approval?: unknown
  interrupt?: unknown
  status: ToolCallMessagePartStatus
  isError?: boolean
  isPreliminary?: boolean
}
export function toolState({
  toolName,
  approval,
  interrupt,
  status,
  isError,
  isPreliminary,
}: ToolStateInput): ToolState {
  if (status.type === 'requires-action') {
    // The SDK prioritizes pending calls over cancellation. Server-side web
    // tools have no client action when the stream ends without a result.
    if (
      status.reason === 'tool-calls' &&
      !approval &&
      !interrupt &&
      toolName &&
      toolKind(toolName) !== 'other'
    )
      return 'cancelled'
    return 'action'
  }
  if (status.type === 'incomplete')
    return status.reason === 'cancelled' ? 'cancelled' : 'failed'
  if (isError) return 'failed'
  return status.type === 'running' || isPreliminary ? 'running' : 'success'
}

function field(obj: unknown, key: string) {
  if (!obj || typeof obj !== 'object') return
  const value = (obj as Record<string, unknown>)[key]
  return typeof value === 'string' ? value.trim() || undefined : undefined
}
function httpUrl(value?: string) {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url
  } catch {
    return
  }
}
export const readQuery = (args: unknown) => field(args, 'query')
export const readHost = (args: unknown) => httpUrl(field(args, 'url'))?.hostname

function source(url: URL, data: unknown): WebSource {
  const icon = httpUrl(field(data, 'siteIcon'))
  return {
    url: url.href,
    host: url.hostname,
    title: field(data, 'title') ?? url.hostname,
    ...(icon?.protocol === 'https:' ? { icon: icon.href } : {}),
  }
}
export function parseResults(result: unknown): WebSource[] | null {
  if (
    !result ||
    typeof result !== 'object' ||
    !('results' in result) ||
    !Array.isArray(result.results)
  )
    return null
  const sources = result.results.flatMap(item => {
    const url = httpUrl(field(item, 'url'))
    return url ? [source(url, item)] : []
  })
  return result.results.length && !sources.length ? null : sources
}
export function parsePage(args: unknown, result: unknown): WebSource | null {
  const url = httpUrl(field(args, 'url'))
  if (
    !url ||
    !result ||
    typeof result !== 'object' ||
    (!('title' in result && typeof result.title === 'string') &&
      !('content' in result && typeof result.content === 'string'))
  )
    return null
  return source(url, result)
}
