import { expect, it, vi } from 'vitest'
import { createRecordingDiagnostics } from './recording-diagnostics'
export function fixture() {
  let t = 0
  const trace = {
    active: () => true,
    bind: vi.fn(),
    permission: vi.fn(async () => 'denied' as const),
    finish: vi.fn(),
  }
  const diag = createRecordingDiagnostics(trace, () => t)
  return {
    trace,
    diag,
    time: (n: number) => {
      t = n
    },
  }
}
it('只把成功发送的帧计入停止快照，尾句计入最终结果', async () => {
  const { trace, diag, time } = fixture()
  diag.samplePermission('before')
  await Promise.resolve()
  diag.capture()
  diag.sent(320)
  time(1000)
  diag.stopCapture()
  time(2000)
  expect(diag.snapshot()).toMatchObject({
    permissionBefore: 'denied',
    captureMs: 1000,
    sentFrames: 1,
    sentBytes: 320,
    receivedFinal: 0,
  })
  diag.received('confirmed')
  diag.finish()
  diag.finish()
  expect(trace.finish).toHaveBeenCalledOnce()
  expect(trace.finish.mock.calls[0][0].receivedFinal).toBe(1)
})
it('仅连续可见满一秒才判定缺少渲染，隐藏或旧草稿不产生证据', () => {
  const displays = [999, 1000].map(ms => {
    const { diag, trace, time } = fixture()
    diag.observeDisplay(true, true)
    diag.rendered()
    diag.received('partial')
    time(ms)
    diag.finish()
    return trace.finish.mock.calls[0][1]
  })
  expect(displays).toEqual(['unknown', 'render_missing'])
  const { trace, diag } = fixture()
  diag.observeDisplay(false, true)
  diag.received('confirmed')
  diag.rendered()
  diag.finish()
  expect(trace.finish.mock.calls[0][1]).toBe('hidden')
})
it('停止后收到尾句也能观察首次显示', () => {
  const { trace, diag, time } = fixture()
  diag.capture()
  diag.observeDisplay(true, true)
  time(100)
  diag.stopCapture()
  diag.received('confirmed')
  time(130)
  diag.rendered()
  diag.finish()
  expect(trace.finish).toHaveBeenCalledWith(
    expect.objectContaining({ rendered: true, firstRenderMs: 130 }),
    'rendered',
  )
})
it('权限等待超时与启动失败分别上报', () => {
  for (const state of ['timeout', 'failed'] as const) {
    const { trace, diag } = fixture()
    diag.captureResult(state)
    diag.finish()
    expect(trace.finish.mock.calls[0][0].captureResult).toBe(state)
  }
})
