export function documentTitle(markdown: string): string | undefined {
  const lines = markdown.split('\n').map(line => line.trim())
  const heading = lines.find(line => /^#\s+/.test(line))
  return heading?.replace(/^#\s+/, '') ?? lines.find(Boolean)
}

export function countCharacters(markdown: string): number {
  return Array.from(markdown.replace(/[#>*`-]/g, '').replace(/\s+/g, '')).length
}

export function formatCount(value: number): string {
  return value.toLocaleString('zh-CN')
}
