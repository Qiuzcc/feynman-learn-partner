import type { UIMessage } from 'ai'

export function buildTranscript(messages: UIMessage[]) {
  const blocks: string[] = []
  for (const { role, parts } of messages) {
    if (role !== 'user' && role !== 'assistant') continue
    const text = parts
      .filter(part => part.type === 'text')
      .map(part => part.text)
      .join('')
    if (!text.trim()) continue
    blocks.push(`**${role === 'user' ? '用户' : '助手'}**：${text}`)
  }
  return { transcript: blocks.join('\n'), messageCount: blocks.length }
}

export function firstHeadingTitle(markdown: string): string | null {
  for (const line of markdown.split('\n')) {
    const match = /^#\s+(.+)$/.exec(line)
    if (match?.[1]) return match[1].trim()
  }
  return null
}
