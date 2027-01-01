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
      return Response.json(
        {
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
        },
        { status: 422 },
      )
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
  expect(screen.getByText(/需先在阿里云百炼控制台开通/)).toBeVisible()
  await user.click(screen.getByRole('checkbox', { name: /third/ }))
  await user.type(screen.getByLabelText('筛选模型'), 'no-match')
  await user.click(screen.getByText('第三方模型', { selector: 'summary' }))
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
it('火山按开关独立收集密钥，切换卡片保留本次选择', async () => {
  const user = userEvent.setup()
  const sent: unknown[] = []
  const settings = {
    ...view,
    providerPresets: [
      ...view.providerPresets,
      {
        id: 'volcengine',
        enabled: true,
        models: [
          { id: 'seed' },
          { id: 'glm-5-4-261123', displayName: 'GLM-5.4', family: 'GLM' },
        ],
      },
    ],
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/settings/ai-services')) {
      sent.push(JSON.parse(String(init.body)))
      return Response.json({
        settings,
        results: [{ service: 'speech', status: 'saved' }],
      })
    }
    return Response.json(
      String(url).endsWith('/settings') ? settings : { conversations: [] },
    )
  })
  await renderWithRouter({ initialEntries: ['/settings/ai-services'] })
  await user.click(await screen.findByRole('radio', { name: /火山引擎/ }))
  expect(screen.getByText(/在火山方舟控制台开通所选模型的服务/)).toBeVisible()
  await user.click(screen.getByText('第三方模型'))
  expect(screen.queryByText(/需先在阿里云百炼控制台开通/)).toBeNull()
  expect(screen.getByLabelText('方舟 API Key')).toHaveAccessibleDescription(
    /Agent Plan/,
  )
  expect(screen.getByLabelText('豆包搜索 API Key')).toHaveAccessibleDescription(
    /订阅密钥/,
  )
  fireEvent.change(screen.getByLabelText('豆包语音 API Key'), {
    target: { value: 'test-voice' },
  })
  await user.click(screen.getByRole('switch', { name: '大语言模型' }))
  expect(screen.queryByText(/火山方舟控制台/)).toBeNull()
  await user.click(screen.getByRole('switch', { name: '联网搜索' }))
  await user.click(screen.getByRole('radio', { name: /阿里云/ }))
  expect(screen.getByLabelText('API Key')).toHaveValue('')
  await user.click(screen.getByRole('radio', { name: /火山引擎/ }))
  expect(screen.queryByLabelText('豆包搜索 API Key')).toBeNull()
  expect(screen.queryByLabelText('方舟 API Key')).toBeNull()
  await user.click(screen.getByText('测试并保存'))
  await waitFor(() =>
    expect(sent).toEqual([
      {
        provider: 'volcengine',
        modelIds: [],
        speech: true,
        webSearch: false,
        credentials: { speech: { apiKey: 'test-voice' } },
      },
    ]),
  )
})

it('概览重测时按供应商区分同一类服务的通过和失败项', async () => {
  const user = userEvent.setup()
  const versions: string[] = []
  let version = view.version
  const settings = {
    ...view,
    searchSettings: {
      active: 'bailian',
      providers: ['bailian', 'volcengine'].map(provider => ({
        provider,
        status: 'connected',
        configured: true,
      })),
    },
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).endsWith('/settings/ai-services')) {
      const { provider } = JSON.parse(String(init.body))
      versions.push(new Headers(init.headers).get('If-Match')!)
      const status = provider === 'bailian' ? 'saved' : 'failed'
      return Response.json({
        settings: { ...settings, version: ++version },
        results: [{ service: 'webSearch', status }],
      })
    }
    return Response.json(
      String(url).endsWith('/settings') ? settings : { conversations: [] },
    )
  })
  await renderWithRouter({ initialEntries: ['/settings/ai-services'] })
  await user.click(await screen.findByRole('button', { name: '重新测试' }))
  await screen.findByText(/1 项未通过/)
  expect(versions).toEqual(['"1"', '"2"'])
  expect(
    screen.getByText('联网搜索 · 阿里云百炼').closest('li'),
  ).toHaveTextContent('测试通过')
  expect(
    screen.getByText('联网搜索 · 火山引擎').closest('li'),
  ).toHaveTextContent('未通过')
})
