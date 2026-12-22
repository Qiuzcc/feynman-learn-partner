import { identityRoutes } from './routes/system.routes'
import { it, expect, vi } from 'vitest'
import { z } from 'zod'
import { parseOutput } from './openapi'
it('rejects unexpected credentials without exposing them', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() =>
    parseOutput(
      z.strictObject({ id: z.string() }),
      { id: '1', apiKey: 'fake-sensitive-value' },
      'identity',
      200,
    ),
  ).toThrow('Internal server error')
  expect(JSON.stringify(log.mock.calls)).not.toContain('fake-sensitive-value')
  log.mockRestore()
})

it('身份响应含额外凭据时只能返回固定的 500', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const app = identityRoutes(async () => ({
      userId: 'demo',
      kind: 'member',
      resourceId: 'demo',
      apiKey: 'private',
    }))
    const response = await app.request('/identity')
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Internal server error' })
    expect(JSON.stringify(log.mock.calls)).not.toContain('private')
  } finally {
    log.mockRestore()
  }
})

import * as settings from './routes/settings.routes'
it('AI 服务的写入与管理都定义了部分成功和全部失败响应', () => {
  for (const op of [settings.connect, settings.manage]) {
    expect(op.path).toBe('/settings/ai-services')
    expect(op.responses[422]).toBeDefined()
  }
})
