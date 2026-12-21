import { it, expect, vi, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useAiServices } from './use-ai-services'
afterEach(() => vi.unstubAllGlobals())
it('草稿隔离，版本冲突重读，退出清除输入', async () => {
  const controller = new AbortController()
  const scope = {
    origin: location.origin,
    userId: 'u',
    epoch: 1,
    signal: controller.signal,
  }
  let version = 1
  const transport = vi.fn<typeof fetch>(async (_, init) => {
    if (init?.method === 'POST') {
      version++
      return Response.json({ error: 'conflict' }, { status: 409 })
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
  const { result } = renderHook(() => useAiServices(scope))
  await waitFor(() => expect(result.current.settings?.version).toBe(1))
  act(() => result.current.patch({ workspaceId: 'ws', apiKey: 'secret' }))
  act(() => result.current.select('volcengine'))
  expect(result.current.draft.apiKey).toBe('')
  act(() => result.current.select('bailian'))
  expect(result.current.draft.apiKey).toBe('secret')
  await act(async () => {
    await result.current.submit()
  })
  expect(result.current.settings?.version).toBe(2)
  expect(transport).toHaveBeenCalledTimes(3)
  act(() => controller.abort())
  expect(result.current.draft.apiKey).toBe('')
})
