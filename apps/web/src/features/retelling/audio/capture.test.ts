import { afterEach, expect, it, vi } from 'vitest'

import { startCapture } from './capture'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function devices() {
  const controller = new AbortController()
  const track = Object.assign(new EventTarget(), {
    stop: vi.fn(),
    readyState: 'live',
  })
  const stream = { getTracks: () => [track] }
  const getUserMedia = vi.fn(async () => stream)
  const source = { connect: vi.fn(), disconnect: vi.fn() }
  const addModule = vi.fn(async () => {})
  const close = vi.fn(async () => {})
  const port = {
    postMessage: vi.fn(),
    onmessage: null as ((event: { data: unknown }) => void) | null,
    close: vi.fn(),
  }
  const processor = Object.assign(new EventTarget(), {
    port,
    disconnect: vi.fn(),
    connect: vi.fn(),
  })
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal(
    'AudioContext',
    class {
      audioWorklet = { addModule }
      createMediaStreamSource = () => source
      resume = async () => {}
      close = close
    },
  )
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      constructor() {
        return processor
      }
    },
  )
  const onFrame = vi.fn()
  const start = () => startCapture(onFrame, controller.signal)
  return {
    controller,
    track,
    stream,
    getUserMedia,
    addModule,
    source,
    processor,
    port,
    close,
    start,
    onFrame,
  }
}

async function trackStopsAfterAbort() {
  const { controller, track, stream, getUserMedia, start } = devices()
  const grant = Promise.withResolvers<typeof stream>()
  getUserMedia.mockReturnValue(grant.promise)
  const pending = start()
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  grant.resolve(stream)
  await grant.promise
  return track.stop.mock.calls.length
}

it('迟到的麦克风授权也会释放轨道', async () =>
  expect(await trackStopsAfterAbort()).toBe(1))

it('停止等待处理器确认，送出残帧后才释放资源，重复停止只执行一次', async () => {
  const { start, onFrame, port, close, track, processor, source } = devices()
  const capture = await start()
  const stops = [capture.stop(), capture.stop()]
  expect(port.postMessage).toHaveBeenCalledExactlyOnceWith('flush')
  expect(track.stop).not.toHaveBeenCalled()
  const tail = new ArrayBuffer(20)
  port.onmessage?.({ data: tail })
  port.onmessage?.({ data: 'flushed' })
  await Promise.all(stops)
  expect(onFrame).toHaveBeenCalledExactlyOnceWith(tail)
  expect(close).toHaveBeenCalledOnce()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(source.disconnect).toHaveBeenCalledOnce()
  expect(processor.disconnect).toHaveBeenCalledOnce()
  expect(port.close).toHaveBeenCalledOnce()
  expect(await capture.interrupted).toBeUndefined()
})

it('取消正在冲刷的采集立即关闭并丢弃滞留帧', async () => {
  const { controller, start, port, onFrame, track } = devices()
  const capture = await start()
  const stopped = capture.stop()
  const deliver = port.onmessage
  controller.abort()
  deliver?.({ data: new ArrayBuffer(20) })
  await stopped
  expect(track.stop).toHaveBeenCalledOnce()
  expect(onFrame).not.toHaveBeenCalled()
  expect(await capture.interrupted).toBeUndefined()
})

it('设备拔出时通知调用方并释放轨道', async () => {
  const { start, track, close } = devices()
  const capture = await start()
  track.dispatchEvent(new Event('ended'))
  expect(await capture.interrupted).toBeInstanceOf(Error)
  await capture.stop()
  expect(close).toHaveBeenCalledOnce()
  expect(track.stop).toHaveBeenCalledOnce()
})

it('处理器不回应冲刷也不会一直占用麦克风', async () => {
  vi.useFakeTimers()
  const { start, track } = devices()
  const capture = await start()
  const stopping = capture.stop()
  await vi.runAllTimersAsync()
  await stopping
  expect(track.stop).toHaveBeenCalledOnce()
  expect(await capture.interrupted).toBeInstanceOf(Error)
})

it('工作模块加载中取消会立即释放已获得的轨道', async () => {
  const { controller, start, track, addModule, close } = devices()
  const loading = Promise.withResolvers<void>()
  addModule.mockReturnValue(loading.promise)
  const pending = start()
  await vi.waitFor(() => expect(addModule).toHaveBeenCalledOnce())
  controller.abort()
  expect(track.stop).toHaveBeenCalledOnce()
  loading.resolve()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(close).toHaveBeenCalledOnce()
})

it('拒绝授权时不透传设备信息', async () => {
  const { start, getUserMedia } = devices()
  getUserMedia.mockRejectedValue(new DOMException('private', 'NotAllowedError'))
  await expect(start()).rejects.toMatchObject({
    message: expect.not.stringContaining('private'),
  })
})

it('不安全来源不会获取音频', async () => {
  const { start, getUserMedia } = devices()
  vi.stubGlobal('isSecureContext', false)
  await expect(start()).rejects.toThrow()
  expect(getUserMedia).not.toHaveBeenCalled()
})

it.each(['denied', 'restricted', 'unknown', 'not-determined'])(
  '桌面麦克风状态 %s 时不启动采集',
  async status => {
    const { start, getUserMedia } = devices()
    vi.stubGlobal('desktopMicrophone', { request: async () => status })
    await expect(start()).rejects.toMatchObject({
      name: 'MicrophoneError',
      reason:
        status === 'denied' || status === 'restricted'
          ? 'permission_' + status
          : 'permission_unknown',
    })
    expect(getUserMedia).not.toHaveBeenCalled()
  },
)

it('等待系统授权期间退出，迟到的许可不会打开设备', async () => {
  const { start, controller, getUserMedia } = devices()
  const grant = Promise.withResolvers<string>()
  vi.stubGlobal('desktopMicrophone', { request: () => grant.promise })
  const pending = start()
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  grant.resolve('granted')
  await grant.promise
  expect(getUserMedia).not.toHaveBeenCalled()
})

it('macOS 明确允许后才开启音轨', async () => {
  const { start, controller, getUserMedia } = devices()
  const grant = Promise.withResolvers<string>()
  vi.stubGlobal('desktopMicrophone', { request: () => grant.promise })
  const pending = start()
  expect(getUserMedia).not.toHaveBeenCalled()
  grant.resolve('granted')
  await pending
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true })
  controller.abort()
})
