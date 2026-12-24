import { test, expect } from 'vitest'
import { armsOptions } from './arms'
test.each([true, false])(
  'keeps local policy and zero sampling with AI hooks available=%s',
  aiEnabled => {
    const options = armsOptions(
      {
        mode: 'dev',
        licenseKey: 'fixture',
        workspace: 'test',
        serviceName: 'test',
        regionId: 'cn-hangzhou',
        networkStrategy: 'auto',
        rootPercent: 0,
      },
      aiEnabled,
    )
    for (const k of [
      'http',
      'undici',
      'runtime',
      'console',
      'pino',
      'winston',
      'bunyan',
    ])
      expect(options.instrumentations?.[k].enabled).toBe(true)
    for (const k of ['openai', 'pg'])
      expect(options.instrumentations?.[k].enabled).toBe(false)
    expect(options.instrumentations).toMatchObject({
      mastra: { enabled: aiEnabled, contentCapture: { mode: 'none' } },
      vercel_ai: {
        enabled: aiEnabled,
        captureContent: 'NO_CONTENT',
        emitEvents: false,
      },
    })
    expect(options.logging).toMatchObject({
      traceInjection: { enabled: true },
      internal: { enabled: false, consoleOutput: false },
    })
    expect(options.samplingStrategy).toMatchObject({
      root: { strategy: 'always-off' },
    })
    expect(options.content?.genai?.enabled).toBe(false)
  },
)
