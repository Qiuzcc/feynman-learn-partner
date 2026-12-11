import { useCallback, useRef, useState, useSyncExternalStore } from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type Layout,
  type LayoutChangedMeta,
  type PanelSize,
} from 'react-resizable-panels'
import { HashRouter, Navigate, Route, Routes } from 'react-router'

import type { AssistantProps } from '@/features/chat/assistant'
import { ThreadSidebar } from '@/features/chat/thread-sidebar'
import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'
import { WorkspaceSeparator } from '@/components/workspace/workspace-separator'
import { ChatRoute } from '@/features/chat/chat-page'
import {
  ConversationsProvider,
  useConversations,
} from '@/features/chat/conversations-provider'
import { KnowledgeDocumentRoute } from '@/features/knowledge-base/document-page'
import { KnowledgeRoute } from '@/features/knowledge-base/knowledge-page'
import { SettingsPlaceholder } from '@/routes/settings/-settings-placeholder'

const SIDEBAR_PANEL_ID = 'sidebar'
const CONTENT_PANEL_ID = 'content'
const SHELL_LAYOUT_ID = 'app-shell'
const PANEL_IDS = [SIDEBAR_PANEL_ID, CONTENT_PANEL_ID]

export type AppShellProps = {
  AssistantComponent?: React.ComponentType<AssistantProps>
  settleTimeoutMs?: number
}

const subscribeMounted = () => () => {}
const getMountedOnClient = () => true
const getMountedOnServer = () => false

/** 应用外壳：hash 路由 + 左侧固定边栏 + 右侧整块路由区域。 */
export function AppShell({
  AssistantComponent,
  settleTimeoutMs,
}: AppShellProps) {
  // HashRouter 渲染期读 window.location，服务端渲染会 hydration 不一致；
  // 挂载前先给一个占位，与工作区原来的 loading 分支写法一致。
  const mounted = useSyncExternalStore(
    subscribeMounted,
    getMountedOnClient,
    getMountedOnServer,
  )
  if (!mounted) return <main className="h-dvh" aria-busy="true" />

  return (
    <HashRouter>
      <AppShellContent
        AssistantComponent={AssistantComponent}
        settleTimeoutMs={settleTimeoutMs}
      />
    </HashRouter>
  )
}

/** 不含 Router 的外壳，测试里包 MemoryRouter 使用。 */
export function AppShellContent({
  AssistantComponent,
  settleTimeoutMs,
}: AppShellProps) {
  return (
    <ConversationsProvider settleTimeoutMs={settleTimeoutMs}>
      <ShellLayout AssistantComponent={AssistantComponent} />
    </ConversationsProvider>
  )
}

/** 首屏解析中的 `/` 路由；首屏加载失败时错误必须可见，不能停在永久空白。 */
function RootRoute() {
  const { error } = useConversations()
  if (error) {
    return (
      <main className="flex h-full items-start justify-center p-4">
        <div
          role="alert"
          className="bg-destructive/10 text-destructive rounded-md border p-3 text-sm"
        >
          {error}
        </div>
      </main>
    )
  }
  return <main className="h-full" aria-busy="true" />
}

function ShellLayout({ AssistantComponent }: AppShellProps) {
  const {
    conversations,
    loadedThreadId,
    pending,
    create,
    select,
    rename,
    remove,
  } = useConversations()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const sidebarPanelRef = usePanelRef()
  const toggleIntentRef = useRef(false)

  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: SHELL_LAYOUT_ID,
    panelIds: PANEL_IDS,
    onlySaveAfterUserInteractions: true,
    storage: workspaceLayoutStorage,
  })

  const handleSidebarResize = useCallback((size: PanelSize) => {
    setSidebarCollapsed(size.asPercentage <= 0)
  }, [])

  const handleToggleSidebar = useCallback(() => {
    // 按钮点击也是用户交互，但库无法归因 imperative API 的意图，这里先标记。
    toggleIntentRef.current = true
    if (sidebarCollapsed) sidebarPanelRef.current?.expand()
    else sidebarPanelRef.current?.collapse()
  }, [sidebarCollapsed, sidebarPanelRef])

  const handleLayoutChanged = useCallback(
    (layout: Layout, meta: LayoutChangedMeta) => {
      if (toggleIntentRef.current) {
        toggleIntentRef.current = false
        onLayoutChanged(layout, { ...meta, isUserInteraction: true })
        return
      }
      onLayoutChanged(layout, meta)
    },
    [onLayoutChanged],
  )

  return (
    <div className="relative h-dvh min-w-0">
      <Group
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={handleLayoutChanged}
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
            selectedId={loadedThreadId}
            pending={pending}
            onNew={create}
            onSelect={select}
            onRename={rename}
            onDelete={remove}
          />
        </Panel>

        <WorkspaceSeparator />

        <Panel id={CONTENT_PANEL_ID} minSize={360} className="h-full">
          <Routes>
            <Route path="/" element={<RootRoute />} />
            <Route
              path="/chat/:threadId"
              element={
                <ChatRoute
                  AssistantComponent={AssistantComponent}
                  sidebarCollapsed={sidebarCollapsed}
                  onToggleSidebar={handleToggleSidebar}
                />
              }
            />
            <Route
              path="/knowledge"
              element={
                <KnowledgeRoute
                  sidebarCollapsed={sidebarCollapsed}
                  onToggleSidebar={handleToggleSidebar}
                />
              }
            />
            <Route
              path="/knowledge/:documentId"
              element={
                <KnowledgeDocumentRoute
                  sidebarCollapsed={sidebarCollapsed}
                  onToggleSidebar={handleToggleSidebar}
                />
              }
            />
            <Route
              path="/settings"
              element={
                <SettingsPlaceholder
                  sidebarCollapsed={sidebarCollapsed}
                  onToggleSidebar={handleToggleSidebar}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Panel>
      </Group>
    </div>
  )
}
