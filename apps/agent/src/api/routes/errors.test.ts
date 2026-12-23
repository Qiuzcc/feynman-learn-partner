import { OpenAPIHono } from '@hono/zod-openapi'
import { it, expect, vi, afterEach } from 'vitest'
import { SettingsStore, SettingsError } from '../../services/settings/settings'
import { settingsRoutes } from './settings'
import { publicRoutes } from './system.routes'
import { conversationRoutes } from './conversations'
import { ExecutionError } from '../../services/execution/execution'
import { workflowRoutes } from './workflows'
import { getRetelling } from './retellings.routes'
import { markdown, filters } from '../../schemas/documents'
const owner = async () => ({
  kind: 'member' as const,
  resourceId: 'one',
  userId: 'one',
})
afterEach(() => vi.restoreAllMocks())
it('注册状态输出异常也返回脱敏 JSON 500', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const app = publicRoutes(async () => 200, JSON.parse('"wrong"'))
  const res = await app.request('/auth/registration-status')
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: 'Internal server error' })
  expect(log.mock.calls).toHaveLength(1)
})
it.each([400, 502])(
  '设置错误 %s 只允许该状态声明的字段和类型',
  async status => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = {
      modelId: status === 400 ? 'model' : 42,
      success: false,
      error: 'private',
    }
    vi.spyOn(SettingsStore.prototype, 'createModels').mockRejectedValue(
      new SettingsError(
        status,
        'private',
        JSON.parse(JSON.stringify([result])),
      ),
    )
    const app = new OpenAPIHono().route(
      '/',
      settingsRoutes(owner, {} as Parameters<typeof settingsRoutes>[1]),
    )
    const res = await app.request('/settings/models', {
      method: 'POST',
      headers: { 'if-match': '"0"' },
      body: JSON.stringify({
        providerId: 'x',
        providerName: 'x',
        baseUrl: 'https://example.com',
        models: [{ modelId: 'm' }],
      }),
    })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Internal server error' })
    expect(log.mock.calls).toHaveLength(1)
    expect(JSON.stringify(log.mock.calls)).not.toContain('private')
  },
)
it('复述路径兼容任意版本和变体位的小写十六进制标识', () => {
  const id = '11111111-1111-1111-1111-111111111111'
  expect(getRetelling.request.params.safeParse({ id }).success).toBe(true)
  expect(
    getRetelling.request.params.safeParse({ id: 'Z' + id.slice(1) }).success,
  ).toBe(false)
})
it('会话停机错误返回 JSON，保留鉴权层同码空响应的说明', async () => {
  const execution = {
    withExecution: async () => {
      throw new ExecutionError(503, 'Server closing')
    },
  }
  const app = conversationRoutes(owner, { execution } as unknown as Parameters<
    typeof conversationRoutes
  >[1])
  const res = await app.request('/conversations/t/forks', {
    method: 'POST',
    body: JSON.stringify({ messageId: 'a' }),
  })
  expect(res.status).toBe(503)
  expect(await res.json()).toEqual({ error: 'Server closing' })
  const paths = app.getOpenAPI31Document({
    openapi: '3.1.0',
    info: { title: 'test', version: '1' },
  }).paths
  for (const op of [
    paths?.['/conversations/{threadId}/forks']?.post,
    paths?.['/conversations/{threadId}/model-config']?.put,
    paths?.['/conversations/{threadId}']?.delete,
  ]) {
    expect(op?.responses?.['503']).toHaveProperty('content.application/json')
    expect(op?.responses?.['503']).toHaveProperty(
      'description',
      expect.stringContaining('空响应'),
    )
  }
})
it('文档导入和查询参数标出服务端码点与文件名要求', () => {
  expect(markdown.shape.fileName.description).toContain('.markdown')
  expect(markdown.shape.content.description).toContain('200000')
  expect(filters.shape.q.description).toContain('100')
})
it('保留工作流原有 400 错误内容', async () => {
  const app = workflowRoutes(owner, {} as Parameters<typeof workflowRoutes>[1])
  for (const [path, init, message] of [
    ['/knowledge-docs/runs', {}, 'Invalid threadId'],
    [
      '/knowledge-docs/runs',
      { method: 'POST', body: '{' },
      'Invalid JSON body',
    ],
    [
      '/knowledge-docs/runs/id/resume',
      { method: 'POST', body: '{}' },
      'Invalid resume payload',
    ],
    [
      '/knowledge-docs/runs/id/draft',
      { method: 'PATCH', body: '{"content":""}' },
      'Invalid draft content',
    ],
  ] as const) {
    const res = await app.request(path, init)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: message })
  }
})
