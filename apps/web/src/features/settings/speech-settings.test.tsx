import type { SpeechSettingsResponse } from '@feynman-learn-partner/contracts'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '@/test/router'

function snapshot(
  workspaceId: string | null = null,
  resourceId: string | null = null,
): SpeechSettingsResponse {
  return {
    version: 7,
    active: workspaceId ? 'bailian' : null,
    providers: [
      {
        provider: 'bailian',
        displayName: '阿里云百炼',
        modelLabel: '北京模型',
        apiKeyUrl: 'https://example.org/bailian/key',
        docsUrl: 'https://example.org/bailian/docs',
        configured: !!workspaceId,
        workspaceId,
      },
      {
        provider: 'volcengine',
        displayName: '火山引擎',
        modelLabel: '流式模型',
        apiKeyUrl: 'https://example.org/volc/key',
        docsUrl: 'https://example.org/volc/docs',
        configured: !!resourceId,
        resourceId,
        defaultResourceId: 'hour',
        resourceOptions: [
          { id: 'concurrent', label: '并发版' },
          { id: 'hour', label: '小时版' },
        ],
      },
    ],
  }
}

function server(initial = snapshot(), signedIn = true) {
  vi.stubGlobal('scrollTo', vi.fn())
  const speech = vi
    .fn<(init: RequestInit) => Promise<Response>>()
    .mockImplementation(async () => Response.json(initial))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    switch (new URL(url, location.origin).pathname) {
      case '/auth/get-session':
        return Response.json(
          signedIn
            ? { user: { id: 'a', name: 'Alice', email: 'a@example.org' } }
            : null,
        )
      case '/identity':
        return Response.json({ userId: 'a' })
      case '/auth/sign-in/email':
        signedIn = true
        return Response.json({})
      case '/auth/registration-status':
        return Response.json({ open: false })
      case '/conversations':
        return Response.json({ conversations: [] })
      case '/settings/speech':
        return speech(init)
      default:
        return new Response(null, { status: 404 })
    }
  })
  return speech
}

afterEach(() => {
  vi.unstubAllGlobals()
  sessionStorage.clear()
  localStorage.clear()
})

const ali = () => screen.getByRole('form', { name: /百炼/ })
const volc = () => screen.getByRole('form', { name: /火山/ })
const key = (form: HTMLElement) => within(form).getByLabelText('API Key')
const save = (form: HTMLElement) => within(form).getByRole('button')
const active = () =>
  screen.getByRole('form', { current: true }).getAttribute('name')

async function openSettings() {
  const user = userEvent.setup()
  await renderWithRouter({
    initialEntries: ['/settings/appearance'],
    liveSession: true,
  })
  await user.click(await screen.findByRole('tab', { name: /语音/ }))
  await screen.findByRole('form', { name: /百炼/ })
  return user
}

it('百炼配置成功后密钥不回填', async () => {
  const speech = server()
  const user = await openSettings()
  expect(save(ali())).toBeDisabled()
  fireEvent.change(key(ali()), { target: { value: 'test-key' } })
  expect(save(ali())).toBeDisabled()
  fireEvent.change(within(ali()).getByRole('textbox'), {
    target: { value: 'ws-test' },
  })
  speech.mockResolvedValueOnce(
    Response.json({ ...snapshot('ws-test'), version: 8 }),
  )
  expect(save(ali())).toBeEnabled()
  await user.click(save(ali()))
  await waitFor(() => expect(active()).toBe('bailian'))
  expect(key(ali())).toHaveValue('')
  const [[get], [put]] = speech.mock.calls
  expect(get.method).toBe('GET')
  expect(put.method).toBe('PUT')
  expect(new Headers(put.headers).get('If-Match')).toBe('"7"')
  expect(new Headers(put.headers).get('X-Expected-User-Id')).toBe('a')
  expect(JSON.parse(String(put.body))).toEqual({
    provider: 'bailian',
    apiKey: 'test-key',
    workspaceId: 'ws-test',
  })
})

it('版本冲突不会假装已切换到火山引擎', async () => {
  const speech = server(snapshot('ws-old', 'concurrent'))
  const user = await openSettings()
  expect(screen.getByRole('combobox')).toHaveValue('concurrent')
  speech
    .mockResolvedValueOnce(
      Response.json({ error: 'conflict' }, { status: 409 }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...snapshot('ws-new', 'hour'), version: 8 }),
    )
  await user.click(save(volc()))
  await screen.findByDisplayValue('ws-new')
  expect(active()).toBe('bailian')
  expect(screen.getByRole('combobox')).toHaveValue('hour')
  expect(JSON.parse(String(speech.mock.calls[1][0].body))).toEqual({
    provider: 'volcengine',
    resourceId: 'concurrent',
  })
  speech.mockResolvedValueOnce(
    Response.json({
      ...snapshot('ws-new', 'hour'),
      active: 'volcengine',
      version: 9,
    }),
  )
  await user.click(save(volc()))
  expect(active()).toBe('volcengine')
  expect(new Headers(speech.mock.calls[3][0].headers).get('If-Match')).toBe(
    '"8"',
  )
})

it('仅显示预设允许的业务字段', async () => {
  server()
  await openSettings()
  const fields = (form: HTMLElement) =>
    Array.from(form.querySelectorAll('input, select, textarea'), field =>
      field.getAttribute('name'),
    )
  expect({ bailian: fields(ali()), volcengine: fields(volc()) }).toEqual({
    bailian: ['apiKey', 'workspaceId'],
    volcengine: ['apiKey', 'resourceId'],
  })
  expect(screen.getByRole('combobox')).toHaveValue('hour')
  expect(within(ali()).getByRole('link', { name: /API Key/ })).toHaveAttribute(
    'href',
    'https://example.org/bailian/key',
  )
  expect(within(volc()).getByRole('link', { name: /文档/ })).toHaveAttribute(
    'href',
    'https://example.org/volc/docs',
  )
})

it('保存时禁用重复操作，失败后允许重试且不显示错误详情', async () => {
  const speech = server()
  const user = await openSettings()
  const pending = Promise.withResolvers<Response>()
  speech.mockReturnValueOnce(pending.promise)
  fireEvent.change(key(volc()), { target: { value: 'test-volc' } })
  await user.selectOptions(screen.getByRole('combobox'), 'concurrent')
  await user.click(save(volc()))
  expect(save(volc())).toBeDisabled()
  expect(key(ali())).toBeDisabled()
  fireEvent.submit(volc())
  expect(speech).toHaveBeenCalledTimes(2)
  await act(async () =>
    pending.resolve(Response.json({ error: 'test-volc' }, { status: 400 })),
  )
  expect(await screen.findByRole('alert')).not.toHaveTextContent('test-volc')
  expect(save(volc())).toBeEnabled()
  speech.mockResolvedValueOnce(
    Response.json({
      ...snapshot(null, 'concurrent'),
      active: 'volcengine',
      version: 8,
    }),
  )
  await user.click(save(volc()))
  await waitFor(() => expect(active()).toBe('volcengine'))
  expect(key(volc())).toHaveValue('')
  expect(JSON.parse(String(speech.mock.calls[2][0].body))).toEqual({
    provider: 'volcengine',
    apiKey: 'test-volc',
    resourceId: 'concurrent',
  })
})

it('直接打开语音设置时加载失败可以重试', async () => {
  const speech = server(snapshot('ws-test'))
  speech.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await renderWithRouter({
    initialEntries: ['/settings/speech'],
    liveSession: true,
  })
  const panel = await screen.findByRole('tabpanel')
  await userEvent.click(
    await within(panel).findByRole('button', { name: /重试/ }),
  )
  await screen.findByDisplayValue('ws-test')
  expect(active()).toBe('bailian')
})

it('游客登录后回到语音设置，重新进入只恢复标签页，登出取消请求并清空输入', async () => {
  const speech = server(snapshot(), false)
  const user = userEvent.setup()
  const view = await renderWithRouter({
    initialEntries: ['/settings/appearance'],
    liveSession: true,
  })
  await user.click(await screen.findByRole('tab', { name: /语音/ }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(speech).not.toHaveBeenCalled()
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
  await screen.findByRole('form', { name: /火山/ })
  expect(view.router.state.location.pathname).toBe('/settings/speech')
  fireEvent.change(key(volc()), { target: { value: 'unsaved' } })
  view.unmount()
  const next = await renderWithRouter({
    initialEntries: ['/settings'],
    liveSession: true,
  })
  await screen.findByRole('form', { name: /火山/ })
  expect(key(volc())).toHaveValue('')
  fireEvent.change(key(volc()), { target: { value: 'private' } })
  speech.mockReturnValueOnce(new Promise(() => {}))
  await user.click(save(volc()))
  expect(speech.mock.calls.at(-1)![0].method).toBe('PUT')
  const signal = speech.mock.calls.at(-1)![0].signal
  const original = fetch
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url.endsWith('/auth/get-session')
      ? Response.json(null)
      : original(url, init),
  )
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await waitFor(() => expect(next.router.state.location.pathname).toBe('/'))
  expect(signal?.aborted).toBe(true)
  expect(screen.queryByDisplayValue('private')).toBeNull()
})
