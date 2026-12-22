import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { Button } from '@/components/ui/button'

export function PublicServiceNotice({
  issue,
  onLogin,
  onRetryOffline,
  registrationOpen,
  onReturn,
}: {
  issue: PublicServiceIssue
  onLogin: () => void
  registrationOpen: boolean
  onRetryOffline?: () => void
  onReturn?: () => void
}) {
  const busy =
    issue.code === 'rate_limited' || issue.code === 'public_service_busy'
  const title = busy
    ? '服务繁忙，请稍后重试'
    : issue.code === 'public_service_unavailable'
      ? '当前暂未提供此项免费体验'
      : issue.scope === 'global'
        ? '今日公共服务额度已用完'
        : {
            model: '今日免费模型额度已用完',
            speech: '今日免费录音时长已用完',
            search: '今日免费搜索额度已用完',
          }[issue.service]
  return (
    <div
      role="alert"
      className="rounded-xl border bg-popover p-3 text-meta shadow-sm"
    >
      <p className="text-body font-medium">{title}</p>
      {!busy && (
        <p className="text-muted-foreground mt-1">
          登录后可使用自己配置的服务。
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {onReturn && (
          <Button size="sm" variant="ghost" onClick={onReturn}>
            返回
          </Button>
        )}
        {issue.service === 'search' && onRetryOffline && (
          <Button size="sm" variant="outline" onClick={onRetryOffline}>
            改用普通对话
          </Button>
        )}
        {!busy && (
          <Button size="sm" onClick={onLogin}>
            {registrationOpen ? '登录 / 注册' : '登录'}
          </Button>
        )}
      </div>
    </div>
  )
}
