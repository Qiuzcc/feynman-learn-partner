import { Pencil, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ScrollViewport } from '@/components/ui/scroll-viewport'
import { cn } from '@/lib/utils'
import type { ConversationDTO } from '@/lib/http/rpc-types'
import { groupConversations } from '../conversations/conversation-groups'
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
      <div className="text-muted-foreground flex flex-none items-center px-3.5 pt-5 pb-1.5 text-caption tracking-wide uppercase">
        <span>会话记录</span>
      </div>
      <ScrollViewport
        role="navigation"
        aria-label="会话列表"
        className="min-h-0 flex-1 px-2 pb-2"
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
                        'group relative flex items-center gap-1 rounded-md pr-1 pl-2',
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
                          className="min-w-0 flex-1 space-y-2 px-1 py-1"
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
                              'min-w-0 flex-1 truncate rounded-md px-1 py-1.5 text-start text-body text-muted-foreground disabled:opacity-50',
                              'group-hover:mask-r-from-[calc(100%-4.5rem)] group-hover:mask-r-to-[calc(100%-3.5rem)] group-has-focus-visible:mask-r-from-[calc(100%-4.5rem)] group-has-focus-visible:mask-r-to-[calc(100%-3.5rem)]',
                              isSelected && 'font-medium text-foreground',
                            )}
                            disabled={pending}
                            onClick={() => void onSelect(conversation.id)}
                          >
                            {conversation.title}
                          </button>
                          <span className="pointer-events-none absolute right-1 flex opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100">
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
      </ScrollViewport>
    </>
  )
}
