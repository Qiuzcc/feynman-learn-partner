import type { KnowledgeDocumentDetail } from '@/lib/http/rpc-types'

function markdownFileName(title: string) {
  const name = title
    .trim()
    .replace(/\.(?:md|markdown)$/i, '')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cs}]/gu, '_')
  // 按 UTF-8 字节截断，保留完整字符，并为前缀和扩展名留出空间。
  const { read } = new TextEncoder().encodeInto(name, new Uint8Array(251))
  const stem = name.slice(0, read).replace(/[. ]+$/, '') || '未命名文档'
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)
  return (reserved ? '_' : '') + stem + '.md'
}

export function downloadMarkdown({
  title,
  content,
}: Pick<KnowledgeDocumentDetail, 'title' | 'content'>) {
  const link = document.createElement('a')
  link.download = markdownFileName(title)
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    link.href = url
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
