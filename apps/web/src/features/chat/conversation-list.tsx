import { Pencil, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { cn } from '@/lib/utils'
import type { ConversationDTO } from '@mastra-demo/contracts'
import { groupConversations } from './conversation-groups'
import { RunningIndicator } from './running-indicator'

type ConversationListProps = {
  conversations: ConversationDTO[]
  selectedId: string | null
  pending: boolean
  runningThreadIds?: string[]
  /** 分组基准时间，默认当前时间；测试注入固定时钟。 */
  now?: Date
  onSelect: (threadId: string) => void | Promise<unknown>
  onRename: (threadId: string, title: string) => boolean | Promise<boolean>
  onDelete: (threadId: string) => void | Promise<void>
}

const ICON_BUTTON_CLASS =
  'text-muted-foreground hover:bg-background hover:text-foreground grid size-7 place-items-center rounded-md disabled:opacity-50'

export function ConversationList({
  conversations,
  selectedId,
  pending,
  runningThreadIds = [],
  now,
  onSelect,
  onRename,
  onDelete,
}: ConversationListProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')

  const groups = useMemo(
    () => groupConversations(conversations, now ?? new Date()),
    [conversations, now],
  )

  const startRename = (conversation: ConversationDTO) => {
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
    <>
      <div className="text-muted-foreground flex flex-none items-center justify-between px-3.5 pt-5 pb-1.5 text-caption tracking-wide uppercase">
        <span>会话</span>
        <span>{conversations.length}</span>
      </div>
      <nav
        aria-label="会话列表"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
      >
        {groups.map(group => (
          <section key={group.key}>
            <div className="bg-sidebar text-muted-foreground sticky top-0 z-10 px-2 py-1.5 text-caption">
              {group.label}
            </div>
            <ul className="space-y-0.5">
              {group.items.map(conversation => {
                const isEditing = editingId === conversation.id
                const isSelected = conversation.id === selectedId

                return (
                  <li key={conversation.id}>
                    <div
                      className={cn(
                        'group flex items-center gap-2 rounded-md pr-1 pl-2',
                        isSelected ? 'bg-primary-soft/65' : 'hover:bg-accent',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-1.5 shrink-0 rounded-full bg-muted-foreground/50',
                          isSelected && 'bg-primary',
                        )}
                      />
                      {runningThreadIds.includes(conversation.id) ? (
                        <RunningIndicator />
                      ) : null}
                      {isEditing ? (
                        <form
                          className="min-w-0 flex-1 space-y-2 px-2.5 py-1"
                          onSubmit={event => {
                            event.preventDefault()
                            void submitRename(conversation.id)
                          }}
                        >
                          <input
                            aria-label="会话标题"
                            className="border-input bg-background w-full rounded-md border px-2 py-1 text-body"
                            value={title}
                            disabled={pending}
                            onChange={event => setTitle(event.target.value)}
                            autoFocus
                          />
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              className="bg-primary text-primary-foreground rounded-md px-2 py-1 text-meta disabled:opacity-50"
                              disabled={pending}
                            >
                              保存标题
                            </button>
                            <button
                              type="button"
                              className="rounded-md px-2 py-1 text-meta"
                              disabled={pending}
                              onClick={() => setEditingId(null)}
                            >
                              取消改名
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label={`打开 ${conversation.title}`}
                            aria-current={isSelected ? 'page' : undefined}
                            className={cn(
                              'min-w-0 flex-1 truncate rounded-md px-2.5 py-1.5 text-start text-body text-muted-foreground disabled:opacity-50',
                              isSelected && 'font-medium text-foreground',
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
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </nav>
    </>
  )
}
