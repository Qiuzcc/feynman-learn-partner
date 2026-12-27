import assert from 'node:assert/strict'
import { withApmFixture } from './apm-fixture.mjs'
import { measures } from './apm-measures.mjs'
for (const rootPercent of [100, 0]) {
  const { spans, metrics, traces } = await withApmFixture(
    { rootPercent },
    async ({ origin, waitFor }) => {
      const response = await fetch(origin + '/speech-probe')
      assert.equal(response.status, 200)
      await waitFor(r => r.metrics.some(b => b.includes('flp.speech.quality')))
    },
  )
  const ops = spans.filter(s => s.scope === 'flp')
  assert.equal(ops.length, rootPercent ? 4 : 0)
  if (rootPercent) {
    const server = ops.find(s => s.name === 'retelling.stream')
    const client = ops.find(s => s.name === 'speech.recognize')
    assert.equal(server.attributes['flp.client.permission_after'], 'denied')
    assert.equal(server.attributes['flp.client.sent_bytes'], 96000)
    assert.equal(server.kind, 1)
    assert.equal(client.kind, 2)
    assert.equal(
      client.attributes['server.address'],
      'cn-beijing.maas.aliyuncs.com',
    )
    assert.ok(client.events.some(e => e.name === 'ready'))
    assert.ok(!Buffer.concat(traces).includes('PRIVATE-TEST'))
    assert.equal(server.parent, undefined)
    assert.equal(server.attributes['flp.quality'], 'silent_audio')
    for (const child of ops.filter(s => s !== server)) {
      assert.equal(child.traceId, server.traceId)
      assert.equal(child.parent, server.spanId)
    }
    assert.ok(traces.some(t => t.includes('speech.recognize')))
  }
  assert.ok(
    !Buffer.concat([...metrics, ...traces]).includes('PRIVATE_TEST_SENTINEL'),
  )
  const rows = [...measures(metrics)].filter(m => m.name.includes('flp.'))
  assert.ok(!JSON.stringify(rows).includes('synthetic-probe'))
  const measurement = name =>
    rows.find(m => m.name === 'arms_flp.speech.' + name)
  const quality = measurement('quality')
  assert.equal(quality.value, 1)
  assert.equal(quality.labels.actor, 'member')
  assert.equal(quality.labels.provider, 'bailian')
  assert.equal(quality.labels.quality, 'silent_audio')
  assert.equal(measurement('disconnect').labels.reason, 'normal')
  assert.equal(measurement('connections.active').value, 0)
  for (const name of ['ready', 'finalize', 'audio_duration']) {
    for (const suffix of ['bucket', 'count', 'sum'])
      assert.ok(
        Buffer.concat(metrics).includes(
          'arms_nodejs_flp_speech_' + name + '_seconds_' + suffix,
        ),
        name + ' ' + suffix,
      )
  }
  console.log('speech probe', rootPercent, [...new Set(rows.map(m => m.name))])
}
