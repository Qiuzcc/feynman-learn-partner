// Run only in an isolated child process. Exercise the production exporter and
// capture the serialized request bodies before transport. No sockets or credentials.
import { Socket } from 'node:net'
import { Writable, Readable } from 'node:stream'
import { syncBuiltinESMExports } from 'node:module'
import http from 'node:http'
import https from 'node:https'
import { gunzipSync, inflateSync } from 'node:zlib'
import assert from 'node:assert/strict'
const reports = []
let blocked = 0
Socket.prototype.connect = () => {
  blocked++
  throw Error('No real requests')
}
globalThis.fetch = async () => {
  blocked++
  throw Error('No real requests')
}
http.request = https.request = function (options, ...args) {
  const cb = args.at(-1),
    chunks = []
  const req = new Writable({
    write(chunk, encoding, done) {
      chunks.push(Buffer.from(chunk))
      done()
    },
    final(done) {
      const data = Buffer.concat(chunks)
      let content = data
      try {
        content = gunzipSync(data)
      } catch {
        try {
          content = inflateSync(data)
        } catch {}
      }
      reports.push(content)
      const res = Object.assign(Readable.from([Buffer.from('{}')]), {
        headers: {},
        statusCode: 200,
      })
      if (typeof cb === 'function') cb(res)
      else req.emit('response', res)
      done()
    },
  })
  req.setTimeout = () => req
  req.setHeader = () => req
  return req
}
syncBuiltinESMExports()
const { createArmsTelemetry } = await import('../../dist/apm.mjs')
const t = await createArmsTelemetry({
  mode: 'dev',
  rootPercent: 100,
  licenseKey: '1@fixture',
  serviceName: 'test',
  workspace: 'test',
  regionId: 'cn-hangzhou',
  networkStrategy: 'public',
  collectorEndpoint: 'http://127.0.0.1:9999',
})
const requestId = crypto.randomUUID()
await t.http.run(
  {
    method: 'POST',
    route: '/chat/personalAssistant',
    requestId,
    traceparent: '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16) + '-01',
  },
  async () => {
    const op = t.beginOperation('chat.stream', {
      actor: 'member',
      requestId,
      message: 'PRIVATE_TEST_SENTINEL',
    })
    op.mark('generation')
    op.mark('first_text')
    op.issue({ service: 'chat', code: 'public_service_busy', scope: 'global' })
    op.finish({ outcome: 'failed', code: 'stream' })
    t.http.complete(500)
  },
)
await t.shutdown()
assert.equal(blocked, 0)
const body = Buffer.concat(reports)
assert.equal(body.includes('PRIVATE_TEST_SENTINEL'), false)
assert.ok(body.includes(requestId))
const metrics = reports.find(r =>
  r.includes('arms_nodejs_flp_operation_duration_seconds_bucket'),
)
assert.ok(metrics)
assert.equal(metrics.includes(requestId), false)
for (const key of [
  'arms_flp.operation.total',
  'arms_flp.failure.total',
  'arms_flp.public.issue',
  'arms_nodejs_flp_chat_first_text_seconds_bucket',
  ',7.5,8,10,',
]) {
  assert.ok(metrics.includes(key), 'missing wire metric ' + key)
}
