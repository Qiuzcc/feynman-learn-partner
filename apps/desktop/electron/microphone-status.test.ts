import { it, expect, vi } from 'vitest'
import { microphoneStatus, requestMicrophone } from './microphone-status'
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

it('首次录音等待系统确认并重新检查权限', async () => {
  const read = vi
    .fn()
    .mockReturnValueOnce('not-determined')
    .mockReturnValue('granted')
  const ask = vi.fn(async () => true)
  expect(await requestMicrophone(true, read, ask)).toBe('granted')
  expect(ask).toHaveBeenCalledOnce()
  expect(await requestMicrophone(true, read, ask)).toBe('granted')
  expect(ask).toHaveBeenCalledOnce()
})

it('不信任的页面不能申请，已拒绝或受限时不反复请求', async () => {
  const ask = vi.fn(async () => true)
  for (const status of ['denied', 'restricted', 'unknown']) {
    expect(await requestMicrophone(true, () => status, ask)).toBe(status)
  }
  expect(await requestMicrophone(false, () => 'granted', ask)).toBe('unknown')
  expect(ask).not.toHaveBeenCalled()
})

it('未获得系统授权时不允许采集', async () => {
  expect(
    await requestMicrophone(
      true,
      () => 'not-determined',
      async () => true,
    ),
  ).not.toBe('granted')
  expect(
    await requestMicrophone(
      true,
      () => 'not-determined',
      async () => {
        throw Error()
      },
    ),
  ).toBe('unknown')
})
