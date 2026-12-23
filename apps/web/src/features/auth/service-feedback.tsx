import { useContext, useState, useEffect } from 'react'
import { Info, X } from 'lucide-react'
import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { PublicServiceNotice } from '@/components/workspace/public-service-notice'
import { AuthContext, useAuth } from './auth-context'
import type { GuestEntryProblem } from './guest-intent'
import { registrationOpen } from './api'

function useRegistrationOpen(enabled = true) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void registrationOpen(controller.signal)
      .then(setOpen)
      .catch(() => {})
    return () => controller.abort()
  }, [enabled])
  return open
}

export function ServiceFeedback({
  issue,
  onRetryOffline,
}: {
  issue: PublicServiceIssue
  onRetryOffline?: () => void
}) {
  const auth = useContext(AuthContext)
  const open = useRegistrationOpen()
  return (
    <PublicServiceNotice
      issue={issue}
      registrationOpen={open}
      onLogin={() => auth?.openAuth('login')}
      onRetryOffline={onRetryOffline}
    />
  )
}

const entryMessages = {
  public_service_unavailable: '暂未提供免费体验，登录后可配置自己的 AI 服务。',
  public_quota_exhausted:
    '今日免费体验额度已用完，登录后可继续使用自己的 AI 服务。',
  public_service_busy: '服务繁忙，请稍后重试。',
  rate_limited: '服务繁忙，请稍后重试。',
}

export function GuestEntryFeedback({
  problem: { source, issue },
  onDismiss,
}: {
  problem: GuestEntryProblem
  onDismiss: () => void
}) {
  const { openAuth } = useAuth()
  const canLogin =
    issue?.code === 'public_service_unavailable' ||
    issue?.code === 'public_quota_exhausted'
  const open = useRegistrationOpen(canLogin)
  const message = issue
    ? entryMessages[issue.code]
    : '暂时无法使用，请稍后重试。'
  const loginLabel = open ? '登录 / 注册' : '登录'
  const login = () => {
    // 登录弹窗会记录当前焦点，先将焦点交还给关闭提示后仍存在的输入框。
    onDismiss()
    openAuth('login')
  }

  if (source !== 'send') {
    return (
      <Dialog
        open
        onOpenChange={value => {
          if (!value) onDismiss()
        }}
      >
        <DialogContent className="p-6">
          <DialogTitle>
            暂时无法进入{source === 'knowledge' ? '知识库' : '费曼复述'}
          </DialogTitle>
          <DialogDescription>{message}</DialogDescription>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onDismiss}>
              关闭
            </Button>
            {canLogin && <Button onClick={login}>{loginLabel}</Button>}
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <div
      role="alert"
      className="flex w-full items-start gap-2 rounded-xl border border-primary/10 bg-primary-soft/45 py-2 pr-2 pl-3 text-meta text-foreground/80 @min-[540px]:items-center"
    >
      <Info
        aria-hidden
        className="mt-1.5 size-4 shrink-0 text-primary @min-[540px]:mt-0"
      />
      <div className="flex min-w-0 flex-1 flex-col items-start @min-[540px]:flex-row @min-[540px]:items-center @min-[540px]:justify-between @min-[540px]:gap-2">
        <span className="py-1 leading-5 text-pretty">{message}</span>
        {canLogin && (
          <Button size="sm" variant="link" className="px-0" onClick={login}>
            {loginLabel}
          </Button>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="关闭提示"
        className="text-muted-foreground"
        onClick={onDismiss}
      >
        <X />
      </Button>
    </div>
  )
}
