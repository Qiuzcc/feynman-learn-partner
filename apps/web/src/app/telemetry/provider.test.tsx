import { render, screen, act, fireEvent } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TelemetryProvider } from './provider'
import { DiagnosticsChoice } from './consent'
import { createRuntime } from './runtime'
function setup() {
  localStorage.clear()
  const adapter = { reportError: vi.fn(), stop: vi.fn() }
  const load = vi.fn(async () => adapter)
  const runtime = createRuntime({
    desktop: false,
    readWeb: async () => ({
      enabled: true,
      deploymentMode: 'dev',
      release: 'web-1234567890abcdef',
      endpoint:
        'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
    }),
    load,
  })
  render(
    <TelemetryProvider runtime={runtime}>
      <DiagnosticsChoice />
    </TelemetryProvider>,
  )
  return { runtime, load, adapter }
}
it('requires explicit consent, other tab can revoke immediately', async () => {
  const { runtime, load, adapter } = setup()
  expect(screen.queryByRole('checkbox')).toBeNull()
  await act(() => runtime.start())
  expect(load).not.toHaveBeenCalled()
  const toggle = screen.getByRole('checkbox', { name: '发送诊断数据' })
  await act(async () => {
    fireEvent.click(toggle)
  })
  expect(toggle).toBeChecked()
  expect(load).toHaveBeenCalledOnce()
  act(() => {
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage'))
  })
  expect(toggle).not.toBeChecked()
  expect(adapter.stop).toHaveBeenCalledOnce()
})
it('storage failure stays off', async () => {
  const { runtime } = setup()
  await act(() => runtime.start())
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error()
  })
  fireEvent.click(screen.getByRole('checkbox'))
  expect(runtime.allowed()).toBe(false)
})
