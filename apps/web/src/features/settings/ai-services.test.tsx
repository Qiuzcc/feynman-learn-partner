import { it, expect, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithRouter } from '@/test/router'
afterEach(() => vi.unstubAllGlobals())
const view = {
  version: 1,
  models: [],
  connections: [],
  conversationDefaults: { modelEntryId: null },
  speechSettings: { providers: [], active: null },
  searchSettings: { providers: [], active: null },
  reusableConnections: [],
  providerPresets: [
    {
      id: 'bailian',
      enabled: true,
      models: [
        { id: 'first' },
        { id: 'second' },
        { id: 'third', family: 'GLM' },
      ],
    },
  ],
}
it('首次接入按目录顺序提交，筛选和收起不丢勾选，失败项可以单独重试', async () => {
  const user = userEvent.setup()
  const sent: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/settings/ai-services')) {
      sent.push(JSON.parse(String(init.body)))
      return Response.json({
        settings: {
          ...view,
          version: 2,
          reusableConnections: [
            {
              provider: 'bailian',
              workspaceId: 'ws',
              connectionId: 'new',
              services: ['models'],
            },
          ],
        },
        results: [
          {
            service: 'models',
            modelId: 'first',
            status: 'saved',
            autoSelected: true,
          },
          { service: 'models', modelId: 'third', status: 'failed' },
        ],
      })
    }
    return Response.json(
      String(url).endsWith('/settings') ? view : { conversations: [] },
    )
  })
  await renderWithRouter({ initialEntries: ['/settings/ai-services'] })
  const first = await screen.findByLabelText('first')
  expect(first).toBeChecked()
  expect(screen.getAllByRole('switch')).toHaveLength(3)
  await user.click(first)
  await user.click(screen.getByText('第三方模型'))
  await user.click(screen.getByRole('checkbox', { name: /third/ }))
  await user.type(screen.getByLabelText('筛选模型'), 'no-match')
  await user.click(screen.getByText(/第三方模型/))
  await user.click(first)
  fireEvent.change(screen.getByLabelText('工作空间 ID'), {
    target: { value: 'ws' },
  })
  expect(screen.getByLabelText('工作空间 ID')).toHaveValue('ws')
  await user.type(screen.getByLabelText('API Key'), 'sk-sp-wrong')
  expect(screen.getByText('测试并保存')).toBeDisabled()
  await user.clear(screen.getByLabelText('API Key'))
  await user.type(screen.getByLabelText('API Key'), 'test')
  expect(screen.getByLabelText('API Key')).toHaveValue('test')
  expect(screen.getByLabelText('工作空间 ID')).toHaveValue('ws')
  expect(screen.getByText('测试并保存')).toBeEnabled()
  await user.click(screen.getByText('测试并保存'))
  await user.click(await screen.findByText('仅重试失败项'))
  expect(screen.getByText('测试并保存')).toBeEnabled()
  await user.click(screen.getByText('测试并保存'))
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[0]).toMatchObject({
    modelIds: ['first', 'third'],
    speech: true,
    webSearch: true,
  })
  expect(sent[1]).toMatchObject({
    modelIds: ['third'],
    speech: false,
    webSearch: false,
    credentials: { shared: { connectionId: 'new' } },
  })
})
