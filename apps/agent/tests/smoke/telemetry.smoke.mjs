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
