import { RUN_LIMIT_MESSAGE } from '@/features/chat/conversations/chat-runtime-registry'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { PageReadyContext } from '@/components/workspace/page-ready'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type { AssistantProps } from '@/features/chat/components/assistant'
import { useKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import type { ConversationDTO } from '@/lib/http/rpc-types'
import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import { ChatPage } from './chat-page'
import { ChatRuntimeHost } from '../runtime/chat-runtime-host'
import { ChatRuntimeViewProvider } from '../runtime/chat-runtime-view-context'
import { KnowledgeDocBridge } from '../integrations/knowledge-doc-bridge'
import { testScope as baseScope } from '@/test/scope'
import {
  ConversationsContext,
  DRAFT_THREAD_ID,
  type ConversationsContextValue,
} from '../conversations/conversations-context'

const inset = vi.hoisted(() => ({ value: false }))

vi.mock('@/components/workspace/use-desktop-traffic-light-inset', () => ({
  useDesktopTrafficLightInset: () => inset.value,
  useDesktopWindowed: () => inset.value,
}))

vi.mock('../runtime/chat-runtime-host', async () => {
  const { createPortal } = await import('react-dom')
  const { useLayoutEffect } = await import('react')
  const { useChatRuntimeViewTarget } =
    await import('../runtime/chat-runtime-view-context')
  const { useConversations: useConversationsContext } =
    await import('../conversations/conversations-context')
  return {
    ChatRuntimeHost: () => {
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
      return target && active?.runtime
        ? createPortal(
            <FakeAssistant
              scope={testScope}
              threadId={active.threadId}
              modelConfig={null}
              onModelConfigChange={vi.fn()}
              modelOptions={{ models: [], status: 'ready' }}
              initialPage={active.initialPage}
              sendDisabledReason={canStartRun ? undefined : RUN_LIMIT_MESSAGE}
            />,
            target.element,
          )
        : null
    },
  }
})

vi.mock('@/features/knowledge-doc/knowledge-doc-panel', async () => {
  const { useKnowledgeDocContext: useContext } =
    await import('@/features/knowledge-doc/knowledge-doc-context')
  return {
    KnowledgeDocPanel: ({ onClose }: { onClose: () => void }) => {
      const { threadId } = useContext()
      return (
        <div data-testid="knowledge-doc-panel" data-thread={threadId}>
          <button onClick={onClose}>收起面板</button>
          <input aria-label="草稿" />
        </div>
      )
    },
  }
})

const knowledgeDocApiMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => ({
  runApi: () => knowledgeDocApiMocks,
}))

function makeRun(
  threadId: string,
  overrides: Partial<KnowledgeDocRun> = {},
): KnowledgeDocRun {
  return {
    runId: `run-${threadId}`,
    threadId,
    status: 'suspended',
    stage: 'outline',
    outline: '# 会话大纲',
    document: null,
    title: null,
    draft: null,
    result: null,
    error: null,
    anchorMessageId: 'm1',
    hasAnchor: true,
    steps: [
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'waiting_user' },
      { id: 'generate-document', status: 'pending' },
      { id: 'review-document', status: 'pending' },
      { id: 'save-document', status: 'pending' },
    ],
    stats: { messageCount: 1 },
    ...overrides,
  }
}

let testScope: typeof baseScope
beforeEach(() => {
  testScope = { ...baseScope, signal: new AbortController().signal }
  inset.value = false
  for (const mock of Object.values(knowledgeDocApiMocks)) mock.mockReset()
  knowledgeDocApiMocks.listKnowledgeDocRuns.mockResolvedValue([])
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
}

const userMessage = {
  id: 'message-a',
  role: 'user',
  parts: [{ type: 'text', text: 'Hello' }],
} satisfies UIMessage

const activeRuntime = { thread: {} } as unknown as AssistantRuntime

function FakeAssistant(props: AssistantProps) {
  const { openPanel } = useKnowledgeDocContext()

  return (
    <section data-testid="assistant" data-thread-id={props.threadId}>
      <button type="button" onClick={openPanel}>
        Open knowledge doc
      </button>
    </section>
  )
}

function createValue(
  overrides: Partial<ConversationsContextValue> = {},
): ConversationsContextValue {
  return {
    welcomeSuggestions: [],
    conversations: [conversationA, conversationB],
    draftModelConfig: null,
    setDraftModelConfig: vi.fn(),
    updateModelConfig: vi.fn(async () => ({ ok: true as const })),
    loadedThreadId: 'thread-a',
    page: { messages: [], hasMore: false, nextCursor: null },
    loading: false,
    selectedThreadId: null,
    navigation: null,
    navigationError: null,
    retryNavigation: vi.fn(),
    dismissNavigationError: vi.fn(),
    writeIssues: [],
    dismissIssue: vi.fn(),
    forkingMessageId: () => null,
    verifyDeletion: vi.fn(),
    isDeleting: () => false,
    isDeleted: () => false,
    error: null,
    create: vi.fn(),
    ensureDraftThread: vi.fn(async () => 'thread-b'),
    fork: vi.fn(async () => false),
    select: vi.fn(),
    rename: vi.fn(async () => true),
    remove: vi.fn(),
    markThreadDirty: vi.fn(),
    records: [
      {
        runtimeKey: 'thread-a',
        threadId: 'thread-a',
        runtime: activeRuntime,
        isRunning: false,
        initialMessages: [],
        initialPage: { hasMore: false, nextCursor: null },
      },
    ],
    activeRuntimeKey: 'thread-a',
    runningRuntimeKeys: [],
    runningThreadIds: [],
    canStartRun: true,
    attachRuntime: vi.fn(),
    updateRuntimeRunning: vi.fn(),
    tryReserveRun: vi.fn(() => true),
    releaseRun: vi.fn(),
    previewTitle: vi.fn(),
    applyGeneratedTitle: vi.fn(),
    ...overrides,
  }
}

function nonEmptyValue(
  overrides: Partial<ConversationsContextValue> = {},
): ConversationsContextValue {
  const value = createValue()
  return createValue({
    page: { messages: [userMessage], hasMore: false, nextCursor: null },
    records: [
      {
        ...value.records[0]!,
        initialMessages: [userMessage],
        hasMessages: true,
      },
    ],
    ...overrides,
  })
}

function draftValue(
  overrides: Partial<ConversationsContextValue> = {},
): ConversationsContextValue {
  return createValue({
    loadedThreadId: DRAFT_THREAD_ID,
    activeRuntimeKey: 'draft:1',
    records: [
      {
        runtimeKey: 'draft:1',
        threadId: DRAFT_THREAD_ID,
        runtime: activeRuntime,
        isRunning: false,
        initialMessages: [],
        initialPage: { hasMore: false, nextCursor: null },
      },
    ],
    ...overrides,
  })
}

async function renderRoute(
  value: ConversationsContextValue,
  options: {
    ready?: () => void
    initialEntries?: string[]
    sidebarCollapsed?: boolean
    onToggleSidebar?: () => void
  } = {},
) {
  const {
    initialEntries = ['/chat/thread-a'],
    sidebarCollapsed = false,
    onToggleSidebar = () => {},
  } = options
  return renderWithProbeRouter(
    <WorkspaceScopeProvider scope={testScope}>
      <ConversationsContext.Provider value={value}>
        <KnowledgeDocBridge>
          <ChatRuntimeViewProvider>
            <ChatRuntimeHost />
            <PageReadyContext.Provider value={options.ready ?? null}>
              <ChatPage
                sidebarCollapsed={sidebarCollapsed}
                onToggleSidebar={onToggleSidebar}
              />
            </PageReadyContext.Provider>
          </ChatRuntimeViewProvider>
        </KnowledgeDocBridge>
      </ConversationsContext.Provider>
    </WorkspaceScopeProvider>,
    { initialEntries },
  )
}

describe('ChatRoute', () => {
  it('reports a new chat only after the portal receives the composer', async () => {
    const ready = vi.fn()
    await renderRoute(draftValue(), { ready })
    const portal = await screen.findByTestId('assistant')
    await new Promise(requestAnimationFrame)
    expect(ready).not.toHaveBeenCalled()
    const shell = document.createElement('div')
    shell.dataset.slot = 'aui_composer-shell'
    shell.append(document.createElement('textarea'))
    portal.append(shell)
    await waitFor(() => expect(ready).toHaveBeenCalledOnce())
  })

  it('renders the assistant without a doc separator by default', async () => {
    await renderRoute(createValue())

    expect(screen.getByTestId('assistant')).toBeInTheDocument()
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
  })

  it('mounts the knowledge doc panel on command and adds a separator', async () => {
    const user = userEvent.setup()
    await renderRoute(createValue())

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))

    expect(screen.getByTestId('knowledge-doc-panel')).toBeInTheDocument()
    expect(screen.getAllByRole('separator')).toHaveLength(1)
    expect(
      screen.queryByRole('button', { name: '收起知识文档面板' }),
    ).not.toBeInTheDocument()
  })

  it('keeps the panel open and follows the selected conversation', async () => {
    const user = userEvent.setup()
    knowledgeDocApiMocks.listKnowledgeDocRuns.mockImplementation(
      async (threadId: string) => [makeRun(threadId)],
    )
    const value = nonEmptyValue()
    const view = await renderRoute(value)

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    view.rerenderUi(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsContext.Provider
          value={{ ...value, loadedThreadId: 'thread-b' }}
        >
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <PageReadyContext.Provider value={null}>
                <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
              </PageReadyContext.Provider>
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsContext.Provider>
      </WorkspaceScopeProvider>,
    )

    expect(await screen.findByTestId('knowledge-doc-panel')).toHaveAttribute(
      'data-thread',
      'thread-b',
    )
  })

  it('closes the panel when the previous thread was deleted', async () => {
    const user = userEvent.setup()
    knowledgeDocApiMocks.listKnowledgeDocRuns.mockImplementation(
      async (threadId: string) => [makeRun(threadId)],
    )
    const value = nonEmptyValue()
    const view = await renderRoute(value)

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    view.rerenderUi(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsContext.Provider
          value={{
            ...value,
            isDeleted: id => id === value.loadedThreadId,
            loadedThreadId: 'thread-b',
            conversations: [conversationB],
          }}
        >
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <PageReadyContext.Provider value={null}>
                <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
              </PageReadyContext.Provider>
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsContext.Provider>
      </WorkspaceScopeProvider>,
    )

    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('button', { name: '展开知识文档面板' }),
    ).toBeInTheDocument()
  })

  it('collapses from the panel header without unmounting the current draft', async () => {
    const user = userEvent.setup()
    await renderRoute(nonEmptyValue())
    const expand = () =>
      screen.getByRole('button', { name: '展开知识文档面板' })
    await user.click(expand())
    const input = screen.getByLabelText('草稿')
    fireEvent.change(input, { target: { value: '草稿内容' } })
    expect(input).toHaveValue('草稿内容')
    await user.click(screen.getByRole('button', { name: '收起面板' }))
    await user.click(expand())
    expect(screen.getByLabelText('草稿')).toBe(input)
    expect(input).toHaveValue('草稿内容')
  })

  it('shows the toggle for a non-empty conversation without doc content', async () => {
    const user = userEvent.setup()
    await renderRoute(nonEmptyValue())

    const expand = await screen.findByRole('button', {
      name: '展开知识文档面板',
    })
    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()

    await user.click(expand)
    expect(screen.getByTestId('knowledge-doc-panel')).toBeInTheDocument()
    const collapse = screen.getByRole('button', {
      name: '收起知识文档面板',
    })
    await user.click(collapse)

    expect(
      screen.getByRole('button', { name: '展开知识文档面板' }),
    ).toBeInTheDocument()
  })

  it('derives toggle visibility from each conversation emptiness', async () => {
    const value = nonEmptyValue()
    const view = await renderRoute(value)

    expect(
      await screen.findByRole('button', { name: '展开知识文档面板' }),
    ).toBeInTheDocument()

    view.rerenderUi(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsContext.Provider
          value={createValue({ loadedThreadId: 'thread-b' })}
        >
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <PageReadyContext.Provider value={null}>
                <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
              </PageReadyContext.Provider>
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsContext.Provider>
      </WorkspaceScopeProvider>,
    )

    expect(
      screen.queryByRole('button', { name: '展开知识文档面板' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '收起知识文档面板' }),
    ).not.toBeInTheDocument()

    view.rerenderUi(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsContext.Provider value={value}>
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <PageReadyContext.Provider value={null}>
                <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
              </PageReadyContext.Provider>
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsContext.Provider>
      </WorkspaceScopeProvider>,
    )

    expect(
      await screen.findByRole('button', { name: '展开知识文档面板' }),
    ).toBeInTheDocument()
  })

  it('keeps the panel accessible when an active run has no visible anchor', async () => {
    knowledgeDocApiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun('thread-a'),
    ])
    await renderRoute(createValue())

    expect(
      await screen.findByRole('button', { name: '展开知识文档面板' }),
    ).toBeEnabled()
  })

  it('shows the toggle when the runtime already has messages', async () => {
    const value = createValue()
    await renderRoute(
      createValue({
        records: [
          {
            ...value.records[0]!,
            hasMessages: true,
          },
        ],
      }),
    )

    expect(
      await screen.findByRole('button', { name: '展开知识文档面板' }),
    ).toBeInTheDocument()
  })

  it('waits for the matching portal before revealing content', async () => {
    await renderRoute(createValue({ activeRuntimeKey: null }))
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true')
    expect(await screen.findByRole('status')).toBeInTheDocument()
  })

  it('offers dismissal instead of a dead retry for a removed target', async () => {
    await renderRoute(
      createValue({
        navigationError: { id: 'thread-b', message: 'gone' },
        error: 'gone',
        isDeleted: id => id === 'thread-b',
      }),
    )
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled()
  })

  it('renders a history skeleton during navigation', async () => {
    await renderRoute(
      createValue({
        selectedThreadId: 'thread-b',
        navigation: {
          targetId: 'thread-b',
          sequence: 1,
          source: 'select',
          phase: 'loading-history',
        },
      }),
    )

    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    expect(await screen.findByRole('status')).toHaveAttribute(
      'data-slot',
      'aui_thread-history-skeleton',
    )
  })

  it('does not detach the persistent runtime on unmount', async () => {
    const release = vi.fn()
    const attachRuntime = vi.fn(() => release)
    const { unmount } = await renderRoute(createValue({ attachRuntime }))

    expect(screen.getByTestId('assistant')).toBeInTheDocument()
    unmount()
    expect(attachRuntime).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
  })

  it('hides the page header in draft and keeps the sidebar toggle working', async () => {
    const onToggleSidebar = vi.fn()
    const user = userEvent.setup()
    await renderRoute(draftValue(), {
      initialEntries: ['/chat/new'],
      onToggleSidebar,
    })

    expect(screen.queryByTestId('page-header')).not.toBeInTheDocument()
    expect(screen.getByTestId('draft-drag-region')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: '收起会话栏' })
    await user.click(toggle)
    expect(onToggleSidebar).toHaveBeenCalledTimes(1)
  })

  it('restores the page header and removes draft chrome after the first message', async () => {
    const view = await renderRoute(draftValue(), {
      initialEntries: ['/chat/new'],
    })
    expect(screen.queryByTestId('page-header')).not.toBeInTheDocument()

    view.rerenderUi(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsContext.Provider value={createValue()}>
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <PageReadyContext.Provider value={null}>
                <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
              </PageReadyContext.Provider>
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsContext.Provider>
      </WorkspaceScopeProvider>,
    )

    expect(screen.getByTestId('page-header')).toBeInTheDocument()
    expect(screen.queryByTestId('draft-toolbar')).not.toBeInTheDocument()
    expect(screen.queryByTestId('draft-drag-region')).not.toBeInTheDocument()
  })

  it('shows header and hero chrome independently for a non-draft empty thread', async () => {
    await renderRoute(createValue())

    expect(screen.getByTestId('page-header')).toBeInTheDocument()
    expect(screen.queryByTestId('draft-toolbar')).not.toBeInTheDocument()
  })

  it('marks the draft toggle to reserve traffic lights when inset applies', async () => {
    inset.value = true
    await renderRoute(draftValue(), {
      initialEntries: ['/chat/new'],
      sidebarCollapsed: true,
    })

    expect(screen.getByTestId('draft-toolbar')).toHaveAttribute(
      'data-traffic-inset',
      'true',
    )
  })
})

it('首次请求失败后结束等待并允许原地重试', async () => {
  const retryNavigation = vi.fn()
  await renderRoute(
    createValue({
      loadedThreadId: null,
      activeRuntimeKey: null,
      error: 'offline',
      retryNavigation,
    }),
  )
  expect(screen.queryByRole('status')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /重试|重新加载/ }))
  expect(retryNavigation).toHaveBeenCalledOnce()
})
