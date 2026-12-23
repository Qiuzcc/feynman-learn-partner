import { Hono } from 'hono'
import { tsImport } from 'tsx/esm/api'
import assert from 'node:assert/strict'
export async function createProbe() {
  const { httpTelemetry } = await tsImport(
    '../../src/api/http-telemetry.ts',
    import.meta.url,
  )
  const { httpObserver } = await tsImport(
    '../../src/observability/arms.ts',
    import.meta.url,
  )
  const spans = []
  const sdk = {
    getContextManager: () => ({
      active: () => ({}),
      with: (_, next) => next(),
    }),
    getPropagationManager: () => ({ extract: (_, headers) => headers }),
    getTracerManager: () => ({
      deleteSpan: () => ({}),
      setSpan: () => ({}),
      getTracer: () => ({
        startSpan(name, { attributes }, parent) {
          const span = {
            name,
            parent: parent.traceparent?.split('-')[2],
            requestId: attributes['flp.request_id'],
          }
          return {
            setAttribute: (_, status) => {
              span.status = status
            },
            setStatus() {},
            addEvent() {},
            end() {
              spans.push(span)
            },
          }
        },
      }),
    }),
  }
  const app = new Hono()
  app.use('*', httpTelemetry({ http: httpObserver(sdk) }))
  app.post('/chat/personalAssistant', c => c.text('PRIVATE_TEST_SENTINEL', 500))
  return async headers => {
    const response = await app.request('/chat/personalAssistant', {
      method: 'POST',
      headers,
    })
    const span = spans.pop()
    assert.equal(span.status, 500)
    assert.equal(span.requestId, response.headers.get('X-Request-Id'))
    return span
  }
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
