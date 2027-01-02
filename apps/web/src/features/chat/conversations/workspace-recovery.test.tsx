import { ConversationsProvider } from './conversations-provider'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithProbeRouter } from '@/test/router'
import { useConversations } from './conversations-context'
import { createChatTransport } from '../runtime/chat-transport'

import {
  readPosition,
  scopeKey,
  selectThread,
  writePosition,
} from '@/lib/storage/workspace-storage'
import { testScope } from '@/test/scope'

it('chooses the explicit target, then last, then first', () => {
  expect(selectThread(['a', 'b'], null, 'b')).toBe('b')
  expect(selectThread(['a', 'b'], 'a', 'b')).toBe('a')
  expect(selectThread([], null, 'b')).toBeNull()
  expect(selectThread(['a', 'b'], null, 'deleted')).toBe('a')
})
it('isolates the same user id across services, not epochs', () => {
  writePosition(testScope, 'thread', 'b')
  expect(readPosition({ ...testScope, epoch: 3 }, 'thread')).toBe('b')
  expect(
    readPosition({ ...testScope, origin: 'https://other.example' }, 'thread'),
  ).toBeNull()
  expect(scopeKey(testScope, 'thread')).toBe(
    JSON.stringify([location.origin, 'test', 'thread']),
  )
})

const origin = location.origin
const key = JSON.stringify([origin, 'alice', 'thread'])
let controller: AbortController
let failList = false
let deniedHistory: number | undefined
const respond: typeof fetch = async input => {
  const path = new URL(String(input)).pathname
  if (path === '/suggestions/welcome') return Response.json({ suggestions: [] })
  if (path === '/conversations/deep/organization')
    return Response.json({
      conversation: { id: 'deep' },
      folderId: 'folder',
      pinnedAt: null,
    })
  if (path === '/conversations/private/organization')
    return new Response(null, { status: 404 })
  if (path === '/conversations/organization/sidebar')
    return failList
      ? new Response(null, { status: 503 })
      : Response.json({
          pinned: [],
          folders: [],
          latestThreadId: 'a',
          ungrouped: {
            items: ['a', 'b'].map(id => ({
              conversation: { id },
              pinnedAt: null,
              folderId: null,
            })),
            nextCursor: null,
          },
        })
  if (path === '/conversations/b/messages' && deniedHistory)
    return new Response(null, { status: deniedHistory })
  const id = path.split('/')[2]
  return Response.json({
    messages: [{ id: `history-${id}`, role: 'user', parts: [] }],
    hasMore: false,
    nextCursor: null,
  })
}
const network = vi.fn(respond)
function Probe() {
  const {
    loadedThreadId,
    page,
    welcomeSuggestions,
    loading,
    error,
    retryNavigation,
  } = useConversations()
  return (
    <output data-testid="state">
      {loading ? (
        'loading'
      ) : error && !loadedThreadId ? (
        <button onClick={retryNavigation}>failed</button>
      ) : (
        [loadedThreadId, page.messages[0]?.id, ...welcomeSuggestions].join(':')
      )}
    </output>
  )
}
function start(path = '/') {
  const scope = {
    origin,
    userId: 'alice',
    signal: controller.signal,
    kind: 'member' as const,
    epoch: 1,
  }
  return renderWithProbeRouter(
    <WorkspaceScopeProvider scope={scope}>
      <ConversationsProvider>
        <Probe />
      </ConversationsProvider>
    </WorkspaceScopeProvider>,
    { initialEntries: [path] },
  )
}
beforeEach(() => {
  controller = new AbortController()
  failList = false
  deniedHistory = undefined
  network.mockClear().mockImplementation(respond)
  vi.stubGlobal('fetch', network)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})
it('restores non-first history for the verified account only', async () => {
  localStorage.setItem(key, 'b')
  localStorage.setItem('mastra-demo.selected-thread-id', 'a')
  await start()
  await screen.findByText('b:history-b')
  expect(
    network.mock.calls.every(
      ([, init]) =>
        new Headers(init?.headers).get('X-Expected-User-Id') === 'alice',
    ),
  ).toBe(true)
})
it('falls back to the stored thread without reading inaccessible messages', async () => {
  localStorage.setItem(key, 'b')
  await start('/chat/private')
  await screen.findByText('b:history-b')
  expect(
    network.mock.calls.some(([url]) =>
      String(url).includes('/private/messages'),
    ),
  ).toBe(false)
})
it.each([403, 404])(
  'opens a draft on initial history %i despite a stale list',
  async status => {
    deniedHistory = status
    const { router } = await start('/chat/b')
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/chat/new'),
    )
    expect(screen.getByTestId('state').textContent).toBe('new:')
  },
)
it.each([403, 404])(
  'replaces a back target when its history returns %i',
  async status => {
    const { router } = await start('/chat/b')
    await screen.findByText('b:history-b')
    await act(async () => {
      await router.navigate({
        to: '/chat/$threadId',
        params: { threadId: 'a' },
      })
    })
    await screen.findByText('a:history-a')
    deniedHistory = status
    await act(async () => router.history.back())
    await waitFor(() => expect(router.state.location.pathname).toBe('/chat/a'))
    expect(screen.getByTestId('state').textContent).toBe('a:history-a')
    expect(localStorage.getItem(key)).toBe('a')
    expect(router.history.canGoBack()).toBe(false)
  },
)
it('keeps the selection through a failed list and retry', async () => {
  localStorage.setItem(key, 'b')
  failList = true
  await start()
  await screen.findByText('failed')
  expect(localStorage.getItem(key)).toBe('b')
  failList = false
  fireEvent.click(screen.getByRole('button'))
  await screen.findByText('b:history-b')
})
it('keeps the selected thread in memory if storage throws', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const first = await start('/chat/b')
  await screen.findByText('b:history-b')
  first.unmount()
  await start()
  await screen.findByText('b:history-b')
})
it('ignores suggestions delivered after invalidation', async () => {
  const pending = Promise.withResolvers<Response>()
  network.mockImplementation((input, init) =>
    new URL(String(input)).pathname === '/suggestions/welcome'
      ? pending.promise
      : respond(input, init),
  )
  await start('/chat/new')
  await screen.findByText('new:')
  await act(async () => {
    expect(
      network.mock.calls.filter(
        ([url]) => new URL(String(url)).pathname === '/suggestions/welcome',
      ),
    ).toHaveLength(1)
    controller.abort()
    pending.resolve(Response.json({ suggestions: ['late'] }))
  })
  expect(screen.getByTestId('state').textContent).toBe('new:')
})
it('binds stream cancellation to the sending scope without declaring an owner', async () => {
  const scope = {
    origin,
    userId: 'alice',
    signal: controller.signal,
    kind: 'member' as const,
    epoch: 1,
  }
  network.mockResolvedValueOnce(new Response(new ReadableStream()))
  await createChatTransport({ scope, threadId: 'b' }).sendMessages({
    chatId: 'b',
    trigger: 'submit-message',
    messageId: undefined,
    abortSignal: new AbortController().signal,
    messages: [
      { id: 'm', role: 'user', parts: [{ type: 'text', text: 'question' }] },
    ],
  })
  const init = network.mock.calls[0]?.[1]
  expect(new Headers(init?.headers).get('X-Expected-User-Id')).toBe('alice')
  expect(JSON.parse(String(init?.body)).memory).toEqual({ thread: 'b' })
  controller.abort()
  expect(init?.signal?.aborted).toBe(true)
})

it('opens a deep link using only a single organization lookup', async () => {
  await start('/chat/deep')
  await screen.findByText('deep:history-deep')
  const paths = network.mock.calls.map(([url]) => new URL(String(url)).pathname)
  expect(paths).toContain('/conversations/deep/organization')
  expect(paths).not.toContain('/conversations/organization/threads')
  expect(paths).not.toContain('/conversations')
})

it('keeps the loaded history when a visible sidebar refresh fails', async () => {
  await start('/chat/a')
  await screen.findByText('a:history-a')
  failList = true
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  })
  expect(
    network.mock.calls.filter(([url]) =>
      String(url).endsWith('/organization/sidebar'),
    ),
  ).toHaveLength(2)
  expect(screen.getByTestId('state')).toHaveTextContent('a:history-a')
})
