import {
  commonResponses,
  notFound,
  operation,
  json,
  body,
  acceptJson,
  apiError,
} from '../openapi'
import { createRoute, z } from '@hono/zod-openapi'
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
const closing = json(
  apiError,
  '身份服务不可用时为空响应，执行服务关闭时返回 JSON 错误',
)
const result = z.strictObject({ conversation: schema.conversation })
const date = '2026-01-01T00:00:00.000Z'
const sample: schema.ConversationDTO = {
  id: 'thread-1',
  resourceId: 'demo',
  title: '新会话',
  titleKind: 'none',
  contextUsageLimit: 200000,
  modelConfig: null,
  createdAt: date,
  updatedAt: date,
}

export const listConversations = createRoute({
  ...operation('会话', 'listConversations', '按更新时间列出会话'),
  method: 'get',
  path: '/conversations',
  responses: {
    ...commonResponses,
    200: json(
      z.strictObject({ conversations: z.array(schema.conversation) }),
      '会话列表',
      { conversations: [sample] },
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
    201: json(result, '新会话', { conversation: sample }),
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
    200: json(result, '会话详情', { conversation: sample }),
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
    200: json(schema.page, '按时间升序，before 使用上一页的 nextCursor', {
      messages: [],
      hasMore: false,
      nextCursor: null,
    }),
  },
})
export const fork = createRoute({
  ...operation('会话', 'fork', '从助手消息创建分支'),
  method: 'post',
  path: '/conversations/{threadId}/forks',
  request: { body: body(schema.forkSchema), params },
  responses: {
    ...commonResponses,
    503: closing,
    404: notFound,
    500: json(apiError, '服务错误或分支记忆重建失败'),
    200: json(schema.forkResult, '新会话及历史消息', {
      conversation: sample,
      messages: [],
    }),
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
    503: closing,
    404: notFound,
    200: json(result, '更新后的会话', { conversation: sample }),
  },
  middleware: [checkThread, acceptJson] as const,
})
export const rename = createRoute({
  ...operation(
    '会话',
    'rename',
    '更新会话标题（去除首尾空白后 1 至 80 个字符）',
  ),
  method: 'patch',
  path: '/conversations/{threadId}',
  request: { body: body(schema.renameSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(result, '更新后的会话', { conversation: sample }),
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
    503: closing,
    404: notFound,
    204: { description: '已删除（空响应）' },
  },
})
import * as org from '../../schemas/conversation-organization'
const exampleRow = { conversation: sample, folderId: null, pinnedAt: null }
const exampleFolder = {
  id: 'folder-1',
  name: '学习',
  createdAt: date,
  count: 0,
  totalCount: 0,
}
const folderParams = z.object({ folderId: z.string().min(1) })
export const conversationSidebar = createRoute({
  ...operation('会话', 'conversationSidebar', '读取会话侧栏'),
  method: 'get',
  path: '/conversations/organization/sidebar',
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(org.sidebarSnapshot, '读取会话侧栏', {
      pinned: [],
      folders: [],
      ungrouped: { items: [], nextCursor: null },
      latestThreadId: null,
    }),
  },
})
export const sidebarThreads = createRoute({
  ...operation('会话', 'sidebarThreads', '按归属分页读取会话'),
  method: 'get',
  path: '/conversations/organization/threads',
  request: { query: org.pageQuery },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(org.sidebarPage, '按归属分页读取会话', {
      items: [],
      nextCursor: null,
    }),
  },
})
export const sidebarThread = createRoute({
  ...operation('会话', 'sidebarThread', '读取单个会话归属'),
  method: 'get',
  path: '/conversations/{threadId}/organization',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(org.sidebarRow, '读取单个会话归属', exampleRow),
  },
})
export const organizeThread = createRoute({
  ...operation('会话', 'organizeThread', '移动或置顶会话'),
  method: 'put',
  path: '/conversations/{threadId}/organization',
  request: { params, body: body(org.organizationChange) },
  middleware: acceptJson,
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(org.sidebarRow, '移动或置顶会话', exampleRow),
  },
})
export const createFolder = createRoute({
  ...operation('会话', 'createFolder', '新建会话文件夹'),
  method: 'post',
  path: '/conversations/organization/folders',
  request: { body: body(org.folderInput) },
  middleware: acceptJson,
  responses: {
    ...commonResponses,
    404: notFound,
    201: json(org.folderSummary, '新建会话文件夹', exampleFolder),
  },
})
export const renameFolder = createRoute({
  ...operation('会话', 'renameFolder', '修改文件夹名称'),
  method: 'patch',
  path: '/conversations/organization/folders/{folderId}',
  request: { params: folderParams, body: body(org.folderInput) },
  middleware: acceptJson,
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(org.folderSummary, '修改文件夹名称', exampleFolder),
  },
})
export const removeFolder = createRoute({
  ...operation('会话', 'removeFolder', '移除文件夹并保留会话'),
  method: 'delete',
  path: '/conversations/organization/folders/{folderId}',
  request: { params: folderParams },
  responses: {
    ...commonResponses,
    404: notFound,
    204: { description: '已删除' },
  },
})
