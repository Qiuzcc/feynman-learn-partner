import { BookOpen, MessageCircleQuestion, Mic, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'

const exportPaths = [
  {
    icon: MessageCircleQuestion,
    name: '聊天回复',
    path: '更多 → 导出为 Markdown',
  },
  { icon: BookOpen, name: '知识文档', path: '文档详情 → 导出' },
  { icon: Mic, name: '复述报告', path: '评估报告 → 导出 Markdown' },
]

export function GuestSwitchDialog({
  onReturn,
  onContinue,
}: {
  onReturn: () => void
  onContinue: () => void
}) {
  return (
    <Dialog
      open
      onOpenChange={value => {
        if (!value) onReturn()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] w-[485px] gap-[17px] overflow-y-auto rounded-[18px] p-[25px] shadow-[0_16px_70px_#1017312e] ring-0 max-[571px]:p-[18px] sm:max-w-[485px]"
      >
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="leading-snug font-bold">导出提示</DialogTitle>
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon"
                className="-mr-1.5 text-muted-foreground"
              />
            }
            aria-label="关闭"
          >
            <X className="size-[18px]" />
          </DialogClose>
        </div>
        <DialogDescription className="leading-[1.75] text-foreground">
          <strong className="font-semibold">游客记录不会转入账号</strong>
          ，也无法再次访问。未保存的编辑将会丢失。
        </DialogDescription>
        <dl className="grid gap-3 rounded-xl bg-sidebar p-3.5 leading-[1.6] max-[571px]:p-3">
          {exportPaths.map(({ icon: Icon, name, path }) => (
            <div
              key={name}
              className="flex items-center justify-between gap-2 max-[360px]:flex-col max-[360px]:items-start max-[360px]:gap-1"
            >
              <dt className="flex shrink-0 items-center gap-2">
                <Icon
                  aria-hidden
                  className="size-[17px] text-muted-foreground"
                />
                {name}
              </dt>
              <dd className="text-right text-caption text-muted-foreground max-[360px]:pl-6">
                {path}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-1.5 flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            className="h-auto min-h-[38px] px-4 text-meta max-[571px]:px-3"
            onClick={onReturn}
          >
            返回导出
          </Button>
          <Button
            className="h-auto min-h-[38px] px-4 text-meta max-[571px]:px-3"
            onClick={onContinue}
          >
            继续登录
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
