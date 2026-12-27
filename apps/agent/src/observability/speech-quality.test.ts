import { expect, it } from 'vitest'
import { createSpeechQuality } from './speech-quality'

function fixture() {
  let time = 0
  const q = createSpeechQuality(() => time)
  q.mark('ready')
  return {
    q,
    stop(ms: number) {
      time = ms
      q.mark('stop')
      time += 500
      return q.finish('succeeded')
    },
  }
}
it('零帧门槛取 ready 到 stop，封存等待不补时', () => {
  expect([fixture().stop(2999).quality, fixture().stop(3000).quality]).toEqual([
    'unknown',
    'no_audio',
  ])
  const { q } = fixture()
  expect(q.finish('interrupted').quality).toBe('unknown')
  expect(createSpeechQuality(() => 5000).finish('succeeded').quality).toBe(
    'unknown',
  )
})
function measure(value: number, silent = 0, split = false) {
  const { q, stop } = fixture()
  const pcm = Buffer.alloc(128002)
  for (let i = 2 + silent * 640; i < pcm.length; i += 2)
    pcm.writeInt16LE(value, i)
  const data = pcm.subarray(2)
  q.received(data.length)
  const step = split ? 626 : data.length
  for (let i = 0; i < data.length; i += step)
    q.forwarded(data.subarray(i, i + step))
  return stop(4000)
}
it('非零偏移分片与整帧能量等价', () => {
  const split = measure(-300, 198, true)
  expect(split).toEqual({
    ...measure(-300, 198),
    forwardedFrames: Math.ceil(128000 / 626),
  })
  expect(split).toMatchObject({
    quality: 'silent_audio',
    lowEnergyRatio: 0.99,
    audioMs: 4000,
    peak: 300,
  })
  expect(measure(300, 197).quality).toBe('no_transcript')
  expect(measure(32).quality).toBe('silent_audio')
  expect(measure(33).quality).toBe('no_transcript')
  expect(measure(0).zeroRatio).toBe(1)
  expect(split.firstPartialMs).toBeUndefined()
})
it('尾窗按实际点数计权，首事件不被后续字幕覆盖', () => {
  let t = 0
  const q = createSpeechQuality(() => t)
  t = 10
  q.mark('ready')
  t = 12
  q.forwarded(Buffer.alloc(640))
  q.forwarded(Buffer.from([255, 127]))
  t = 20
  q.mark('partial')
  t = 50
  q.mark('partial')
  q.mark('stop')
  t = 65
  q.mark('final')
  q.mark('saved')
  const summary = q.finish('succeeded')
  expect(summary).toMatchObject({
    lowEnergyRatio: 320 / 321,
    quality: 'normal',
    readyMs: 10,
    firstPartialMs: 8,
    firstFinalMs: 53,
    finalizeMs: 15,
    partials: 2,
    finals: 1,
    saved: 1,
  })
  expect(q.finish('failed')).toBe(summary)
  const partial = fixture()
  partial.q.mark('partial')
  expect(partial.stop(5000).quality).toBe('partial_only')
})
it('额度中止造成的转发缺口不算无音频，封存耗时排除结算', () => {
  let t = 0
  const q = createSpeechQuality(() => t)
  q.mark('ready')
  t = 5000
  q.received(640)
  q.mark('quota_stop')
  t = 5010
  q.mark('sealed')
  t = 6000
  expect(q.finish('succeeded')).toMatchObject({
    quality: 'unknown',
    finalizeMs: 10,
  })
})
