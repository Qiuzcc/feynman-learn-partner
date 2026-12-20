import { expect, it } from 'vitest'

import { createPcmEncoder } from './pcm'

function encode(samples: Float32Array, rate: number, blockLength: number) {
  const encoder = createPcmEncoder(rate)
  const frames: ArrayBuffer[] = []
  for (let i = 0; i < samples.length; i += blockLength) {
    frames.push(...encoder.push(samples.subarray(i, i + blockLength)))
  }
  return frames.concat(encoder.flush())
}

function encodedBytes(rate: number, seconds: number) {
  return encode(new Float32Array(rate * seconds), rate, 128).reduce(
    (bytes, frame) => bytes + frame.byteLength,
    0,
  )
}

it('跨处理块保持采样时长', () => expect(encodedBytes(44100, 1)).toBe(32000))

it('44.1 kHz 在不同位置切块得到相同采样结果', () => {
  const input = Float32Array.from({ length: 4411 }, (_, i) => Math.sin(i / 7))
  const chunked = encode(input, 44100, 128)
  expect(chunked).toHaveLength(1)
  expect(new Uint8Array(chunked[0])).toEqual(
    new Uint8Array(encode(input, 44100, input.length)[0]),
  )
})

it('48 kHz 每 100 ms 输出一帧，停止时只冲刷一次残帧', () => {
  const encoder = createPcmEncoder(48000)
  const frames = encoder.push(new Float32Array(9603).fill(1))
  expect(frames.map(frame => frame.byteLength)).toEqual([3200, 3200])
  expect(new Uint8Array(encoder.flush()[0])).toEqual(Uint8Array.of(255, 127))
  expect(encoder.flush()).toEqual([])
})

it('转换为有符号小端 PCM16 时限幅', () => {
  const [frame] = encode(Float32Array.of(-2, -0.5, 0, 0.5, 2), 16000, 2)
  expect([...new Uint8Array(frame)]).toEqual([
    0, 128, 0, 192, 0, 0, 0, 64, 255, 127,
  ])
})
