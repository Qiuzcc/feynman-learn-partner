import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useEffect, useCallback, useContext, useRef, useState } from 'react'
import {
  Group,
  Panel,
  useDefaultLayout,
  usePanelRef,
  type Layout,
  type LayoutChangedMeta,
  type PanelSize,
} from 'react-resizable-panels'
import { conversationList } from './page-loaders'
import { OfflinePage } from './offline-page'
import { useAuth } from '@/features/auth/auth-context'
import { useSession } from '@/features/auth/session-provider'
import { Outlet, useMatches } from '@tanstack/react-router'

import { useOptionalKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import { isActiveRun } from '@/features/knowledge-doc/use-knowledge-doc-run'
import { AppSidebar } from './app-sidebar'
import { NewConversationButton } from '@/features/chat/components/new-conversation-button'
import { WorkspaceLayoutProvider } from '@/components/workspace/workspace-context'
import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'
import { WorkspaceSeparator } from '@/components/workspace/workspace-separator'
import {
  ConversationsContext,
  useOptionalConversations,
} from '@/features/chat/conversations/conversations-context'

const SIDEBAR_PANEL_ID = 'sidebar'
const CONTENT_PANEL_ID = 'content'
const SHELL_LAYOUT_ID = 'app-shell'
const PANEL_IDS = [SIDEBAR_PANEL_ID, CONTENT_PANEL_ID]

/** 应用外壳：左侧固定边栏 + 右侧整块路由区域（文件路由经 Outlet 渲染）。 */
export function AppShell({ offline = false }: { offline?: boolean }) {
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const chat = useContext(ConversationsContext)
  const runningThreadIds = useOptionalConversations(
    state => state?.runningThreadIds,
  )
  const { openAuth } = useAuth()
  const { state } = useSession()
  const route = useMatches({ select: matches => matches.at(-1)?.routeId })
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  // 两栏至少需要 200 + 360 像素，窄屏改用抽屉以保留全部导航入口。
  const [narrow, setNarrow] = useState(
    () => window.matchMedia('(max-width: 560px)').matches,
  )
  const [drawer, setDrawer] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 560px)')
    function resize() {
      setNarrow(query.matches)
      setDrawer(false)
    }
    query.addEventListener('change', resize)
    return () => query.removeEventListener('change', resize)
  }, [])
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

  if (!offline && route === '/retellings/$sessionId') {
    return <Outlet />
  }

  const sidebar = (
    <AppSidebar
      onNavigate={() => setDrawer(false)}
      anonymous={
        offline || (state.kind === 'ready' && state.scope.kind === 'anonymous')
      }
      offline={offline}
      name={state.kind === 'ready' ? state.account.name : ''}
      openAuth={openAuth}
      primaryAction={
        <NewConversationButton
          disabled={offline}
          onNew={() => {
            setDrawer(false)
            chat?.create()
          }}
        />
      }
    >
      {chat && (
        <conversationList.View
          conversations={chat.conversations}
          sidebar={chat.sidebar}
          startupErrorVisible={
            !!chat.error &&
            !chat.loadedThreadId &&
            (route === '/' || route === '/chat/$threadId')
          }
          organization={chat.organization}
          reveal={chat.organization?.reveal}
          onNewInFolder={id => {
            setDrawer(false)
            chat.createInFolder?.(id)
          }}
          selectedId={
            route === '/chat/$threadId' ? chat.selectedThreadId : null
          }
          verifyDeletion={chat.verifyDeletion}
          writeIssues={chat.writeIssues}
          dismissIssue={chat.dismissIssue}
          forkingMessageId={chat.forkingMessageId}
          isDeleting={chat.isDeleting}
          blockedDeletionId={
            knowledgeDoc?.run && isActiveRun(knowledgeDoc.run)
              ? knowledgeDoc.threadId
              : null
          }
          runningThreadIds={runningThreadIds}
          onSelect={id => {
            setDrawer(false)
            return chat.select(id)
          }}
          onRename={chat.rename}
          onDelete={chat.remove}
        />
      )}
    </AppSidebar>
  )

  return (
    <div className="relative flex h-dvh min-h-0 min-w-0">
      {narrow && (
        <Dialog open={drawer} onOpenChange={setDrawer}>
          <DialogContent className="left-0 h-dvh w-[288px] translate-x-0 rounded-none p-0 block">
            <DialogTitle className="sr-only">会话栏</DialogTitle>
            {sidebar}
          </DialogContent>
        </Dialog>
      )}
      <Group
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={handleLayoutChanged}
        className="h-full"
      >
        <Panel
          id={SIDEBAR_PANEL_ID}
          defaultSize={272}
          minSize={narrow ? 0 : 200}
          maxSize={narrow ? 0 : 480}
          collapsible
          collapsedSize={0}
          groupResizeBehavior="preserve-pixel-size"
          panelRef={sidebarPanelRef}
          onResize={handleSidebarResize}
          className="h-full"
        >
          {!narrow && !sidebarCollapsed && sidebar}
        </Panel>

        <WorkspaceSeparator
          className={narrow || sidebarCollapsed ? 'hidden' : 'bg-sidebar'}
        />

        <Panel
          id={CONTENT_PANEL_ID}
          minSize={narrow ? 0 : 360}
          className="h-full"
        >
          <WorkspaceLayoutProvider
            sidebarCollapsed={narrow || sidebarCollapsed}
            onToggleSidebar={
              narrow ? () => setDrawer(true) : handleToggleSidebar
            }
          >
            {offline ? <OfflinePage /> : <Outlet />}
          </WorkspaceLayoutProvider>
        </Panel>
      </Group>
    </div>
  )
}
