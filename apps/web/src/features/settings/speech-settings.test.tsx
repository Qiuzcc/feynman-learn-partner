import { PageReadyContext } from '@/components/workspace/page-ready'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, expect, vi, afterEach } from 'vitest'
import { SpeechSettings } from './speech-settings'
afterEach(() => vi.unstubAllGlobals())
const settings = {
  version: 2,
  models: [],
  connections: [],
  providerPresets: [],
  searchSettings: { providers: [] },
  reusableConnections: [],
  speechSettings: {
    active: 'bailian',
    providers: [
      { provider: 'bailian', configured: true, workspaceId: 'ws-1' },
      { provider: 'volcengine', configured: false },
    ],
  },
}
function show(ready: (() => void) | null = null) {
  const transport = vi.fn<typeof fetch>(async (_, init) =>
    init?.method === 'PUT'
      ? Response.json({
          settings: { ...settings, version: 3 },
          results: [{ service: 'speech', status: 'saved' }],
        })
      : Response.json(settings),
  )
  vi.stubGlobal('fetch', transport)
  render(
    <PageReadyContext.Provider value={ready}>
      <SpeechSettings />
    </PageReadyContext.Provider>,
    { wrapper: withWorkspaceScope() },
  )
  return transport
}
it('只有已接入的服务可选，追加语音只发送该服务密钥', async () => {
  const user = userEvent.setup(),
    ready = vi.fn(),
    transport = show(ready)
  expect(ready).not.toHaveBeenCalled()
  await waitFor(() => expect(ready).toHaveBeenCalledOnce())
  expect(await screen.findByRole('radio')).toBeChecked()
  await user.click(screen.getByRole('button', { name: /火山引擎/ }))
  expect(screen.queryByLabelText('工作空间 ID')).toBeNull()
  await user.type(screen.getByLabelText('API Key'), 'demo')
  await user.click(screen.getByText('测试并接入'))
  await waitFor(() => expect(screen.queryByLabelText('API Key')).toBeNull())
  const writes = transport.mock.calls.filter(
    ([, init]) => init?.method !== 'GET',
  )
  expect(writes).toHaveLength(1)
  expect(writes[0]?.[0]).toBe(location.origin + '/settings/ai-services')
  expect(writes[0]?.[1]?.method).toBe('PUT')
  expect(JSON.parse(String(writes[0]?.[1]?.body))).toEqual({
    action: 'add',
    service: 'speech',
    provider: 'volcengine',
    credential: { apiKey: 'demo' },
  })
  expect(screen.getByRole('radio')).toBeChecked()
})
it('换密钥时不回填，阻止套餐，取消会丢弃输入', async () => {
  const user = userEvent.setup(),
    transport = show()
  const changeKey = await screen.findByText('更换密钥')
  const before = transport.mock.calls.length
  await user.click(changeKey)
  await user.type(screen.getByLabelText('API Key'), 'sk-sp-fake')
  expect(screen.getByText('测试并更换')).toBeDisabled()
  await user.click(screen.getByText('取消'))
  await user.click(screen.getByText('更换密钥'))
  expect(transport).toHaveBeenCalledTimes(before)
  expect(screen.getByLabelText('API Key')).toHaveValue('')
  expect(
    transport.mock.calls.filter(([, init]) => init?.method !== 'GET'),
  ).toHaveLength(0)
})
it('重新测试不发送凭据', async () => {
  const transport = show()
  await userEvent.click(await screen.findByText('重新测试'))
  const writes = transport.mock.calls.filter(
    ([, init]) => init?.method !== 'GET',
  )
  expect(writes).toHaveLength(1)
  expect(writes[0]?.[0]).toBe(location.origin + '/settings/ai-services')
  expect(writes[0]?.[1]?.method).toBe('PUT')
  expect(JSON.parse(String(writes[0]?.[1]?.body))).toEqual({
    action: 'retest',
    provider: 'bailian',
    service: 'speech',
  })
})
