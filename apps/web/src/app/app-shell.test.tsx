import { RUN_LIMIT_MESSAGE } from '@/features/chat/conversations/chat-runtime-registry'
import { useState } from 'react'
import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithRouter } from '@/test/router'
import type { AssistantProps } from '@/features/chat/components/assistant'
import type { ConversationDTO } from '@/lib/http/rpc-types'
import { useConversations } from '@/features/chat/conversations/conversations-context'
import { useOptionalKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'

const apiMocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  createConversation: vi.fn(),
  getConversation: vi.fn(),
  getConversationMessages: vi.fn(),
  renameConversation: vi.fn(),
  deleteConversation: vi.fn(),
  getContextUsage: vi.fn(),
  getWelcomeSuggestions: vi.fn(),
}))

vi.mock('@/features/chat/conversations/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

// 通过真实 routeTree 渲染时，ChatPage 默认使用的 Assistant 从 mock 注入。
vi.mock('@/features/chat/components/assistant', () => ({
  Assistant: FakeAssistant,
}))

vi.mock('@/features/chat/runtime/chat-runtime-host', async () => {
  const React = await import('react')
  const { useEffect } = React
  const { createPortal } = await import('react-dom')
  const { useWorkspaceScope } =
    await import('@/components/workspace/workspace-scope')
  const { useLayoutEffect } = await import('react')
  const { useChatRuntimeViewTarget } =
    await import('@/features/chat/runtime/chat-runtime-view-context')
  const { useConversations: useConversationsContext } =
    await import('@/features/chat/conversations/conversations-context')
  function Binding({
    runtimeKey,
    threadId,
  }: {
    runtimeKey: string
    threadId: string
  }) {
    const { attachRuntime, updateRuntimeRunning, markThreadDirty } =
      useConversationsContext()
    const [runtime] = React.useState(() => runtimeFor(threadId))
    useEffect(() => {
      const release = attachRuntime(runtimeKey, runtime)
      return release
    }, [attachRuntime, runtimeKey, runtime])
    useEffect(
      () =>
        runtime.thread.subscribe(() => {
          const { isRunning } = runtime.thread.getState()
          updateRuntimeRunning(runtimeKey, isRunning)
          if (isRunning) markThreadDirty(threadId)
        }),
      [runtime, threadId, runtimeKey, markThreadDirty, updateRuntimeRunning],
    )
    return null
  }
  return {
    ChatRuntimeHost: () => {
      const scope = useWorkspaceScope()
      const { records, activeRuntimeKey, canStartRun } =
        useConversationsContext()
      const { target, markMounted } = useChatRuntimeViewTarget()
      const active = records.find(
        record => record.runtimeKey === activeRuntimeKey,
      )
      useLayoutEffect(() => {
        if (
          target &&
          active?.runtime &&
          target.runtimeKey === active.runtimeKey
        )
          return markMounted(target.runtimeKey, target.element)
      }, [target, active, markMounted])
      return (
        <>
          {records.map(record => (
            <Binding
              key={record.runtimeKey}
              runtimeKey={record.runtimeKey}
              threadId={record.threadId}
            />
          ))}
          {target && active?.runtime
            ? createPortal(
                <FakeAssistant
                  scope={scope}
                  threadId={active.threadId}
                  modelConfig={null}
                  onModelConfigChange={vi.fn()}
                  modelOptions={{ models: [], status: 'ready' }}
                  initialPage={active.initialPage}
                  sendDisabledReason={
                    canStartRun ? undefined : RUN_LIMIT_MESSAGE
                  }
                />,
                target.element,
              )
            : null}
        </>
      )
    },
  }
})

const kdMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => ({ runApi: () => kdMocks }))

const knowledgeMocks = vi.hoisted(() => ({
  visitKnowledgeDocument: vi.fn(),
  updateKnowledgeDocument: vi.fn(),
  listKnowledgeDocuments: vi.fn(),
  setKnowledgeDocumentFavorite: vi.fn(),
  deleteKnowledgeDocument: vi.fn(),
}))

vi.mock('@/features/knowledge-base/api', () => ({
  knowledgeApi: () => knowledgeMocks,
}))

vi.mock('@/components/markdown/markdown-editor', () => ({
  MarkdownEditor: ({ defaultValue }: { defaultValue: string }) => (
    <div data-testid="markdown-editor">{defaultValue}</div>
  ),
}))

const panelMounts = vi.hoisted(() => ({ count: 0 }))

vi.mock('@/features/knowledge-doc/knowledge-doc-panel', async () => {
  const { useEffect } = await import('react')
  const { useKnowledgeDocContext } =
    await import('@/features/knowledge-doc/knowledge-doc-context')
  return {
    KnowledgeDocPanel: () => {
      const { threadId } = useKnowledgeDocContext()
      useEffect(() => {
        panelMounts.count += 1
        return () => {
          panelMounts.count -= 1
        }
      }, [])
      return <div data-testid="knowledge-doc-panel" data-thread={threadId} />
    },
  }
})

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
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
}

const conversationC: ConversationDTO = {
  ...conversationA,
  id: 'thread-c',
  title: 'Conversation C',
}

function message(id: string, text: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text }] }
}

const runtimeByThread = new Map<string, AssistantRuntime>()
let runtimeOrder: string[]

function createRuntime(label: string): AssistantRuntime {
  let running = false
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }

  return {
    thread: {
      getState: () => ({ isRunning: running }),
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      cancelRun: () => {
        const order = runtimeOrder
        order.push(`cancel:${label}`)
        setTimeout(() => {
          order.push(`settled:${label}`)
          running = false
          notify()
        }, 0)
      },
    },
    start: () => {
      running = true
      notify()
    },
    notifyActivity: notify,
  } as unknown as AssistantRuntime
}

function runtimeFor(threadId: string) {
  let runtime = runtimeByThread.get(threadId)
  if (!runtime) {
    runtime = createRuntime(threadId)
    runtimeByThread.set(threadId, runtime)
  }
  return runtime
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

function FakeAssistant(props: AssistantProps) {
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const {
    records,
    ensureDraftThread,
    previewTitle,
    applyGeneratedTitle,
    attachRuntime,
    markThreadDirty,
  } = useConversations()
  const openPanel = knowledgeDoc?.threadId ? knowledgeDoc.openPanel : undefined
  const [createdThreadId, setCreatedThreadId] = useState('')
  const record = records.find(item => item.threadId === props.threadId)
  const text = (record?.initialMessages ?? [])
    .flatMap(item => item.parts)
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('|')
  const testRuntime = record?.runtime as unknown as {
    start: () => void
    notifyActivity: () => void
  }

  return (
    <section
      data-testid="assistant"
      data-thread-id={props.threadId}
      data-runtime-key={record?.runtimeKey}
      data-has-earlier={String(props.initialPage.hasMore)}
    >
      <output data-testid="initial-messages">{text}</output>
      <output data-testid="created-thread">{createdThreadId}</output>
      <button type="button" disabled={!!props.sendDisabledReason}>
        Send message
      </button>
      <button
        type="button"
        onClick={() =>
          void ensureDraftThread(record?.runtimeKey ?? '').then(
            setCreatedThreadId,
          )
        }
      >
        Send first message
      </button>
      {openPanel ? (
        <button type="button" onClick={openPanel}>
          Open knowledge doc
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => {
          testRuntime.start()
          if (record?.runtime) attachRuntime(record.runtimeKey, record.runtime)
        }}
      >
        Register runtime
      </button>
      <button
        type="button"
        onClick={() => {
          markThreadDirty(props.threadId)
          testRuntime.notifyActivity()
        }}
      >
        Simulate activity
      </button>
      <button
        type="button"
        onClick={() =>
          previewTitle(
            props.threadId,
            message('user-message', 'First question'),
          )
        }
      >
        Preview title
      </button>
      <button
        type="button"
        onClick={() => applyGeneratedTitle(props.threadId, 'Generated title')}
      >
        Generated title
      </button>
    </section>
  )
}

async function renderShell(initialEntry = '/') {
  return renderWithRouter({ initialEntries: [initialEntry] })
}

async function waitForThread(threadId: string) {
  return waitFor(() =>
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-thread-id',
      threadId,
    ),
  )
}

// 任何用例中途失败都不能把 fake timers 泄漏给后续用例。
afterEach(() => {
  vi.useRealTimers()
})

beforeEach(() => {
  window.localStorage.clear()
  runtimeByThread.clear()
  runtimeOrder = []
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.listConversations.mockResolvedValue([])
  apiMocks.createConversation.mockResolvedValue(conversationB)
  apiMocks.getConversation.mockResolvedValue(conversationA)
  apiMocks.getConversationMessages.mockResolvedValue({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  apiMocks.renameConversation.mockResolvedValue(conversationA)
  apiMocks.deleteConversation.mockResolvedValue(undefined)
  apiMocks.getWelcomeSuggestions.mockResolvedValue([])
  apiMocks.getContextUsage.mockReset().mockResolvedValue({
    enabled: false,
    messageTokens: 0,
    messageThreshold: 0,
  })
  for (const mock of Object.values(kdMocks)) mock.mockReset()
  kdMocks.listKnowledgeDocRuns.mockResolvedValue([])
  kdMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  for (const mock of Object.values(knowledgeMocks)) mock.mockReset()
  knowledgeMocks.listKnowledgeDocuments.mockResolvedValue([])
  knowledgeMocks.visitKnowledgeDocument.mockResolvedValue({
    id: 'doc-1',
    title: '项目说明',
    content: '# 项目说明',
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    lastAccessedAt: '2026-01-02T00:00:00.000Z',
  })
})

describe('AppShell', () => {
  it('独立复述页不挂载侧栏，返回概览时恢复', async () => {
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 503 }))
    try {
      const view = await renderShell('/retellings/s')
      expect(screen.queryByTestId('sidebar')).toBeNull()
      await act(() => view.router.navigate({ to: '/retellings' }))
      expect(await screen.findByTestId('sidebar')).toBeVisible()
    } finally {
      request.mockRestore()
    }
  })

  it('restores a valid selected conversation and loads its Mastra history', async () => {
    window.localStorage.setItem(
      JSON.stringify([location.origin, 'test', 'thread']),
      'thread-a',
    )
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [message('history-a', 'History A')],
      hasMore: true,
      nextCursor: '2026-01-01T00:00:00.000Z',
    })

    await renderShell()

    await waitForThread('thread-a')
    expect(screen.getByTestId('initial-messages')).toHaveTextContent(
      'History A',
    )
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-has-earlier',
      'true',
    )
    expect(
      await screen.findByRole('button', { name: '打开 Conversation B' }),
    ).toBeInTheDocument()
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(Object.keys(window.localStorage)).toEqual([
      JSON.stringify([location.origin, 'test', 'thread']),
    ])
  })

  it('shows an alert when the initial load fails', async () => {
    apiMocks.listConversations.mockRejectedValue(
      new Error('Backend unavailable'),
    )

    await renderShell()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Backend unavailable',
    )
  })

  it('opens a draft when none exists', async () => {
    await renderShell()

    await waitForThread('new')
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(
      window.localStorage.getItem(
        JSON.stringify([location.origin, 'test', 'thread']),
      ),
    ).toBeNull()
  })

  it('creates the formal conversation on the first draft send', async () => {
    const user = userEvent.setup()
    const view = await renderShell()
    apiMocks.createConversation.mockResolvedValue({
      ...conversationB,
      title: '新会话',
      titleKind: 'none',
    })
    await waitForThread('new')

    await user.click(screen.getByRole('button', { name: 'Send first message' }))

    expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
    await waitFor(() =>
      expect(screen.getByTestId('created-thread')).toHaveTextContent(
        'thread-b',
      ),
    )
    await waitForThread('thread-b')
    expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
    expect(view.router.state.location.pathname).toBe('/chat/thread-b')

    await user.click(screen.getByRole('button', { name: 'Preview title' }))
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '打开 First question' }),
      ).toBeInTheDocument(),
    )
    await user.click(screen.getByRole('button', { name: 'Generated title' }))
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '打开 Generated title' }),
      ).toBeInTheDocument(),
    )
    expect(apiMocks.getConversation).not.toHaveBeenCalled()
  })

  it('remounts the assistant when switching away from a promoted draft', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.createConversation.mockResolvedValue(conversationC)
    await renderShell()
    await waitForThread('thread-a')

    await user.click(screen.getByRole('button', { name: '新建会话' }))
    await waitForThread('new')
    await user.click(screen.getByRole('button', { name: 'Send first message' }))
    await waitForThread('thread-c')
    expect(screen.getByTestId('created-thread')).toHaveTextContent('thread-c')

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )
    await waitForThread('thread-a')

    expect(screen.getByTestId('created-thread')).toBeEmptyDOMElement()
  })

  it('stops and settles generation before opening a draft', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    await user.click(screen.getByRole('button', { name: '新建会话' }))
    await waitForThread('new')

    expect(runtimeOrder).toEqual([])
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
  })

  it('keeps generation running when opening a new chat', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    runtimeByThread.set('thread-a', createStuckRuntime())

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: '新建会话' }))
    await waitForThread('new')

    expect(runtimeOrder).not.toContain('cancel:thread-a')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
  })

  it('keeps generation running while loading another conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages.mockImplementation(
      async (_resource, id) => {
        runtimeOrder.push(`load:${id}`)
        return {
          messages: [
            message(
              `history-${id}`,
              id === 'thread-a' ? 'History A' : 'History B',
            ),
          ],
          hasMore: false,
          nextCursor: null,
        }
      },
    )

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )
    await waitForThread('thread-b')

    expect(runtimeOrder).toEqual(['load:thread-a', 'load:thread-b'])
    expect(screen.getByTestId('initial-messages')).toHaveTextContent(
      'History B',
    )
    expect(
      window.localStorage.getItem(
        JSON.stringify([location.origin, 'test', 'thread']),
      ),
    ).toBe('thread-b')
  })

  it('keeps a streamed title attached to its original thread after switching', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages.mockImplementation(
      async (_resource, id) => ({
        messages: [message(`history-${id}`, `History ${id}`)],
        hasMore: false,
        nextCursor: null,
      }),
    )

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Generated title' }))
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '打开 Generated title' }),
      ).toBeInTheDocument(),
    )
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )
    await waitForThread('thread-b')

    expect(
      screen.getByRole('button', { name: '打开 Generated title' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-thread-id',
      'thread-b',
    )
    expect(
      window.localStorage.getItem(
        JSON.stringify([location.origin, 'test', 'thread']),
      ),
    ).toBe('thread-b')
    expect(apiMocks.getConversation).not.toHaveBeenCalled()
  })

  it('stops generation before deleting and selects the next conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValueOnce([conversationB])
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [message('history-b', 'History B')],
      hasMore: false,
      nextCursor: null,
    })
    apiMocks.deleteConversation.mockImplementation(async () => {
      runtimeOrder.push('delete')
    })

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    screen.getByRole('button', { name: '会话操作 Conversation A' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '删除' }))
    await user.click(await screen.findByRole('button', { name: '删除' }))
    await waitForThread('thread-b')

    expect(runtimeOrder).toEqual([
      'cancel:thread-a',
      'settled:thread-a',
      'delete',
    ])
    expect(apiMocks.getConversationMessages).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'test' }),
      'thread-b',
      expect.objectContaining({ limit: 50 }),
    )
  })

  it('opens a draft when the last conversation is deleted', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA])
      .mockResolvedValueOnce([])
    apiMocks.createConversation.mockResolvedValue(conversationB)

    await renderShell()
    await waitForThread('thread-a')
    screen.getByRole('button', { name: '会话操作 Conversation A' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '删除' }))
    await user.click(await screen.findByRole('button', { name: '删除' }))
    await waitForThread('new')

    expect(apiMocks.deleteConversation).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'test' }),
      'thread-a',
    )
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
  })

  it('keeps conversation actions in the sidebar only', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderShell()
    await waitForThread('thread-a')

    expect(
      await screen.findByRole('button', { name: '会话操作 Conversation A' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '当前会话操作' }),
    ).not.toBeInTheDocument()
  })

  it('renames without stopping the active conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Renamed conversation',
    })

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    screen.getByRole('button', { name: '会话操作 Conversation A' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '重命名' }))
    await user.clear(screen.getByRole('textbox', { name: '会话标题' }))
    await user.type(
      screen.getByRole('textbox', { name: '会话标题' }),
      'Renamed conversation',
    )
    await user.click(screen.getByRole('button', { name: '保存标题' }))

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '打开 Renamed conversation' }),
      ).toBeInTheDocument(),
    )
    expect(runtimeOrder).toEqual([])
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-thread-id',
      'thread-a',
    )
  })

  it('applies a streamed generated title without fetching the conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])

    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Generated title' }))

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '打开 Generated title' }),
      ).toBeInTheDocument(),
    )
    expect(apiMocks.getConversation).not.toHaveBeenCalled()
  })

  it('allows a streamed generated title to overwrite a manual rename', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Manual title',
      titleKind: 'manual',
    })

    await renderShell()
    await waitForThread('thread-a')
    screen.getByRole('button', { name: '会话操作 Conversation A' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '重命名' }))
    await user.clear(screen.getByRole('textbox', { name: '会话标题' }))
    await user.type(
      screen.getByRole('textbox', { name: '会话标题' }),
      'Manual title',
    )
    await user.click(screen.getByRole('button', { name: '保存标题' }))
    await screen.findByRole('button', { name: '打开 Manual title' })
    await user.click(screen.getByRole('button', { name: 'Generated title' }))

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '打开 Generated title' }),
      ).toBeInTheDocument(),
    )
    expect(apiMocks.getConversation).not.toHaveBeenCalled()
  })

  it('deletes B without disturbing A or disabling C', async () => {
    const user = userEvent.setup()
    const deleting = Promise.withResolvers<void>()
    apiMocks.listConversations.mockResolvedValue([
      conversationA,
      conversationB,
      conversationC,
    ])
    apiMocks.deleteConversation.mockReturnValueOnce(deleting.promise)
    await renderShell()
    await waitForThread('thread-a')
    const original = screen.getByTestId('assistant')
    ;(
      await screen.findByRole('button', { name: '会话操作 Conversation B' })
    ).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '删除' }))
    await user.click(await screen.findByRole('button', { name: '删除' }))
    expect(screen.queryByTestId('assistant')).toBe(original)
    expect(
      screen.getByRole('button', { name: '打开 Conversation C' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    ).toHaveAttribute('aria-disabled', 'true')
    await act(async () => deleting.resolve())
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '打开 Conversation B' }),
      ).toBeNull(),
    )
    expect(screen.getByTestId('assistant')).toBe(original)
  })

  it('keeps one skeleton and allows a second selection', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([
      conversationA,
      conversationB,
      conversationC,
    ])
    await renderShell()
    await waitForThread('thread-a')
    const b = Promise.withResolvers<never>(),
      c = Promise.withResolvers<never>()
    apiMocks.getConversationMessages
      .mockReturnValueOnce(b.promise)
      .mockReturnValueOnce(c.promise)
    const open = (name: string) =>
      screen.getByRole('button', { name: '打开 Conversation ' + name })
    await user.click(open('B'))
    const skeleton = await waitFor(() => {
      const status = document.querySelector('main [role=status]')
      expect(status).toBeInTheDocument()
      return status
    })
    expect(open('B')).toHaveAttribute('aria-current', 'page')
    expect(open('C')).toBeEnabled()
    expect(screen.getByRole('button', { name: '新建会话' })).toBeEnabled()
    await user.click(open('C'))
    expect(document.querySelector('main [role=status]')).toBe(skeleton)
    expect(screen.queryByTestId('assistant')).toBeNull()
    await act(async () => b.reject(Error('late')))
    expect(open('C')).toHaveAttribute('aria-current', 'page')
    await act(async () => c.reject(Error('network')))
    await waitForThread('thread-a')
    expect(open('A')).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the current conversation usable when a transition fails', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({
        messages: [message('history-a', 'History A')],
        hasMore: false,
        nextCursor: null,
      })
      .mockRejectedValueOnce(new Error('History unavailable'))

    await renderShell()
    await waitForThread('thread-a')
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'History unavailable',
    )
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-thread-id',
      'thread-a',
    )
    expect(
      window.localStorage.getItem(
        JSON.stringify([location.origin, 'test', 'thread']),
      ),
    ).toBe('thread-a')
  })

  it('disables sending when three conversations are running', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([
      conversationA,
      conversationB,
      conversationC,
    ])
    await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )
    await waitForThread('thread-b')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation C' }),
    )
    await waitForThread('thread-c')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )
    await waitForThread('thread-a')

    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    expect(screen.getAllByRole('img', { name: '运行中' })).toHaveLength(3)
  })

  it('adds a separator and a third panel while the knowledge doc is open', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    kdMocks.listKnowledgeDocRuns.mockResolvedValue([])
    kdMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })

    await renderShell()
    await waitForThread('thread-a')
    expect(screen.getAllByRole('separator')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    expect(screen.getAllByRole('separator')).toHaveLength(2)
    expect(screen.getByTestId('knowledge-doc-panel')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /知识文档面板/ }),
    ).not.toBeInTheDocument()
  })
})

describe('AppShell knowledge doc panel', () => {
  beforeEach(() => {
    kdMocks.listKnowledgeDocRuns.mockReset()
    kdMocks.startKnowledgeDocRun.mockReset()
    kdMocks.listKnowledgeDocRuns.mockResolvedValue([])
    kdMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    panelMounts.count = 0
  })

  function openPanel() {
    fireEvent.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
  }

  it('mounts the panel when the command opens it', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderShell()
    await waitForThread('thread-a')

    openPanel()

    expect(screen.getByTestId('knowledge-doc-panel')).toHaveAttribute(
      'data-thread',
      'thread-a',
    )
    expect(panelMounts.count).toBe(1)
  })

  it('closes the panel when the current conversation is deleted', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValue([conversationB])
    await renderShell()
    await waitForThread('thread-a')
    openPanel()

    screen.getByRole('button', { name: '会话操作 Conversation A' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '删除' }))
    await user.click(await screen.findByRole('button', { name: '删除' }))

    await waitForThread('thread-b')
    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
    expect(panelMounts.count).toBe(0)
  })

  it('keeps the panel open and follows the selected conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    await renderShell()
    await waitForThread('thread-a')
    openPanel()

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )

    await waitForThread('thread-b')
    expect(screen.getByTestId('knowledge-doc-panel')).toHaveAttribute(
      'data-thread',
      'thread-b',
    )
  })
})

describe('AppShell routing', () => {
  it.each(['知识库', '设置'])(
    'clears the conversation selection in %s and restores it on return',
    async destination => {
      const user = userEvent.setup()
      apiMocks.listConversations.mockResolvedValue([conversationA])
      await renderShell()
      await waitForThread('thread-a')
      const conversation = () =>
        screen.getByRole('button', { name: '打开 Conversation A' })
      expect(conversation()).toHaveAttribute('aria-current', 'page')

      await user.click(screen.getByRole('button', { name: destination }))
      expect(conversation()).not.toHaveAttribute('aria-current')

      await user.click(conversation())
      await waitForThread('thread-a')
      expect(conversation()).toHaveAttribute('aria-current', 'page')
    },
  )

  it('keeps A running through knowledge and a switch to B', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    const view = await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    runtimeOrder = []

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )
    await waitForThread('thread-b')
    expect(runtimeOrder).not.toContain('cancel:thread-a')

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )
    await waitForThread('thread-a')
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-runtime-key',
      'thread-a',
    )
    expect(view.router.state.location.pathname).toBe('/chat/thread-a')
  })

  it('keeps the runtime when browser back returns from knowledge', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const view = await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    runtimeOrder = []

    await user.click(screen.getByRole('button', { name: '知识库' }))
    await act(async () => {
      await view.router.history.back()
    })
    await waitForThread('thread-a')

    expect(runtimeOrder).not.toContain('cancel:thread-a')
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-runtime-key',
      'thread-a',
    )
  })

  it('navigates to the knowledge route without rendering the assistant', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const view = await renderShell()
    await waitForThread('thread-a')

    await user.click(screen.getByRole('button', { name: '知识库' }))

    expect(view.router.state.location.pathname).toBe('/knowledge')
    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
    expect(
      screen.getByRole('searchbox', { name: '搜索文档' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('占位 · 后续实现')).not.toBeInTheDocument()
    expect(knowledgeMocks.listKnowledgeDocuments).toHaveBeenCalledWith({
      tab: 'recent',
      query: '',
      sort: 'recent',
    })
  })

  it('opens the document editor from the knowledge list', async () => {
    const user = userEvent.setup()
    knowledgeMocks.listKnowledgeDocuments.mockResolvedValue([
      {
        id: 'doc-1',
        title: '项目说明',
        favorite: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        lastAccessedAt: '2026-01-02T00:00:00.000Z',
      },
    ])
    const view = await renderShell('/knowledge')

    await user.click(
      await screen.findByRole('button', { name: '打开 项目说明' }),
    )

    expect(
      await screen.findByRole('button', { name: '编辑' }),
    ).toBeInTheDocument()
    expect(view.router.state.location.pathname).toBe('/knowledge/doc-1')
  })

  it('does not speculate on sidebar focus or hover', async () => {
    const { knowledgePage } = await import('./page-loaders')
    const load = vi.spyOn(knowledgePage, 'preload').mockResolvedValue()
    await renderShell('/chat/new')
    const button = await screen.findByRole('button', { name: '知识库' })
    await userEvent.setup().hover(button)
    button.focus()
    expect(load).not.toHaveBeenCalled()
    load.mockRestore()
  })

  it('renders the document editor at a direct knowledge document url', async () => {
    const editor = await import('@/components/markdown/async-markdown-editor')
    const load = vi.spyOn(editor, 'preloadMarkdownEditor').mockResolvedValue()
    const view = await renderShell('/knowledge/doc-1')
    await waitFor(() => expect(load).toHaveBeenCalled())
    load.mockRestore()

    expect(
      await screen.findByRole('button', { name: '编辑' }),
    ).toBeInTheDocument()
    expect(
      knowledgeMocks.visitKnowledgeDocument,
    ).toHaveBeenCalledExactlyOnceWith('doc-1')
    expect(view.router.state.location.pathname).toBe('/knowledge/doc-1')
    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /会话栏/ })).toBeInTheDocument()
  })

  it('navigates to the settings route', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const view = await renderShell()
    await waitForThread('thread-a')

    await user.click(screen.getByRole('button', { name: '设置' }))

    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )
    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'AI 服务' }),
    ).toBeInTheDocument()
  })

  it('selects a conversation by url', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    const view = await renderShell()
    await waitForThread('thread-a')

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )

    await waitForThread('thread-b')
    expect(view.router.state.location.pathname).toBe('/chat/thread-b')
  })

  it('switches to the knowledge route and back without reloading or cancelling a dead runtime', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    const view = await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))

    const loadsBefore = apiMocks.getConversationMessages.mock.calls.length
    runtimeOrder = []

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(view.router.state.location.pathname).toBe('/knowledge')

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )

    await waitForThread('thread-a')
    expect(view.router.state.location.pathname).toBe('/chat/thread-a')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(loadsBefore)
    expect(runtimeOrder).toEqual([])
  })

  it('reuses the runtime when returning to a conversation that had activity', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.getConversationMessages.mockImplementation(async (_r, id) => ({
      messages: [message(`history-${id}`, `History ${id}`)],
      hasMore: false,
      nextCursor: null,
    }))
    const view = await renderShell()
    await waitForThread('thread-a')
    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    await user.click(screen.getByRole('button', { name: 'Simulate activity' }))

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(view.router.state.location.pathname).toBe('/knowledge')

    apiMocks.getConversationMessages.mockImplementation(async () => ({
      messages: [message('fresh', 'Fresh answer')],
      hasMore: false,
      nextCursor: null,
    }))
    const loadsBefore = apiMocks.getConversationMessages.mock.calls.length
    runtimeOrder = []

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )

    await waitForThread('thread-a')
    expect(view.router.state.location.pathname).toBe('/chat/thread-a')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(loadsBefore)
    expect(screen.getByTestId('initial-messages')).toHaveTextContent(
      'History thread-a',
    )
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-runtime-key',
      'thread-a',
    )
    expect(runtimeOrder).toEqual([])
  })

  it('deletes a non-current conversation from the knowledge route without leaving it', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValue([conversationA])
    const view = await renderShell('/knowledge')
    await screen.findByRole('button', { name: '会话操作 Conversation B' })
    const loadsBefore = apiMocks.getConversationMessages.mock.calls.length

    screen.getByRole('button', { name: '会话操作 Conversation B' }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: '删除' }))
    await user.click(await screen.findByRole('button', { name: '删除' }))

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '会话操作 Conversation B' }),
      ).not.toBeInTheDocument(),
    )
    expect(view.router.state.location.pathname).toBe('/knowledge')
    expect(apiMocks.getConversationMessages.mock.calls.length).toBe(loadsBefore)
  })

  it('does not stack history entries when the current conversation is clicked again', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const view = await renderShell('/knowledge')
    await screen.findByRole('button', { name: '打开 Conversation A' })

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )
    await waitForThread('thread-a')
    await user.click(
      screen.getByRole('button', { name: '打开 Conversation A' }),
    )

    view.router.history.back()
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/knowledge'),
    )
  })

  it('keeps a sidebar toggle on every route', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    await renderShell()
    await waitForThread('thread-a')

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(screen.getByRole('button', { name: /会话栏/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByRole('button', { name: /会话栏/ })).toBeInTheDocument()
  })

  it('replaces an unknown url with the landing route without rendering invalid pages', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const view = await renderShell('/does/not/exist')

    await waitForThread('thread-a')
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/chat/thread-a'),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('decodes a percent-encoded document id exactly once at a direct url', async () => {
    const encodedId = encodeURIComponent('文档 1')
    const view = await renderShell(`/knowledge/${encodedId}`)

    await screen.findByRole('button', { name: '编辑' })
    expect(knowledgeMocks.visitKnowledgeDocument).toHaveBeenCalledWith('文档 1')
    // URL 保持一次编码，不解码丢失也不双重编码。
    expect(view.router.state.location.href).toBe(`/knowledge/${encodedId}`)
  })
})

// jsdom 没有布局：Group 量到 0 宽会推迟一切布局提交（collapse/expand 都不生效）。
// 这里用可手动触发的 ResizeObserver + 给 Group 元素一个真实矩形，让库按真实尺寸跑。
describe('AppShell sidebar collapse persistence', () => {
  const nativeResizeObserver = globalThis.ResizeObserver
  const observers: Array<{ trigger: () => void }> = []

  beforeEach(() => {
    observers.length = 0
    class SizedResizeObserver implements ResizeObserver {
      private targets = new Set<Element>()
      constructor(private callback: ResizeObserverCallback) {
        observers.push({ trigger: () => this.fire() })
      }
      observe(target: Element) {
        this.targets.add(target)
      }
      unobserve(target: Element) {
        this.targets.delete(target)
      }
      disconnect() {
        this.targets.clear()
      }
      private fire() {
        if (this.targets.size === 0) return
        const entries = [...this.targets].map(target => {
          const rect = target.getBoundingClientRect()
          return {
            target,
            contentRect: rect,
            borderBoxSize: [{ inlineSize: rect.width, blockSize: rect.height }],
            contentBoxSize: [
              { inlineSize: rect.width, blockSize: rect.height },
            ],
            devicePixelContentBoxSize: [],
          }
        }) as ResizeObserverEntry[]
        this.callback(entries, this)
      }
    }
    globalThis.ResizeObserver = SizedResizeObserver
  })

  afterEach(() => {
    globalThis.ResizeObserver = nativeResizeObserver
  })

  // 按 panel 当前的 flex 样式（flexGrow 即布局百分比）分配宽度，再触发 RO，
  // 模拟真实浏览器里「布局提交 → 尺寸变化 → ResizeObserver 回调」的链路。
  function sizeGroups() {
    for (const group of document.querySelectorAll('[data-group]')) {
      group.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 800)
    }
    // 只在同一个 Group 内分配宽度，聊天区嵌套的面板不参与外层布局。
    const panels = [
      screen.getByTestId('sidebar'),
      screen.getByTestId('content'),
    ]
    const weights = panels.map(panel => {
      const grow = Number.parseFloat(panel.style.flexGrow)
      if (Number.isFinite(grow)) return grow
      const basis = Number.parseFloat(panel.style.flexBasis)
      return Number.isFinite(basis) ? basis : 1
    })
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    panels.forEach((panel, index) => {
      const width = total > 0 ? Math.round((weights[index] / total) * 1000) : 0
      panel.getBoundingClientRect = () => new DOMRect(0, 0, width, 800)
      Object.defineProperty(panel, 'offsetWidth', {
        value: width,
        configurable: true,
      })
    })
    for (const observer of observers) observer.trigger()
  }

  it('fully hides the sidebar across a remount and restores it on expand', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const first = await renderShell()
    sizeGroups()
    await waitForThread('thread-a')

    // fireEvent：jsdom 里零尺寸分隔条会命中 userEvent 的 pointerdown 并启动拖拽。
    fireEvent.click(screen.getByRole('button', { name: '收起会话栏' }))
    sizeGroups()
    await screen.findByRole('button', { name: '展开会话栏' })
    expect(screen.queryByTestId('sidebar-bottom')).not.toBeInTheDocument()

    first.unmount()
    await renderShell()
    sizeGroups()
    await waitForThread('thread-a')

    const expand = screen.getByRole('button', { name: '展开会话栏' })
    expect(screen.queryByTestId('sidebar-bottom')).not.toBeInTheDocument()
    fireEvent.click(expand)
    sizeGroups()
    expect(await screen.findByTestId('sidebar-bottom')).toBeVisible()
    expect(screen.getByRole('button', { name: '收起会话栏' })).toBeEnabled()
  })

  it('navigates back to the draft when creating a conversation from settings', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    const view = await renderShell()
    await waitForThread('thread-a')

    await user.click(screen.getByRole('button', { name: '设置' }))
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )

    await user.click(screen.getByRole('button', { name: '新建会话' }))
    await waitForThread('new')
    expect(view.router.state.location.pathname).toBe('/chat/new')
  })

  it('reuses the existing draft when creating a conversation from settings', async () => {
    const user = userEvent.setup()
    const view = await renderShell()
    await waitForThread('new')
    const runtimeKey = screen
      .getByTestId('assistant')
      .getAttribute('data-runtime-key')

    await user.click(screen.getByRole('button', { name: '设置' }))
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe('/settings/ai-services'),
    )

    await user.click(screen.getByRole('button', { name: '新建会话' }))
    await waitForThread('new')
    expect(view.router.state.location.pathname).toBe('/chat/new')
    // 已就绪的草稿只补 URL，不重建 runtime。
    expect(screen.getByTestId('assistant')).toHaveAttribute(
      'data-runtime-key',
      runtimeKey,
    )
  })
})

it('starts the workspace queue only when a real knowledge page has loaded', async () => {
  const pages = await import('./page-loaders')
  const warm = vi.fn(async () => {})
  const loaders = vi.spyOn(pages, 'getIdleLoaders').mockReturnValue([warm])
  const pending = Promise.withResolvers<[]>()
  knowledgeMocks.listKnowledgeDocuments.mockReturnValueOnce(pending.promise)
  try {
    await renderShell('/knowledge')
    expect(warm).not.toHaveBeenCalled()
    pending.resolve([])
    await waitFor(() => expect(warm).toHaveBeenCalledOnce())
    expect(knowledgeMocks.visitKnowledgeDocument).not.toHaveBeenCalled()
  } finally {
    loaders.mockRestore()
  }
})

vi.mock(
  '@/features/chat/conversations/organization-api',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/features/chat/conversations/organization-api')
    >()),
    ...(await import('@/test/sidebar-api')),
  }),
)
