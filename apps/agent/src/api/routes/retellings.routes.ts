import { createRoute, z } from '@hono/zod-openapi'
import { commonResponses, notFound, operation, body, json } from '../openapi'
import {
  SessionViewSchema,
  ReportSchema,
} from '@feynman-learn-partner/contracts'
import * as schema from '../../schemas/retellings'
import { acceptJson, apiError } from '../openapi'
const params = z.object({ id: z.uuid() })
export const createRetelling = createRoute({
  ...operation('复述', 'createRetelling', '创建复述会话'),
  method: 'post',
  path: '/retellings',
  request: { body: body(schema.createSchema) },
  responses: {
    ...commonResponses,
    404: notFound,
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(SessionViewSchema, '复述快照'),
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
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(schema.overview, '按日汇总'),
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
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(z.array(schema.summary), '已完成的复述'),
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
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(schema.detail, '含逐段原文'),
  },
})
export const patchRetelling = createRoute({
  ...operation('复述', 'patchRetelling', '更新模式或修订文本'),
  method: 'patch',
  path: '/retellings/{id}',
  request: { body: body(schema.patchSchema), params },
  responses: {
    ...commonResponses,
    404: notFound,
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(SessionViewSchema, '复述快照'),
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
    413: json(apiError, '文本过长'),
    502: json(apiError, '评估失败'),
    200: json(schema.finishResult, '结束及记忆状态'),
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
    200: json(ReportSchema, '评估报告'),
  },
  middleware: acceptJson,
})
