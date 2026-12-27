import { z } from 'zod'
const text = z.string()
export const documentContent = text.describe(
  '正文长度为 1 至 200000 个 Unicode 码点',
)
export const markdown = z
  .strictObject({
    fileName: text.describe(
      '仅文件名，扩展名 .md 或 .markdown，禁止路径、控制字符和空白主文件名，去掉扩展名后作为文档标题',
    ),
    content: documentContent.describe(
      '1 至 200000 个 Unicode 码点，含非空白正文，控制字符仅允许制表与换行',
    ),
  })
  .meta({ example: { fileName: '笔记.md', content: '# 笔记' } })
export const summary = z.strictObject({
  id: text,
  title: text,
  favorite: z.boolean(),
  createdAt: text,
  updatedAt: text,
  lastAccessedAt: text,
})
export const detail = summary.extend({ content: text })
export const filters = z.object({
  tab: z.enum(['recent', 'favorites']).default('recent'),
  sort: z.enum(['recent', 'created']).default('recent'),
  q: text.default('').describe('去除首尾空白后最多 100 个 Unicode 码点'),
})
export type KnowledgeDocumentSummary = z.output<typeof summary>
export type KnowledgeDocumentDetail = z.output<typeof detail>
export type ImportMarkdownInput = z.input<typeof markdown>
export type KnowledgeDocumentListOptions = Omit<
  z.output<typeof filters>,
  'q'
> & { query: string }
