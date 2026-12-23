import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { withApmFixture } from './apm-fixture.mjs'

async function runtime() {
  const { metrics } = await withApmFixture({}, async ({ origin }) => {
    for (let i = 0; i < 6; i++) {
      await (await fetch(origin)).text()
      await delay(220)
    }
  })
  const body = Buffer.concat(metrics)
  for (const family of [
    'arms_process.cpu.utilization',
    'arms_process.memory.usage',
    'arms_v8js.memory.heap.used',
    'arms_v8js.gc.count',
    'arms_nodejs.eventloop.delay.p99',
    'arms_nodejs.eventloop.utilization',
  ])
    assert.ok(body.includes(family), 'missing ' + family)
  assert.ok(metrics.filter(m => m.includes('arms_process.cpu')).length >= 2)
  const off = await withApmFixture({ enabled: false }, async ({ origin }) =>
    assert.equal(await (await fetch(origin)).text(), 'ok'),
  )
  assert.equal(off.metrics.length + off.metadata.length + off.traces.length, 0)
}
const scenarios = { runtime }
const scenario = process.argv[2]
assert.ok(scenario === 'all' || Object.hasOwn(scenarios, scenario))
for (const [name, test] of Object.entries(scenarios)) {
  if (scenario === 'all' || scenario === name) {
    await test()
    console.log(name, 'OK')
  }
}
