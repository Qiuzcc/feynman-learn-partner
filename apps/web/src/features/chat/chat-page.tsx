import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type PanelSize,
} from 'react-resizable-panels'

import { Assistant, type AssistantProps } from '@/features/chat/assistant'
import { PageHeader } from '@/components/workspace/page-header'
import { KnowledgeDocProvider } from '@/features/knowledge-doc/knowledge-doc-context'
import { KnowledgeDocPanel } from '@/features/knowledge-doc/knowledge-doc-panel'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'
import { WorkspaceSeparator } from '@/components/workspace/workspace-separator'
import { IS_DESKTOP } from '@/lib/config'
import { DRAFT_THREAD_ID, useConversations } from './conversations-provider'

const CHAT_PANEL_ID = 'chat'
const DOC_PANEL_ID = 'knowledge-doc'
const CHAT_LAYOUT_ID = 'chat-workspace'

export type ChatPageProps = {
  AssistantComponent?: ComponentType<AssistantProps>
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

/** 对话路由页：列头 + 「对话 / 知识文档」双列；状态与切换流程都在 ConversationsProvider。 */
export function ChatPage({
  AssistantComponent = Assistant,
  sidebarCollapsed,
  onToggleSidebar,
}: ChatPageProps) {
  const {
    resourceId,
    conversations,
    loadedThreadId,
    pending,
    error,
    records,
    canStartRun,
  } = useConversations()
  const [knowledgeDocOpen, setKnowledgeDocOpen] = useState(false)
  const [docCollapsed, setDocCollapsed] = useState(false)
  const docPanelRef = usePanelRef()
  const previousThreadIdRef = useRef(loadedThreadId)
  const isDraft = loadedThreadId === DRAFT_THREAD_ID
  const runtimeRecord = records.find(
    record => record.threadId === loadedThreadId,
  )

  const docPanelMounted =
    knowledgeDocOpen &&
    !isDraft &&
    loadedThreadId !== null &&
    resourceId !== null
  const panelIds = useMemo(
    () => (docPanelMounted ? [CHAT_PANEL_ID, DOC_PANEL_ID] : [CHAT_PANEL_ID]),
    [docPanelMounted],
  )
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: CHAT_LAYOUT_ID,
    panelIds,
    onlySaveAfterUserInteractions: true,
    storage: workspaceLayoutStorage,
  })

  const handleOpenKnowledgeDocPanel = useCallback(() => {
    setKnowledgeDocOpen(true)
    // 面板已挂载但被折叠时，命令要能把它重新展开。
    docPanelRef.current?.expand()
  }, [docPanelRef])

  const handleDocResize = useCallback((size: PanelSize) => {
    setDocCollapsed(size.asPercentage <= 0)
  }, [])

  // 删除当前会话后关掉知识文档面板；普通切换则保持打开并跟随。
  useEffect(() => {
    const previous = previousThreadIdRef.current
    if (previous === loadedThreadId) return
    previousThreadIdRef.current = loadedThreadId
    if (
      previous !== null &&
      (isDraft ||
        !conversations.some(conversation => conversation.id === previous))
    ) {
      setKnowledgeDocOpen(false)
    }
  }, [conversations, isDraft, loadedThreadId])

  const title =
    conversations.find(conversation => conversation.id === loadedThreadId)
      ?.title ?? '新会话'

  const content = (
    <Group
      orientation="horizontal"
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
      className="h-full"
    >
      <Panel id={CHAT_PANEL_ID} minSize={360} className="h-full">
        <div className="flex h-full min-w-0 flex-col">
          <PageHeader
            title={title}
            reserveTrafficLights={IS_DESKTOP && sidebarCollapsed}
            leading={
              <PanelToggle
                side="left"
                collapsed={sidebarCollapsed}
                onToggle={onToggleSidebar}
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
            {pending || !loadedThreadId || !runtimeRecord?.runtime ? (
              <div className="flex-1" aria-busy="true" />
            ) : (
              <AssistantComponent
                resourceId={resourceId ?? ''}
                threadId={loadedThreadId}
                runtime={runtimeRecord.runtime}
                initialPage={runtimeRecord.initialPage}
                canStartRun={canStartRun}
              />
            )}
          </main>
        </div>
      </Panel>

      {docPanelMounted ? (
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
            <KnowledgeDocPanel />
          </Panel>
        </>
      ) : null}
    </Group>
  )

  if (!resourceId) return content

  return (
    <KnowledgeDocProvider
      resourceId={resourceId}
      threadId={isDraft ? null : loadedThreadId}
      onOpenPanel={handleOpenKnowledgeDocPanel}
    >
      {content}
    </KnowledgeDocProvider>
  )
}
