import { withWorkspaceScope } from '@/test/workspace-scope'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Scope } from '@/lib/workspace'
import { ModelSettings } from './models/model-settings'
import {
  invalidateModelOptions,
  useModelOptions,
} from './models/use-model-options'
import { settingsApi, type SettingsView } from './api'

let scope: Scope
const snapshot: SettingsView = {
  version: 0,
  connections: [],
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  providerPresets: [],
  models: [
    {
      id: 'm',
      connectionId: 'c',
      providerId: 'custom',
      providerName: 'Custom',
      baseUrl: 'https://example.org',
      modelId: 'first',
      status: 'connected',
      reasoningLevels: [],
    },
  ],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: true,
    status: 'connected',
  },
  workflowModels: { mode: 'follow' },
  conversationDefaults: {
    modelEntryId: null,
    reasoningLevel: 'high',
    contextUsageLimit: null,
  },
}
const transport = vi.fn<typeof fetch>()
beforeEach(() => {
  scope = {
    origin: location.origin,
    userId: 'a',
    kind: 'member' as const,
    epoch: 1,
    signal: new AbortController().signal,
    onInvalid: vi.fn(),
  }
  vi.stubGlobal(
    'fetch',
    transport
      .mockReset()
      .mockImplementation(async () => Response.json(snapshot)),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

async function edit() {
  render(<ModelSettings />, { wrapper: withWorkspaceScope(() => scope) })
  fireEvent.click(await screen.findByRole('button', { name: /编辑 first/ }))
  fireEvent.change(screen.getByLabelText(/模型名称/), {
    target: { value: 'changed' },
  })
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  await waitFor(() => expect(transport).toHaveBeenCalledTimes(2))
}

it('sends the source version even at zero and omits an unchanged connection key', async () => {
  transport
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(Response.json({ ...snapshot, version: 1 }))
  await edit()
  const init = transport.mock.calls[1]![1]!
  const headers = new Headers(init.headers)
  expect(headers.get('If-Match')).toBe('"0"')
  const update = JSON.parse(String(init.body))
  expect(update).not.toHaveProperty('apiKey')
  expect(update.displayName).toBe('changed')
  fireEvent.click(await screen.findByRole('button', { name: /编辑 first/ }))
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  await waitFor(() => expect(transport).toHaveBeenCalledTimes(3))
  expect(
    new Headers(transport.mock.calls[2]![1]?.headers).get('If-Match'),
  ).toBe('"1"')
})

it('binds all settings writes to the workspace and supplied version', async () => {
  const api = settingsApi(scope)
  await api.createModels(1, {
    providerId: 'custom',
    providerName: 'Custom',
    baseUrl: 'https://example.org',
    models: [{ modelId: 'm' }],
  })
  await api.updateModel(2, 'm', { displayName: 'renamed' })
  await api.deleteModel(3, 'm')
  await api.saveWebSearch(4, { apiKey: '' })
  await api.saveConversationDefaults(5, {
    modelEntryId: 'm',
    contextUsageLimit: null,
  })
  await api.saveWorkflowModels(6, { mode: 'follow' })
  expect(transport.mock.calls[5]?.[0]).toBe(
    location.origin + '/settings/workflow-models',
  )
  expect(
    transport.mock.calls.map(([, init]) => {
      const headers = new Headers(init?.headers)
      expect(headers.get('X-Expected-User-Id')).toBe('a')
      return headers.get('If-Match')
    }),
  ).toEqual(['"1"', '"2"', '"3"', '"4"', '"5"', '"6"'])
  expect(JSON.parse(String(transport.mock.calls[3]![1]?.body))).toEqual({
    apiKey: '',
  })
})

it('reloads only on explicit conflict recovery, without replaying the edit', async () => {
  transport
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(
      Response.json({ ...snapshot, version: 3, models: [] }),
    )
    .mockResolvedValueOnce(
      Response.json({ error: 'Settings version conflict' }, { status: 409 }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...snapshot, version: 3, models: [] }),
    )
  render(<ModelSettings />, { wrapper: withWorkspaceScope(() => scope) })
  fireEvent.click(await screen.findByRole('button', { name: /编辑 first/ }))
  fireEvent.change(screen.getByLabelText(/模型名称/), {
    target: { value: 'old draft' },
  })
  const options = renderHook(() => useModelOptions(), {
    wrapper: withWorkspaceScope(() => scope),
  })
  invalidateModelOptions(scope)
  await waitFor(() => expect(options.result.current.models).toEqual([]))
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  const reload = await screen.findByRole('button', { name: /重新加载/ })
  expect(
    new Headers(transport.mock.calls[2]![1]?.headers).get('If-Match'),
  ).toBe('"0"')
  expect(scope.onInvalid).not.toHaveBeenCalled()
  fireEvent.click(reload)
  await waitFor(() => expect(transport).toHaveBeenCalledTimes(4))
  const writes = transport.mock.calls.filter(
    ([, init]) => init?.method !== 'GET',
  )
  expect(writes).toHaveLength(1)
  expect(screen.queryByRole('button', { name: /编辑 first/ })).toBeNull()
})

it('routes identity changes to session verification, not settings reload', async () => {
  transport
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(
      Response.json({ error: 'identity_changed' }, { status: 409 }),
    )
  await edit()
  await waitFor(() => expect(scope.onInvalid).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('button', { name: /重新加载/ })).toBeNull()
})

it('does not share a pending model request with another scope', async () => {
  let release!: (response: Response) => void
  transport
    .mockReturnValueOnce(
      new Promise(resolve => {
        release = resolve
      }),
    )
    .mockResolvedValueOnce(Response.json({ ...snapshot, models: [] }))
  const view = renderHook(() => useModelOptions(), {
    wrapper: withWorkspaceScope(() => scope),
  })
  scope = {
    ...scope,
    userId: 'b',
    epoch: 2,
    signal: new AbortController().signal,
  }
  view.rerender()
  expect(transport).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(view.result.current.status).toBe('ready'))
  await act(async () => release(Response.json(snapshot)))
  expect(view.result.current.models).toEqual([])
})
