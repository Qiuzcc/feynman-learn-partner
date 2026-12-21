import { expect, it } from 'vitest'
import { connectServicesInput } from '../../schemas/settings'
import { runProbes } from './ai-services'
it('并发不超过三项，结果按照输入顺序返回', async () => {
  let busy = 0,
    max = 0
  const results = await runProbes(
    [5, 4, 3, 2, 1].map(n => async () => {
      max = Math.max(++busy, max)
      await new Promise(resolve => setTimeout(resolve, n))
      busy--
      return n
    }),
    new AbortController().signal,
  )
  expect(max).toBe(3)
  expect(results).toEqual([5, 4, 3, 2, 1])
})
it('校验开关、批次、凭据来源和工作空间', () => {
  const base = {
    provider: 'bailian',
    modelIds: [],
    speech: true,
    webSearch: false,
    credentials: { shared: { apiKey: 'test', workspaceId: 'ws-1' } },
  }
  expect(connectServicesInput.safeParse(base).success).toBe(true)
  for (const change of [
    { speech: false },
    { modelIds: Array(51).fill('a') },
    { baseUrl: 'http://fake' },
    ...['sk-sp-test', ''].map(apiKey => ({
      credentials: { shared: { apiKey, workspaceId: 'ws' } },
    })),
    {
      credentials: {
        shared: { ...base.credentials.shared, connectionId: 'x' },
      },
    },
  ])
    expect(connectServicesInput.safeParse({ ...base, ...change }).success).toBe(
      false,
    )
})

import { requireModelCapability } from '../../runtime/runtime'
import { PROVIDER_PRESETS } from './provider-presets'
it('仅明确不支持的能力在请求前被拦截，历史模型继续可用', () => {
  const m = PROVIDER_PRESETS.find(p => p.id === 'bailian')!.models[0]!
  for (const action of ['tools', 'structuredOutput'] as const) {
    const before = m[action]
    try {
      m[action] = false
      expect(() =>
        requireModelCapability(
          { providerId: 'bailian', modelId: m.id },
          action,
        ),
      ).toThrow(/模型/)
      expect(() =>
        requireModelCapability(
          { providerId: 'bailian', modelId: 'legacy' },
          action,
        ),
      ).not.toThrow()
    } finally {
      m[action] = before
    }
  }
})

it('火山只接受本次勾选服务和同用途引用', () => {
  const base = {
    provider: 'volcengine',
    speech: true,
    webSearch: false,
    modelIds: [],
  }
  for (const credentials of [
    { speech: { apiKey: 'test' } },
    { speech: { connectionId: 'speech:volcengine' } },
  ])
    expect(
      connectServicesInput.safeParse({ ...base, credentials }).success,
    ).toBe(true)
  for (const credentials of [
    { speech: { connectionId: 'webSearch:volcengine' } },
    { speech: { apiKey: 'test' }, models: { apiKey: 'test' } },
    { shared: { apiKey: 'test', workspaceId: 'ws' } },
  ])
    expect(
      connectServicesInput.safeParse({ ...base, credentials }).success,
    ).toBe(false)
})
