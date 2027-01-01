import { Skeleton } from '@/components/ui/skeleton'
import { LoadError, DelayedLoading } from '@/components/ui/feedback'
import { projectPins } from '../conversations/sidebar-projection'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ConversationMenu } from './conversation-menu'
import { FolderMenu } from './folder-menu'
import { OrganizationDialog } from './organization-dialogs'
import type { OrganizationActions } from '../conversations/use-organization-actions'
import { ConversationSections } from './conversation-sections'
import type { Sidebar } from '../conversations/use-sidebar-pages'
import { FolderPlus, Pin, Pencil, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ScrollViewport } from '@/components/ui/scroll-viewport'
import { cn } from '@/lib/utils'
import type { ConversationDTO } from '@/lib/http/rpc-types'
import { groupConversations } from '../conversations/conversation-groups'
import { RunningIndicator } from './running-indicator'

type ConversationListProps = Partial<
  Pick<
    import('../conversations/conversations-context').ConversationsContextValue,
    'writeIssues' | 'verifyDeletion' | 'dismissIssue' | 'forkingMessageId'
  >
> & {
  startupErrorVisible?: boolean
  organization?: OrganizationActions | undefined
  sidebar?: Sidebar | undefined
  reveal?: { id: string } | null | undefined
  onNewInFolder?: (id: string) => void
  conversations: ConversationDTO[]
  selectedId: string | null
  isDeleting?: (id: string) => boolean
  blockedDeletionId?: string | null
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
  sidebar: source,
  startupErrorVisible,
  organization,
  reveal,
  onNewInFolder,
  selectedId,
  writeIssues,
  verifyDeletion,
  dismissIssue,
  forkingMessageId,
  isDeleting,
  blockedDeletionId,
  runningThreadIds = [],
  now,
  onSelect,
  onRename,
  onDelete,
}: ConversationListProps) {
  const [pinError, setPinError] = useState('')
  const pins = organization?.pins
  const sidebar = useMemo(
    () =>
      source && pins?.length
        ? { ...source, state: projectPins(source.state, pins) }
        : source,
    [source, pins],
  )
  const [deleteTarget, setDeleteTarget] = useState<ConversationDTO | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')

  const groups = useMemo(
    () =>
      sidebar?.state.mode === 'paged'
        ? []
        : groupConversations(conversations, now ?? new Date()),
    [conversations, now, sidebar?.state.mode],
  )

  const startRename = (conversation: ConversationDTO) => {
    setEditingId(conversation.id)
    setTitle(conversation.title)
  }

  const submitRename = async ({
    id: threadId,
    title: original,
  }: ConversationDTO) => {
    const normalized = title.trim()
    if (
      !normalized ||
      isDeleting?.(threadId) ||
      forkingMessageId?.(threadId) ||
      organization?.isPending(threadId)
    )
      return
    if (normalized === original.trim()) {
      setEditingId(null)
      return
    }
    const renamed = await onRename(threadId, normalized)
    if (renamed === false) return
    setEditingId(current => (current === threadId ? null : current))
  }

  function renderRow(conversation: ConversationDTO, hint?: string) {
    const row =
      sidebar?.state.mode === 'paged'
        ? sidebar.state.byId.get(conversation.id)
        : undefined
    const deleting = !!isDeleting?.(conversation.id)
    const writing =
      deleting ||
      !!forkingMessageId?.(conversation.id) ||
      !!organization?.isPending(conversation.id)
    const isEditing = editingId === conversation.id
    const isSelected = conversation.id === selectedId

    return (
      <li data-thread={conversation.id} key={conversation.id}>
        <div
          className={cn(
            'group relative flex items-center gap-1 rounded-md pr-1 pl-2',
            isSelected ? 'bg-primary-soft/65' : 'hover:bg-accent',
          )}
        >
          {deleting ? (
            <span
              role="status"
              aria-label="正在删除"
              className={cn(
                'grid shrink-0 place-items-center',
                row?.pinnedAt ? 'size-3.5' : 'size-1.5',
              )}
            >
              <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none" />
            </span>
          ) : sidebar?.state.byId.get(conversation.id)?.pinnedAt ? (
            <Pin className="size-3.5 shrink-0 text-primary" />
          ) : (
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 shrink-0 rounded-full bg-muted-foreground/50',
                isSelected && 'bg-primary',
              )}
            />
          )}
          {!deleting && runningThreadIds.includes(conversation.id) ? (
            <RunningIndicator />
          ) : null}
          {isEditing ? (
            <form
              className="min-w-0 flex-1 space-y-2 px-1 py-1"
              onSubmit={event => {
                event.preventDefault()
                void submitRename(conversation)
              }}
            >
              <input
                aria-label="会话标题"
                className="border-input bg-background w-full rounded-md border px-2 py-1 text-body"
                value={title}
                readOnly={organization?.isPending(conversation.id)}
                disabled={deleting}
                onChange={event => setTitle(event.target.value)}
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="bg-primary text-primary-foreground rounded-md px-2 py-1 text-meta disabled:opacity-50"
                  disabled={writing}
                >
                  保存标题
                </button>
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-meta"
                  disabled={deleting}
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
                  row && organization
                    ? 'group-hover:mask-r-from-[calc(100%-3rem)] group-hover:mask-r-to-[calc(100%-2rem)] group-has-focus-visible:mask-r-from-[calc(100%-3rem)] group-has-focus-visible:mask-r-to-[calc(100%-2rem)] [@media(hover:none)]:pr-8 group-has-data-popup-open:pr-8'
                    : 'group-hover:mask-r-from-[calc(100%-4.5rem)] group-hover:mask-r-to-[calc(100%-3.5rem)] group-has-focus-visible:mask-r-from-[calc(100%-4.5rem)] group-has-focus-visible:mask-r-to-[calc(100%-3.5rem)]',
                  isSelected && 'font-medium text-foreground',
                )}
                aria-disabled={deleting}
                onClick={() => {
                  if (!deleting) void onSelect(conversation.id)
                }}
              >
                {conversation.title}
                {hint && (
                  <small className="ms-1 text-muted-foreground">{hint}</small>
                )}
              </button>
              {row && organization && sidebar ? (
                <ConversationMenu
                  onPinError={setPinError}
                  row={row}
                  folders={sidebar.state.folders}
                  organization={organization}
                  disabled={writing}
                  onRename={() => startRename(conversation)}
                  onDelete={() => setDeleteTarget(conversation)}
                />
              ) : (
                <span className="pointer-events-none absolute right-1 flex opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100">
                  <button
                    type="button"
                    aria-label={`重命名 ${conversation.title}`}
                    title={`重命名 ${conversation.title}`}
                    className={ICON_BUTTON_CLASS}
                    disabled={writing}
                    onClick={() => startRename(conversation)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`删除 ${conversation.title}`}
                    title={`删除 ${conversation.title}`}
                    className={cn(ICON_BUTTON_CLASS, 'hover:text-destructive')}
                    disabled={writing}
                    onClick={() => setDeleteTarget(conversation)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </button>
                </span>
              )}
            </>
          )}
        </div>
      </li>
    )
  }
  return (
    <>
      <div className="text-muted-foreground flex flex-none items-center px-3.5 pt-5 pb-1.5 text-caption tracking-wide uppercase">
        <span className="flex-1">会话记录</span>
        {organization && sidebar?.state.mode === 'paged' && (
          <>
            <button
              type="button"
              aria-label="新建文件夹"
              title="新建文件夹"
              className="hover:bg-accent hover:text-foreground rounded-md p-1"
              onClick={() => setCreating(true)}
            >
              <FolderPlus className="size-4" />
            </button>
            {creating && (
              <OrganizationDialog
                title="新建文件夹"
                onClose={() => setCreating(false)}
                onSubmit={organization.createFolder}
              />
            )}
          </>
        )}
      </div>
      {writeIssues?.map(item => (
        <div
          role="alert"
          key={JSON.stringify([item.id, item.operation, item.messageId])}
          className="px-3 text-meta text-destructive"
        >
          {conversations.find(c => c.id === item.id)?.title} {item.message}{' '}
          {item.action === 'verify-delete' && (
            <button onClick={() => void verifyDeletion?.(item.id)}>
              重新核对
            </button>
          )}
          {item.action === 'open-fork' && (
            <button
              onClick={() => {
                dismissIssue?.(item)
                void onSelect(item.targetId ?? item.id)
              }}
            >
              打开分支
            </button>
          )}
          <button onClick={() => dismissIssue?.(item)}>关闭</button>
        </div>
      ))}
      {pinError && (
        <div role="alert" className="px-3 text-meta text-destructive">
          {pinError} <button onClick={() => setPinError('')}>关闭</button>
        </div>
      )}
      <ScrollViewport
        role="navigation"
        aria-label="会话列表"
        className="min-h-0 flex-1 px-2 pb-2"
      >
        {sidebar?.state.error ? (
          startupErrorVisible ? null : (
            <LoadError
              compact
              title="会话列表加载失败"
              retry={() => void sidebar.refresh().catch(() => {})}
            />
          )
        ) : sidebar?.state.mode === 'loading' ? (
          <DelayedLoading>
            <div role="status" className="space-y-5 px-2 py-3">
              <span className="sr-only">正在加载会话列表</span>
              {['w-4/5', 'w-3/5', 'w-2/3'].map(width => (
                <Skeleton key={width} className={'h-3 ' + width} />
              ))}
            </div>
          </DelayedLoading>
        ) : null}
        {sidebar?.state.mode === 'paged' ? (
          <ConversationSections
            sidebar={sidebar}
            folderMenu={folder =>
              organization && (
                <FolderMenu
                  folder={folder}
                  organization={organization}
                  onCreate={() => onNewInFolder?.(folder.id)}
                />
              )
            }
            renderRow={renderRow}
            selectedId={selectedId}
            now={now}
            reveal={reveal}
            onNewInFolder={onNewInFolder}
          />
        ) : (
          groups.map(group => (
            <section key={group.key}>
              <div className="bg-sidebar text-muted-foreground sticky top-0 z-10 px-2 py-1.5 text-caption">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map(item => renderRow(item))}
              </ul>
            </section>
          ))
        )}
      </ScrollViewport>
      {deleteTarget && (
        <ConfirmDialog
          title="删除会话？"
          description={`将永久删除「${deleteTarget.title}」及其全部消息。此操作无法撤销。`}
          confirmLabel="删除"
          destructive
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => {
            setDeleteTarget(null)
            if (blockedDeletionId === deleteTarget.id) {
              setPinError('请先完成或取消该会话的知识文档任务')
              return
            }
            void onDelete(deleteTarget.id)
          }}
        />
      )}
    </>
  )
}
