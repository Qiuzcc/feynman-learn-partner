import { Hono } from 'hono'
import { tsImport } from 'tsx/esm/api'
import assert from 'node:assert/strict'
export async function createProbe() {
  const { httpTelemetry } = await tsImport(
    '../../src/api/http-telemetry.ts',
    import.meta.url,
  )
  const { armsOptions, httpObserver } = await import('../../dist/apm.mjs')
  const { NodeSDK } = await import('@loongsuite/cms_node_sdk')
  const spans = []
  // Embedded mode uses the real propagator, sampler and tracer without cloud export.
  const sdk = new NodeSDK({
    ...armsOptions({
      mode: 'dev',
      rootPercent: 100,
      licenseKey: 'fixture',
      serviceName: 'test',
      workspace: 'test',
      regionId: 'cn-hangzhou',
      networkStrategy: 'public',
    }),
    exportMode: 'rum',
    spanProcessors: [
      {
        setContextManager() {},
        onStart() {},
        onEnd(span) {
          spans.push(span)
        },
        async forceFlush() {},
        async shutdown() {},
      },
    ],
  })
  sdk.start()
  const app = new Hono()
  app.use('*', httpTelemetry({ http: httpObserver(sdk) }))
  app.post('/chat/personalAssistant', c => c.text('PRIVATE_TEST_SENTINEL', 500))
  async function probe(headers) {
    const response = await app.request('/chat/personalAssistant', {
      method: 'POST',
      headers,
    })
    const requestId = response.headers.get('X-Request-Id')
    assert.ok(requestId)
    const span = spans.pop()
    if (!span) return { requestId }
    assert.equal(spans.length, 0)
    assert.equal(span.attributes['http.response.status_code'], 500)
    assert.equal(span.attributes['flp.request_id'], requestId)
    assert.equal(span.name, 'POST /chat/personalAssistant')
    assert.ok(
      !JSON.stringify(span.attributes).includes('PRIVATE_TEST_SENTINEL'),
    )
    return {
      requestId,
      traceId: span.spanContext().traceId,
      parent: span.parentSpanContext?.spanId,
    }
  }
  probe.close = () => sdk.shutdown()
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
    for (const enabled of ['false', 'true']) {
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
          ARMS_LICENSE_KEY: 'fixture',
        },
      })
      assert.equal(result.status, 0, result.stderr.slice(0, 360))
      assert.equal(result.stdout.trim(), 'ready')
      assert.equal(
        result.stderr.includes('APM_INIT_FAILED'),
        enabled === 'true',
      )
    }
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
    const unsampled = await probe({ traceparent: parent + '-00' })
    assert.equal(unsampled.traceId, undefined)
    assert.ok(unsampled.requestId)
    assert.notEqual(sampled.requestId, unsampled.requestId)
  } finally {
    await probe.close()
  }
}
