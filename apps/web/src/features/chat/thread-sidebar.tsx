import { BookOpen, Pencil, Plus, Settings, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from '@tanstack/react-router'

import { ThemeSwitch } from '@/components/theme/theme-switch'
import { Button } from '@/components/ui/button'
import type { Conversation } from '@/features/chat/api'
import { IS_DESKTOP } from '@/lib/config'
import { cn } from '@/lib/utils'
import { groupConversations } from './conversation-groups'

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

const ICON_BUTTON_CLASS =
  'text-muted-foreground hover:bg-background hover:text-foreground grid size-7 place-items-center rounded-md disabled:opacity-50'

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
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const groups = useMemo(
    () => groupConversations(conversations, now ?? new Date()),
    [conversations, now],
  )

  const startRename = (conversation: Conversation) => {
    setEditingId(conversation.id)
    setTitle(conversation.title)
  }

  const submitRename = async (threadId: string) => {
    const normalized = title.trim()
    if (!normalized) return
    const renamed = await onRename(threadId, normalized)
    if (renamed === false) return
    setEditingId(null)
  }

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
          <Button
            type="button"
            className="w-full justify-start gap-2"
            disabled={pending}
            onClick={() => void onNew()}
          >
            <Plus aria-hidden="true" />
            新建会话
          </Button>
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
            <span
              aria-hidden="true"
              className="text-muted-foreground ml-auto rounded-full border border-dashed px-1.5 py-0.5 text-[10px] leading-none"
            >
              占位
            </span>
          </button>
        </div>
      </div>

      {/* 中区：区域标题 + 按日期分组的会话列表 */}
      <div
        data-testid="sidebar-middle"
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="text-muted-foreground flex flex-none items-center justify-between px-3.5 pt-3 pb-1.5 text-[11px] tracking-wide uppercase">
          <span>会话</span>
          <span>{conversations.length}</span>
        </div>
        <nav
          aria-label="会话列表"
          className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
        >
          {groups.map(group => (
            <section key={group.key}>
              <div className="bg-sidebar text-muted-foreground sticky top-0 z-10 px-2 py-1.5 text-[11px]">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map(conversation => {
                  const isEditing = editingId === conversation.id
                  const isSelected = conversation.id === selectedId

                  return (
                    <li key={conversation.id}>
                      {isEditing ? (
                        <form
                          className="space-y-2 p-1"
                          onSubmit={event => {
                            event.preventDefault()
                            void submitRename(conversation.id)
                          }}
                        >
                          <input
                            aria-label="会话标题"
                            className="border-input bg-background w-full rounded-md border px-2 py-1 text-sm"
                            value={title}
                            disabled={pending}
                            onChange={event => setTitle(event.target.value)}
                            autoFocus
                          />
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              className="bg-primary text-primary-foreground rounded-md px-2 py-1 text-xs disabled:opacity-50"
                              disabled={pending}
                            >
                              保存标题
                            </button>
                            <button
                              type="button"
                              className="rounded-md px-2 py-1 text-xs"
                              disabled={pending}
                              onClick={() => setEditingId(null)}
                            >
                              取消改名
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="group flex items-center gap-1 rounded-md px-1">
                          <button
                            type="button"
                            aria-label={`打开 ${conversation.title}`}
                            aria-current={isSelected ? 'page' : undefined}
                            className={cn(
                              'min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-start text-sm disabled:opacity-50',
                              isSelected && 'bg-accent font-medium',
                            )}
                            disabled={pending}
                            onClick={() => void onSelect(conversation.id)}
                          >
                            {conversation.title}
                          </button>
                          <span
                            className={cn(
                              'flex shrink-0 transition-opacity',
                              isSelected
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                            )}
                          >
                            <button
                              type="button"
                              aria-label={`重命名 ${conversation.title}`}
                              title={`重命名 ${conversation.title}`}
                              className={ICON_BUTTON_CLASS}
                              disabled={pending}
                              onClick={() => startRename(conversation)}
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`删除 ${conversation.title}`}
                              title={`删除 ${conversation.title}`}
                              className={cn(
                                ICON_BUTTON_CLASS,
                                'hover:text-destructive',
                              )}
                              disabled={pending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `删除「${conversation.title}」？`,
                                  )
                                ) {
                                  void onDelete(conversation.id)
                                }
                              }}
                            >
                              <Trash2 aria-hidden="true" className="size-3.5" />
                            </button>
                          </span>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </nav>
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
