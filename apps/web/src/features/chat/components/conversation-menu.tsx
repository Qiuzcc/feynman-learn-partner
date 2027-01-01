import { ConversationApiError } from '@/lib/http/request'
import { Menu } from '@base-ui/react/menu'
import {
  CalendarDays,
  Check,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderInput,
  FolderPlus,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { cn } from '@/lib/utils'
import type { FolderSummary, SidebarRow } from '@/lib/http/rpc-types'
import type { OrganizationActions } from '../conversations/use-organization-actions'
import { OrganizationDialog, messageFor } from './organization-dialogs'

export const itemClass =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-meta outline-none data-highlighted:bg-accent data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0'
function Popup({
  children,
  sub = false,
}: {
  children: ReactNode
  sub?: boolean
}) {
  return (
    <Menu.Portal>
      <Menu.Positioner
        className="z-[60] [-webkit-app-region:no-drag]"
        side={sub ? 'right' : 'bottom'}
        align={sub ? 'start' : 'end'}
        sideOffset={4}
      >
        <Menu.Popup className="bg-popover text-popover-foreground max-h-[min(65vh,var(--available-height))] w-48 max-w-[var(--available-width)] overflow-y-auto rounded-xl border p-1 shadow-lg outline-none">
          {children}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  )
}
export function ActionMenu({
  label,
  children,
  disabled = false,
}: {
  label: string
  children: ReactNode
  disabled?: boolean
}) {
  if (useWorkspaceMasked()) return null
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        title={label}
        disabled={disabled}
        className={cn(
          'text-muted-foreground hover:bg-background hover:text-foreground grid size-7 shrink-0 place-items-center rounded-md [-webkit-app-region:no-drag] disabled:opacity-50',
          'absolute right-1 pointer-events-none opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100 data-popup-open:pointer-events-auto data-popup-open:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto',
        )}
      >
        <Ellipsis className="size-4" />
      </Menu.Trigger>
      <Popup>{children}</Popup>
    </Menu.Root>
  )
}
type Props = {
  row: SidebarRow
  folders: FolderSummary[]
  organization: OrganizationActions
  pending: boolean
  onPinError: (error: string) => void
  onRename: () => void
  onDelete: () => void
}
export function ConversationMenu({
  row,
  folders,
  organization,
  pending,
  onPinError,
  onRename,
  onDelete,
}: Props) {
  const { id, title } = row.conversation
  const [create, setCreate] = useState(false),
    [error, setError] = useState('')
  const [retry, setRetry] = useState<string | null>(null)
  async function moveTo(folder: string | null, created = false) {
    setError('')
    setRetry(null)
    try {
      await organization.move(id, folder)
    } catch (e) {
      const missing = e instanceof ConversationApiError && e.status === 404
      if (created && !missing) setRetry(folder)
      setError(created && !missing ? '文件夹已创建，移动失败' : messageFor(e))
    }
  }
  return (
    <>
      <ActionMenu
        label={'会话操作 ' + title}
        disabled={pending || organization.isPending(id)}
      >
        <Menu.Item
          className={itemClass}
          onClick={() => {
            onPinError('')
            void organization
              .pin(id, !row.pinnedAt)
              .catch(e => onPinError(messageFor(e)))
          }}
        >
          {row.pinnedAt ? (
            <>
              <PinOff />
              取消置顶
            </>
          ) : (
            <>
              <Pin />
              置顶
            </>
          )}
        </Menu.Item>
        <Menu.SubmenuRoot>
          <Menu.SubmenuTrigger className={itemClass}>
            <FolderInput />
            移至文件夹
            <ChevronRight className="ml-auto" />
          </Menu.SubmenuTrigger>
          <Popup sub>
            {row.pinnedAt && (
              <div className="text-muted-foreground px-2.5 py-1.5 text-caption">
                移动后取消置顶
              </div>
            )}
            {folders.map(f => (
              <Menu.Item
                key={f.id}
                className={itemClass}
                disabled={!row.pinnedAt && f.id === row.folderId}
                onClick={() => void moveTo(f.id)}
              >
                {f.id === row.folderId ? <Check /> : <Folder />}
                <span className="truncate">{f.name}</span>
              </Menu.Item>
            ))}
            <Menu.Separator className="my-1 border-t" />
            <Menu.Item className={itemClass} onClick={() => setCreate(true)}>
              <FolderPlus />
              新建文件夹
            </Menu.Item>
            {(row.folderId || row.pinnedAt) && (
              <Menu.Item
                className={itemClass}
                onClick={() => void moveTo(null)}
              >
                <CalendarDays />
                移回日期分组
              </Menu.Item>
            )}
          </Popup>
        </Menu.SubmenuRoot>
        <Menu.Item className={itemClass} onClick={onRename}>
          <Pencil />
          重命名
        </Menu.Item>
        <Menu.Separator className="my-1 border-t" />
        <Menu.Item
          className={cn(itemClass, 'text-destructive')}
          onClick={onDelete}
        >
          <Trash2 />
          删除
        </Menu.Item>
      </ActionMenu>
      {create && (
        <OrganizationDialog
          title="新建文件夹并移动"
          onClose={() => setCreate(false)}
          onSubmit={async name => {
            const folder = await organization.createFolder(name)
            await moveTo(folder.id, true)
          }}
        />
      )}
      {error && (
        <div
          role="alert"
          className="bg-popover fixed top-16 left-1/2 z-[70] -translate-x-1/2 rounded-lg border p-3 text-meta shadow-lg"
        >
          {error}{' '}
          {retry && (
            <button
              className="text-primary"
              onClick={() => {
                void moveTo(retry, true)
              }}
            >
              重试移动
            </button>
          )}
          <button
            className="ml-2"
            onClick={() => {
              setError('')
              setRetry(null)
            }}
          >
            关闭
          </button>
        </div>
      )}
    </>
  )
}
