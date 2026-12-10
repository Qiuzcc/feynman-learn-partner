'use client'

import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type PanelSize,
} from 'react-resizable-panels'

import { Assistant, type AssistantProps } from '@/app/assistant'
import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  createConversation,
  deleteConversation,
  ensureAutoTitle,
  getConversationMessages,
  listConversations,
  renameConversation,
  type Conversation,
  type ConversationMessagesPage,
} from '@/lib/api'
import {
  getOrCreateResourceId,
  getSelectedThreadId,
  setSelectedThreadId,
} from '@/lib/identity'
import { IS_DESKTOP } from '@/lib/config'
import {
  listKnowledgeDocRuns,
  startKnowledgeDocRun,
} from '@/lib/knowledge-doc-api'
import { KnowledgeDocPanel } from './knowledge-doc-panel'
import { ChatHeader } from './chat-header'
import { PanelToggle } from './panel-toggle'
import { ThreadSidebar } from './thread-sidebar'
import { WorkspaceSeparator } from './workspace-separator'
import { workspaceLayoutStorage } from './workspace-layout-storage'

type ConversationWorkspaceProps = {
  AssistantComponent?: ComponentType<AssistantProps>
  settleTimeoutMs?: number
}

const DEFAULT_SETTLE_TIMEOUT_MS = 5_000

const SIDEBAR_PANEL_ID = 'sidebar'
const CHAT_PANEL_ID = 'chat'
const DOC_PANEL_ID = 'knowledge-doc'
const WORKSPACE_LAYOUT_ID = 'conversation-workspace'

const subscribe = () => () => {}
const getClientResourceId = () => getOrCreateResourceId()
const getServerResourceId = () => null

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function firstUserText(messages: UIMessage[]): string | null {
  for (const message of messages) {
    if (message.role !== 'user') continue
    const text = message.parts
      .filter(part => part.type === 'text')
      .map(part => part.text)
      .join('')
      .trim()
    if (text) return text
  }
  return null
}

export function ConversationWorkspace({
  AssistantComponent = Assistant,
  settleTimeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
}: ConversationWorkspaceProps) {
  const resourceId = useSyncExternalStore(
    subscribe,
    getClientResourceId,
    getServerResourceId,
  )
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [page, setPage] = useState<ConversationMessagesPage>({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [knowledgeDocOpen, setKnowledgeDocOpen] = useState(false)
  const [knowledgeDocNonce, setKnowledgeDocNonce] = useState(0)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [docCollapsed, setDocCollapsed] = useState(false)

  const sidebarPanelRef = usePanelRef()
  const docPanelRef = usePanelRef()

  const docPanelMounted =
    knowledgeDocOpen && selectedId !== null && resourceId !== null
  const panelIds = useMemo(
    () =>
      docPanelMounted
        ? [SIDEBAR_PANEL_ID, CHAT_PANEL_ID, DOC_PANEL_ID]
        : [SIDEBAR_PANEL_ID, CHAT_PANEL_ID],
    [docPanelMounted],
  )
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: WORKSPACE_LAYOUT_ID,
    panelIds,
    onlySaveAfterUserInteractions: true,
    storage: workspaceLayoutStorage,
  })

  const runtimeRef = useRef<AssistantRuntime | null>(null)
  const pendingRef = useRef(false)
  const initialLoadRef = useRef<Promise<void> | null>(null)
  const titleRequestedRef = useRef(new Set<string>())
  const manualTitleRef = useRef(new Set<string>())

  useEffect(() => {
    if (!resourceId) return
    let active = true

    const load =
      initialLoadRef.current ??
      (async () => {
        let available = await listConversations(resourceId)
        const storedId = getSelectedThreadId()
        let nextId =
          storedId &&
          available.some(conversation => conversation.id === storedId)
            ? storedId
            : (available[0]?.id ?? null)

        if (!nextId) {
          const created = await createConversation(resourceId)
          available = [created]
          nextId = created.id
        }

        const history = await getConversationMessages(resourceId, nextId, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        setConversations(available)
        setPage(history)
        setSelectedId(nextId)
        setSelectedThreadId(nextId)
      })()

    initialLoadRef.current = load
    void load
      .catch(cause => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [resourceId])

  useEffect(
    () => () => {
      runtimeRef.current = null
    },
    [],
  )

  const stopAndSettle = useCallback(async (): Promise<boolean> => {
    const runtime = runtimeRef.current
    runtimeRef.current = null
    if (!runtime || !runtime.thread.getState().isRunning) return false

    return new Promise<boolean>(resolve => {
      let finished = false
      let unsubscribe = () => {}
      const finish = (timedOut: boolean) => {
        if (finished) return
        finished = true
        clearTimeout(timeout)
        unsubscribe()
        resolve(timedOut)
      }
      const timeout = setTimeout(() => finish(true), settleTimeoutMs)

      unsubscribe = runtime.thread.subscribe(() => {
        if (!runtime.thread.getState().isRunning) finish(false)
      })
      if (!runtime.thread.getState().isRunning) {
        finish(false)
        return
      }
      runtime.thread.cancelRun()
    })
  }, [settleTimeoutMs])

  const runTransition = useCallback(
    async (operation: () => Promise<void>) => {
      if (!resourceId || pendingRef.current) return
      pendingRef.current = true
      setPending(true)
      setError(null)

      try {
        const timedOut = await stopAndSettle()
        if (timedOut) {
          setError('Generation did not stop in time; continuing the transition')
        }
        await operation()
      } catch (cause) {
        setError(errorMessage(cause))
      } finally {
        pendingRef.current = false
        setPending(false)
      }
    },
    [resourceId, stopAndSettle],
  )

  const selectConversation = useCallback(
    (conversation: Conversation, page: ConversationMessagesPage) => {
      setConversations(current => {
        const exists = current.some(item => item.id === conversation.id)
        return exists
          ? current.map(item =>
              item.id === conversation.id ? conversation : item,
            )
          : [conversation, ...current]
      })
      setPage(page)
      setSelectedId(conversation.id)
      setSelectedThreadId(conversation.id)
    },
    [],
  )

  const handleNew = useCallback(() => {
    void runTransition(async () => {
      if (!resourceId) return
      const created = await createConversation(resourceId)
      selectConversation(created, {
        messages: [],
        hasMore: false,
        nextCursor: null,
      })
    })
  }, [resourceId, runTransition, selectConversation])

  const handleSelect = useCallback(
    (threadId: string) => {
      if (threadId === selectedId) return
      void runTransition(async () => {
        if (!resourceId) return
        const history = await getConversationMessages(resourceId, threadId, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        const conversation = conversations.find(item => item.id === threadId)
        if (!conversation)
          throw new Error('Conversation is no longer available')
        selectConversation(conversation, history)
      })
    },
    [conversations, resourceId, runTransition, selectConversation, selectedId],
  )

  const handleDelete = useCallback(
    (threadId: string) => {
      void runTransition(async () => {
        if (!resourceId) return
        await deleteConversation(resourceId, threadId)
        if (threadId === selectedId) setKnowledgeDocOpen(false)
        let remaining = await listConversations(resourceId)

        if (remaining.length === 0) {
          remaining = [await createConversation(resourceId)]
        }

        const next =
          remaining.find(conversation => conversation.id === selectedId) ??
          remaining[0]
        if (!next) throw new Error('No conversation is available')

        const history = await getConversationMessages(resourceId, next.id, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        setConversations(remaining)
        setPage(history)
        setSelectedId(next.id)
        setSelectedThreadId(next.id)
      })
    },
    [resourceId, runTransition, selectedId],
  )

  const handleRename = useCallback(
    async (threadId: string, title: string): Promise<boolean> => {
      if (!resourceId) return false
      setError(null)
      try {
        const renamed = await renameConversation(resourceId, threadId, title)
        manualTitleRef.current.add(threadId)
        setConversations(current =>
          current.map(item => (item.id === threadId ? renamed : item)),
        )
        return true
      } catch (cause) {
        setError(errorMessage(cause))
        return false
      }
    },
    [resourceId],
  )

  const handleFinish = useCallback(
    async (options: Parameters<NonNullable<AssistantProps['onFinish']>>[0]) => {
      if (
        !resourceId ||
        !selectedId ||
        titleRequestedRef.current.has(selectedId) ||
        manualTitleRef.current.has(selectedId)
      ) {
        return
      }

      const text = firstUserText(options.messages)
      if (!text) return
      titleRequestedRef.current.add(selectedId)

      try {
        const titled = await ensureAutoTitle(resourceId, selectedId, text)
        setConversations(current =>
          current.map(item => (item.id === selectedId ? titled : item)),
        )
      } catch (cause) {
        titleRequestedRef.current.delete(selectedId)
        setError(errorMessage(cause))
      }
    },
    [resourceId, selectedId],
  )

  const handleRuntimeReady = useCallback((runtime: AssistantRuntime) => {
    runtimeRef.current = runtime
  }, [])

  const handleSidebarResize = useCallback((size: PanelSize) => {
    setSidebarCollapsed(size.asPercentage <= 0)
  }, [])

  const handleDocResize = useCallback((size: PanelSize) => {
    setDocCollapsed(size.asPercentage <= 0)
  }, [])

  const handleKnowledgeDocCommand = useCallback(async () => {
    if (!resourceId || !selectedId) return
    setError(null)
    try {
      const runs = await listKnowledgeDocRuns(resourceId, selectedId)
      const latest = runs[0]
      const active =
        latest !== undefined &&
        (latest.status === 'running' || latest.status === 'suspended')
      if (!active) await startKnowledgeDocRun(resourceId, selectedId)
      setKnowledgeDocOpen(true)
      // 面板已挂载但被折叠时，命令要能把它重新展开。
      docPanelRef.current?.expand()
      // 面板已打开时强制重挂载，重新加载最新 run。
      setKnowledgeDocNonce(current => current + 1)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }, [resourceId, selectedId, docPanelRef])

  const selectedTitle =
    conversations.find(conversation => conversation.id === selectedId)?.title ??
    '新会话'

  if (loading) {
    return <main className="h-dvh" aria-busy="true" />
  }

  return (
    <div className="relative h-dvh min-w-0">
      <Group
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
        className="h-full"
      >
        <Panel
          id={SIDEBAR_PANEL_ID}
          defaultSize={272}
          minSize={200}
          maxSize={480}
          collapsible
          collapsedSize={0}
          groupResizeBehavior="preserve-pixel-size"
          panelRef={sidebarPanelRef}
          onResize={handleSidebarResize}
          className="h-full"
        >
          <ThreadSidebar
            conversations={conversations}
            selectedId={selectedId}
            pending={pending}
            onNew={handleNew}
            onSelect={handleSelect}
            onRename={handleRename}
            onDelete={handleDelete}
          />
        </Panel>

        <WorkspaceSeparator />

        <Panel id={CHAT_PANEL_ID} minSize={360} className="h-full">
          <div className="flex h-full min-w-0 flex-col">
            <ChatHeader
              title={selectedTitle}
              reserveTrafficLights={IS_DESKTOP && sidebarCollapsed}
              leading={
                <PanelToggle
                  side="left"
                  collapsed={sidebarCollapsed}
                  onToggle={() =>
                    sidebarCollapsed
                      ? sidebarPanelRef.current?.expand()
                      : sidebarPanelRef.current?.collapse()
                  }
                />
              }
              trailing={
                docPanelMounted ? (
                  <PanelToggle
                    side="right"
                    collapsed={docCollapsed}
                    onToggle={() =>
                      docCollapsed
                        ? docPanelRef.current?.expand()
                        : docPanelRef.current?.collapse()
                    }
                  />
                ) : null
              }
            />
            <main className="relative flex min-h-0 min-w-0 flex-1">
              {error ? (
                <div
                  role="alert"
                  className="bg-destructive/10 text-destructive absolute inset-x-4 top-4 z-20 rounded-md border p-3 text-sm"
                >
                  {error}
                </div>
              ) : null}
              {pending || !selectedId ? (
                <div className="flex-1" aria-busy="true" />
              ) : (
                <AssistantComponent
                  key={selectedId}
                  resourceId={resourceId ?? ''}
                  threadId={selectedId}
                  initialMessages={page.messages}
                  initialPage={{
                    hasMore: page.hasMore,
                    nextCursor: page.nextCursor,
                  }}
                  onFinish={handleFinish}
                  onRuntimeReady={handleRuntimeReady}
                  onKnowledgeDocCommand={handleKnowledgeDocCommand}
                />
              )}
            </main>
          </div>
        </Panel>

        {knowledgeDocOpen && selectedId && resourceId ? (
          <>
            <WorkspaceSeparator />
            <Panel
              id={DOC_PANEL_ID}
              defaultSize={480}
              minSize={320}
              maxSize="60%"
              collapsible
              collapsedSize={0}
              groupResizeBehavior="preserve-pixel-size"
              panelRef={docPanelRef}
              onResize={handleDocResize}
              className="h-full"
            >
              <KnowledgeDocPanel
                key={knowledgeDocNonce}
                resourceId={resourceId}
                threadId={selectedId}
                onClose={() => setKnowledgeDocOpen(false)}
              />
            </Panel>
          </>
        ) : null}
      </Group>
    </div>
  )
}
