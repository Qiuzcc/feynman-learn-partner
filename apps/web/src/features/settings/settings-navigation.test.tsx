import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '@/test/router'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('reuses settings across routes and refreshes on visibility only after expiry', async () => {
  const view = {
    version: 0,
    connections: [],
    models: [],
    webSearch: {
      provider: 'deepseek',
      apiKeyConfigured: false,
      status: 'untested',
    },
    conversationDefaults: {
      modelEntryId: null,
      contextUsageLimit: null,
      reasoningLevel: null,
    },
    searchSettings: { providers: [] },
    speechSettings: { providers: [] },
    workflowModels: { mode: 'follow' },
    providerPresets: [],
    reusableConnections: [],
  }
  let reads = 0
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).endsWith('/settings')) {
      reads++
      return Response.json(view)
    }
    if (String(url).endsWith('/conversations/organization/sidebar'))
      return Response.json({
        pinned: [],
        folders: [],
        ungrouped: { items: [], nextCursor: null },
        latestThreadId: null,
      })
    return Response.json({ conversations: [] })
  })
  const { router } = await renderWithRouter({
    initialEntries: ['/settings/ai-services'],
  })
  await waitFor(() => expect(reads).toBe(1))
  for (const to of [
    '/settings/models',
    '/settings/conversation',
    '/settings/workflow',
  ] as const) {
    await act(async () => {
      await router.navigate({ to })
      await vi.dynamicImportSettled()
    })
  }
  const input = await screen.findByRole('radio', { name: /跟随/ })
  expect(reads).toBe(1)
  const visible = async () =>
    act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
  clock.mockReturnValue(now + 59999)
  await visible()
  clock.mockReturnValue(now + 60000)
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
  })
  expect(reads).toBe(1)
  await visible()
  await waitFor(() => expect(reads).toBe(2))
  expect(input).toBeInTheDocument()
})
