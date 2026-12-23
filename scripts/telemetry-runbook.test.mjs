import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const policies = [
  '每 30 秒探测，连续 3 次失败',
  '5 分钟成功加失败 ≥ 30 且失败率 ≥ 10%',
  '10 分钟首文本 ≥ 30 且 P95 > 8 秒，或成功加失败加中断 ≥ 30 且中断占比 ≥ 10%',
  '同版本同组 10 分钟 ≥ 3 个会话',
  '全站额度耗尽首次通知，当天合并。繁忙 5 分钟 ≥ 5 次',
  '已开启且有流量时 5 分钟无数据或持续丢弃',
]
const denominator = ({ failed = 0, succeeded = 0 }) => failed + succeeded
const fires = (failed, succeeded) =>
  failed + succeeded >= 30 && failed / (failed + succeeded) >= 0.1
const gap = ({ enabled, traffic, minutes, dropping }) =>
  enabled && traffic && (minutes >= 5 || dropping)
function evaluateWindow(samples, policy = fires) {
  let active = false,
    bad = 0,
    ok = 0,
    last = -Infinity,
    notices = 0,
    state = 'normal'
  for (const [minute, s] of samples.entries()) {
    if (!s || denominator(s) < 30) {
      bad = ok = 0
      state = 'missing'
      continue
    }
    if (policy(s.failed, s.succeeded)) {
      bad++
      ok = 0
      if (bad >= 2) {
        if (minute - last >= 15) {
          notices++
          last = minute
        }
        state = 'firing'
        active = true
      }
    } else {
      bad = 0
      ok++
      if (active && ok >= 3) {
        active = false
        state = 'recovered'
      }
    }
  }
  return { state, notices }
}
test('runbook threshold table and rollback', () => {
  const doc = readFileSync(
    new URL('../docs/operations/production-observability.md', import.meta.url),
    'utf8',
  )
  for (const term of [
    ...policies,
    '15 分钟',
    '连续 3 轮',
    'node dist/backend.mjs',
    'AppNotReady',
    '70%',
    '90%',
    'ARMS_LICENSE_KEY',
    'X-Request-Id',
    'arms_flp.operation.total',
    'arms_nodejs_flp_chat_first_text_seconds_bucket',
  ])
    assert.ok(doc.includes(term), term)
})
test('count only failures and successes, distinguish missing samples', () => {
  const bad = { failed: 3, succeeded: 27 },
    ok = { failed: 0, succeeded: 30 }
  assert.equal(fires(2, 18), false)
  assert.equal(fires(3, 27), true)
  assert.equal(denominator({ rejected: 100 }), 0)
  assert.equal(gap({ enabled: false, traffic: true, minutes: 5 }), false)
  assert.equal(gap({ enabled: true, traffic: false, minutes: 15 }), false)
  assert.equal(gap({ enabled: true, traffic: true, minutes: 5 }), true)
  assert.deepEqual(evaluateWindow([bad, bad, bad]), {
    state: 'firing',
    notices: 1,
  })
  assert.equal(evaluateWindow([bad, bad, ok, ok, null]).state, 'missing')
  assert.equal(evaluateWindow([bad, bad, ok, ok, ok]).state, 'recovered')
  assert.equal(evaluateWindow(Array(17).fill(bad)).notices, 2)
})
