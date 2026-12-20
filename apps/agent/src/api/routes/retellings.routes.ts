import {
  commonResponses,
  notFound,
  operation,
  body,
  json,
  acceptJson,
  apiError,
} from '../openapi'
import { createRoute, z } from '@hono/zod-openapi'
import {
  SessionViewSchema,
  ReportSchema,
} from '@feynman-learn-partner/contracts'
import * as schema from '../../schemas/retellings'
// 现有快照按小写十六进制路径查找，不限制 UUID 的版本和变体。
const params = z.object({
  id: z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/),
})
const sample: z.output<typeof SessionViewSchema> = {
  id: 'd01170b1-4f62-4236-b686-443224ba5ad1',
  documentId: '8c69023b-babc-45a6-8deb-ead761ccff4f',
  title: '笔记',
  markdown: '# 笔记',
  contentVersion: '1',
  mode: 'closed',
  revision: 0,
  transcriptVersion: 0,
  streamState: 'idle',
  segments: [],
  reports: [],
  status: 'draft',
  finalReportId: null,
  finishedAt: null,
  memoryStatus: null,
}

export const createRetelling = createRoute({
  ...operation('复述', 'createRetelling', '创建复述会话'),
  method: 'post',
  path: '/retellings',
  request: { body: body(schema.createSchema) },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(SessionViewSchema, '复述快照', sample),
  },
  middleware: acceptJson,
})
export const retellingOverview = createRoute({
  ...operation('复述', 'retellingOverview', '查看复述概览'),
  method: 'get',
  path: '/retellings/overview',
  request: { query: schema.overviewSchema },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(schema.overview, '按日汇总', {
      documents: [],
      completedDocumentCount: 0,
      days: [],
    }),
  },
})
export const retellingHistory = createRoute({
  ...operation('复述', 'retellingHistory', '按文档查询历史'),
  method: 'get',
  path: '/retellings/history',
  request: { query: schema.historySchema },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(z.array(schema.summary), '已完成的复述', []),
  },
})
export const getRetelling = createRoute({
  ...operation('复述', 'getRetelling', '查看复述详情'),
  method: 'get',
  path: '/retellings/{id}',
  request: { params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(schema.detail, '含逐段原文', { ...sample, reports: [] }),
  },
})
export const patchRetelling = createRoute({
  ...operation(
    '复述',
    'patchRetelling',
    '更新模式或修订文本（mode 和 edits 至少提供一项）',
  ),
  method: 'patch',
  path: '/retellings/{id}',
  request: { body: body(schema.patchSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(SessionViewSchema, '复述快照', sample),
  },
  middleware: acceptJson,
})
export const finishRetelling = createRoute({
  ...operation('复述', 'finishRetelling', '结束复述'),
  method: 'post',
  path: '/retellings/{id}/finish',
  request: { body: body(schema.finishSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    200: json(schema.finishResult, '结束及记忆状态', {
      status: 'finished',
      memoryStatus: 'pending',
    }),
  },
  middleware: acceptJson,
})
export const saveReport = createRoute({
  ...operation('复述', 'saveReport', '保存评估报告'),
  method: 'post',
  path: '/retellings/{id}/reports',
  request: { body: body(schema.submitSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(ReportSchema, '评估报告', {
      id: 'report-1',
      sessionId: sample.id,
      documentId: sample.documentId,
      contentVersion: '1',
      transcriptVersion: 1,
      round: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      summary: '练习结束',
      changes: '',
      followUpQuestions: [],
      knowledgePoints: [],
      mastered: 0,
      total: 0,
    }),
  },
  middleware: acceptJson,
})
