export function documentPreview(markdown: string): {
  title: string
  excerpt: string
} {
  const lines = markdown.split('\n').map(line => line.trim())
  const h1Index = lines.findIndex(line => /^#\s+/.test(line))
  const titleIndex =
    h1Index >= 0 ? h1Index : lines.findIndex(line => line.length > 0)
  const title =
    titleIndex >= 0 ? lines[titleIndex].replace(/^#\s+/, '').trim() : ''
  const body = lines
    .slice(titleIndex + 1)
    .filter(line => line.length > 0 && !/^#{1,6}\s/.test(line))
  const excerpt = body
    .slice(0, 2)
    .map(line => line.replace(/^[-*]\s+/, ''))
    .join(' ')
    .trim()

  return { title, excerpt }
}

export function countCharacters(markdown: string): number {
  return Array.from(markdown.replace(/[#>*`-]/g, '').replace(/\s+/g, '')).length
}

export function formatCount(value: number): string {
  return value.toLocaleString('zh-CN')
}
