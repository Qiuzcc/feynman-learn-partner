import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type PanelSize,
} from 'react-resizable-panels'

import { PageHeader } from '@/components/workspace/page-header'
import { cn } from '@/lib/utils'
import { KnowledgeDocPanel } from '@/features/knowledge-doc/knowledge-doc-panel'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { Skeleton } from '@/components/ui/skeleton'
import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'
import { WorkspaceSeparator } from '@/components/workspace/workspace-separator'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { DRAFT_THREAD_ID, useConversations } from './conversations-provider'
import { useKnowledgeDocPanelRequest } from './knowledge-doc-bridge'
import { useChatRuntimeViewRef } from './chat-runtime-view-context'

const CHAT_PANEL_ID = 'chat'
const DOC_PANEL_ID = 'knowledge-doc'
const CHAT_LAYOUT_ID = 'chat-workspace'

function ChatHistorySkeleton() {
  return (
    <div
      data-slot="aui_thread-history-skeleton"
      role="status"
      className="animate-in fade-in fill-mode-both flex flex-col gap-y-6 [animation-delay:150ms] [animation-duration:200ms]"
    >
      <span className="sr-only">正在加载会话</span>
      <Skeleton className="ml-auto h-9 w-2/5 rounded-xl motion-reduce:animate-none" />
      <div className="flex flex-col gap-y-2">
        <Skeleton className="h-4 w-11/12 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-4/5 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-3/5 motion-reduce:animate-none" />
      </div>
      <Skeleton className="ml-auto h-9 w-1/3 rounded-xl motion-reduce:animate-none" />
      <div className="flex flex-col gap-y-2">
        <Skeleton className="h-4 w-10/12 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-3/5 motion-reduce:animate-none" />
      </div>
    </div>
  )
}

export type ChatPageProps = {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

/** 对话路由页：列头 + 「对话 / 知识文档」双列；状态与切换流程都在 ConversationsProvider。 */
export function ChatPage({ sidebarCollapsed, onToggleSidebar }: ChatPageProps) {
  const {
    resourceId,
    conversations,
    loadedThreadId,
    page,
    pending,
    error,
    records,
  } = useConversations()
  const [knowledgeDocOpen, setKnowledgeDocOpen] = useState(false)
  const [docCollapsed, setDocCollapsed] = useState(false)
  const docPanelRef = usePanelRef()
  const panelRequest = useKnowledgeDocPanelRequest()
  const previousThreadIdRef = useRef(loadedThreadId)
  const isDraft = loadedThreadId === DRAFT_THREAD_ID
  const runtimeRecord = records.find(
    record => record.threadId === loadedThreadId,
  )
  const runtimeViewRef = useChatRuntimeViewRef(
    pending || !runtimeRecord?.runtime ? null : runtimeRecord.runtimeKey,
  )

  const runtimeHasMessages =
    runtimeRecord?.hasMessages ??
    (runtimeRecord?.initialMessages.length ?? 0) > 0
  const canShowDocPanel =
    !isDraft &&
    loadedThreadId !== null &&
    resourceId !== null &&
    (page.messages.length > 0 || runtimeHasMessages)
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

  useEffect(() => {
    if (panelRequest === 0) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKnowledgeDocOpen(true)
    docPanelRef.current?.expand()
  }, [docPanelRef, panelRequest])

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
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)

  const content = (
    <Group
      orientation="horizontal"
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
      className="h-full"
    >
      <Panel
        id={CHAT_PANEL_ID}
        minSize={360}
        className="h-full"
        style={{ overflow: 'hidden' }}
      >
        <div className="relative flex h-full min-w-0 flex-col">
          {isDraft ? (
            <>
              {/* 草稿态无列头：透明拖拽条承接窗口拖拽，开关悬浮左上角。 */}
              <div
                data-testid="draft-drag-region"
                aria-hidden
                className="absolute inset-x-0 top-0 z-10 h-10 [-webkit-app-region:drag]"
              />
              <div
                data-testid="draft-toolbar"
                data-traffic-inset={reserveTrafficLights}
                className={cn(
                  'absolute top-2.5 z-20',
                  reserveTrafficLights ? 'left-20' : 'left-2.5',
                )}
              >
                <PanelToggle
                  side="left"
                  collapsed={sidebarCollapsed}
                  onToggle={onToggleSidebar}
                />
              </div>
            </>
          ) : (
            <PageHeader
              title={title}
              reserveTrafficLights={reserveTrafficLights}
              leading={
                <PanelToggle
                  side="left"
                  collapsed={sidebarCollapsed}
                  onToggle={onToggleSidebar}
                />
              }
              trailing={
                canShowDocPanel ? (
                  <PanelToggle
                    side="right"
                    collapsed={!docPanelMounted || docCollapsed}
                    onToggle={() => {
                      if (!docPanelMounted) {
                        setDocCollapsed(false)
                        setKnowledgeDocOpen(true)
                        return
                      }
                      if (docCollapsed) {
                        docPanelRef.current?.expand()
                        setDocCollapsed(false)
                      } else {
                        docPanelRef.current?.collapse()
                        setDocCollapsed(true)
                      }
                    }}
                  />
                ) : null
              }
            />
          )}
          <main className="relative flex min-h-0 min-w-0 flex-1 @container">
            {error ? (
              <div
                role="alert"
                className="bg-destructive/10 text-destructive absolute inset-x-4 top-4 z-20 rounded-md border p-3 text-meta"
              >
                {error}
              </div>
            ) : null}
            {pending || !loadedThreadId || !runtimeRecord?.runtime ? (
              <div
                className="bg-background absolute inset-0 overflow-y-auto"
                aria-busy="true"
              >
                <div
                  data-slot="aui_thread-content"
                  className="mx-auto flex w-full flex-col px-4 pt-4"
                >
                  <ChatHistorySkeleton />
                </div>
              </div>
            ) : null}
            <div
              ref={runtimeViewRef}
              className="h-full min-h-0 min-w-0 flex-1"
              aria-busy={pending || !runtimeRecord?.runtime}
            />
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

  return content
}
