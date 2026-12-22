import { randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import { readBackendConfig } from './env'

const env = {
  BACKEND_BASE_URL: 'http://127.0.0.1:4141',
  BACKEND_ORIGINS: 'http://localhost:3000, ,app://mastra-shell',
  BACKEND_SECRET: randomBytes(32).toString('hex'),
  BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
}
it('默认允许注册，拒绝空值或未知开关值', () => {
  expect(readBackendConfig(env).registrationOpen).toBe(true)
  for (const value of ['', 'yes', '0']) {
    expect(() =>
      readBackendConfig({ ...env, BACKEND_REGISTRATION_OPEN: value }),
    ).toThrow('BACKEND_REGISTRATION_OPEN')
  }
})
it('解析来源并允许关闭注册', () => {
  expect(
    readBackendConfig({ ...env, BACKEND_REGISTRATION_OPEN: 'false' }),
  ).toMatchObject({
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

const proxy = {
  ...env,
  BACKEND_BASE_URL: 'https://learn.example:443',
  BACKEND_LISTEN_HOST: '0.0.0.0',
  BACKEND_LISTEN_PORT: '4111',
}
it('公开地址与监听端口独立', () => {
  expect(readBackendConfig(proxy)).toMatchObject({
    baseURL: 'https://learn.example',
    listen: { host: '0.0.0.0', port: 4111 },
  })
  expect(readBackendConfig(env).listen).toEqual({
    host: '127.0.0.1',
    port: 4141,
  })
})
it.each(['', '0', '65536', '1.2', '1e3', undefined])(
  '拒绝错误端口 %s',
  BACKEND_LISTEN_PORT => {
    expect(() => readBackendConfig({ ...proxy, BACKEND_LISTEN_PORT })).toThrow()
  },
)
it.each(['', 'localhost', undefined])(
  '拒绝错误主机 %s',
  BACKEND_LISTEN_HOST => {
    expect(() => readBackendConfig({ ...proxy, BACKEND_LISTEN_HOST })).toThrow()
  },
)
it.each([
  'http://learn.example',
  'https://a:0',
  'https://a/b',
  'https://a?',
  'https://a#',
  'https://b@a',
])('拒绝错误公开地址 %s', BACKEND_BASE_URL => {
  expect(() => readBackendConfig({ ...proxy, BACKEND_BASE_URL })).toThrow()
})

it('本地默认打开观测，部署可明确关闭', () => {
  expect(readBackendConfig(env).observabilityEnabled).toBe(true)
  expect(
    readBackendConfig({ ...env, BACKEND_OBSERVABILITY_ENABLED: 'false' })
      .observabilityEnabled,
  ).toBe(false)
  expect(() =>
    readBackendConfig({ ...env, BACKEND_OBSERVABILITY_ENABLED: 'no' }),
  ).toThrow()
})

it.each(['short', 'g'.repeat(64)])(
  '部署时拒绝不符合模板的认证密钥',
  BACKEND_SECRET => {
    expect(() => readBackendConfig({ ...proxy, BACKEND_SECRET })).toThrow(
      'BACKEND_SECRET',
    )
  },
)
it('关闭注册仍解析公共配置', () =>
  expect(
    readBackendConfig({
      ...env,
      BACKEND_REGISTRATION_OPEN: 'false',
      BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
      BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
      BACKEND_PUBLIC_MODEL_API_KEY: 'fake',
    }).publicServices.model?.provider,
  ).toBe('deepseek'))
