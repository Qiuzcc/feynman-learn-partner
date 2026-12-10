'use client'

import { useEffect } from 'react'

export type ConfirmDialogProps = {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  cancelLabel?: string
  secondaryLabel?: string
  onSecondary?: () => void
  secondaryDisabled?: boolean
  disabled?: boolean
  busy?: boolean
  error?: string | null
}

/** 列表与编辑器共用的轻量确认框；取消是默认安全操作。 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  cancelLabel = '取消',
  secondaryLabel,
  onSecondary,
  secondaryDisabled = false,
  disabled = false,
  busy = false,
  error,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open || disabled) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [disabled, onCancel, open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
        aria-busy={busy || undefined}
        className="bg-background w-full max-w-sm rounded-lg border p-5 shadow-lg"
      >
        <h2 id="confirm-dialog-title" className="text-base font-medium">
          {title}
        </h2>
        <p id="confirm-dialog-description" className="text-muted-foreground mt-2 text-sm">
          {description}
        </p>
        {error ? (
          <div role="alert" className="bg-destructive/10 text-destructive mt-3 rounded-md border p-3 text-sm">
            {error}
          </div>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            disabled={disabled}
            className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary ? (
            <button
              type="button"
              disabled={disabled || secondaryDisabled}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm disabled:opacity-50"
              onClick={onSecondary}
            >
              {secondaryLabel}
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            className="bg-destructive text-destructive-foreground rounded-md px-3 py-1.5 text-sm disabled:opacity-50"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
