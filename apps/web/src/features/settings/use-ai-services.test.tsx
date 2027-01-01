import { withWorkspaceScope } from '@/test/workspace-scope'
import { it, expect, vi, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useAiServices } from './use-ai-services'
afterEach(() => vi.unstubAllGlobals())

async function setup(reason: '版本冲突' | '提交后断网' | '身份变化') {
  const controller = new AbortController()
  const scope = {
    origin: location.origin,
    userId: 'u',
    kind: 'member' as const,
    epoch: 1,
    onInvalid: vi.fn(),
    signal: controller.signal,
  }
  let version = 1
  const transport = vi.fn<typeof fetch>(async (_, init) => {
    if (init?.method === 'POST') {
      version++
      if (reason === '提交后断网') throw new TypeError('Connection reset')
      return Response.json(
        { error: reason === '身份变化' ? 'identity_changed' : 'conflict' },
        { status: 409 },
      )
    }
    return Response.json({
      version,
      models: [],
      providerPresets: [{ id: 'bailian', models: [{ id: 'a' }] }],
      connections: [],
      reusableConnections: [],
      searchSettings: { providers: [] },
      speechSettings: { providers: [] },
    })
  })
  vi.stubGlobal('fetch', transport)
  const { result } = renderHook(() => useAiServices(scope), {
    wrapper: withWorkspaceScope(scope),
  })
  await waitFor(() => expect(result.current.settings?.version).toBe(1))
  act(() => result.current.patch({ workspaceId: 'ws', apiKey: 'secret' }))

  return { controller, scope, transport, result }
}

it('身份变化只触发一次复核，不重读旧工作区设置或重放提交', async () => {
  const { scope, transport, result } = await setup('身份变化')
  const before = transport.mock.calls.length
  await act(async () => {
    await result.current.submit()
  })
  expect(scope.onInvalid).toHaveBeenCalledOnce()
  expect(
    transport.mock.calls
      .slice(before)
      .map(([url, init]) => [url, init?.method]),
  ).toEqual([[location.origin + '/settings/ai-services', 'POST']])
  expect(result.current.draft.apiKey).toBe('')
  expect(result.current.busy).toBe(false)
  expect(result.current.error).toBe('')
})

it.each(['版本冲突', '提交后断网'] as const)(
  '草稿隔离，%s 后重读，退出清除输入',
  async reason => {
    const { controller, scope, transport, result } = await setup(reason)
    act(() => result.current.select('volcengine'))
    expect(result.current.draft.apiKey).toBe('')
    act(() => result.current.select('bailian'))
    expect(result.current.draft.apiKey).toBe('secret')
    const before = transport.mock.calls.length
    await act(async () => {
      await result.current.submit()
    })
    expect(scope.onInvalid).not.toHaveBeenCalled()
    expect(result.current.settings?.version).toBe(2)
    expect(
      transport.mock.calls
        .slice(before)
        .map(([url, init]) => [url, init?.method]),
    ).toEqual([
      [location.origin + '/settings/ai-services', 'POST'],
      [location.origin + '/settings', 'GET'],
    ])
    expect(result.current.draft.apiKey).toBe('')
    expect(result.current.error).toContain(
      reason === '版本冲突' ? '已在其他位置更改' : '无法确认保存结果',
    )
    act(() => result.current.patch({ apiKey: 'new-secret' }))
    act(() => controller.abort())
    expect(result.current.draft.apiKey).toBe('')
  },
)
it('shares the confirmed view without caching credentials or rebasing edits', async () => {
  const { getWorkspaceQueryClient } = await import('@/lib/workspace-query')
  const { acceptSettings } = await import('./settings-query')
  const { result, scope, transport } = await setup('版本冲突')
  const client = getWorkspaceQueryClient(scope)
  const original = result.current.settings!
  expect(client.getQueryData(['settings'])).toEqual(original)
  await act(() => acceptSettings(scope, { ...original, version: 2 }))
  expect(result.current.settings?.version).toBe(1)
  expect(result.current.draft.apiKey).toBe('secret')
  await act(async () => {
    await result.current.submit()
  })
  const post = transport.mock.calls.find(([, init]) => init?.method === 'POST')!
  expect(new Headers(post[1]?.headers).get('If-Match')).toBe('"1"')
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map(q => q.state),
    ),
  ).not.toContain('secret')
  expect(client.getMutationCache().getAll()).toHaveLength(0)
})
it('reuses a warm view across service pages', async () => {
  const { scope, transport } = await setup('版本冲突')
  const other = renderHook(() => useAiServices(scope), {
    wrapper: withWorkspaceScope(scope),
  })
  await waitFor(() => expect(other.result.current.settings?.version).toBe(1))
  expect(transport).toHaveBeenCalledTimes(1)
})
