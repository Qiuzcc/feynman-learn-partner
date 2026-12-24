import assert from 'node:assert/strict'
import { withApmFixture } from './apm-fixture.mjs'
export async function createProbe() {
  async function probe({ traceparent }) {
    let requestId
    const { spans } = await withApmFixture({}, async ({ origin }) => {
      const response = await fetch(origin + '/chat/personalAssistant', {
        method: 'POST',
        headers: traceparent ? { traceparent } : {},
      })
      requestId = response.headers.get('X-Request-Id')
      assert.ok(requestId)
      assert.equal(response.status, 500)
      await response.text()
    })
    const server = spans.filter(s => s.kind === 1)
    if (!server.length) return { requestId }
    assert.equal(server.length, 1)
    const [span] = server
    assert.equal(span.attributes['flp.request_id'], requestId)
    assert.equal(span.attributes['http.response.status_code'], 500)
    assert.equal(span.name, 'POST /chat/personalAssistant')
    return { requestId, traceId: span.traceId, parent: span.parent }
  }
  // Each invocation owns and drains its isolated SDK worker.
  probe.close = async () => {}
  return probe
}
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

// Run without any installed SDK or real backend. Optional dependencies must not prevent loading.
export async function checkBootstrap() {
  const dir = await mkdtemp(join(tmpdir(), 'flp-boot-'))
  try {
    await copyFile(
      new URL('../../dist/bootstrap.mjs', import.meta.url),
      join(dir, 'bootstrap.mjs'),
    )
    await writeFile(
      join(dir, 'backend.mjs'),
      "export function runBackendCli(options){console.log(options.telemetry?'unexpected':'ready')}",
    )
    for (const [enabled, key] of [
      ['false', 'fixture'],
      ['true', ''],
      ['true', 'fixture'],
    ]) {
      const result = spawnSync(process.execPath, ['bootstrap.mjs'], {
        cwd: dir,
        timeout: 5000,
        encoding: 'utf8',
        env: {
          TELEMETRY_ENABLED: enabled,
          BACKEND_APM_ENABLED: 'true',
          DEPLOYMENT_MODE: 'dev',
          ARMS_APP_NAME: 'test',
          ARMS_REGION_ID: 'cn-hangzhou',
          ARMS_WORKSPACE: 'test',
          ARMS_LICENSE_KEY: key,
        },
      })
      assert.equal(result.status, 0, result.stderr.slice(0, 360))
      assert.equal(result.stdout.trim(), 'ready')
      assert.equal(result.stderr.includes('APM_CONFIG_INVALID'), !key)
      assert.equal(
        result.stderr.includes('APM_INIT_FAILED'),
        enabled === 'true' && !!key,
      )
    }
    const fallback = await withApmFixture(
      { failHook: true },
      async ({ origin }) => {
        assert.equal(await (await fetch(origin + '/logging')).text(), 'ok')
      },
    )
    assert.equal(fallback.logs.match(/APM_AI_HOOK_INIT_FAILED/g)?.length, 1)
    assert.ok(!fallback.logs.includes('PRIVATE_TEST_SENTINEL'))
    assert.ok(
      fallback.spans.some(s => s.kind === 1 && s.name === 'GET /logging'),
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// Only the SDK itself should decide whether a remote parent is sampled.
export async function checkSampling() {
  const probe = await createProbe()
  try {
    const parent = '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16)
    const sampled = await probe({ traceparent: parent + '-01' })
    assert.equal(sampled.traceId, 'a'.repeat(32))
    assert.equal(sampled.parent, 'b'.repeat(16))
    for (const headers of [{}, { traceparent: 'invalid' }]) {
      const root = await probe(headers)
      assert.ok(root.traceId)
      assert.equal(root.parent, undefined)
    }
    const unsampled = await probe({ traceparent: parent + '-00' })
    assert.equal(unsampled.traceId, undefined)
    assert.ok(unsampled.requestId)
    assert.notEqual(sampled.requestId, unsampled.requestId)
  } finally {
    await probe.close()
  }
}
