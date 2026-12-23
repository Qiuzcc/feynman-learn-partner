import type { ImportMarkdownInput } from '@/lib/http/rpc-types'

const maxCharacters = 200000

export class MarkdownFileError extends Error {}

export async function readMarkdown(file: File): Promise<ImportMarkdownInput> {
  const stem = /^([^/\\]+)\.(?:md|markdown)$/i.exec(file.name)?.[1]?.trim()
  if (!stem || /[\p{Cc}\p{Cs}]/u.test(file.name))
    throw new MarkdownFileError('请选择 .md 或 .markdown 文件')

  // 每个 Unicode 码点最多占 4 个 UTF-8 字节，文件开头还可有 3 字节 BOM。
  const tooLong = '文档不能超过 200000 个字符'
  if (file.size > maxCharacters * 4 + 3) throw new MarkdownFileError(tooLong)
  const buffer = await file.arrayBuffer()
  let content: string
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    throw new MarkdownFileError('请选择 UTF-8 编码的 Markdown 文本')
  }
  if (/(?![\t\r\n])\p{Cc}/u.test(content))
    throw new MarkdownFileError('文档含有非法控制字符')
  if (!content.trim()) throw new MarkdownFileError('文档正文不能为空')
  if (Array.from(content).length > maxCharacters)
    throw new MarkdownFileError(tooLong)
  return { fileName: file.name, content }
}

export async function loadSamples(): Promise<
  readonly { fileName: string; content: string }[]
> {
  return (await import('./sample-documents')).samples
}
