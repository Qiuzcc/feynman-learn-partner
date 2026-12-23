import { test, expect } from 'vitest'
import { readApmConfig } from './apm'
const on = {
  DEPLOYMENT_MODE: 'cloud',
  TELEMETRY_ENABLED: 'true',
  BACKEND_APM_ENABLED: 'true',
  ARMS_APP_NAME: 'example',
  ARMS_REGION_ID: 'cn-hangzhou',
  ARMS_LICENSE_KEY: 'fixture',
  ARMS_WORKSPACE: 'demo',
}
test('require an explicit valid deployment and independent switches', () => {
  expect(readApmConfig({})).toBeNull()
  for (const key of Object.keys(on))
    expect(readApmConfig({ ...on, [key]: '' })).toBeNull()
  for (const invalid of ['', 'NaN', '-1', '101', '  ', '0x10'])
    expect(readApmConfig({ ...on, APM_ROOT_TRACE_PERCENT: invalid })).toBeNull()
  expect(
    readApmConfig({ ...on, BACKEND_OBSERVABILITY_ENABLED: 'false' }),
  ).toMatchObject({ rootPercent: 5, networkStrategy: 'auto' })
  expect(readApmConfig({ ...on, APM_ROOT_TRACE_PERCENT: '0' })).toMatchObject({
    rootPercent: 0,
  })
})
