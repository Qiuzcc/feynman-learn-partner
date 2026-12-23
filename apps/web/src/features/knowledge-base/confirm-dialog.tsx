import { useEffect, useId, useRef } from 'react'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { createPortal } from 'react-dom'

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
  open: requested,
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
  const open = !useWorkspaceMasked() && requested
  const titleId = useId()
  const descriptionId = useId()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const onCancelRef = useRef(onCancel)
  const restore = useRef<{ trigger: HTMLElement | null } | null>(null)
  const disabledRef = useRef(disabled)

  useEffect(() => {
    onCancelRef.current = onCancel
    disabledRef.current = disabled
  })

  // 身份复核只暂时隐藏弹窗。触发器应保留到调用方真正关闭它时。
  useEffect(() => {
    if (!requested) return
    const container = containerRef.current
    const focused = document.activeElement
    // 重挂载时焦点可能还在弹窗内部，或刚随旧弹窗移回 body。
    const trigger =
      focused instanceof HTMLElement &&
      focused !== document.body &&
      !container?.contains(focused)
        ? focused
        : (restore.current?.trigger ?? null)
    const opening = { trigger }
    restore.current = opening
    return () => {
      queueMicrotask(() => {
        if (restore.current !== opening) return
        restore.current = null
        if (
          document.activeElement === document.body &&
          trigger?.isConnected &&
          !trigger.closest('[inert]')
        )
          trigger.focus()
      })
    }
  }, [requested])

  useEffect(() => {
    if (!open) return
    const container = containerRef.current
    const siblings = Array.from(document.body.children).filter(
      element => element !== container,
    ) as HTMLElement[]
    const previousInert = siblings.map(element => element.hasAttribute('inert'))
    for (const element of siblings) element.setAttribute('inert', '')
    cancelRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !disabledRef.current) {
        event.preventDefault()
        onCancelRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      )
      const first = focusable[0]
      const last = focusable.at(-1)
      if (!first || !last) return
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          !dialogRef.current?.contains(document.activeElement))
      ) {
        event.preventDefault()
        last.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !dialogRef.current?.contains(document.activeElement))
      ) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      siblings.forEach((element, index) => {
        if (previousInert[index]) element.setAttribute('inert', '')
        else element.removeAttribute('inert')
      })
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy || undefined}
        className="bg-background max-h-full w-full max-w-sm overflow-y-auto rounded-lg border p-5 shadow-lg"
      >
        <h2 id={titleId} className="text-title font-medium">
          {title}
        </h2>
        <p
          id={descriptionId}
          className="text-muted-foreground mt-2 max-h-[50dvh] overflow-y-auto wrap-anywhere text-meta"
        >
          {description}
        </p>
        {error ? (
          <div
            role="alert"
            className="bg-destructive/10 text-destructive mt-3 rounded-md border p-3 text-meta"
          >
            {error}
          </div>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            disabled={disabled}
            className="rounded-md border px-3 py-1.5 text-meta disabled:opacity-50"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary ? (
            <button
              type="button"
              disabled={disabled || secondaryDisabled}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-body disabled:opacity-50"
              onClick={onSecondary}
            >
              {secondaryLabel}
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            className="bg-destructive text-destructive-foreground rounded-md px-3 py-1.5 text-body disabled:opacity-50"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
