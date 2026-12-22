import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { registrationOpen } from './api'
export function GuestSwitchDialog({
  onReturn,
  onContinue,
}: {
  onReturn: () => void
  onContinue: () => void
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const c = new AbortController()
    void registrationOpen(c.signal)
      .then(setOpen)
      .catch(() => {})
    return () => c.abort()
  }, [])
  return (
    <Dialog
      open
      onOpenChange={value => {
        if (!value) onReturn()
      }}
    >
      <DialogContent className="p-6 text-body leading-relaxed">
        <DialogTitle>切换账号前，请保存学习成果</DialogTitle>
        <p>
          登录{open ? '或注册' : ''}
          后，所有标签页都将退出本次游客体验。游客记录不会转入账号，也无法再次访问。未保存的编辑将会丢失。
        </p>
        <p className="rounded-lg bg-muted p-3">
          聊天回复选「更多 → 导出为
          Markdown」，知识文档和复述报告选「导出」。只有已完成的内容可以导出。
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onReturn}>
            返回导出
          </Button>
          <Button onClick={onContinue}>继续登录</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
