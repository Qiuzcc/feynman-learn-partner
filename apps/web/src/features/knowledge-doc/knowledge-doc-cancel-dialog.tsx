import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function KnowledgeDocCancelDialog({
  onDismiss,
  onConfirm,
}: {
  onDismiss: () => void
  onConfirm: () => void
}) {
  const keepEditing = useRef<HTMLButtonElement>(null)
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onDismiss()
      }}
    >
      <DialogContent initialFocus={keepEditing}>
        <DialogHeader>
          <DialogTitle>放弃生成并清除草稿？</DialogTitle>
          <DialogDescription>
            本次编辑的内容将被清除，放弃后无法继续本次生成。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={keepEditing} variant="outline" onClick={onDismiss}>
            继续编辑
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            放弃生成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
