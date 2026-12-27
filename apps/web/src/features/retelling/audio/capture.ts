import workletUrl from './pcm.worklet.ts?worker&url'

declare global {
  interface Window {
    desktopMicrophone?: { request(): Promise<unknown> }
  }
}

export class MicrophoneError extends Error {
  constructor(
    message: string,
    reason: MicrophoneError['reason'] = 'capture_failed',
  ) {
    super(message)
    this.reason = reason
  }
  readonly reason:
    | 'permission_denied'
    | 'permission_restricted'
    | 'permission_unknown'
    | 'capture_failed'
  override name = 'MicrophoneError'
}

async function authorize(request: () => Promise<unknown>) {
  let status: unknown
  try {
    status = await request()
  } catch {
    status = 'unknown'
  }
  if (status === 'granted') return
  if (status === 'denied')
    throw new MicrophoneError(
      '请在 macOS「系统设置 → 隐私与安全性 → 麦克风」中允许费曼学习搭档，然后完全退出并重新打开应用。',
      'permission_denied',
    )
  if (status === 'restricted')
    throw new MicrophoneError(
      '系统限制了麦克风访问，请检查屏幕使用时间或联系设备管理员。',
      'permission_restricted',
    )
  throw new MicrophoneError(
    '未能确认麦克风授权，请检查 macOS 麦克风设置后重试。',
    'permission_unknown',
  )
}

export async function startCapture(
  onFrame: (pcm: ArrayBuffer) => void,
  signal: AbortSignal,
): Promise<{ stop(): Promise<void>; interrupted: Promise<Error | undefined> }> {
  signal.throwIfAborted()
  if (!globalThis.isSecureContext) {
    throw new Error('请使用 HTTPS 或本机地址访问，再开启麦克风。')
  }
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.AudioWorkletNode) {
    throw new Error('当前浏览器不支持录音，请更换浏览器。')
  }

  let tracks: MediaStreamTrack[] = []
  let context: AudioContext | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let processor: AudioWorkletNode | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let released = false
  let resolveEnd: (reason?: Error) => void
  const interrupted = new Promise<Error | undefined>(resolve => {
    resolveEnd = resolve
  })

  const abort = () => release()
  const disconnected = () =>
    release(new Error('麦克风已断开，请重新连接后补讲。'))
  const failed = () => release(new Error('录音中断，请重新开始并补讲。'))

  function release(reason?: Error) {
    if (released) return
    released = true
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    source?.disconnect()
    if (processor) {
      processor.removeEventListener('processorerror', failed)
      processor.port.onmessage = null
      processor.port.close()
      processor.disconnect()
    }
    for (const track of tracks) {
      track.removeEventListener('ended', disconnected)
      track.stop()
    }
    if (context) {
      void context.close().then(
        () => resolveEnd(reason),
        () => resolveEnd(reason),
      )
    } else {
      resolveEnd(reason)
    }
  }

  async function start() {
    if (window.desktopMicrophone) {
      await authorize(window.desktopMicrophone.request)
      signal.throwIfAborted()
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    tracks = stream.getTracks()
    if (released) {
      for (const track of tracks) track.stop()
      return
    }
    for (const track of tracks) track.addEventListener('ended', disconnected)
    if (!tracks.length || tracks.some(track => track.readyState === 'ended')) {
      disconnected()
      return
    }

    context = new AudioContext()
    await Promise.all([
      context.resume(),
      context.audioWorklet.addModule(workletUrl),
    ])
    if (released) return
    processor = new AudioWorkletNode(context, 'retelling-pcm', {
      channelCount: 1,
      channelCountMode: 'explicit',
      numberOfOutputs: 0,
    })
    processor.addEventListener('processorerror', failed)
    processor.port.onmessage = ({ data }) => {
      if (released) return
      if (data === 'flushed') release()
      else if (data instanceof ArrayBuffer) {
        try {
          onFrame(data)
        } catch {
          failed()
        }
      }
    }
    source = context.createMediaStreamSource(stream)
    source.connect(processor)
  }

  signal.addEventListener('abort', abort, { once: true })
  try {
    // 用户可能不回应授权弹窗，取消时无需等到 getUserMedia 返回。
    await Promise.race([start(), interrupted])
  } catch (error) {
    if (!released) {
      const denied =
        error instanceof DOMException && error.name === 'NotAllowedError'
      release(
        error instanceof MicrophoneError
          ? error
          : new MicrophoneError(
              denied
                ? '请在系统和浏览器中允许使用麦克风。'
                : '无法启动录音，请检查麦克风后重试。',
              denied ? 'permission_denied' : 'capture_failed',
            ),
      )
    }
  }
  if (released) {
    const error = await interrupted
    signal.throwIfAborted()
    throw error
  }

  return {
    interrupted,
    async stop() {
      if (!released && timer === undefined) {
        timer = setTimeout(failed, 1500)
        processor?.port.postMessage('flush')
      }
      await interrupted
    },
  }
}
