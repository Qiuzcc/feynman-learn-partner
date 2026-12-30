import { ConversationMenu } from '../components/conversation-menu'
import { OrganizationDialog } from '../components/organization-dialogs'
import { useChatPageReady } from './use-chat-page-ready'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type PanelSize,
} from 'react-resizable-panels'

import { PageHeader } from '@/components/workspace/page-header'
import { DraftToolbar } from '@/components/workspace/draft-toolbar'
import { useOptionalKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import { KnowledgeDocPanel } from '@/features/knowledge-doc/knowledge-doc-panel'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { Skeleton } from '@/components/ui/skeleton'
import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'
import { WorkspaceSeparator } from '@/components/workspace/workspace-separator'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import {
  DRAFT_THREAD_ID,
  useConversations,
} from '../conversations/conversations-context'
import { useKnowledgeDocPanelRequest } from '../integrations/knowledge-doc-bridge'
import { useChatRuntimeViewRef } from '../runtime/chat-runtime-view-context'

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
  const [renaming, setRenaming] = useState<string | null>(null)
  const {
    organization,
    sidebar,
    rename,
    remove,
    create,
    draftFolderId,
    failedMoves,
    retryMove,
  } = useConversations()
  const {
    lastDeletedThreadId,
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
  const knowledgeDoc = useOptionalKnowledgeDocContext()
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
  const root = useRef<HTMLElement>(null)
  useChatPageReady(
    root,
    !pending && !!loadedThreadId && !!runtimeRecord?.runtime,
    runtimeHasMessages,
  )
  const canShowDocPanel =
    !isDraft &&
    loadedThreadId !== null &&
    (page.messages.length > 0 ||
      runtimeHasMessages ||
      (knowledgeDoc?.run && knowledgeDoc.blocksSend))
  const docPanelMounted =
    knowledgeDocOpen && !isDraft && loadedThreadId !== null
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

  const collapseDocument = () => {
    docPanelRef.current?.collapse()
    setDocCollapsed(true)
  }

  const handleDocResize = useCallback((size: PanelSize) => {
    setDocCollapsed(size.asPercentage <= 0)
  }, [])

  // 删除当前会话后关掉知识文档面板；普通切换则保持打开并跟随。
  useEffect(() => {
    const previous = previousThreadIdRef.current
    if (previous === loadedThreadId) return
    previousThreadIdRef.current = loadedThreadId
    if (previous !== null && (isDraft || lastDeletedThreadId === previous)) {
      setKnowledgeDocOpen(false)
    }
  }, [lastDeletedThreadId, isDraft, loadedThreadId])

  const title =
    conversations.find(conversation => conversation.id === loadedThreadId)
      ?.title ?? '新会话'
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)

  const row =
    loadedThreadId && sidebar?.state.mode === 'paged'
      ? sidebar.state.byId.get(loadedThreadId)
      : null
  const targetFolder = sidebar?.state.folders.find(f => f.id === draftFolderId)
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
            <DraftToolbar
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={onToggleSidebar}
              reserveTrafficLights={reserveTrafficLights}
            />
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
                <>
                  {row && organization && sidebar && (
                    <ConversationMenu
                      header
                      row={row}
                      folders={sidebar.state.folders}
                      organization={organization}
                      pending={pending}
                      onRename={() => setRenaming(row.conversation.id)}
                      onDelete={() => remove(row.conversation.id)}
                    />
                  )}
                  {canShowDocPanel ? (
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
                          collapseDocument()
                        }
                      }}
                    />
                  ) : null}
                </>
              }
            />
          )}
          {renaming && renaming === loadedThreadId && (
            <OrganizationDialog
              title="重命名会话"
              initial={title}
              thread
              onClose={() => setRenaming(null)}
              onSubmit={async name => {
                if (!(await rename(renaming, name))) throw Error()
              }}
            />
          )}
          {isDraft && targetFolder && (
            <div className="flex items-center justify-center gap-2 text-meta text-muted-foreground">
              保存至「{targetFolder.name}」
              <button type="button" className="text-primary" onClick={create}>
                移回日期分组
              </button>
            </div>
          )}
          {loadedThreadId && failedMoves?.has(loadedThreadId) && (
            <div role="alert" className="text-center text-meta">
              会话已创建，归档失败{' '}
              <button
                type="button"
                className="text-primary"
                onClick={() => void retryMove?.(loadedThreadId)}
              >
                重试移动
              </button>
            </div>
          )}
          <main
            ref={root}
            className="relative flex min-h-0 min-w-0 flex-1 @container"
          >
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
            <KnowledgeDocPanel onClose={collapseDocument} />
          </Panel>
        </>
      ) : null}
    </Group>
  )

  return content
}
