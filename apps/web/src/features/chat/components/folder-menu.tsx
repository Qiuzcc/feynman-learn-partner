import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Menu } from '@base-ui/react/menu'
import { MessageCircle, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { FolderSummary } from '@/lib/http/rpc-types'
import type { OrganizationActions } from '../conversations/use-organization-actions'
import { ActionMenu, itemClass } from './conversation-menu'
import { OrganizationDialog, messageFor } from './organization-dialogs'

export function FolderMenu({
  folder,
  organization,
  onCreate,
}: {
  folder: FolderSummary
  organization: Pick<
    OrganizationActions,
    'isFolderPending' | 'renameFolder' | 'removeFolder'
  >
  onCreate: () => void
}) {
  const [action, setAction] = useState<'rename' | 'delete' | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const close = () => {
    setAction(null)
    setError('')
  }
  async function remove() {
    setDeleting(true)
    setError('')
    try {
      await organization.removeFolder(folder.id)
      close()
    } catch (cause) {
      setError(messageFor(cause))
    } finally {
      setDeleting(false)
    }
  }
  return (
    <>
      <ActionMenu
        label={'文件夹操作 ' + folder.name}
        disabled={organization.isFolderPending(folder.id)}
      >
        <Menu.Item className={itemClass} onClick={onCreate}>
          <MessageCircle />
          新建会话
        </Menu.Item>
        <Menu.Item className={itemClass} onClick={() => setAction('rename')}>
          <Pencil />
          重命名
        </Menu.Item>
        <Menu.Item
          className={itemClass + ' text-destructive'}
          onClick={() => setAction('delete')}
        >
          <Trash2 />
          删除文件夹
        </Menu.Item>
      </ActionMenu>
      {action === 'rename' && (
        <OrganizationDialog
          title="重命名文件夹"
          initial={folder.name}
          onClose={close}
          onSubmit={name => organization.renameFolder(folder.id, name)}
        />
      )}
      {action === 'delete' && (
        <ConfirmDialog
          destructive
          confirmLabel="删除"
          busy={deleting}
          error={error}
          title={'删除「' + folder.name + '」？'}
          description={
            '将保留全部 ' +
            folder.totalCount +
            ' 条会话。已置顶的会话继续置顶，其余移回日期分组。'
          }
          onCancel={close}
          onConfirm={remove}
        />
      )}
    </>
  )
}
