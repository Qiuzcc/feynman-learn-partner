import { it, expect, vi } from 'vitest'
import { microphoneStatus } from './microphone-status'
it('仅允许受信主帧只读查询，异常返回未知', () => {
  const read = vi.fn(() => 'not-determined')
  expect(microphoneStatus(false, 'darwin', read)).toBe('unknown')
  expect(microphoneStatus(true, 'win32', read)).toBe('unknown')
  expect(read).not.toHaveBeenCalled()
  expect(microphoneStatus(true, 'darwin', read)).toBe('not-determined')
  expect(
    microphoneStatus(true, 'darwin', () => {
      throw Error()
    }),
  ).toBe('unknown')
})
