const SAMPLE_RATE = 16000
const FRAME_BYTES = 3200

export function createPcmEncoder(rate: number) {
  if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('无效采样率')

  let frame = new DataView(new ArrayBuffer(FRAME_BYTES))
  let offset = 0
  let weight = 0
  let sum = 0

  function write(value: number, frames: ArrayBuffer[]) {
    const sample = Math.max(-1, Math.min(1, value))
    frame.setInt16(
      offset,
      Math.round(sample * (sample < 0 ? 32768 : 32767)),
      true,
    )
    offset += 2
    if (offset === FRAME_BYTES) {
      frames.push(frame.buffer)
      frame = new DataView(new ArrayBuffer(FRAME_BYTES))
      offset = 0
    }
  }

  return {
    push(samples: Float32Array): ArrayBuffer[] {
      const frames: ArrayBuffer[] = []
      // 用整数时间单位对输出采样窗口加权平均，跨块保留未完成的窗口。
      // 一个输入样本占 16000 单位，一个输出样本占 rate 单位。
      for (const sample of samples) {
        let remaining = SAMPLE_RATE
        while (remaining > 0) {
          const part = Math.min(rate - weight, remaining)
          sum += sample * part
          weight += part
          remaining -= part
          if (weight === rate) {
            write(sum / rate, frames)
            weight = sum = 0
          }
        }
      }
      return frames
    },
    flush(): ArrayBuffer[] {
      const frames: ArrayBuffer[] = []
      if (weight >= rate / 2) write(sum / weight, frames)
      if (offset) frames.push(frame.buffer.slice(0, offset))
      offset = weight = sum = 0
      return frames
    },
  }
}
