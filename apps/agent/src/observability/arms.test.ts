import { test, expect } from 'vitest'
import { armsOptions } from './arms'
test('local policy disables content plugins and preserves zero sampling', () => {
  const options = armsOptions({
    mode: 'dev',
    licenseKey: 'fixture',
    workspace: 'test',
    serviceName: 'test',
    regionId: 'cn-hangzhou',
    networkStrategy: 'auto',
    rootPercent: 0,
  })
  for (const k of ['mastra', 'openai', 'pg', 'console', 'undici'])
    expect(options.instrumentations?.[k].enabled).toBe(false)
  expect(options.samplingStrategy).toMatchObject({
    root: { strategy: 'always-off' },
  })
  expect(options.content?.genai?.enabled).toBe(false)
})
