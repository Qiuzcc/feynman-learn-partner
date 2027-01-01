import { AlertDialog } from '@base-ui/react/alert-dialog'
import { useLayoutEffect, useRef } from 'react'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { Button } from './button'
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog'

type ConfirmDialogProps = {
  open?: boolean
  cancelLabel?: string
  secondaryAction?: { label: string; disabled?: boolean; onClick: () => void }
  busy?: boolean
  error?: string | null
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function ConfirmDialog({
  open = true,
  cancelLabel = '取消',
  secondaryAction,
  busy = false,
  error,
  title,
  description,
  confirmLabel,
  destructive,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null)
  // 身份复核会临时卸载弹窗，保留打开时的焦点，直到真正关闭。
  const trigger = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body)
      trigger.current = active
    return () => {
      const target = trigger.current
      queueMicrotask(() => {
        if (trigger.current === target) trigger.current = null
        if (
          document.activeElement === document.body &&
          target?.isConnected &&
          !target.closest('[inert]')
        )
          target.focus()
      })
    }
  }, [open])
  if (useWorkspaceMasked() || !open) return null

  return (
    <AlertDialog.Root
      open
      onOpenChange={(next, details) => {
        if (busy) details.cancel()
        else if (!next) onCancel()
      }}
    >
      <DialogContent
        aria-busy={busy || undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={false}
        initialFocus={cancel}
        finalFocus={() => !trigger.current?.isConnected}
      >
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription className="max-h-[50dvh] overflow-y-auto wrap-anywhere whitespace-pre-line">
            {description}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <div role="alert" className="text-destructive wrap-anywhere">
            {error}
          </div>
        )}
        <DialogFooter className="flex-wrap border-t-0 bg-transparent pt-1">
          <Button
            ref={cancel}
            disabled={busy}
            type="button"
            variant="outline"
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          {secondaryAction && (
            <Button
              type="button"
              disabled={busy || secondaryAction.disabled}
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.label}
            </Button>
          )}
          <Button
            type="button"
            disabled={busy}
            variant={destructive ? 'destructive' : 'default'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </AlertDialog.Root>
  )
}
