import {
  acceptJson,
  commonResponses,
  notFound,
  operation,
  json,
  body,
} from '../openapi'
import { createRoute, z } from '@hono/zod-openapi'
import { isUtf8 } from 'node:buffer'
import { createMiddleware } from 'hono/factory'
import {
  documentContent,
  markdown,
  summary,
  detail,
  filters,
} from '../../schemas/documents'
const params = z.object({ id: z.string() })
const documentResult = z.strictObject({ document: detail })
// Hono 的 JSON 解码会替换损坏的字节，必须先检查原始编码。
const checkEncoding = createMiddleware(async (c, next) => {
  if (!isUtf8(await c.req.raw.clone().arrayBuffer()))
    return c.json({ error: 'Invalid UTF-8' }, 400)
  await next()
})
const date = '2026-01-01T00:00:00.000Z'
const example = {
  document: {
    id: 'doc-1',
    title: '笔记',
    content: '# 笔记',
    favorite: false,
    createdAt: date,
    updatedAt: date,
    lastAccessedAt: date,
  },
}

export const listDocuments = createRoute({
  ...operation('知识文档', 'listDocuments', '搜索知识文档'),
  method: 'get',
  path: '/knowledge-docs',
  request: { query: filters },
  responses: {
    ...commonResponses,
    200: json(z.strictObject({ documents: z.array(summary) }), '文档摘要', {
      documents: [],
    }),
  },
})
export const importMarkdown = createRoute({
  ...operation('知识文档', 'importMarkdown', '导入 UTF-8 Markdown'),
  method: 'post',
  path: '/knowledge-docs/import',
  middleware: [checkEncoding, acceptJson] as const,
  request: { body: body(markdown) },
  responses: {
    ...commonResponses,
    200: json(documentResult, '已导入的文档', example),
  },
})
export const visit = createRoute({
  ...operation('知识文档', 'visit', '访问文档'),
  method: 'post',
  path: '/knowledge-docs/{id}/visit',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(documentResult, '文档详情', example),
  },
})
export const update = createRoute({
  ...operation('知识文档', 'update', '更新正文或重命名文档（每次仅修改一项）'),
  method: 'patch',
  path: '/knowledge-docs/{id}',
  middleware: acceptJson,
  request: {
    body: body(
      z.union([
        z.strictObject({ content: documentContent }),
        z.strictObject({
          title: z.string().describe('去除首尾空白后非空的单行文档标题'),
        }),
      ]),
    ),
    params,
  },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(documentResult, '已更新文档', example),
  },
})
export const favorite = createRoute({
  ...operation('知识文档', 'favorite', '设置收藏'),
  method: 'patch',
  path: '/knowledge-docs/{id}/favorite',
  middleware: acceptJson,
  request: { body: body(z.object({ favorite: z.boolean() })), params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(documentResult, '已更新的收藏状态', example),
  },
})
export const remove = createRoute({
  ...operation('知识文档', 'remove', '删除文档'),
  method: 'delete',
  path: '/knowledge-docs/{id}',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    204: { description: '已删除（空响应）' },
  },
})
