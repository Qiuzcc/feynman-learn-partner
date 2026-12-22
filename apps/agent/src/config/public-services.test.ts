import { it, expect } from 'vitest'
import { readPublicServices } from './public-services'
const env = {
  BACKEND_PUBLIC_MODEL_PROVIDER: 'bailian',
  BACKEND_PUBLIC_MODEL_ID: 'qwen3.8-flash',
  BACKEND_PUBLIC_MODEL_API_KEY: 'fake',
  BACKEND_PUBLIC_MODEL_WORKSPACE_ID: 'test-ws',
  BACKEND_PUBLIC_SEARCH_PROVIDER: 'deepseek',
  BACKEND_PUBLIC_SEARCH_API_KEY: 'search',
  BACKEND_PUBLIC_SPEECH_PROVIDER: 'bailian',
  BACKEND_PUBLIC_SPEECH_API_KEY: 'speech',
}
it('独立解析预设，缺少工作空间时仅停对应服务', () => {
  const cfg = readPublicServices(env)
  expect(cfg.model?.baseUrl).toBe(
    'https://test-ws.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  )
  expect(cfg.search?.provider).toBe('deepseek')
  expect(cfg.speech).toBeNull()
  expect(cfg.limits).toEqual({
    model: { user: 30, global: 1000 },
    search: { user: 5, global: 200 },
    speech: { user: 600, global: 18000 },
  })
  expect(readPublicServices({}).model).toBeNull()
  expect(
    readPublicServices({ ...env, BACKEND_PUBLIC_SPEECH_PROVIDER: 'volcengine' })
      .speech?.provider,
  ).toBe('volcengine')
})
it.each([
  ['WORKSPACE_ID', ''],
  ['WORKSPACE_ID', 'bad.url'],
  ['ID', 'unknown'],
  ['API_KEY', '  '],
  ...['0', '-1', '1.5', '1e3', 'NaN'].map(x => ['USER_DAILY_CALLS', x]),
])('拒绝不完整的 %s %s', (name, value) => {
  const cfg = readPublicServices({
    ...env,
    ['BACKEND_PUBLIC_MODEL_' + name]: value,
  })
  expect(cfg.model).toBeNull()
  expect(cfg.search).toBeTruthy()
  expect(JSON.stringify(cfg.diagnostics)).not.toContain('fake')
})
