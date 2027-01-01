import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { ConversationApiError } from '@/lib/http/request'
import { useConversationList } from './use-conversation-list'
import { ConversationsProvider } from './conversations-provider'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { testScope as baseScope } from '@/test/scope'
import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { act, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type { ConversationDTO } from '@/lib/http/rpc-types'
import { DRAFT_THREAD_ID, useConversations } from './conversations-context'

const organize = vi.hoisted(() => vi.fn())
const apiMocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  createConversation: vi.fn(),
  getConversation: vi.fn(),
  getConversationMessages: vi.fn(),
  renameConversation: vi.fn(),
  deleteConversation: vi.fn(),
  forkConversation: vi.fn(),
  getWelcomeSuggestions: vi.fn(),
  updateConversationModelConfig: vi.fn(),
}))

vi.mock('@/features/chat/conversations/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

const conversationA: ConversationDTO = {
  id: 'thread-a',
  resourceId: 'resource-a',
  title: 'Conversation A',
  titleKind: 'generated',
  contextUsageLimit: 128_000,
  modelConfig: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const conversationB: ConversationDTO = {
  ...conversationA,
  id: 'thread-b',
  title: 'Conversation B',
}

function message(id: string, text: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text }] }
}

let order: string[]

function createRuntime(label = 'runtime'): AssistantRuntime {
  let running = true
  const listeners = new Set<() => void>()

  return {
    thread: {
      getState: () => ({ isRunning: running }),
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      cancelRun: () => {
        order.push(`cancel:${label}`)
        setTimeout(() => {
          order.push(`settled:${label}`)
          running = false
          for (const listener of listeners) listener()
        }, 0)
      },
    },
  } as unknown as AssistantRuntime
}

function createStuckRuntime(): AssistantRuntime {
  return {
    thread: {
      getState: () => ({ isRunning: true }),
      subscribe: () => () => {},
      cancelRun: () => {},
    },
  } as unknown as AssistantRuntime
}

let activeRuntime: AssistantRuntime
let runtimeB: AssistantRuntime

function LocationProbe() {
  const { pathname } = useLocation()
  return <output data-testid="pathname">{pathname}</output>
}

function Probe() {
  const conversations = useConversations()
  const navigate = useNavigate()

  return (
    <div>
      <button onClick={() => void conversations.select('thread-c')}>
        select-c
      </button>
      <button onClick={() => void conversations.verifyDeletion('thread-a')}>
        verify-a
      </button>
      <button onClick={conversations.retryNavigation}>retry-read</button>
      <output data-testid="selected">{conversations.selectedThreadId}</output>
      <output data-testid="loaded">{conversations.loadedThreadId ?? ''}</output>
      <output data-testid="error">
        {conversations.error ?? conversations.writeIssues?.[0]?.message ?? ''}
      </output>
      <output data-testid="pending">
        {String(conversations.isDeleting('thread-b'))}
      </output>
      <output data-testid="welcome-suggestions">
        {(conversations.welcomeSuggestions ?? []).join('|')}
      </output>
      <output data-testid="draft-thread" />
      <button onClick={() => conversations.createInFolder?.('folder')}>
        folder-draft
      </button>
      <button
        onClick={() =>
          void conversations.organization?.move('thread-b', 'other')
        }
      >
        move-elsewhere
      </button>
      {conversations.failedMoves?.has('thread-b') ? (
        <button onClick={() => conversations.retryMove?.('thread-b')}>
          retry-folder
        </button>
      ) : null}
      <output data-testid="titles">
        {conversations.conversations.map(item => item.title).join('|')}
      </output>
      <output data-testid="model-config">
        {JSON.stringify(
          conversations.conversations.find(item => item.id === 'thread-a')
            ?.modelConfig ?? null,
        )}
      </output>
      <button
        type="button"
        onClick={() =>
          conversations.setDraftModelConfig({
            modelEntryId: 'model-b',
            contextUsageLimit: null,
          })
        }
      >
        choose-draft-model
      </button>
      <button
        type="button"
        onClick={() =>
          void conversations
            .updateModelConfig('thread-a', {
              modelEntryId: 'model-b',
              contextUsageLimit: 400_000,
            })
            .then(result => {
              const output = screen.getByTestId('draft-thread')
              output.textContent = JSON.stringify(result)
            })
        }
      >
        update-model
      </button>
      <button
        type="button"
        onClick={() =>
          void conversations.updateModelConfig('thread-a', {
            modelEntryId: 'model-c',
            contextUsageLimit: 1_000_000,
          })
        }
      >
        update-model-c
      </button>
      <output data-testid="active-key">
        {conversations.activeRuntimeKey ?? ''}
      </output>
      <output data-testid="runtime-keys">
        {conversations.records.map(item => item.runtimeKey).join('|')}
      </output>
      <output data-testid="runtime-threads">
        {conversations.records
          .map(item => `${item.runtimeKey}:${item.threadId}`)
          .join('|')}
      </output>
      <output data-testid="running-threads">
        {conversations.runningThreadIds.join('|')}
      </output>
      <button
        type="button"
        onClick={() =>
          navigate({ to: '/chat/$threadId', params: { threadId: 'thread-b' } })
        }
      >
        external-b
      </button>
      <button
        type="button"
        onClick={() =>
          navigate({
            to: '/chat/$threadId',
            params: { threadId: DRAFT_THREAD_ID },
          })
        }
      >
        external-draft
      </button>
      <button
        type="button"
        onClick={() =>
          void (async () => {
            const runtimeKey = conversations.activeRuntimeKey ?? ''
            if (runtimeKey) {
              conversations.tryReserveRun(
                runtimeKey,
                conversations.loadedThreadId ?? 'new',
              )
            }
            const id = await conversations.ensureDraftThread(runtimeKey)
            const output = screen.getByTestId('draft-thread')
            output.textContent = id
          })()
        }
      >
        ensure-draft
      </button>
      <button type="button" onClick={() => conversations.create()}>
        create
      </button>
      <button type="button" onClick={() => conversations.select('thread-b')}>
        select-b
      </button>
      <button
        type="button"
        onClick={() => void conversations.select('thread-a')}
      >
        select-a
      </button>
      <button
        type="button"
        onClick={() => void conversations.fork('thread-a', 'message-a')}
      >
        fork-a
      </button>
      <button type="button" onClick={() => navigate({ to: '/knowledge' })}>
        knowledge
      </button>
      <button onClick={() => conversations.remove('thread-b')}>remove-b</button>
      <button
        onClick={() => conversations.tryReserveRun('thread-a', 'thread-a')}
      >
        reserve-a
      </button>
      <button type="button" onClick={() => conversations.remove('thread-a')}>
        remove-a
      </button>
      <button
        type="button"
        onClick={() => void conversations.rename('thread-a', 'Renamed')}
      >
        rename
      </button>
      {conversations.organization?.isPending('thread-a') && (
        <span>writing-a</span>
      )}
      <button
        type="button"
        onClick={() =>
          conversations.previewTitle(
            'thread-a',
            message('user-message', 'First question'),
          )
        }
      >
        preview-title
      </button>
      <button
        type="button"
        onClick={() =>
          conversations.previewTitle(
            'thread-a',
            message('user-message-2', 'Second question'),
          )
        }
      >
        preview-title-again
      </button>
      <button
        type="button"
        onClick={() =>
          conversations.applyGeneratedTitle('thread-a', 'Generated title')
        }
      >
        generated-title
      </button>
      <button
        type="button"
        onClick={() => {
          conversations.attachRuntime('thread-a', activeRuntime)
          activeRuntime.thread.subscribe(() =>
            conversations.updateRuntimeRunning(
              'thread-a',
              activeRuntime.thread.getState().isRunning,
            ),
          )
        }}
      >
        attach-a
      </button>
      <button
        type="button"
        onClick={() => {
          conversations.attachRuntime('thread-b', runtimeB)
          runtimeB.thread.subscribe(() =>
            conversations.updateRuntimeRunning(
              'thread-b',
              runtimeB.thread.getState().isRunning,
            ),
          )
        }}
      >
        attach-b
      </button>
      <button type="button" onClick={() => activeRuntime.thread.cancelRun()}>
        stop-a
      </button>
      <button
        type="button"
        onClick={() => conversations.markThreadDirty('thread-a')}
      >
        dirty-a
      </button>
    </div>
  )
}

async function renderProvider(initialEntry = '/', settleTimeoutMs?: number) {
  return renderWithProbeRouter(
    <>
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsProvider settleTimeoutMs={settleTimeoutMs}>
          <Probe />
        </ConversationsProvider>
      </WorkspaceScopeProvider>
      <LocationProbe />
    </>,
    { initialEntries: [initialEntry] },
  )
}

async function waitForLoaded(threadId: string) {
  await waitFor(() =>
    expect(screen.getByTestId('loaded')).toHaveTextContent(threadId),
  )
}

let testScope: typeof baseScope
beforeEach(() => {
  testScope = { ...baseScope, signal: new AbortController().signal }
  window.localStorage.clear()
  order = []
  activeRuntime = createRuntime('thread-a')
  runtimeB = createRuntime('thread-b')
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.listConversations.mockResolvedValue([])
  apiMocks.createConversation.mockResolvedValue(conversationB)
  apiMocks.getConversationMessages.mockImplementation(
    async (_scope: unknown, threadId: string) => {
      order.push(`load:${threadId}`)
      return { messages: [], hasMore: false, nextCursor: null }
    },
  )
  apiMocks.renameConversation.mockResolvedValue(conversationA)
  apiMocks.deleteConversation.mockResolvedValue(undefined)
  apiMocks.getWelcomeSuggestions.mockResolvedValue([
    '帮我规划今天的任务',
    '解释一个复杂概念',
  ])
})

describe('ConversationsProvider', () => {
  it('retries the same draft after creation fails', async () => {
    const capture =
      vi.fn<(value: ReturnType<typeof useConversations>) => void>()
    function Capture() {
      const value = useConversations()
      return value.activeRuntimeKey ? (
        <button onClick={() => capture(value)}>Capture draft</button>
      ) : null
    }
    await renderWithProbeRouter(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsProvider>
          <Capture />
          <Probe />
        </ConversationsProvider>
      </WorkspaceScopeProvider>,
      { initialEntries: ['/chat/new'] },
    )
    await userEvent.click(await screen.findByText('Capture draft'))
    const { activeRuntimeKey, ensureDraftThread } = capture.mock.calls[0][0]
    if (!activeRuntimeKey) throw new Error('Missing draft runtime')
    apiMocks.createConversation.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await expect(ensureDraftThread(activeRuntimeKey)).rejects.toThrow(
        'offline',
      )
      await expect(ensureDraftThread(activeRuntimeKey)).resolves.toBe(
        conversationB.id,
      )
    })
    await waitForLoaded(conversationB.id)
    expect(apiMocks.createConversation).toHaveBeenCalledTimes(2)
  })

  it('loads welcome suggestions once when the app starts', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])

    await renderProvider('/chat/thread-a')

    await waitForLoaded('thread-a')
    await waitFor(() =>
      expect(screen.getByTestId('welcome-suggestions')).toHaveTextContent(
        '帮我规划今天的任务|解释一个复杂概念',
      ),
    )
    expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledTimes(1)
    expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledWith(testScope, {
      signal: expect.any(AbortSignal),
    })
  })

  it('reuses startup suggestions when drafts are recreated', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider('/chat/thread-a')
    await waitForLoaded('thread-a')
    await waitFor(() =>
      expect(screen.getByTestId('welcome-suggestions')).toHaveTextContent(
        '帮我规划今天的任务',
      ),
    )

    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)
    await user.click(screen.getByRole('button', { name: 'select-a' }))
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)

    expect(screen.getByTestId('welcome-suggestions')).toHaveTextContent(
      '帮我规划今天的任务|解释一个复杂概念',
    )
    expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledTimes(1)
  })

  it('resolves the stored thread, loads its history and navigates', async () => {
    window.localStorage.setItem(
      JSON.stringify([location.origin, 'test', 'thread']),
      'thread-a',
    )
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider()

    await waitForLoaded('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(apiMocks.getConversationMessages).toHaveBeenCalledWith(
      testScope,
      'thread-a',
      expect.objectContaining({ limit: 50 }),
    )
  })

  it('does not re-open a late route commit after a newer successful choice', async () => {
    const c = { ...conversationB, id: 'thread-c', title: 'Conversation C' }
    apiMocks.listConversations.mockResolvedValue([
      conversationA,
      conversationB,
      c,
    ])
    const { router } = await renderProvider()
    await waitForLoaded('thread-a')
    const hold = Promise.withResolvers<void>()
    const navigate = router.navigate.bind(router)
    const spy = vi
      .spyOn(router, 'navigate')
      .mockImplementationOnce(async options => {
        await hold.promise
        return navigate(options)
      })
    await userEvent.click(screen.getByText('select-b'))
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByText('select-c'))
    await waitForLoaded('thread-c')
    await act(async () => hold.resolve())
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-c')
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-c')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(3)
  })

  it('allows opening a created fork by reading after its route commit fails', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const { router } = await renderProvider()
    await waitForLoaded('thread-a')
    vi.spyOn(router, 'navigate').mockRejectedValueOnce(Error('blocked'))
    apiMocks.forkConversation.mockResolvedValueOnce({
      conversation: conversationB,
      messages: [],
    })
    await userEvent.click(screen.getByText('fork-a'))
    await waitFor(() =>
      expect(screen.getByTestId('error')).toHaveTextContent('分支已创建'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    await userEvent.click(screen.getByText('select-b'))
    await waitForLoaded('thread-b')
    expect(apiMocks.forkConversation).toHaveBeenCalledTimes(1)
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('error')).toBeEmptyDOMElement()
  })

  it('publishes a fork once without stealing focus after A to B to A', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    const fork = Promise.withResolvers<unknown>()
    apiMocks.forkConversation.mockReturnValueOnce(fork.promise)
    await user.dblClick(screen.getByText('fork-a'))
    await user.click(screen.getByText('update-model'))
    await user.click(screen.getByText('select-b'))
    await waitForLoaded('thread-b')
    await user.click(screen.getByText('select-a'))
    await waitForLoaded('thread-a')
    await act(async () =>
      fork.resolve({
        conversation: { ...conversationA, id: 'thread-c', title: 'Branch' },
        messages: [message('branch', 'private')],
      }),
    )
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Branch'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(apiMocks.updateConversationModelConfig).not.toHaveBeenCalled()
    expect(apiMocks.forkConversation).toHaveBeenCalledTimes(1)
    const entries = getWorkspaceQueryClient(testScope)
      .getMutationCache()
      .findAll({ mutationKey: ['chat', 'message', 'fork'] })
    expect(entries).toHaveLength(1)
    expect(entries[0]?.state.data).toEqual({ id: 'thread-c' })
  })

  it('discards a fork result when its workspace exits', async () => {
    const controller = new AbortController()
    testScope = { ...testScope, signal: controller.signal }
    const fork = Promise.withResolvers<unknown>()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider()
    await waitForLoaded('thread-a')
    apiMocks.forkConversation.mockReturnValueOnce(fork.promise)
    await userEvent.click(screen.getByText('fork-a'))
    await act(async () => {
      controller.abort()
      fork.resolve({
        conversation: { ...conversationA, id: 'branch', title: 'Branch' },
        messages: [],
      })
    })
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('titles')).not.toHaveTextContent('Branch')
  })

  it('opens a forked conversation using the returned history', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider()
    await waitForLoaded('thread-a')
    apiMocks.getConversationMessages.mockClear()
    const forked = {
      ...conversationA,
      id: 'thread-c',
      title: 'Conversation A（分支）',
    }
    apiMocks.forkConversation.mockResolvedValue({
      conversation: forked,
      messages: [message('fork-user', 'Forked question')],
    })

    await user.click(screen.getByRole('button', { name: 'fork-a' }))

    await waitFor(() =>
      expect(screen.getByTestId('pathname')).toHaveTextContent(
        '/chat/thread-c',
      ),
    )
    expect(screen.getByTestId('titles')).toHaveTextContent(
      'Conversation A（分支）',
    )
    expect(apiMocks.forkConversation).toHaveBeenCalledWith(
      testScope,
      'thread-a',
      'message-a',
    )
    expect(apiMocks.getConversationMessages).not.toHaveBeenCalledWith(
      testScope,
      'thread-c',
      expect.anything(),
    )
  })

  it.each([
    [new Error('Fork failed'), 'Fork failed'],
    [
      new ConversationApiError(
        '上下文记忆重建失败',
        500,
        { messages: ['private'] },
        'OM_REBUILD_FAILED',
      ),
      '暂时无法处理会话记录，请稍后重试。',
    ],
  ] as const)(
    'keeps the current conversation when forking fails with %s',
    async (error, message) => {
      const user = userEvent.setup()
      apiMocks.listConversations.mockResolvedValue([conversationA])
      await renderProvider()
      await waitForLoaded('thread-a')
      apiMocks.forkConversation.mockRejectedValue(error)

      await user.click(screen.getByRole('button', { name: 'fork-a' }))

      await waitFor(() =>
        expect(screen.getByTestId('error')).toHaveTextContent(message),
      )
      const entry = getWorkspaceQueryClient(testScope)
        .getMutationCache()
        .find({ mutationKey: ['chat', 'message', 'fork'] })
      expect(entry?.state.error?.message).toBe(message)
      expect(entry?.state.error).not.toHaveProperty('results')
      expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
    },
  )

  it('falls back to the first conversation when the stored id is gone', async () => {
    window.localStorage.setItem(
      JSON.stringify([location.origin, 'test', 'thread']),
      'thread-zzz',
    )
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider()

    await waitForLoaded('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
  })

  it('opens a draft without creating a conversation when the list is empty', async () => {
    await renderProvider()

    await waitForLoaded(DRAFT_THREAD_ID)
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
  })

  it('creates a formal conversation only once when the draft sends', async () => {
    const user = userEvent.setup()
    await renderProvider()
    await waitForLoaded(DRAFT_THREAD_ID)

    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))
    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))

    await waitFor(() =>
      expect(screen.getByTestId('draft-thread')).toHaveTextContent('thread-b'),
    )
    await waitForLoaded('thread-b')
    expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('passes the draft model config at thread creation', async () => {
    const user = userEvent.setup()
    await renderProvider()
    await waitForLoaded(DRAFT_THREAD_ID)
    await user.click(screen.getByRole('button', { name: 'choose-draft-model' }))
    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))
    await waitForLoaded('thread-b')
    expect(apiMocks.createConversation).toHaveBeenCalledWith(testScope, {
      modelEntryId: 'model-b',
      contextUsageLimit: null,
    })
  })

  it('replaces the conversation after a model config update', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.updateConversationModelConfig.mockResolvedValue({
      ...conversationA,
      modelConfig: {
        modelEntryId: 'model-b',
        reasoningLevel: null,
        contextUsageLimit: 400_000,
      },
    })
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'update-model' }))
    await waitFor(() =>
      expect(screen.getByTestId('model-config')).toHaveTextContent('model-b'),
    )
    expect(apiMocks.updateConversationModelConfig).toHaveBeenCalledWith(
      testScope,
      'thread-a',
      { modelEntryId: 'model-b', contextUsageLimit: 400_000 },
    )
  })

  it('keeps the newest model config when responses complete out of order', async () => {
    const user = userEvent.setup()
    let resolveFirst!: (value: ConversationDTO) => void
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.updateConversationModelConfig
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirst = resolve
          }),
      )
      .mockResolvedValueOnce({
        ...conversationA,
        modelConfig: {
          modelEntryId: 'model-c',
          reasoningLevel: null,
          contextUsageLimit: 1_000_000,
        },
      })
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'update-model' }))
    await user.click(screen.getByRole('button', { name: 'update-model-c' }))
    expect(apiMocks.updateConversationModelConfig).toHaveBeenCalledTimes(1)
    await act(async () =>
      resolveFirst({
        ...conversationA,
        modelConfig: {
          modelEntryId: 'model-b',
          reasoningLevel: null,
          contextUsageLimit: 400_000,
        },
      }),
    )
    await waitFor(() =>
      expect(screen.getByTestId('model-config').textContent).toContain(
        'model-c',
      ),
    )
    expect(apiMocks.updateConversationModelConfig).toHaveBeenNthCalledWith(
      2,
      testScope,
      'thread-a',
      { modelEntryId: 'model-c', contextUsageLimit: 1_000_000 },
    )
    expect(screen.getByTestId('model-config').textContent).toContain('model-c')
  })

  it('keeps state and global error untouched when model config update fails', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.updateConversationModelConfig.mockRejectedValue(
      new Error('offline'),
    )
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'update-model' }))
    await waitFor(() =>
      expect(screen.getByTestId('draft-thread').textContent).toContain(
        'offline',
      ),
    )
    expect(screen.getByTestId('model-config').textContent).toBe('null')
    expect(screen.getByTestId('error').textContent).toBe('')
  })

  it('keeps new chat idempotent across repeated clicks', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')

    await user.click(screen.getByRole('button', { name: 'create' }))
    await user.click(screen.getByRole('button', { name: 'create' }))

    await waitForLoaded(DRAFT_THREAD_ID)
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
  })

  it('opens the draft when navigating back to its url', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')

    await user.click(screen.getByRole('button', { name: 'external-draft' }))

    await waitForLoaded(DRAFT_THREAD_ID)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
  })

  it.each(['select-c', 'select-a', 'folder-draft'])(
    'supersedes a slow selection with %s',
    async action => {
      apiMocks.listConversations.mockResolvedValue([
        conversationA,
        conversationB,
        { ...conversationB, id: 'thread-c' },
      ])
      await renderProvider()
      await waitForLoaded('thread-a')
      const slow =
        Promise.withResolvers<
          Awaited<ReturnType<typeof apiMocks.getConversationMessages>>
        >()
      apiMocks.getConversationMessages.mockReturnValueOnce(slow.promise)
      const user = userEvent.setup()
      await user.click(screen.getByText('select-b'))
      const signal =
        apiMocks.getConversationMessages.mock.calls.at(-1)?.[2].signal
      await user.click(screen.getByText('select-b'))
      await user.click(screen.getByText(action))
      await act(async () =>
        slow.resolve({ messages: [], hasMore: false, nextCursor: null }),
      )
      const id =
        action === 'folder-draft' ? 'new' : action.replace('select-', 'thread-')
      await waitForLoaded(id)
      expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/' + id)
      expect(screen.getByTestId('selected')).toHaveTextContent(id)
      expect(signal.aborted).toBe(true)
      expect(
        apiMocks.getConversationMessages.mock.calls.filter(
          call => call[1] === 'thread-b',
        ),
      ).toHaveLength(1)
    },
  )

  it('does not let startup or a late error replace a newer choice', async () => {
    const boot = Promise.withResolvers<never>()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages.mockReturnValueOnce(boot.promise)
    await renderProvider('/chat/thread-a')
    await waitFor(() =>
      expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1),
    )
    await userEvent.click(screen.getByText('select-b'))
    await waitForLoaded('thread-b')
    await act(async () => boot.reject(Error('late')))
    expect(screen.getByTestId('error')).toBeEmptyDOMElement()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('keeps the target while the previous draft is promoted', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const creation = Promise.withResolvers<ConversationDTO>()
    const history = Promise.withResolvers<never>()
    apiMocks.createConversation.mockReturnValueOnce(creation.promise)
    await renderProvider('/chat/new')
    await waitForLoaded('new')
    await userEvent.click(screen.getByText('ensure-draft'))
    apiMocks.getConversationMessages.mockReturnValueOnce(history.promise)
    await userEvent.click(screen.getByText('select-a'))
    await act(async () => creation.resolve(conversationB))
    expect(screen.getByTestId('selected')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
    await act(async () => history.reject(Error('offline')))
    await waitForLoaded('thread-b')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('switches from A to B without cancelling A', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider()
    await waitForLoaded('thread-a')
    order = []
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')

    expect(order).toEqual(['load:thread-b'])
    expect(screen.getByTestId('running-threads')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('keeps the current conversation when a transition fails', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({ messages: [], hasMore: false, nextCursor: null })
      .mockRejectedValueOnce(new Error('History unavailable'))

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'select-b' }))

    expect(await screen.findByTestId('error')).toHaveTextContent(
      'History unavailable',
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
  })

  it('replaces the url back to the loaded thread when an external navigation fails to load', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({ messages: [], hasMore: false, nextCursor: null })
      .mockRejectedValueOnce(new Error('History unavailable'))

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'external-b' }))

    await waitFor(() =>
      expect(screen.getByTestId('pathname')).toHaveTextContent(
        '/chat/thread-a',
      ),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('error')).toHaveTextContent('History unavailable')
  })

  it('keeps concurrent draft creations isolated by runtime key', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    let resolveFirst!: (value: ConversationDTO) => void
    const firstCreation = new Promise<ConversationDTO>(resolve => {
      resolveFirst = resolve
    })
    apiMocks.createConversation
      .mockImplementationOnce(() => firstCreation)
      .mockResolvedValueOnce(conversationB)

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)
    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))

    await user.click(screen.getByRole('button', { name: 'select-a' }))
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)
    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))
    await waitForLoaded('thread-b')

    resolveFirst(conversationA)

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Conversation A'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-b')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
    expect(screen.getByTestId('runtime-threads')).toHaveTextContent(
      'draft:1:thread-a',
    )
    expect(screen.getByTestId('runtime-threads')).toHaveTextContent(
      'draft:2:thread-b',
    )
  })

  it.each([true, false])(
    'prefers B while deleting A, deletion resolves first: %s',
    async first => {
      const user = userEvent.setup()
      const removal = Promise.withResolvers<void>()
      const history = Promise.withResolvers<unknown>()
      const c = { ...conversationA, id: 'thread-c' }
      apiMocks.listConversations
        .mockResolvedValueOnce([conversationA, conversationB, c])
        .mockResolvedValue([c, conversationB])
      await renderProvider()
      await waitForLoaded('thread-a')
      apiMocks.deleteConversation.mockReturnValueOnce(removal.promise)
      apiMocks.getConversationMessages.mockReturnValueOnce(history.promise)
      await user.dblClick(screen.getByText('remove-a'))
      await user.click(screen.getByText('select-b'))
      if (first) await act(async () => removal.resolve())
      await act(async () =>
        history.resolve({ messages: [], hasMore: false, nextCursor: null }),
      )
      if (!first) await act(async () => removal.resolve())
      await waitForLoaded('thread-b')
      expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(1)
      expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
    },
  )
  it.each([200, 403, 404, 503])(
    'verifies a lost DELETE response without replaying it (%i)',
    async status => {
      apiMocks.listConversations
        .mockResolvedValueOnce([conversationA, conversationB])
        .mockResolvedValue([conversationB])
      apiMocks.deleteConversation.mockRejectedValueOnce(
        new TypeError('connection lost'),
      )
      if (status === 200)
        apiMocks.getConversation.mockResolvedValueOnce(conversationA)
      else
        apiMocks.getConversation.mockRejectedValueOnce(
          new ConversationApiError('cannot read', status),
        )
      await renderProvider()
      await waitForLoaded('thread-a')
      await userEvent.click(screen.getByText('remove-a'))
      expect(apiMocks.getConversation).toHaveBeenCalledExactlyOnceWith(
        testScope,
        'thread-a',
      )
      if (status === 503) {
        await waitFor(() =>
          expect(screen.getByTestId('error')).not.toBeEmptyDOMElement(),
        )
        apiMocks.getConversation.mockRejectedValueOnce(
          new ConversationApiError('gone', 404),
        )
        await userEvent.click(screen.getByText('verify-a'))
        expect(apiMocks.getConversation).toHaveBeenCalledTimes(2)
      }
      await waitForLoaded(status === 200 ? 'thread-a' : 'thread-b')
      expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(1)
    },
  )

  it('excludes deleted A and failed B when both requests settle', async () => {
    const c = { ...conversationA, id: 'thread-c' }
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB, c])
      .mockResolvedValue([conversationB, c])
    const deletion = Promise.withResolvers<void>(),
      history = Promise.withResolvers<never>()
    apiMocks.deleteConversation.mockReturnValueOnce(deletion.promise)
    await renderProvider()
    await waitForLoaded('thread-a')
    apiMocks.getConversationMessages.mockReturnValueOnce(history.promise)
    await userEvent.click(screen.getByText('remove-a'))
    await userEvent.click(screen.getByText('select-b'))
    await act(async () => deletion.resolve())
    await act(async () => history.reject(new TypeError('offline')))
    await waitForLoaded('thread-c')
    expect(
      apiMocks.getConversationMessages.mock.calls.map(call => call[1]),
    ).toEqual(['thread-a', 'thread-b', 'thread-c'])
    expect(screen.getByTestId('error')).not.toBeEmptyDOMElement()
    await userEvent.click(screen.getByText('retry-read'))
    await waitForLoaded('thread-b')
  })

  it('restores the previous address when deleting a pending back target', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    const pending = Promise.withResolvers<never>()
    apiMocks.getConversationMessages.mockReturnValueOnce(pending.promise)
    await userEvent.click(screen.getByText('external-b'))
    await userEvent.click(screen.getByText('remove-b'))
    await act(async () => pending.reject(Error('cancelled')))
    await waitFor(() =>
      expect(screen.getByTestId('pathname')).toHaveTextContent(
        '/chat/thread-a',
      ),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
  })
  it('retries only the failed read after confirmed deletion', async () => {
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValue([conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    apiMocks.getConversationMessages.mockRejectedValueOnce(
      new TypeError('offline'),
    )
    await userEvent.click(screen.getByText('remove-a'))
    await waitFor(() =>
      expect(screen.getByTestId('pathname')).toHaveTextContent(
        '/chat/thread-b',
      ),
    )
    expect(screen.getByTestId('error')).not.toBeEmptyDOMElement()
    expect(screen.getByTestId('loaded')).toBeEmptyDOMElement()
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(2)
    apiMocks.getConversationMessages.mockRejectedValueOnce(
      new Error('still offline'),
    )
    await userEvent.click(screen.getByText('retry-read'))
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
    expect(screen.getByTestId('error')).toHaveTextContent('still offline')
    expect(apiMocks.listConversations).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByText('retry-read'))
    await waitForLoaded('thread-b')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(4)
    expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(1)
  })

  it('does not replay a fork when its response is lost', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider()
    await waitForLoaded('thread-a')
    apiMocks.forkConversation.mockRejectedValueOnce(new TypeError('lost'))
    await userEvent.click(screen.getByText('fork-a'))
    await waitFor(() =>
      expect(apiMocks.listConversations).toHaveBeenCalledTimes(2),
    )
    expect(apiMocks.forkConversation).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
  })
  it('stays outside chat when deletion finishes after leaving', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    const removal = Promise.withResolvers<void>()
    apiMocks.deleteConversation.mockReturnValueOnce(removal.promise)
    await userEvent.click(screen.getByText('remove-a'))
    await userEvent.click(screen.getByText('knowledge'))
    await act(async () => removal.resolve())
    expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })

  it('rejects deletion during model save and leaves a busy server thread intact', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider()
    await waitForLoaded('thread-a')
    const model = Promise.withResolvers<ConversationDTO>()
    apiMocks.updateConversationModelConfig.mockReturnValueOnce(model.promise)
    await userEvent.click(screen.getByText('update-model'))
    await userEvent.click(screen.getByText('remove-a'))
    expect(apiMocks.deleteConversation).not.toHaveBeenCalled()
    await act(async () => model.resolve(conversationA))
    apiMocks.deleteConversation.mockRejectedValueOnce(
      new ConversationApiError('Conversation has an active knowledge run', 409),
    )
    await userEvent.click(screen.getByText('remove-a'))
    await waitFor(() =>
      expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(1),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('error')).toHaveTextContent(
      '请先完成或取消该会话的知识文档任务',
    )
  })

  it.each([403, 404])(
    'drops an inaccessible history target on %i',
    async status => {
      apiMocks.listConversations.mockResolvedValue([
        conversationA,
        conversationB,
      ])
      await renderProvider()
      await waitForLoaded('thread-a')
      apiMocks.getConversationMessages.mockRejectedValueOnce(
        new ConversationApiError('gone', status),
      )
      await userEvent.click(screen.getByText('select-b'))
      await waitFor(() =>
        expect(screen.getByTestId('error')).not.toBeEmptyDOMElement(),
      )
      expect(screen.getByTestId('titles')).not.toHaveTextContent(
        'Conversation B',
      )
      expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    },
  )

  it.each([409, 503])(
    'offers a read retry when deleting the only recovery target fails (%i)',
    async status => {
      apiMocks.listConversations
        .mockResolvedValueOnce([conversationA, conversationB])
        .mockResolvedValue([conversationB])
      await renderProvider()
      await waitForLoaded('thread-a')
      const history = Promise.withResolvers<never>()
      apiMocks.getConversationMessages.mockReturnValueOnce(history.promise)
      await userEvent.click(screen.getByText('remove-a'))
      await waitFor(() =>
        expect(screen.getByTestId('selected')).toHaveTextContent('thread-b'),
      )
      const check = Promise.withResolvers<ConversationDTO>()
      apiMocks.getConversation.mockReturnValueOnce(check.promise)
      apiMocks.deleteConversation.mockRejectedValueOnce(
        new ConversationApiError('busy', status),
      )
      await userEvent.click(screen.getByText('remove-b'))
      await act(async () => history.reject(Error('cancelled')))
      if (status === 503) {
        expect(apiMocks.getConversation).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId('error')).toBeEmptyDOMElement()
        await act(async () => check.resolve(conversationB))
      }
      await waitFor(() =>
        expect(screen.getByTestId('error')).not.toBeEmptyDOMElement(),
      )
      await userEvent.click(screen.getByText('retry-read'))
      await waitForLoaded('thread-b')
      expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(2)
    },
  )

  it('does not delete while a send reservation is unresolved', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider('/', 15)
    await waitForLoaded('thread-a')
    await userEvent.click(screen.getByText('reserve-a'))
    await userEvent.click(screen.getByText('remove-a'))
    await waitFor(() =>
      expect(screen.getByTestId('error')).not.toBeEmptyDOMElement(),
    )
    expect(apiMocks.deleteConversation).not.toHaveBeenCalled()
  })
  it('skips another deleting conversation during recovery', async () => {
    const c = { ...conversationA, id: 'thread-c' }
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB, c])
      .mockResolvedValue([conversationB, c])
    await renderProvider()
    await waitForLoaded('thread-a')
    const a = Promise.withResolvers<void>(),
      b = Promise.withResolvers<void>()
    apiMocks.deleteConversation
      .mockReturnValueOnce(a.promise)
      .mockReturnValueOnce(b.promise)
    await userEvent.click(screen.getByText('remove-a'))
    await userEvent.click(screen.getByText('remove-b'))
    await act(async () => a.resolve())
    await waitForLoaded('thread-c')
    await act(async () => b.resolve())
    expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-c')
  })

  it('stops and settles before deleting and picks the next conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValueOnce([conversationB])
    // 这条用例只看删除前的 settle 顺序，消息加载不记入 order。
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [],
      hasMore: false,
      nextCursor: null,
    })
    apiMocks.deleteConversation.mockImplementation(async () => {
      order.push('delete')
    })

    await renderProvider()
    await waitForLoaded('thread-a')
    order = []
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    await user.click(screen.getByRole('button', { name: 'remove-a' }))
    await waitForLoaded('thread-b')

    expect(order).toEqual(['cancel:thread-a', 'settled:thread-a', 'delete'])
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('does not delete a conversation when cancellation times out', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    activeRuntime = createStuckRuntime()
    await renderProvider('/', 10)
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'attach-a' }))

    await user.click(screen.getByRole('button', { name: 'remove-a' }))

    await waitFor(() =>
      expect(screen.getByTestId('error')).not.toBeEmptyDOMElement(),
    )
    expect(apiMocks.deleteConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
  })

  it('opens a draft when the last conversation is deleted', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA])
      .mockResolvedValueOnce([])

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'remove-a' }))
    await waitForLoaded(DRAFT_THREAD_ID)

    expect(apiMocks.deleteConversation).toHaveBeenCalledWith(
      testScope,
      'thread-a',
    )
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
  })

  it('keeps the draft open when another conversation is deleted', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValueOnce([conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)
    await waitFor(() =>
      expect(screen.getByTestId('pending')).toHaveTextContent('false'),
    )

    await user.click(screen.getByRole('button', { name: 'remove-a' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Conversation B'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent(DRAFT_THREAD_ID)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })

  it('renames without stopping generation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Renamed',
      titleKind: 'manual',
    })

    await renderProvider()
    await waitForLoaded('thread-a')
    order = []
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    await user.click(screen.getByRole('button', { name: 'rename' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Renamed'),
    )
    expect(order).toEqual([])
  })

  it('previews the first user message only while the title is empty', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([
      { ...conversationA, title: '新会话', titleKind: 'none' },
    ])

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'preview-title' }))
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('First question'),
    )
    await user.click(
      screen.getByRole('button', { name: 'preview-title-again' }),
    )

    expect(screen.getByTestId('titles')).toHaveTextContent('First question')
  })

  it('does not preview over a generated or manual title', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Manual title',
      titleKind: 'manual',
    })

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'preview-title' }))
    expect(screen.getByTestId('titles')).toHaveTextContent('Conversation A')

    await user.click(screen.getByRole('button', { name: 'rename' }))
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Manual title'),
    )
    await user.click(screen.getByRole('button', { name: 'preview-title' }))
    expect(screen.getByTestId('titles')).toHaveTextContent('Manual title')
  })

  it('applies a streamed generated title over a manual title', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Manual title',
      titleKind: 'manual',
    })

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'rename' }))
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Manual title'),
    )
    await user.click(screen.getByRole('button', { name: 'generated-title' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Generated title'),
    )
  })

  it('ignores a stale rename response that arrives after a generated title', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    let resolveRename!: (value: ConversationDTO) => void
    apiMocks.renameConversation.mockReturnValue(
      new Promise<ConversationDTO>(resolve => {
        resolveRename = resolve
      }),
    )

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'rename' }))
    await screen.findByText('writing-a')
    await user.click(screen.getByRole('button', { name: 'rename' }))
    expect(apiMocks.renameConversation).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'generated-title' }))
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Generated title'),
    )

    await act(async () => {
      resolveRename({
        ...conversationA,
        title: 'Stale manual title',
        titleKind: 'manual',
      })
    })

    expect(screen.getByTestId('titles')).toHaveTextContent('Generated title')
  })

  it('applies a streamed title only to the thread it belongs to', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')
    await user.click(screen.getByRole('button', { name: 'generated-title' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Generated title'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-b')
  })

  it('loads the thread named in the url', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider('/chat/thread-b')

    await waitForLoaded('thread-b')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('recovers the latest conversation after an unknown link', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider('/chat/thread-zzz')

    await waitForLoaded('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
    expect(screen.getByTestId('error')).toBeEmptyDOMElement()
  })

  it('does not load anything on the knowledge route', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    await renderProvider('/knowledge')

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Conversation A'),
    )
    expect(apiMocks.getConversationMessages).not.toHaveBeenCalled()
    expect(screen.getByTestId('loaded')).toBeEmptyDOMElement()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
  })

  it('does not reload when the url already matches', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    const view = await renderProvider('/chat/thread-a')
    await waitForLoaded('thread-a')

    view.rerenderUi(
      <>
        <WorkspaceScopeProvider scope={testScope}>
          <ConversationsProvider>
            <Probe />
          </ConversationsProvider>
        </WorkspaceScopeProvider>
        <LocationProbe />
      </>,
    )

    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })

  it('resolves a thread id containing percent encoding from the url', async () => {
    const percentThread = { ...conversationB, id: '100%' }
    apiMocks.listConversations.mockResolvedValue([conversationA, percentThread])

    await renderProvider('/chat/100%25')

    await waitForLoaded('100%')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/100%25')
  })

  it('keeps a single history entry when the draft is promoted with replace', async () => {
    const user = userEvent.setup()
    const view = await renderProvider()
    await waitForLoaded(DRAFT_THREAD_ID)
    const lengthAfterDraft = view.router.history.length

    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))
    await waitForLoaded('thread-b')

    expect(view.router.history.length).toBe(lengthAfterDraft)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('returns to a running conversation without reloading', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')
    const loadsBefore = apiMocks.getConversationMessages.mock.calls.length

    await user.click(screen.getByRole('button', { name: 'select-a' }))
    await waitForLoaded('thread-a')

    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(loadsBefore)
    expect(screen.getByTestId('active-key')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('running-threads')).toHaveTextContent('thread-a')
  })

  it('reloads a completed background conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    await user.click(screen.getByRole('button', { name: 'dirty-a' }))
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')
    await user.click(screen.getByRole('button', { name: 'stop-a' }))
    await waitFor(() =>
      expect(screen.getByTestId('running-threads')).toBeEmptyDOMElement(),
    )
    const loadsBefore = apiMocks.getConversationMessages.mock.calls.length

    await user.click(screen.getByRole('button', { name: 'select-a' }))
    await waitForLoaded('thread-a')

    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(
      loadsBefore + 1,
    )
  })

  it('keeps a promoted draft runtime and uses a new key for the next draft', async () => {
    const user = userEvent.setup()
    await renderProvider()
    await waitForLoaded(DRAFT_THREAD_ID)
    const firstKey = screen.getByTestId('active-key').textContent
    expect(firstKey).toMatch(/^draft:/)

    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))
    await waitForLoaded('thread-b')
    expect(screen.getByTestId('active-key')).toHaveTextContent(firstKey ?? '')

    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)
    expect(screen.getByTestId('active-key').textContent).toMatch(/^draft:/)
    expect(screen.getByTestId('active-key').textContent).not.toBe(firstKey)
  })

  it('deletes only the target background runtime', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValueOnce([conversationB])
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')
    await user.click(screen.getByRole('button', { name: 'attach-b' }))
    order = []

    await user.click(screen.getByRole('button', { name: 'remove-a' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).not.toHaveTextContent(
        'Conversation A',
      ),
    )
    expect(order).toContain('cancel:thread-a')
    expect(order).not.toContain('cancel:thread-b')
    expect(screen.getByTestId('running-threads')).toHaveTextContent('thread-b')
  })

  it('does not cancel runtimes when opening the knowledge route', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'attach-a' }))
    order = []

    await user.click(screen.getByRole('button', { name: 'knowledge' }))

    expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
    expect(order).toEqual([])
    expect(screen.getByTestId('running-threads')).toHaveTextContent('thread-a')
  })

  it('keeps the active runtime when it stops', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'attach-a' }))

    await user.click(screen.getByRole('button', { name: 'stop-a' }))

    await waitFor(() =>
      expect(screen.getByTestId('running-threads')).toBeEmptyDOMElement(),
    )
    expect(screen.getByTestId('runtime-keys')).toHaveTextContent('thread-a')
  })

  it('replaces the failed external navigation without growing the history', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({ messages: [], hasMore: false, nextCursor: null })
      .mockRejectedValueOnce(new Error('History unavailable'))

    const view = await renderProvider()
    await waitForLoaded('thread-a')
    const lengthBefore = view.router.history.length

    await user.click(screen.getByRole('button', { name: 'external-b' }))
    await waitFor(() =>
      expect(screen.getByTestId('pathname')).toHaveTextContent(
        '/chat/thread-a',
      ),
    )

    expect(view.router.history.length).toBe(lengthBefore + 1)
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
  })
})

it('skips disposed, disabled and anonymous suggestion requests', async () => {
  const view = renderHook(() => useConversationList(testScope, false))
  view.unmount()
  for (const skip of [true, false]) {
    const { result } = renderHook(() =>
      useConversationList({ ...testScope, kind: 'anonymous' }, skip),
    )
    expect(result.current.welcomeSuggestions).toHaveLength(3)
  }
  renderHook(() => useConversationList(testScope, true))
  await act(async () => {})
  expect(apiMocks.getWelcomeSuggestions).not.toHaveBeenCalled()
})

it('ignores suggestions arriving after a workspace change', async () => {
  const old = Promise.withResolvers<string[]>()
  apiMocks.getWelcomeSuggestions
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue(['new'])
  const { result, rerender } = renderHook(
    scope => useConversationList(scope, false),
    { initialProps: testScope },
  )
  await waitFor(() =>
    expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledOnce(),
  )
  rerender({ ...testScope, epoch: 2, userId: 'other' })
  await waitFor(() =>
    expect(result.current.welcomeSuggestions).toEqual(['new']),
  )
  await act(async () => old.resolve(['stale']))
  expect(result.current.welcomeSuggestions).toEqual(['new'])
})

vi.mock(
  '@/features/chat/conversations/organization-api',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/features/chat/conversations/organization-api')
    >()),
    ...(await import('@/test/sidebar-api')),
    organizeConversation: organize,
  }),
)
it('retries folder assignment without recreating the conversation', async () => {
  organize.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    conversation: conversationB,
    folderId: 'folder',
    pinnedAt: null,
  })
  await renderProvider('/chat/new')
  await waitForLoaded('new')
  const user = userEvent.setup()
  await user.click(screen.getByText('folder-draft'))
  expect(apiMocks.createConversation).not.toHaveBeenCalled()
  await user.click(screen.getByText('ensure-draft'))
  await waitForLoaded('thread-b')
  await user.click(await screen.findByText('retry-folder'))
  expect(organize).toHaveBeenCalledTimes(2)
  expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('retry-folder')).toBeNull()
})

it('retires a failed draft assignment when a manual move succeeds', async () => {
  organize.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    conversation: conversationB,
    folderId: 'other',
    pinnedAt: null,
  })
  await renderProvider('/chat/new')
  await waitForLoaded('new')
  const user = userEvent.setup()
  await user.click(screen.getByText('folder-draft'))
  expect(apiMocks.createConversation).not.toHaveBeenCalled()
  await user.click(screen.getByText('ensure-draft'))
  await waitForLoaded('thread-b')
  await screen.findByText('retry-folder')
  await user.click(screen.getByText('move-elsewhere'))
  expect(organize).toHaveBeenCalledTimes(2)
  expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('retry-folder')).toBeNull()
})

it('keeps the active conversation after the server rejects deletion', async () => {
  apiMocks.listConversations.mockResolvedValue([conversationA])
  apiMocks.deleteConversation.mockRejectedValueOnce(new Error('Thread is busy'))
  await renderProvider()
  await waitForLoaded('thread-a')
  await userEvent.click(screen.getByRole('button', { name: 'remove-a' }))
  await waitFor(() =>
    expect(screen.getByTestId('error')).not.toBeEmptyDOMElement(),
  )
  expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
  expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(1)
})

it('isolates an active-key subscriber from unrelated reservations', async () => {
  apiMocks.listConversations.mockResolvedValue([conversationA])
  const renders = vi.fn()
  function Active() {
    const key = useConversations(state => state.activeRuntimeKey)
    renders(key)
    return <span>{String(key)}</span>
  }
  function Controls() {
    const { tryReserveRun, runningThreadIds } = useConversations()
    return (
      <button onClick={() => tryReserveRun('other', 'other')}>
        {runningThreadIds.includes('other') ? 'reserved' : 'reserve'}
      </button>
    )
  }
  await renderWithProbeRouter(
    <WorkspaceScopeProvider scope={testScope}>
      <ConversationsProvider>
        <Active />
        <Controls />
      </ConversationsProvider>
    </WorkspaceScopeProvider>,
    { initialEntries: ['/chat/thread-a'] },
  )
  await waitFor(() => expect(renders).toHaveBeenLastCalledWith('thread-a'))
  renders.mockClear()
  await userEvent.click(screen.getByText('reserve'))
  await screen.findByText('reserved')
  expect(renders).not.toHaveBeenCalled()
})

it('clears a draft retry after its target disappears without resending the first message', async () => {
  organize
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new ConversationApiError('gone', 404))
  await renderProvider('/chat/new')
  await waitForLoaded('new')
  const user = userEvent.setup()
  await user.click(screen.getByText('folder-draft'))
  await user.click(screen.getByText('ensure-draft'))
  await waitForLoaded('thread-b')
  await user.click(await screen.findByText('retry-folder'))
  await user.click(await screen.findByText('retry-folder'))
  expect(organize).toHaveBeenCalledTimes(3)
  expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('retry-folder')).toBeNull()
})
