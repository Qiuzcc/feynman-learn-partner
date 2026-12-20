import { createPcmEncoder } from './pcm'

// lib.dom 仅声明了主线程侧的 AudioWorkletNode。
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(
  name: string,
  processor: typeof AudioWorkletProcessor,
): void

class PcmProcessor extends AudioWorkletProcessor {
  private readonly encoder = createPcmEncoder(sampleRate)
  private finished = false

  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      if (data !== 'flush' || this.finished) return
      this.finished = true
      this.send(this.encoder.flush())
      this.port.postMessage('flushed')
    }
  }

  private send(frames: ArrayBuffer[]) {
    for (const frame of frames) this.port.postMessage(frame, [frame])
  }

  process(inputs: Float32Array[][]) {
    if (this.finished) return false
    const mono = inputs[0]?.[0]
    if (mono) this.send(this.encoder.push(mono))
    return true
  }
}

registerProcessor('retelling-pcm', PcmProcessor)
