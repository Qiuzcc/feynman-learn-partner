import { BookOpen, Settings } from 'lucide-react'
import { useLocation, useNavigate } from '@tanstack/react-router'

import { ThemeSwitch } from '@/components/theme/theme-switch'
import { Button } from '@/components/ui/button'
import type { Conversation } from '@/features/chat/api'
import { IS_DESKTOP } from '@/lib/config'
import { cn } from '@/lib/utils'
import { ConversationList } from './conversation-list'
import { NewConversationButton } from './new-conversation-button'

type ThreadSidebarProps = {
  conversations: Conversation[]
  selectedId: string | null
  pending: boolean
  /** 分组基准时间，默认当前时间；测试注入固定时钟。 */
  now?: Date
  onNew: () => void | Promise<void>
  onSelect: (threadId: string) => void | Promise<unknown>
  onRename: (threadId: string, title: string) => boolean | Promise<boolean>
  onDelete: (threadId: string) => void | Promise<void>
}

export function ThreadSidebar({
  conversations,
  selectedId,
  pending,
  now,
  onNew,
  onSelect,
  onRename,
  onDelete,
}: ThreadSidebarProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (
    <aside className="bg-sidebar flex h-full min-w-0 flex-col">
      {/* 上区：标题栏占位 + 应用标题 + 新建会话 + 知识库入口 */}
      <div data-testid="sidebar-top" className="flex-none border-b">
        <div
          className={cn(
            'flex h-9 items-center [-webkit-app-region:drag]',
            // 桌面端无标题栏，红绿灯悬在窗口左上角，这一行给它们让位。
            IS_DESKTOP && 'pl-4',
          )}
        />
        <div className="px-3.5 pb-3">
          <span className="text-sm font-semibold">费曼学习搭档</span>
        </div>
        <div className="flex flex-col gap-0.5 px-2 pb-2.5">
          <NewConversationButton pending={pending} onNew={onNew} />
          <button
            type="button"
            aria-current={pathname === '/knowledge' ? 'page' : undefined}
            className={cn(
              'hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm',
              pathname === '/knowledge' && 'bg-accent font-medium',
            )}
            onClick={() => navigate({ to: '/knowledge' })}
          >
            <BookOpen aria-hidden="true" className="text-muted-foreground" />
            知识库
          </button>
        </div>
      </div>

      {/* 中区：区域标题 + 按日期分组的会话列表 */}
      <div
        data-testid="sidebar-middle"
        className="flex min-h-0 flex-1 flex-col"
      >
        <ConversationList
          conversations={conversations}
          selectedId={selectedId}
          pending={pending}
          now={now}
          onSelect={onSelect}
          onRename={onRename}
          onDelete={onDelete}
        />
      </div>

      {/* 下区：主题切换 + 设置入口 */}
      <div
        data-testid="sidebar-bottom"
        className="flex flex-none items-center justify-between border-t p-2"
      >
        <ThemeSwitch />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-foreground"
          aria-label="设置"
          title="设置"
          aria-current={pathname === '/settings' ? 'page' : undefined}
          onClick={() => navigate({ to: '/settings' })}
        >
          <Settings aria-hidden="true" />
        </Button>
      </div>
    </aside>
  )
}
