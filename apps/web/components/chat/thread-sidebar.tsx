'use client'

import { useState } from 'react'

import { ThemeToggle } from '@/components/theme/theme-toggle'
import type { Conversation } from '@/lib/api'
import { IS_DESKTOP } from '@/lib/config'
import { cn } from '@/lib/utils'

type ThreadSidebarProps = {
  conversations: Conversation[]
  selectedId: string | null
  pending: boolean
  onNew: () => void | Promise<void>
  onSelect: (threadId: string) => void | Promise<void>
  onRename: (threadId: string, title: string) => boolean | Promise<boolean>
  onDelete: (threadId: string) => void | Promise<void>
}

export function ThreadSidebar({
  conversations,
  selectedId,
  pending,
  onNew,
  onSelect,
  onRename,
  onDelete,
}: ThreadSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')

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
    <aside className="bg-muted/30 flex h-full min-w-0 flex-col">
      <div
        className={cn(
          'flex h-12 shrink-0 items-center border-b px-3 [-webkit-app-region:drag]',
          // 桌面端无标题栏，红绿灯悬在窗口左上角，列头让出安全区。
          IS_DESKTOP && 'pl-20',
        )}
      >
        <span className="text-muted-foreground text-xs uppercase">会话</span>
      </div>

      <div className="border-b p-3">
        <button
          type="button"
          className="bg-primary text-primary-foreground w-full rounded-md px-3 py-2 text-sm disabled:opacity-50"
          disabled={pending}
          onClick={() => void onNew()}
        >
          New conversation
        </button>
      </div>

      <nav aria-label="Conversations" className="flex-1 overflow-y-auto p-2">
        <ul className="space-y-1">
          {conversations.map(conversation => {
            const isEditing = editingId === conversation.id
            return (
              <li
                key={conversation.id}
                className="rounded-md border border-transparent p-1 data-[selected=true]:border-border data-[selected=true]:bg-background"
                data-selected={conversation.id === selectedId}
              >
                {isEditing ? (
                  <form
                    className="space-y-2 p-1"
                    onSubmit={event => {
                      event.preventDefault()
                      void submitRename(conversation.id)
                    }}
                  >
                    <input
                      aria-label="Conversation title"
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
                        Save title
                      </button>
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs"
                        disabled={pending}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel rename
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Open ${conversation.title}`}
                      aria-current={
                        conversation.id === selectedId ? 'page' : undefined
                      }
                      className="min-w-0 flex-1 truncate rounded-md px-2 py-2 text-start text-sm disabled:opacity-50"
                      disabled={pending}
                      onClick={() => void onSelect(conversation.id)}
                    >
                      {conversation.title}
                    </button>
                    <button
                      type="button"
                      aria-label={`Rename ${conversation.title}`}
                      className="rounded-md px-2 py-1 text-xs disabled:opacity-50"
                      disabled={pending}
                      onClick={() => startRename(conversation)}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${conversation.title}`}
                      className="text-destructive rounded-md px-2 py-1 text-xs disabled:opacity-50"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(`Delete “${conversation.title}”?`)) {
                          void onDelete(conversation.id)
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="flex shrink-0 items-center justify-between border-t p-3">
        <span className="text-muted-foreground text-xs">Theme</span>
        <ThemeToggle />
      </div>
    </aside>
  )
}
