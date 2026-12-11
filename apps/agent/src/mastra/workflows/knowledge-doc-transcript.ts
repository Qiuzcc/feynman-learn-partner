import type { UIMessage } from 'ai'

export type DocSource = { title?: string | undefined; url: string }

type AnyPart = UIMessage['parts'][number]

function textOf(parts: AnyPart[]): string {
  return parts
    .filter(part => part.type === 'text')
    .map(part => part.text)
    .join('')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function searchLines(output: unknown): {
  lines: string[]
  sources: DocSource[]
} {
  const results = asRecord(output)?.results
  if (!Array.isArray(results)) return { lines: [], sources: [] }

  const lines: string[] = []
  const sources: DocSource[] = []
  for (const item of results) {
    const record = asRecord(item)
    const url = stringValue(record?.url)
    if (!record || !url) continue
    const title = stringValue(record.title)
    const snippet = stringValue(record.snippet)
    lines.push(
      `**引用（web-search）**：${[title, url].filter(Boolean).join(' ')}${snippet ? `\n${snippet}` : ''}`,
    )
    sources.push(title ? { title, url } : { url })
  }
  return { lines, sources }
}

function fetchLines(
  input: unknown,
  output: unknown,
): { lines: string[]; sources: DocSource[] } {
  const url = stringValue(asRecord(input)?.url)
  if (!url) return { lines: [], sources: [] }

  const record = asRecord(output)
  const title = stringValue(record?.title)
  const content = stringValue(record?.content)
  const header = title ? `${title}（${url}）` : url
  return {
    lines: [`**引用（web-fetch）**：${header}${content ? `\n${content}` : ''}`],
    sources: [title ? { title, url } : { url }],
  }
}

export function buildTranscript(messages: UIMessage[]): {
  transcript: string
  sources: DocSource[]
  messageCount: number
} {
  const blocks: string[] = []
  const sources: DocSource[] = []
  const seenUrls = new Set<string>()
  let messageCount = 0

  const addSources = (items: DocSource[]) => {
    for (const item of items) {
      if (seenUrls.has(item.url)) continue
      seenUrls.add(item.url)
      sources.push(item)
    }
  }

  for (const message of messages) {
    const lines: string[] = []
    const text = textOf(message.parts)
    if (text.trim()) {
      lines.push(
        message.role === 'user' ? `**用户**：${text}` : `**助手**：${text}`,
      )
    }

    for (const part of message.parts) {
      if (
        (part.type === 'tool-web-search' ||
          part.type === 'tool-webSearchTool') &&
        part.state === 'output-available'
      ) {
        const extracted = searchLines(part.output)
        lines.push(...extracted.lines)
        addSources(extracted.sources)
      } else if (
        (part.type === 'tool-web-fetch' || part.type === 'tool-webFetchTool') &&
        part.state === 'output-available'
      ) {
        const extracted = fetchLines(part.input, part.output)
        lines.push(...extracted.lines)
        addSources(extracted.sources)
      } else if (part.type === 'source-url') {
        const url = stringValue(part.url)
        if (url) {
          const title = stringValue(part.title)
          addSources([title ? { title, url } : { url }])
        }
      }
    }

    if (lines.length > 0) {
      blocks.push(lines.join('\n'))
      messageCount += 1
    }
  }

  return { transcript: blocks.join('\n'), sources, messageCount }
}

export function firstHeadingTitle(markdown: string): string | null {
  for (const line of markdown.split('\n')) {
    const match = /^#\s+(.+)$/.exec(line)
    if (match?.[1]) return match[1].trim()
  }
  return null
}
