import { test, expect, vi } from 'vitest'
import { armsOptions, httpObserver } from './arms'
import type { NodeSDK } from '@loongsuite/cms_node_sdk'
test('local policy disables automatic data and preserves zero sampling', () => {
  const options = armsOptions({
    mode: 'dev',
    licenseKey: 'fixture',
    workspace: 'test',
    serviceName: 'test',
    regionId: 'cn-hangzhou',
    networkStrategy: 'auto',
    rootPercent: 0,
  })
  for (const k of ['mastra', 'openai', 'http', 'pg', 'console', 'undici'])
    expect(options.instrumentations?.[k].enabled).toBe(false)
  expect(options.samplingStrategy).toMatchObject({
    root: { strategy: 'always-off' },
  })
  expect(options.content?.genai?.enabled).toBe(false)
})
test('failed tracer never retries business logic', async () => {
  const next = vi.fn(async () => 42)
  expect(
    await httpObserver({} as NodeSDK).run(
      { method: 'GET', route: '/documents', requestId: crypto.randomUUID() },
      next,
    ),
  ).toBe(42)
  expect(next).toHaveBeenCalledTimes(1)
})
