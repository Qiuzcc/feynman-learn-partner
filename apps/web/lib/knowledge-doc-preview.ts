export function outlineSections(markdown: string): string[] {
  const sections: string[] = []
  let skippedFirstH1 = false

  for (const raw of markdown.split('\n')) {
    const match = /^(#{1,6})\s+(.+)$/.exec(raw.trim())
    if (!match) continue
    const [, hashes, text] = match
    if (!skippedFirstH1 && hashes.length === 1) {
      skippedFirstH1 = true
      continue
    }
    sections.push(text.trim())
  }

  return sections
}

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
  return Array.from(markdown.replace(/[#>*`-]/g, '').replace(/\s+/g, ''))
    .length
}

export function formatCount(value: number): string {
  return value.toLocaleString('zh-CN')
}
