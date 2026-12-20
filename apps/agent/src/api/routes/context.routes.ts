import {
  commonResponses,
  notFound,
  operation,
  json,
  body,
  acceptJson,
} from '../openapi'
import { createRoute, z } from '@hono/zod-openapi'
import { usage, compactResult } from '../../schemas/context'
const threadId = z.string().trim().min(1).max(128)
const sample = {
  enabled: true,
  messageTokens: 100,
  messageThreshold: 30000,
  observationTokens: 0,
  observationThreshold: 40000,
  isCompacting: false,
  canCompact: true,
  lastObservedAt: null,
  generationCount: 0,
}

export const compactSchema = z.strictObject({ threadId })
export const suggestionsSchema = compactSchema.partial()
export const contextUsage = createRoute({
  ...operation('上下文与建议', 'contextUsage', '查询会话上下文用量'),
  method: 'get',
  path: '/context/usage',
  request: { query: z.object({ threadId: z.string().min(1) }) },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(usage, '用量和观察状态', sample),
  },
})
export const compactContext = createRoute({
  ...operation('上下文与建议', 'compactContext', '压缩会话上下文'),
  method: 'post',
  path: '/context/compact',
  request: { body: body(compactSchema) },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(compactResult, '压缩后的用量', {
      usage: sample,
      observed: true,
      reflected: false,
    }),
  },
  middleware: acceptJson,
})
export const welcomeSuggestions = createRoute({
  ...operation('上下文与建议', 'welcomeSuggestions', '生成欢迎建议'),
  method: 'post',
  path: '/suggestions/welcome',
  request: { body: body(suggestionsSchema) },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(
      z.strictObject({ suggestions: z.array(z.string()) }),
      '建议列表',
      { suggestions: ['怎样解释边际效用？'] },
    ),
  },
  middleware: acceptJson,
})
