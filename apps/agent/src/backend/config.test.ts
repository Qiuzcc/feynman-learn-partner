import { randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import { readBackendConfig } from './config'

const env = {
  BACKEND_BASE_URL: 'http://127.0.0.1:4141',
  BACKEND_ORIGINS: 'http://localhost:3000, ,app://mastra-shell',
  BACKEND_SECRET: randomBytes(32).toString('hex'),
  BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  BACKEND_REGISTRATION_OPEN: 'false',
}
it('解析来源并允许关闭注册', () => {
  expect(readBackendConfig(env)).toMatchObject({
    origins: ['http://localhost:3000', 'app://mastra-shell'],
    registrationOpen: false,
    baseURL: env.BACKEND_BASE_URL,
  })
})
it.each([
  'http://localhost',
  'http://localhost:80',
  'http://localhost:0',
  'file:///tmp',
  'http://localhost:70000',
  'not-a-url',
])('拒绝不可用于监听的地址 %s', BACKEND_BASE_URL => {
  expect(() => readBackendConfig({ ...env, BACKEND_BASE_URL })).toThrow()
})
