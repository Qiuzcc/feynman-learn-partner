import { z } from 'zod'
const text = z.string()
export const markdown = z
  .strictObject({ fileName: text, content: text })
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
  q: text.default(''),
})
export type KnowledgeDocumentSummary = z.output<typeof summary>
export type KnowledgeDocumentDetail = z.output<typeof detail>
export type ImportMarkdownInput = z.input<typeof markdown>
export type KnowledgeDocumentListOptions = Omit<
  z.output<typeof filters>,
  'q'
> & { query: string }
