import {
  acceptJson,
  apiError,
  body,
  commonResponses,
  json,
  notFound,
  operation,
} from '../openapi'
import { createRoute, z } from '@hono/zod-openapi'
import * as schema from '../../schemas/settings'

const example: schema.SettingsResponse = {
  workflowModels: { mode: 'follow' },
  models: [],
  connections: [],
  providerPresets: [],
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  conversationDefaults: {
    modelEntryId: null,
    reasoningLevel: null,
    contextUsageLimit: null,
  },
  version: 0,
}
const settings = json(schema.settingsView, '设置与当前版本', example)
const speech = json(schema.speechView, '语音配置摘要与当前版本', {
  version: 0,
  active: null,
  providers: [],
})
const params = z.object({ id: z.string() })
export const modelFailure = apiError.extend({
  results: z.array(schema.modelTest).optional(),
})
const write = {
  ...commonResponses,
  404: notFound,
  409: json(apiError, '账户变化或设置版本过期，请刷新后重试'),
}
export const read = createRoute({
  ...operation('设置', 'getSettings', '读取设置'),
  method: 'get',
  path: '/settings',
  responses: { ...commonResponses, 200: settings },
})
export const readSpeech = createRoute({
  ...operation('设置', 'getSpeech', '读取语音配置'),
  method: 'get',
  path: '/settings/speech',
  responses: { ...commonResponses, 200: speech },
})
export const saveSpeech = createRoute({
  ...operation('设置', 'saveSpeech', '保存语音配置', true),
  method: 'put',
  path: '/settings/speech',
  middleware: acceptJson,
  request: { body: body(schema.speechInput) },
  responses: {
    ...write,
    502: json(apiError, '供应商连接失败'),
    422: json(apiError, '供应商拒绝配置'),
    504: json(apiError, '连接超时'),
    200: speech,
  },
})
export const create = createRoute({
  ...operation('设置', 'createModels', '添加模型', true),
  method: 'post',
  path: '/settings/models',
  middleware: acceptJson,
  request: { body: body(schema.createSchema) },
  responses: {
    ...write,
    502: json(modelFailure, '模型连接失败'),
    200: settings,
  },
})
export const update = createRoute({
  ...operation('设置', 'updateModel', '更新模型', true),
  method: 'put',
  path: '/settings/models/{id}',
  middleware: acceptJson,
  request: { params, body: body(schema.updateSchema) },
  responses: {
    ...write,
    502: json(modelFailure, '模型连接失败'),
    200: settings,
  },
})
export const remove = createRoute({
  ...operation('设置', 'deleteModel', '删除模型', true),
  method: 'delete',
  path: '/settings/models/{id}',
  request: { params },
  responses: { ...write, 200: settings },
})
export const search = createRoute({
  ...operation('设置', 'saveSearch', '配置联网搜索', true),
  method: 'put',
  path: '/settings/web-search',
  middleware: acceptJson,
  request: { body: body(schema.searchInput) },
  responses: { ...write, 502: json(apiError, '供应商连接失败'), 200: settings },
})
export const workflow = createRoute({
  ...operation('设置', 'saveWorkflowModels', '配置工作流模型', true),
  method: 'put',
  path: '/settings/workflow-models',
  middleware: acceptJson,
  request: { body: body(schema.workflowModels) },
  responses: { ...write, 200: settings },
})
export const defaults = createRoute({
  ...operation('设置', 'saveDefaults', '设置会话默认值', true),
  method: 'put',
  path: '/settings/conversation-defaults',
  middleware: acceptJson,
  request: { body: body(schema.defaultsInput) },
  responses: { ...write, 200: settings },
})

const serviceResponses = {
  ...write,
  200: json(schema.connectServicesResponse, '接入、管理或跳过的服务', {
    settings: example,
    results: [],
  }),
  422: json(schema.connectServicesResponse, '服务测试未通过'),
}
export const connect = createRoute({
  ...operation('设置', 'connectServices', '接入 AI 服务', true),
  method: 'post',
  path: '/settings/ai-services',
  middleware: acceptJson,
  request: { body: body(schema.connectServicesInput) },
  responses: serviceResponses,
})
export const manage = createRoute({
  ...operation('设置', 'manageService', '管理 AI 服务', true),
  method: 'put',
  path: '/settings/ai-services',
  middleware: acceptJson,
  request: { body: body(schema.manageServiceInput) },
  responses: serviceResponses,
})
