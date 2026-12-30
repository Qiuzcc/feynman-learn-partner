import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ConversationApiError } from '@/lib/http/request'

export function messageFor(error: unknown) {
  if (error instanceof ConversationApiError) {
    if (error.status === 409) return '此文件夹名称已被使用'
    if (error.status === 404) return '会话或文件夹已不存在'
  }
  return '操作失败，请稍后重试'
}
type Props = {
  title: string
  initial?: string
  warning?: string
  thread?: boolean
  onClose: () => void
  onSubmit: (name: string) => Promise<unknown>
}
export function OrganizationDialog({
  title,
  initial = '',
  warning,
  thread = false,
  onClose,
  onSubmit,
}: Props) {
  const [value, setValue] = useState(initial),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogTitle>{title}</DialogTitle>
        <form
          className="space-y-4"
          onSubmit={async event => {
            event.preventDefault()
            if (busy) return
            const name = value.trim()
            if (!warning && (!name || (!thread && [...name].length > 40))) {
              setError(thread ? '请输入会话标题' : '请输入 1 至 40 个字符')
              return
            }
            setBusy(true)
            try {
              await onSubmit(name)
              onClose()
            } catch (e) {
              setError(messageFor(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {warning ? (
            <DialogDescription>{warning}</DialogDescription>
          ) : (
            <input
              autoFocus
              aria-label={thread ? '会话标题' : '文件夹名称'}
              className="border-input focus:border-primary bg-background w-full rounded-lg border px-3 py-2 text-body outline-none"
              value={value}
              disabled={busy}
              onChange={e => {
                setValue(e.target.value)
                setError('')
              }}
            />
          )}
          {error && (
            <div role="alert" className="text-destructive">
              {error}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              disabled={busy}
              variant="ghost"
              onClick={onClose}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={busy}
              variant={warning ? 'destructive' : 'default'}
            >
              {warning ? '删除' : '确定'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
