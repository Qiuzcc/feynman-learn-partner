import { withWorkspaceScope } from '@/test/workspace-scope'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, expect, vi, afterEach } from 'vitest'
import { WebSearchSettings } from './web-search-settings'
afterEach(() => vi.unstubAllGlobals())
const settings = {
  version: 1,
  models: [],
  connections: [],
  providerPresets: [{ id: 'bailian', models: [] }],
  speechSettings: { providers: [] },
  reusableConnections: [],
  searchSettings: {
    active: 'deepseek',
    providers: [
      { provider: 'deepseek', configured: true },
      { provider: 'bailian', configured: true },
    ],
  },
}
it('搜索单选只预览，取消不请求，切换失败保留原供应商', async () => {
  const user = userEvent.setup()
  const transport = vi.fn<typeof fetch>(async (_, init) =>
    init?.method === 'PUT'
      ? Response.json(
          {
            settings,
            results: [
              {
                service: 'webSearch',
                status: 'failed',
                errorCode: 'permission',
              },
            ],
          },
          { status: 422 },
        )
      : Response.json(settings),
  )
  vi.stubGlobal('fetch', transport)
  render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })
  const ali = await screen.findByRole('radio', { name: /阿里云百炼/ })
  const before = transport.mock.calls.length
  await user.click(ali)
  await user.click(screen.getByText('取消'))
  expect(transport).toHaveBeenCalledTimes(before)
  expect(
    transport.mock.calls.filter(([, init]) => init?.method !== 'GET'),
  ).toHaveLength(0)
  expect(screen.getByRole('radio', { name: /DeepSeek/ })).toBeChecked()
  await user.click(ali)
  await user.click(screen.getByText('测试并切换'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/未通过/)
  expect(screen.getByText('当前使用').closest('label')).toHaveTextContent(
    'DeepSeek',
  )
  const writes = transport.mock.calls.filter(
    ([, init]) => init?.method !== 'GET',
  )
  expect(writes).toHaveLength(1)
  expect(writes[0]?.[0]).toBe(location.origin + '/settings/ai-services')
  expect(writes[0]?.[1]?.method).toBe('PUT')
  expect(JSON.parse(String(writes[0]?.[1]?.body))).toEqual({
    action: 'switch',
    service: 'webSearch',
    provider: 'bailian',
  })
})
it('未接入时没有单选项，接入表单只向所选平台提交', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      ...settings,
      searchSettings: { active: null, providers: [] },
    }),
  )
  render(<WebSearchSettings />, { wrapper: withWorkspaceScope() })
  await screen.findByText(/尚未接入/)
  expect(screen.queryByRole('radio')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /阿里云百炼/ }))
  expect(screen.getByLabelText('API Key')).toHaveAttribute('type', 'password')
  expect(screen.getByLabelText('工作空间 ID')).toBeInTheDocument()
})
