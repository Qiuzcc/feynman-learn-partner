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
