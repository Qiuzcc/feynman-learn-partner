import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
const env = {
  TELEMETRY_ENABLED: 'true',
  TELEMETRY_DEBUG: 'true',
  RUM_WEB_ENDPOINT: 'web',
  RUM_ELECTRON_ENDPOINT: 'desktop',
  ARMS_LICENSE_KEY: 'fixture',
  BACKEND_SECRET: 'fixture',
  VITE_BACKEND_BASE_URL: 'http://localhost:4111',
}
for (const role of ['agent', 'web', 'desktop', 'maintenance'])
  test('isolate ' + role, () => {
    const result = JSON.parse(
      execFileSync(
        'node',
        [
          'scripts/telemetry-env.mjs',
          role,
          'node',
          '-e',
          'console.log(JSON.stringify(process.env))',
        ],
        { env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' },
      ),
    )
    assert.equal(
      result.ARMS_LICENSE_KEY,
      role === 'agent' ? 'fixture' : undefined,
    )
    assert.equal(
      result.TELEMETRY_DEBUG,
      ['desktop', 'agent'].includes(role) ? 'true' : undefined,
    )
    assert.equal(result.RUM_WEB_ENDPOINT, role === 'web' ? 'web' : undefined)
    assert.equal(
      result.RUM_ELECTRON_ENDPOINT,
      role === 'desktop' ? 'desktop' : undefined,
    )
    if (['web', 'desktop'].includes(role)) {
      assert.equal(result.BACKEND_SECRET, undefined)
      assert.equal(result.VITE_BACKEND_BASE_URL, env.VITE_BACKEND_BASE_URL)
    }
  })
test('conflicting deployment', async () => {
  assert.ok(existsSync('scripts/telemetry-env.mjs'))
  const { selectDevEnv } = await import('./telemetry-env.mjs')
  assert.equal(
    selectDevEnv('agent', { ...env, DEPLOYMENT_MODE: 'cloud' })
      .TELEMETRY_ENABLED,
    'false',
  )
})
