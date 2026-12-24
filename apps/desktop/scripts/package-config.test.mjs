import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect, vi, afterAll, afterEach } from 'vitest'
import { readSelfhostConfig, readCloudConfig } from './package-config.mjs'

const root = mkdtempSync(join(tmpdir(), 'desktop-config-'))
const file = join(root, '.env.selfhost')
const origin = 'https://app.example'
const cloud = { VITE_BACKEND_BASE_URL: origin }
const enabled = {
  TELEMETRY_ENABLED: 'true',
  RUM_ELECTRON_ENABLED: 'true',
  RUM_ELECTRON_ENDPOINT:
    'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x',
}
function local(extra = '') {
  writeFileSync(file, 'SELFHOST_MODE=1\n' + extra)
  return readSelfhostConfig(root)
}
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(file, { force: true })
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

it('ignores unrelated files and shell overrides', () => {
  vi.stubEnv('VITE_BACKEND_BASE_URL', origin)
  for (const name of ['.env', '.env.production.local'])
    writeFileSync(join(root, name), 'SELFHOST_DOMAIN=other.example')
  expect(
    local('SELFHOST_DOMAIN=other.example\nBACKEND_SECRET=private'),
  ).toMatchObject({
    mode: 'selfhost',
    origin: 'http://127.0.0.1:8080',
    rum: { enabled: false },
  })
  expect(JSON.stringify(readSelfhostConfig(root))).not.toContain('private')
})
it('requires a regular selfhost file', () => {
  expect(() => readSelfhostConfig(root)).toThrow(/selfhost:init/)
  symlinkSync(join(root, '.env'), file)
  expect(() => readSelfhostConfig(root)).toThrow()
})
it.each([
  'SELFHOST_MODE=1',
  'SELFHOST_MODE=0',
  'COMPOSE_PROJECT_NAME=x',
  'DEPLOYMENT_MODE=cloud',
  'COMPOSE_FILE=compose.https.yaml',
  'COMPOSE_FILE=compose.https.yaml\nSELFHOST_DOMAIN=x:443',
  'VITE_BACKEND_BASE_URL=https://app.example/path',
])('rejects %s', extra => expect(() => local(extra)).toThrow())
it.each([':', ';'])('recognizes the HTTPS overlay with %s', sep => {
  const input =
    'COMPOSE_FILE=compose.yaml' +
    sep +
    './compose.https.yaml\nSELFHOST_DOMAIN=TLS.example'
  expect(local(input).origin).toBe('https://tls.example')
  expect(local(input + '\nVITE_BACKEND_BASE_URL=' + origin).origin).toBe(origin)
})
it('requires explicit binding for telemetry', () => {
  const input = Object.entries(enabled)
    .map(([key, value]) => key + '=' + value)
    .join('\n')
  expect(() => local(input)).toThrow(/VITE_BACKEND_BASE_URL/)
  expect(local(input + '\nVITE_BACKEND_BASE_URL=' + origin).rum.enabled).toBe(
    true,
  )
})
it.each([
  '',
  'http://localhost',
  'https://127.1',
  'https://[::1]',
  'https://localhost.',
  'https://app.example/path',
])('rejects cloud origin %s', value =>
  expect(() => readCloudConfig({ VITE_BACKEND_BASE_URL: value })).toThrow(
    /VITE_BACKEND_BASE_URL/,
  ),
)
it('defaults off and only enables with both switches', () => {
  for (const patch of [
    {},
    { TELEMETRY_ENABLED: 'true' },
    { RUM_ELECTRON_ENABLED: 'true' },
  ])
    expect(readCloudConfig({ ...cloud, ...patch }).rum.enabled).toBe(false)
  expect(
    readCloudConfig({
      ...cloud,
      ...enabled,
      RUM_TRACE_PERCENT: ' ',
      RUM_SESSION_PERCENT: '100',
    }),
  ).toMatchObject({
    mode: 'cloud',
    origin,
    rum: { enabled: true, sessionPercent: 100, tracePercent: 10 },
  })
  expect(
    readCloudConfig({ ...cloud, ...enabled, RUM_TRACE_PERCENT: '0' }).rum
      .tracePercent,
  ).toBe(0)
})
it.each([
  { TELEMETRY_ENABLED: 'yes' },
  { RUM_ELECTRON_ENDPOINT: '' },
  { RUM_SESSION_PERCENT: '0' },
  { RUM_TRACE_PERCENT: '101' },
  { RUM_SESSION_PERCENT: '1e1' },
])('rejects invalid monitoring %j', patch =>
  expect(() => readCloudConfig({ ...cloud, ...enabled, ...patch })).toThrow(
    /RUM_|TELEMETRY/,
  ),
)
