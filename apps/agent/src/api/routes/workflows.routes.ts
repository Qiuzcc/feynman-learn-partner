import {
  acceptJson,
  commonResponses,
  notFound,
  operation,
  body,
  json,
} from '../openapi'
import { createRoute, z } from '@hono/zod-openapi'
import { run, resumeSchema, contentSchema } from '../../schemas/workflows'
const params = z.object({ runId: z.string() })
const accepted = z.strictObject({ runId: z.string() })
const result = z.strictObject({ run })
const threadId = z.string().min(1).max(128)
const sample: z.output<typeof run> = {
  runId: 'run-1',
  threadId: 'thread-1',
  status: 'running',
  stage: null,
  outline: null,
  document: null,
  title: null,
  draft: null,
  result: null,
  error: null,
  anchorMessageId: null,
  hasAnchor: false,
  steps: [],
  stats: { messageCount: 2 },
}

export const start = createRoute({
  ...operation('知识工作流', 'start', '启动工作流'),
  method: 'post',
  path: '/knowledge-docs/runs',
  middleware: acceptJson,
  request: {
    body: body(z.strictObject({ threadId: z.string().trim().pipe(threadId) })),
  },
  responses: {
    ...commonResponses,
    404: notFound,
    201: json(accepted, '工作流已创建', { runId: 'run-1' }),
  },
})
export const listRuns = createRoute({
  ...operation('知识工作流', 'listRuns', '列出会话的工作流'),
  method: 'get',
  path: '/knowledge-docs/runs',
  request: { query: z.object({ threadId }) },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(z.strictObject({ runs: z.array(run) }), '运行记录', {
      runs: [sample],
    }),
  },
})
export const getRun = createRoute({
  ...operation('知识工作流', 'getRun', '获取运行状态'),
  method: 'get',
  path: '/knowledge-docs/runs/{runId}',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(result, '运行详情', { run: sample }),
  },
})
export const cancel = createRoute({
  ...operation('知识工作流', 'cancel', '取消生成'),
  method: 'post',
  path: '/knowledge-docs/runs/{runId}/cancel',
  middleware: acceptJson,
  request: {
    body: body(z.strictObject({ discardDraft: z.boolean() })),
    params,
  },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(result, '已取消', { run: { ...sample, status: 'cancelled' } }),
    202: json(result, '正在取消', { run: { ...sample, status: 'cancelling' } }),
  },
})
export const resume = createRoute({
  ...operation('知识工作流', 'resume', '恢复工作流（大纲和正文恰填一项）'),
  method: 'post',
  path: '/knowledge-docs/runs/{runId}/resume',
  middleware: acceptJson,
  request: { body: body(resumeSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    202: json(accepted, '已接受恢复请求', { runId: 'run-1' }),
  },
})
export const draft = createRoute({
  ...operation(
    '知识工作流',
    'draft',
    '保存草稿（1 至 200000 个 Unicode 码点）',
  ),
  method: 'patch',
  path: '/knowledge-docs/runs/{runId}/draft',
  middleware: acceptJson,
  request: { body: body(z.strictObject({ content: contentSchema })), params },
  responses: {
    ...commonResponses,
    404: notFound,
    204: { description: '草稿已保存（空响应）' },
  },
})
