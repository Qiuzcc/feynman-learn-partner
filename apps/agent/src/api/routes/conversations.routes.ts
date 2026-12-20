import { createRoute, z } from '@hono/zod-openapi'
import { commonResponses, notFound, operation, json, body } from '../openapi'
import { acceptJson, apiError } from '../openapi'
import * as schema from '../../schemas/conversations'
import { createMiddleware } from 'hono/factory'
// 这三条路由先检查归属，再校验分页或写入内容。
const checkThread = createMiddleware<{
  Variables: { checkThread: (id: string) => Promise<void> }
}>(async (c, next) => {
  await c.get('checkThread')(c.req.param('threadId')!)
  await next()
})
const params = z.object({ threadId: z.string().min(1) })
const result = z.strictObject({ conversation: schema.conversation })
export const listConversations = createRoute({
  ...operation('会话', 'listConversations', '按更新时间列出会话'),
  method: 'get',
  path: '/conversations',
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(
      z.strictObject({ conversations: z.array(schema.conversation) }),
      '会话列表',
    ),
  },
})
export const createConversation = createRoute({
  ...operation('会话', 'createConversation', '创建会话'),
  method: 'post',
  path: '/conversations',
  request: { body: body(schema.createSchema) },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    201: json(result, '新会话'),
  },
  middleware: acceptJson,
})
export const getConversation = createRoute({
  ...operation('会话', 'getConversation', '查询会话'),
  method: 'get',
  path: '/conversations/{threadId}',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(result, '会话详情'),
  },
})
export const messages = createRoute({
  ...operation('会话', 'messages', '查询历史消息（默认 50 条，最多 200 条）'),
  middleware: checkThread,
  method: 'get',
  path: '/conversations/{threadId}/messages',
  request: { query: schema.messagesQuerySchema, params },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(schema.page, '按时间升序，before 使用上一页的 nextCursor'),
  },
})
export const fork = createRoute({
  ...operation('会话', 'fork', '从助手消息创建分支'),
  method: 'post',
  path: '/conversations/{threadId}/forks',
  request: { body: body(schema.forkSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(schema.forkResult, '新会话及历史消息'),
  },
  middleware: acceptJson,
})
export const updateModel = createRoute({
  ...operation('会话', 'updateConversationModel', '设置会话模型'),
  method: 'put',
  path: '/conversations/{threadId}/model-config',
  request: { body: body(schema.modelConfigSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(result, '更新后的会话'),
  },
  middleware: [checkThread, acceptJson] as const,
})
export const rename = createRoute({
  ...operation('会话', 'rename', '更新会话标题'),
  method: 'patch',
  path: '/conversations/{threadId}',
  request: { body: body(schema.renameSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(result, '更新后的会话'),
  },
  middleware: [checkThread, acceptJson] as const,
})
export const deleteConversation = createRoute({
  ...operation('会话', 'deleteConversation', '删除会话'),
  method: 'delete',
  path: '/conversations/{threadId}',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    204: { description: '已删除（空响应）' },
  },
})
