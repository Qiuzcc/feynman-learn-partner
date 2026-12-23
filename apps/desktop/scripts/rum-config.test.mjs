import { it, expect } from 'vitest'
import { readDesktopConfig } from './rum-config.mjs'
it('keeps packaged opt-in bound to the explicit target', () => {
  const origin = 'https://test.invalid',
    release = 'desktop-1234567890abcdef',
    env = {
      VITE_BACKEND_BASE_URL: origin,
      DEPLOYMENT_MODE: 'cloud',
      TELEMETRY_ENABLED: 'true',
      RUM_ELECTRON_ENABLED: 'true',
      RUM_ELECTRON_ENDPOINT:
        'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
    }
  expect(readDesktopConfig(env, origin, release)).toMatchObject({
    enabled: true,
    origin,
    sessionPercent: 100,
  })
  for (const patch of [
    { VITE_BACKEND_BASE_URL: '' },
    { TELEMETRY_ENABLED: 'false' },
    { RUM_SESSION_PERCENT: '0' },
    { RUM_TRACE_PERCENT: '2e1' },
    { DEPLOYMENT_MODE: 'prod' },
  ])
    expect(readDesktopConfig({ ...env, ...patch }, origin, release)).toEqual({
      enabled: false,
    })
})
