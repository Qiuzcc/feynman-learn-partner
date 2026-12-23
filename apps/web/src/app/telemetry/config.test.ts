import { expect, it } from 'vitest'
import { parseConfig } from './config'
const endpoint =
  'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y'
const cfg = {
  enabled: true,
  endpoint,
  release: 'web-1234567890abcdef',
  deploymentMode: 'cloud',
}
it('only accepts validated complete targets', () => {
  expect(parseConfig({ ...cfg, tracePercent: 0 })).toEqual({
    ...cfg,
    sessionPercent: 100,
    tracePercent: 0,
  })
  for (const patch of [
    { enabled: 'false' },
    { deploymentMode: 'prod' },
    { sessionPercent: 0 },
    { tracePercent: null },
    { tracePercent: 101 },
    ...[
      endpoint + '#x',
      endpoint + '&workspace=x',
      endpoint.replace('https://', 'https://x@'),
      endpoint.replace('.com/', '.com.test/'),
      endpoint.replace('/rum', '/test/../rum'),
    ].map(endpoint => ({ endpoint })),
  ])
    expect(parseConfig({ ...cfg, ...patch })).toBeNull()
})
