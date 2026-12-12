import { useCallback, useRef, useState } from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type Layout,
  type LayoutChangedMeta,
  type PanelSize,
} from 'react-resizable-panels'
import { Outlet } from '@tanstack/react-router'

import { AppSidebar } from './app-sidebar'
import { ConversationList } from '@/features/chat/conversation-list'
import { NewConversationButton } from '@/features/chat/new-conversation-button'
import { WorkspaceLayoutProvider } from '@/components/workspace/workspace-context'
import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'
import { WorkspaceSeparator } from '@/components/workspace/workspace-separator'
import { useConversations } from '@/features/chat/conversations-provider'

const SIDEBAR_PANEL_ID = 'sidebar'
const CONTENT_PANEL_ID = 'content'
const SHELL_LAYOUT_ID = 'app-shell'
const PANEL_IDS = [SIDEBAR_PANEL_ID, CONTENT_PANEL_ID]

/** 应用外壳：左侧固定边栏 + 右侧整块路由区域（文件路由经 Outlet 渲染）。 */
export function AppShell() {
  const {
    conversations,
    loadedThreadId,
    pending,
    create,
    select,
    rename,
    remove,
    runningThreadIds,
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
          <AppSidebar
            primaryAction={
              <NewConversationButton pending={pending} onNew={create} />
            }
          >
            <ConversationList
              conversations={conversations}
              selectedId={loadedThreadId}
              pending={pending}
              runningThreadIds={runningThreadIds}
              onSelect={select}
              onRename={rename}
              onDelete={remove}
            />
          </AppSidebar>
        </Panel>

        <WorkspaceSeparator className="bg-sidebar" />

        <Panel id={CONTENT_PANEL_ID} minSize={360} className="h-full">
          <WorkspaceLayoutProvider
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={handleToggleSidebar}
          >
            <Outlet />
          </WorkspaceLayoutProvider>
        </Panel>
      </Group>
    </div>
  )
}
